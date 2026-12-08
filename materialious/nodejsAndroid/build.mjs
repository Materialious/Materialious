// Bundles the Android on-device Node.js project into a single file for
// Capawesome Capacitor Node.js. The output in static/nodejsAndroid/ is copied
// into the app by the web build, so neither these sources nor node_modules ship.
// Needs the shared code synced first (`npm run build:shared` in materialious/).
import { build } from 'esbuild';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const outdir = join(root, '..', 'static', 'nodejsAndroid');

if (!existsSync(join(root, 'shared', 'index.js'))) {
	console.error('Shared code missing; run `npm run build:shared` in materialious/ first.');
	process.exit(1);
}

// jsdom loads files beside its own sources at runtime, which do not exist beside
// the bundle. Inline the default stylesheet; stub the synchronous XHR worker
// path, as nothing here uses synchronous XHR.
const jsdomRoot = dirname(createRequire(import.meta.url).resolve('jsdom/package.json'));
const jsdomPatches = [
	{
		file: /jsdom[\\/]lib[\\/]jsdom[\\/]living[\\/]css[\\/]helpers[\\/]computed-style\.js$/,
		target:
			/fs\.readFileSync\(\s*path\.resolve\(__dirname, "\.\.\/\.\.\/\.\.\/browser\/default-stylesheet\.css"\),\s*\{ encoding: "utf-8" \}\s*\)/,
		replacement: () =>
			JSON.stringify(
				readFileSync(join(jsdomRoot, 'lib', 'jsdom', 'browser', 'default-stylesheet.css'), 'utf8')
			)
	},
	{
		file: /jsdom[\\/]lib[\\/]jsdom[\\/]living[\\/]xhr[\\/]XMLHttpRequest-impl\.js$/,
		target: /require\.resolve\("\.\/xhr-sync-worker\.js"\)/,
		replacement: () => '"jsdom-sync-xhr-unavailable"'
	}
];
const jsdomRuntimeFiles = {
	name: 'jsdom-runtime-files',
	setup(pluginBuild) {
		for (const patch of jsdomPatches) {
			pluginBuild.onLoad({ filter: patch.file }, (args) => {
				const source = readFileSync(args.path, 'utf8');
				if (!patch.target.test(source)) {
					throw new Error(`jsdom changed; update the bundling patch for ${args.path}`);
				}
				return { contents: source.replace(patch.target, patch.replacement), loader: 'js' };
			});
		}
	}
};

// css-tree's ESM build loads its JSON data through createRequire(import.meta.url),
// which esbuild cannot follow; its CommonJS build uses plain require() calls.
const cssTreeCommonJs = {
	name: 'css-tree-commonjs',
	setup(pluginBuild) {
		pluginBuild.onResolve({ filter: /^css-tree(\/|$)/ }, (args) => {
			if (args.kind === 'require-call') return undefined;
			return pluginBuild.resolve(args.path, {
				kind: 'require-call',
				importer: args.importer,
				resolveDir: args.resolveDir
			});
		});
	}
};

// Fails the build if any other module loads files relative to itself this way.
const rejectCreateRequire = {
	name: 'reject-create-require',
	setup(pluginBuild) {
		pluginBuild.onLoad({ filter: /\.m?js$/ }, (args) => {
			if (readFileSync(args.path, 'utf8').includes('createRequire(import.meta.url)')) {
				throw new Error(
					`${args.path} uses createRequire(import.meta.url); it will break when bundled`
				);
			}
			return undefined;
		});
	}
};

rmSync(outdir, { recursive: true, force: true });

await build({
	entryPoints: [join(root, 'index.js')],
	outfile: join(outdir, 'index.js'),
	bundle: true,
	platform: 'node',
	format: 'cjs',
	// Capawesome's nodejs-mobile runtime is Node.js 24.
	target: 'node24',
	// Provided by the Capawesome runtime.
	external: ['bridge'],
	minify: true,
	legalComments: 'external',
	plugins: [jsdomRuntimeFiles, cssTreeCommonJs, rejectCreateRequire],
	logLevel: 'info'
});

writeFileSync(
	join(outdir, 'package.json'),
	JSON.stringify(
		{ name: 'materialious-android-node', private: true, main: 'index.js' },
		null,
		'\t'
	) + '\n'
);

// Bundles the Android on-device Node.js project into a single file for
// Capawesome Capacitor Node.js. The output in static/nodejsAndroid/ is copied
// into the app by the web build, so neither these sources nor node_modules ship.
// @materialious/shared is compiled from its TypeScript sources into the bundle,
// so Android runs exactly the same code as the web server and Electron.
//
// `--if-installed` (used by `npm run build` in materialious/) skips the bundle
// when this project's dependencies are not installed, as in the web, desktop
// and Docker builds, and removes any stale bundle instead.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire, isBuiltin } from 'node:module';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const sharedSrc = join(root, '..', 'shared', 'src');

// The shared package's own npm imports must resolve from this project, so the
// bundle uses the versions pinned for the Android runtime (e.g. jsdom 29).
const sharedDependenciesFromHere = {
	name: 'shared-dependencies-from-here',
	setup(pluginBuild) {
		pluginBuild.onResolve({ filter: /^[^./]/ }, (args) => {
			if (args.pluginData?.fromHere || isBuiltin(args.path)) return undefined;
			const fromShared = relative(sharedSrc, args.importer);
			if (fromShared.startsWith('..') || fromShared.startsWith(sep)) return undefined;
			return pluginBuild.resolve(args.path, {
				kind: args.kind,
				importer: args.importer,
				resolveDir: root,
				pluginData: { fromHere: true }
			});
		});
	}
};

// jsdom loads files beside its own sources at runtime, which do not exist beside
// the bundle. Inline the default stylesheet; stub the synchronous XHR worker
// path, as nothing here uses synchronous XHR.
const jsdomFile = (...parts) =>
	join(dirname(createRequire(import.meta.url).resolve('jsdom/package.json')), ...parts);
const jsdomPatches = [
	{
		file: /jsdom[\\/]lib[\\/]jsdom[\\/]living[\\/]css[\\/]helpers[\\/]computed-style\.js$/,
		target:
			/fs\.readFileSync\(\s*path\.resolve\(__dirname, "\.\.\/\.\.\/\.\.\/browser\/default-stylesheet\.css"\),\s*\{ encoding: "utf-8" \}\s*\)/,
		replacement: () =>
			JSON.stringify(
				readFileSync(jsdomFile('lib', 'jsdom', 'browser', 'default-stylesheet.css'), 'utf8')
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

/**
 * Bundles entry points with the Android runtime's settings. The tests use this
 * to check the handlers as they ship.
 */
export async function bundle(options) {
	const { build } = await import('esbuild');
	return build({
		bundle: true,
		platform: 'node',
		format: 'cjs',
		// Capawesome's nodejs-mobile runtime is Node.js 24.
		target: 'node24',
		// Provided by the Capawesome runtime.
		external: ['bridge'],
		alias: { '@materialious/shared': sharedSrc },
		plugins: [sharedDependenciesFromHere, jsdomRuntimeFiles, cssTreeCommonJs, rejectCreateRequire],
		...options
	});
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const outdir = join(root, '..', 'static', 'nodejsAndroid');
	rmSync(outdir, { recursive: true, force: true });
	if (process.argv.includes('--if-installed') && !existsSync(join(root, 'node_modules'))) {
		console.log('Skipping the Android Node.js bundle: run `npm ci` in nodejsAndroid/ to build it.');
		process.exit(0);
	}
	await bundle({
		entryPoints: [join(root, 'index.js')],
		outfile: join(outdir, 'index.js'),
		minify: true,
		legalComments: 'external',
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
}

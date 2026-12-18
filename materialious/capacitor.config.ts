import type { CapacitorConfig } from '@capacitor/cli';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const androidTvBuild = process.env.ANDROID_TV_BUILD === 'true';

// This config is copied into electron/ by `cap sync` and compiled to
// build/electron/capacitor.config.js, so a static `import ... from
// './package.json'` becomes require('./package.json') next to the compiled file
// and throws at runtime. Read it from disk from the working directory instead.
function readPackageJson(): {
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
} {
	let dir = process.cwd();

	for (let depth = 0; depth < 3; depth++, dir = dirname(dir)) {
		const path = join(dir, 'package.json');
		if (!existsSync(path)) continue;

		try {
			return JSON.parse(readFileSync(path, 'utf-8'));
		} catch {
			// Ignore unreadable package.json files and keep looking
		}
	}

	return {};
}

const pkg = readPackageJson();

const config: CapacitorConfig = {
	appId: 'us.materialio.app',
	appName: 'Materialious',
	webDir: 'build',
	// Only the TV edition ships a Cordova plugin. Keep the Cordova module in
	// both editions so the Gradle project and the preBuild check stay identical.
	forceCordovaInclusion: true,
	android: {
		includePlugins: [
			...Object.keys(pkg.dependencies ?? {}),
			...Object.keys(pkg.devDependencies ?? {}).filter(
				(name) => name !== 'cordova-plugin-apkupdater'
			),
			...(androidTvBuild ? ['cordova-plugin-apkupdater'] : [])
		]
	},
	plugins: {
		// Capacitor 9 defaults to 'native'; the app relies on the injected
		// --safe-area-inset-* CSS variables.
		SystemBars: {
			insetsHandling: 'css'
		},
		Nodejs: {
			nodeDir: 'nodejsAndroid'
		}
	},
	server: {
		hostname: 'www.youtube.com',
		androidScheme: 'https'
	}
};

export default config;

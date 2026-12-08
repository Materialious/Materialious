import adapterStatic from '@sveltejs/adapter-static';
import adapterNode from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { withPwa } from '@vite-pwa/sveltekit';
import { defineConfig } from 'vite';
import pkg from './package.json';
import path from 'path';

const useSsr = process.env.PUBLIC_BUILD_WITH_BACKEND === 'true';

const adapter = useSsr
	? adapterNode({ out: 'build', precompress: true })
	: adapterStatic({ fallback: 'index.html' });

export default defineConfig({
	resolve: {
		alias: {
			'#lib/android/tvUpdater': path.resolve(
				process.env.ANDROID_TV_BUILD === 'true'
					? './src/lib/android/tvUpdater.ts'
					: './src/lib/android/tvUpdaterDisabled.ts'
			),
			'#lib/desktop/updater': path.resolve(
				process.env.ELECTRON_BUILD === 'true'
					? './src/lib/desktop/updater.ts'
					: './src/lib/desktop/updaterDisabled.ts'
			),
			'#lib': path.resolve('./src/lib')
		},
		extensions: ['.mjs', '.js', '.ts', '.jsx', '.tsx', '.json', '.svelte']
	},
	plugins: [
		withPwa(
			{
				preprocess: vitePreprocess(),
				adapter,
				version: { name: pkg.version }
			},
			{
				injectRegister: 'inline',
				maximumFileSizeToCacheInBytes: 4000000,
				generateSW: {
					// No pages are prerendered, so the default `prerendered/**` glob never matches.
					globStrict: false,
					// Keeps the plugin's defaults; adds the Android on-device Node.js bundle,
					// which runs in the native Node.js runtime and never in the browser.
					globIgnores: ['**/node_modules/**/*', 'server/**', 'client/nodejsAndroid/**']
				},
				manifest: {
					description: 'Modern material design for YouTube and Invidious.',
					theme_color: '#8936FF',
					background_color: '#1e1b1e',
					icons: [
						{
							purpose: 'maskable',
							sizes: '512x512',
							src: 'icon512-maskable.png',
							type: 'image/png'
						},
						{
							purpose: 'any',
							sizes: '512x512',
							src: 'icon512-any.png',
							type: 'image/png'
						}
					],
					display: 'standalone',
					name: 'Materialious',
					short_name: 'Materialious'
				}
			}
		)
	],
	ssr: {
		noExternal: ['beercss']
	},
	define: {
		'import.meta.env.APP_VERSION': JSON.stringify(pkg.version),
		'import.meta.env.ANDROID_TV_BUILD': JSON.stringify(process.env.ANDROID_TV_BUILD === 'true'),
		'import.meta.env.ELECTRON_BUILD': JSON.stringify(process.env.ELECTRON_BUILD === 'true')
	},
	server: {
		fs: {
			allow: ['static/inter.ttf']
		}
	}
});

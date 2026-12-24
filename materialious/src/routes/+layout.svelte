<script lang="ts">
	import {
		darkModeStore,
		interfaceAdvancedThemingStore,
		interfaceAmoledTheme,
		interfaceBorderRadiusStore,
		invidiousAuthStore,
		materialiousBackendStore,
		rawMasterKeyStore,
		themeColorStore
	} from '#lib/store';
	import { isAndroidTv } from '#lib/utils';
	import ui from 'beercss';
	import { App } from '@capacitor/app';
	import { afterNavigate, goto, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import '#lib/css/global.css';
	import 'beercss';
	import 'material-dynamic-colors';

	import {
		amoledActiveStore,
		clearThemeColors,
		setAmoledTheme,
		setStatusBarColor,
		setThemeColors
	} from '#lib/theme/index';

	import { pwaInfo } from 'virtual:pwa-info';
	import { onMount } from 'svelte';
	import { Capacitor } from '@capacitor/core';
	import colorTheme, { convertToHexColorCode } from '#lib/android/plugins/colorTheme';
	import { Browser } from '@capacitor/browser';
	import {
		bookmarkletLoadFromUrl,
		loadSettingsFromEnv,
		syncSettingsToBackend
	} from '#lib/externalSettings/index';
	import { configBackend, loadTvBackendConfig } from '#lib/api/backend/index';
	import { configBackendCache } from '#lib/stores/backend';
	import { isTransferLink, parseTransferInput, transferLinkHost } from '#lib/deviceTransfer/code';
	import {
		scannedTransferCode,
		readTransferCodeFromAddress
	} from '#lib/deviceTransfer/scannedCode';
	import { isOwnBackend } from '#lib/shared/index';
	import Update from '#lib/components/settings/Update.svelte';
	import { isDesktopUpdateBuild, isTvUpdateBuild } from '#lib/updater';
	import BrowserCompanionRequired from '#lib/components/access/BrowserCompanionRequired.svelte';

	let { children } = $props();

	materialiousBackendStore.subscribe(async () => {
		if (isAndroidTv()) {
			await loadTvBackendConfig();
			return;
		}

		let config;
		try {
			config = await configBackend();
		} catch {
			config = null;
		}
		if (!config) return;

		configBackendCache.set(config);
	});

	themeColorStore.subscribe(async (hex) => {
		if (!hex || Object.keys($interfaceAdvancedThemingStore).length > 0) return;
		await ui('theme', hex);
		if (Object.keys($interfaceAdvancedThemingStore).length > 0) return;
		setAmoledTheme();
	});

	interfaceAdvancedThemingStore.subscribe(async (colors) => {
		if (Object.keys(colors).length === 0) {
			clearThemeColors();
		} else {
			setThemeColors(colors);
		}
		await setStatusBarColor();
	});

	interfaceBorderRadiusStore.subscribe((radius) => {
		document.documentElement.style.setProperty('--border-radius', `${radius}rem`);
	});

	interfaceAmoledTheme.subscribe(async () => {
		if (Object.keys($interfaceAdvancedThemingStore).length > 0) return;

		setAmoledTheme();
		await setStatusBarColor();
	});

	amoledActiveStore.subscribe((active) => {
		document.documentElement.classList.toggle('amoled', active);
	});

	darkModeStore.subscribe(async () => {
		if (Object.keys($interfaceAdvancedThemingStore).length > 0) return;

		setAmoledTheme();

		await setStatusBarColor();
	});

	App.addListener('backButton', async (data) => {
		// Pages can preventDefault() this to handle back themselves (e.g. close an overlay).
		if (!window.dispatchEvent(new Event('materialious:back', { cancelable: true }))) return;

		if (data.canGoBack) {
			window.history.back();
		} else {
			await App.exitApp();
		}
	});

	App.addListener('appUrlOpen', (data) => {
		const url = new URL(data.url);

		// Copy data from the device whose QR code was scanned
		if (url.protocol === 'materialious-auth:' && url.host === transferLinkHost) {
			scannedTransferCode.set(parseTransferInput(url.hash));
			if (isAndroidTv()) goto(resolve('/(app)/settings'));
			return;
		}

		// Handle youtube deeplinks
		if (url.protocol !== 'materialious-auth:') {
			let videoId = url.searchParams.get('v');
			if (!videoId) {
				videoId = url.pathname.split('/')[1];
			}

			if (videoId === 'shorts') {
				videoId = url.pathname.split('/')[2];
			}

			if (!videoId) {
				return;
			}

			goto(resolve('/(app)/watch/[slug]', { slug: videoId }));
		} else {
			// Auth response handling for Mobile
			const username = url.searchParams.get('username');
			const token = url.searchParams.get('token');

			if (username && token) {
				invidiousAuthStore.set({
					username: username,
					token: token
				});

				goto(resolve('/(app)'));
			}
		}
	});

	onMount(async () => {
		await ui();

		if (Capacitor.getPlatform() === 'android') {
			if (!$themeColorStore) {
				try {
					const colorPalette = await colorTheme.getColorPalette();
					const colorAsHex = convertToHexColorCode(colorPalette.primary);
					themeColorStore.set(colorAsHex);
					await ui('theme', colorAsHex);
				} catch {
					// Continue regardless of error
				}
			}

			document.addEventListener('click', async (event: MouseEvent) => {
				// Handles opening links in browser for android.
				const link = (event.target as HTMLElement).closest('a');

				if (link && link.href && link.href.startsWith('http') && link.target === '_blank') {
					event.preventDefault();
					await Browser.open({ url: link.href });
				}
			});
		}

		await loadSettingsFromEnv();
		// Should always be loaded after env settings
		// So user preferences overwrite instance preferences.
		bookmarkletLoadFromUrl();

		setThemeColors($interfaceAdvancedThemingStore);
	});

	let syncToSettingsInitialized = false;
	rawMasterKeyStore.subscribe((value) => {
		if (value === undefined || syncToSettingsInitialized) return;
		syncToSettingsInitialized = true;
		syncSettingsToBackend();
	});

	let webManifestLink = $derived(pwaInfo ? pwaInfo.webManifest.linkTag : '');
	let browserCompanionRequired = $derived(
		isOwnBackend()?.requireCompanion === true &&
			Capacitor.getPlatform() === 'web' &&
			typeof window !== 'undefined' &&
			!window.materialiousCompanionFetch
	);

	// A reload or later navigation must not use the code again.
	function removeTransferCodeFromAddress() {
		if (isTransferLink(window.location.hash))
			replaceState(window.location.pathname + window.location.search, {});
	}
	afterNavigate(removeTransferCodeFromAddress);

	// Opening a transfer link in a tab that already shows Materialious only changes the hash.
	onMount(() => {
		const onHashChange = () => {
			readTransferCodeFromAddress();
			removeTransferCodeFromAddress();
		};
		window.addEventListener('hashchange', onHashChange);
		return () => window.removeEventListener('hashchange', onHashChange);
	});
</script>

<svelte:head>
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html webManifestLink}

	{#if isAndroidTv()}
		<style>
			not(.item-select):focus {
				outline: 2px solid var(--primary);
				box-shadow: none;
			}

			.item-select:focus {
				outline: none;
				box-shadow: none;
			}
		</style>
	{:else}
		<style>
			:focus {
				outline: none !important;
				box-shadow: none !important;
			}
		</style>
	{/if}
</svelte:head>

{#if browserCompanionRequired}
	<BrowserCompanionRequired />
{:else}
	{@render children?.()}
{/if}

{#if isTvUpdateBuild() || isDesktopUpdateBuild()}
	<Update promptMode />
{/if}

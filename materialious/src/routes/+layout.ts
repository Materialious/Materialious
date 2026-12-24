import { browser } from '$app/env';
import { resolve } from '$app/paths';
import { resolvePath } from '#lib/paths';
import { redirect } from '@sveltejs/kit';
import { getResolveUrl } from '#lib/api/index';
import { resolvePlatform } from '#lib/platform';
import '#lib/i18n/index.js';
import { initI18n } from '#lib/i18n/index';
import { getPages } from '#lib/navPages';
import {
	invidiousInstanceStore,
	interfaceDefaultPage,
	materialiousBackendStore,
	rawMasterKeyStore,
	filterContentListStore,
	filterContentUrlStore,
	filterContentUrlAutoUpdateStore,
	hydrateSettings
} from '#lib/store';
import { get } from 'svelte/store';
import { isYTBackend } from '#lib/backend';
import { readTransferCodeFromAddress } from '#lib/deviceTransfer/scannedCode';
import { isOwnBackend } from '#lib/shared/index';
import '#lib/fetchProxy.js';
import { loadContentFilterFromURL } from '#lib/filtering/index';
import { configBackend, loadTvBackendConfig } from '#lib/api/backend/index';
import { configBackendCache } from '#lib/stores/backend';

export const ssr = false;
export const prerender = false;

export async function load({ url }) {
	if (browser) {
		// Before any redirect below drops it.
		readTransferCodeFromAddress();
		await initI18n();
	}

	// Persisted stores hydrate asynchronously on Android. Wait for them before
	// making routing decisions that depend on the saved settings.
	await hydrateSettings();

	const platform = await resolvePlatform();

	if (get(materialiousBackendStore)) {
		const config = await (platform === 'androidTV'
			? loadTvBackendConfig({ refresh: true })
			: configBackend());
		if (!config) return;

		if (platform !== 'androidTV') configBackendCache.set(config);
	}

	if (get(filterContentUrlAutoUpdateStore)) {
		const filterUrl = get(filterContentUrlStore);
		if (filterUrl) {
			try {
				loadContentFilterFromURL(filterUrl).then((filterList) =>
					filterContentListStore.set(filterList)
				);
			} catch {
				// Continue regardless of error
			}
		}
	}

	const resolvedRoot = resolve('/(app)');

	if (url.pathname.startsWith(resolvedRoot + '@')) {
		const username = url.pathname.substring(resolvedRoot.length).split('/')[0];

		try {
			const resolvedUrl = await getResolveUrl(`www.youtube.com/${username}`);
			if (resolvedUrl.pageType === 'WEB_PAGE_TYPE_CHANNEL') {
				throw redirect(
					302,
					resolve('/(app)/channel/[slug]', {
						slug: resolvedUrl.ucid
					})
				);
			}
		} catch {
			// ignore errors
		}
	}

	const defaultPage = get(interfaceDefaultPage);

	if (
		defaultPage &&
		defaultPage !== '/' &&
		defaultPage.startsWith('/') &&
		url.pathname === resolvedRoot &&
		window.history.length < 3
	) {
		for (const page of getPages()) {
			if (page.href === defaultPage) {
				throw redirect(302, resolvePath(defaultPage));
			}
		}
	}

	const isLoginPage =
		url.pathname.endsWith('/login/internal') ||
		url.pathname.endsWith('/login/invidious') ||
		url.pathname.endsWith('/login/invidious/callback');
	const isSetupPage = url.pathname.endsWith('/setup');

	if (!isLoginPage) {
		if (isOwnBackend()?.requireAuth && !get(rawMasterKeyStore)) {
			throw redirect(302, resolve('/(app)/login/internal'));
		}

		if (!get(invidiousInstanceStore) && !isYTBackend() && !isSetupPage) {
			throw redirect(302, resolve('/(app)/setup'));
		}
	}

	return {};
}

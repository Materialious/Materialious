import { get } from 'svelte/store';
import { Capacitor } from '@capacitor/core';
import { resolveSubscriptionProvider, type SubscriptionProvider } from './accountProviders';
import { isOwnBackend } from './shared';
import {
	authTokenStore,
	backendInUseStore,
	invidiousAuthStore,
	materialiousBackendStore,
	rawMasterKeyStore
} from './store';
import { ensureNoTrailingSlash } from './utils';

export function isUnrestrictedPlatform(): boolean {
	const backend = isOwnBackend();
	if (backend?.requireCompanion) {
		return (
			Capacitor.getPlatform() === 'android' ||
			Capacitor.getPlatform() === 'electron' ||
			(typeof window !== 'undefined' && !!window.materialiousCompanionFetch)
		);
	}
	return (
		backend !== null ||
		Capacitor.isNativePlatform() ||
		(typeof window !== 'undefined' && !!window.materialiousCompanionFetch)
	);
}

export function getMaterialiousBackendUrl(): string {
	const remote = get(materialiousBackendStore);
	if (remote) return ensureNoTrailingSlash(remote);
	return '';
}

export function getMaterialiousAuthHeaders(): HeadersInit {
	const token = get(authTokenStore);
	return token !== undefined ? { Authorization: `Bearer ${token}` } : {};
}

export function isMaterialiousAccountActive(): boolean {
	if (!get(rawMasterKeyStore)) return false;
	return !!isOwnBackend()?.internalAuth;
}

export function remoteMaterialiousSupported(): boolean {
	return Capacitor.getPlatform() === 'electron' || Capacitor.getPlatform() === 'android';
}

export function isYTBackend(): boolean {
	return get(backendInUseStore) === 'yt' && isUnrestrictedPlatform();
}

export function getSubscriptionProvider(): SubscriptionProvider {
	return resolveSubscriptionProvider({
		youtubeEngine: isYTBackend(),
		materialious: isMaterialiousAccountActive(),
		invidious: !!get(invidiousAuthStore)
	});
}

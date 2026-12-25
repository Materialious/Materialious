import { get } from 'svelte/store';
import { Capacitor } from '@capacitor/core';
import {
	isLoginForInstance,
	resolveFeedSource,
	resolveSubscriptionAccounts,
	type FeedSource,
	type SubscriptionAccounts,
	type SubscriptionProvider
} from './accountProviders';
import { isOwnBackend } from './shared';
import {
	authTokenStore,
	backendInUseStore,
	invidiousAuthStore,
	invidiousInstanceStore,
	localFeedSourceStore,
	materialiousBackendStore,
	rawMasterKeyStore,
	subscriptionTargetStore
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

export function isInvidiousAccountActive(): boolean {
	return isLoginForInstance(get(invidiousAuthStore), get(invidiousInstanceStore));
}

export function getSubscriptionAccounts(): SubscriptionAccounts {
	return resolveSubscriptionAccounts({
		youtubeEngine: isYTBackend(),
		materialious: isMaterialiousAccountActive(),
		invidious: isInvidiousAccountActive(),
		target: get(subscriptionTargetStore)
	});
}

/** Where the subscription list, subscribed state and feed come from. */
export function getSubscriptionProvider(): SubscriptionProvider {
	return getSubscriptionAccounts().main;
}

export function getFeedSource(): FeedSource {
	return resolveFeedSource({
		youtubeEngine: isYTBackend(),
		canReachYouTube: isUnrestrictedPlatform(),
		source: get(localFeedSourceStore)
	});
}

/** Only Invidious has a popular feed. */
export function isPopularAvailable(): boolean {
	return !isYTBackend() && !!get(invidiousInstanceStore);
}

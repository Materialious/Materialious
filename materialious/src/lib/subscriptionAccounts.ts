import { invalidateAll } from '$app/navigation';
import { page } from '$app/state';
import { missingSubscriptions, type SubscriptionProvider } from './accountProviders';
import { getSubscriptionsFrom, subscribeOn } from './api';
import type { Subscription } from './api/model';
import { markFeedStale, refreshSubscriptionFeed } from './api/youtubejs/subscriptions';
import { getSubscriptionProvider } from './backend';
import { feedCacheStore } from './store';

const COPY_CONCURRENCY = 4;

export type SubscriptionCopy = { materialious: Subscription[]; invidious: Subscription[] };

export function subscriptionProviderLabel(
	provider: SubscriptionProvider,
	translate: (key: string) => string
): string {
	if (provider === 'local') return translate('playlist.thisDevice');
	return provider === 'materialious' ? 'Materialious' : 'Invidious';
}

/** What each account is missing. Throws if either list can't be read. */
export async function findMissingSubscriptions(): Promise<SubscriptionCopy> {
	const [materialious, invidious] = await Promise.all([
		getSubscriptionsFrom('materialious'),
		getSubscriptionsFrom('invidious')
	]);
	return {
		materialious: missingSubscriptions(invidious, materialious),
		invidious: missingSubscriptions(materialious, invidious)
	};
}

export async function copySubscriptions(
	copy: SubscriptionCopy
): Promise<{ added: number; failed: number }> {
	const queue = (['materialious', 'invidious'] as const).flatMap((provider) =>
		copy[provider].map((sub) => ({ provider, sub }))
	);
	const total = queue.length;
	const main = getSubscriptionProvider();
	const addedToMain: string[] = [];
	let added = 0;

	async function work() {
		for (let next = queue.shift(); next; next = queue.shift()) {
			const { provider, sub } = next;
			try {
				await subscribeOn(provider, sub.authorId, sub.author);
				added++;
				if (provider === main) addedToMain.push(sub.authorId);
			} catch (error) {
				console.error(`Failed to copy a subscription to ${provider}`, error);
			}
		}
	}
	await Promise.all(Array.from({ length: COPY_CONCURRENCY }, work));

	if (addedToMain.length) {
		if (main !== 'invidious') refreshSubscriptionFeed(addedToMain);
		await reloadSubscriptionFeed();
	}
	return { added, failed: total - added };
}

/** Load the feed again after a setting changed what it should contain. */
export async function reloadSubscriptionFeed() {
	feedCacheStore.update((cache) => {
		const next = { ...cache };
		delete next.subscription;
		return next;
	});
	// Other pages, such as a playing video, shouldn't reload.
	if (page.route.id === '/(app)/subscriptions') await invalidateAll();
}

/** Channels would otherwise wait for their cooldown before using a new source. */
export async function refetchLocalFeed() {
	await markFeedStale();
	await reloadSubscriptionFeed();
}

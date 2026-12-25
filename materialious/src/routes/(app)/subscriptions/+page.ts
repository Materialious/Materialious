import { feedCacheStore, feedLoadingStore } from '#lib/store';
import { loadSubscriptionFeed } from '#lib/subscriptionFeed';
import { isAndroidTv } from '#lib/utils';
import { error } from '@sveltejs/kit';
import { get } from 'svelte/store';

export async function load() {
	if (isAndroidTv() && get(feedCacheStore).subscription !== undefined) {
		return { refreshCachedFeed: true };
	}

	feedLoadingStore.set(true);

	try {
		await loadSubscriptionFeed();
	} catch (e) {
		error(500, e instanceof Error ? e.message : String(e));
	} finally {
		feedLoadingStore.set(false);
	}

	return { refreshCachedFeed: false };
}

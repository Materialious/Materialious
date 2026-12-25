import { get } from 'svelte/store';
import { getFeed } from './api';
import { feedCacheStore, subscriptionFeedPagesStore } from './store';

export const feedPageSize = 100;
/** How much of the feed to load for splitting it into categories. */
export const categoryFeedPages = 3;

/** `stale` means the feed was replaced or left while the page was loading. */
export type FeedPageResult = 'loaded' | 'end' | 'stale';

let generation = 0;
let pending: { page: Promise<FeedPageResult>; signal: AbortSignal } | undefined;

/** Call before loading the feed from the start, so pages of the old one are discarded. */
export function restartSubscriptionFeed() {
	generation++;
	pending = undefined;
}

async function fetchNextPage(signal: AbortSignal): Promise<FeedPageResult> {
	const startedIn = generation;
	const nextPage = get(subscriptionFeedPagesStore) + 1;
	const feed = await getFeed(feedPageSize, nextPage, { signal });
	const cached = get(feedCacheStore).subscription;
	// Cleared by an account change: a later page on its own must not become the cached feed.
	if (signal.aborted || startedIn !== generation || !cached) return 'stale';

	// Invidious puts unread videos in `notifications`, so a full page can have no `videos`.
	const videos = [...feed.notifications, ...feed.videos];
	if (videos.length === 0) return 'end';

	// New uploads push videos onto the next page, which would then show them twice.
	const known = new Set(cached.map((video) => video.videoId));
	subscriptionFeedPagesStore.set(nextPage);
	feedCacheStore.update((cache) => ({
		...cache,
		subscription: [...cached, ...videos.filter((video) => !known.has(video.videoId))]
	}));
	return 'loaded';
}

/** Add the next page to the cached feed. Callers at the same time share one request. */
export function loadNextFeedPage(signal: AbortSignal): Promise<FeedPageResult> {
	if (pending && !pending.signal.aborted) return pending.page;

	const page = fetchNextPage(signal).finally(() => {
		if (pending?.page === page) pending = undefined;
	});
	pending = { page, signal };
	return page;
}

/** Load enough of the feed for its categories to have something to show. */
export async function loadCategoryPages(signal: AbortSignal): Promise<FeedPageResult> {
	let result: FeedPageResult = 'loaded';
	while (result === 'loaded' && get(subscriptionFeedPagesStore) < categoryFeedPages) {
		result = await loadNextFeedPage(signal);
	}
	return result;
}

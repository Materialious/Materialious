import { get } from 'svelte/store';
import { getFeed } from './api';
import type { PlaylistPageVideo, Video, VideoBase } from './api/model';
import { ensureRefreshRunning, onSubscriptionFeedUpdated } from './api/youtubejs/subscriptions';
import { getSubscriptionProvider } from './backend';
import type { InfiniteEvent } from './components/InfiniteLoading.svelte';
import { localDb } from './dexie';
import { feedCacheStore, subscriptionFeedPagesStore } from './store';

export type SubscriptionVideo = VideoBase | Video | PlaylistPageVideo;

export const feedPageSize = 100;
/** How much of the feed to load for splitting it into categories. */
export const categoryFeedPages = 3;

/** `stale` means the feed was replaced or left while the page was loading. */
export type FeedPageResult = 'loaded' | 'end' | 'stale';

let generation = 0;
let pending: { page: Promise<FeedPageResult>; signal: AbortSignal } | undefined;

/** Call before loading the feed from the start, so pages of the old one are discarded. */
function restartSubscriptionFeed() {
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

export async function getFavouriteChannelIds(): Promise<Set<string>> {
	if (!window.indexedDB) return new Set();
	const channels = await localDb.favouriteChannels.toArray();
	return new Set(channels.map((channel) => channel.channelId));
}

async function sortVideosByFavourites(videos: SubscriptionVideo[]): Promise<SubscriptionVideo[]> {
	const favourites = await getFavouriteChannelIds();
	if (favourites.size === 0) return videos;

	const regularVideos: SubscriptionVideo[] = [];
	const favouriteVideos: SubscriptionVideo[] = [];
	for (const video of videos) {
		if (favourites.has(video.authorId)) {
			video.promotedBy = 'favourited';
			favouriteVideos.push(video);
		} else {
			regularVideos.push(video);
		}
	}
	return [...favouriteVideos, ...regularVideos];
}

async function fetchFromStart(maxResults: number, fetchOptions?: RequestInit) {
	const feed = await getFeed(maxResults, 1, fetchOptions);
	return sortVideosByFavourites([...feed.notifications, ...feed.videos]);
}

/** Replace the cached feed with its first page. */
export async function loadSubscriptionFeed() {
	restartSubscriptionFeed();
	const startedIn = generation;
	const videos = await fetchFromStart(feedPageSize);
	// A later call replaces this one.
	if (startedIn !== generation) return;
	subscriptionFeedPagesStore.set(1);
	feedCacheStore.update((cache) => ({ ...cache, subscription: videos }));
}

/**
 * A feed built on this device starts empty and fills in as channels are fetched. Wait for them
 * before treating it as empty.
 */
export async function loadFirstVideos() {
	const isEmpty = () => get(feedCacheStore).subscription?.length === 0;
	if (!isEmpty() || getSubscriptionProvider() === 'invidious') return;
	await ensureRefreshRunning();
	// Cleared or filled in the meantime.
	if (isEmpty()) await loadSubscriptionFeed();
}

let refreshVersion = 0;

/** Load every cached page again, unless the feed changes in the meantime. */
export async function refreshSubscriptionFeed(signal: AbortSignal) {
	const pageCount = get(subscriptionFeedPagesStore);
	const previousFeed = get(feedCacheStore).subscription;
	const version = ++refreshVersion;
	try {
		const refreshedVideos = await fetchFromStart(feedPageSize * pageCount, { signal });
		if (
			signal.aborted ||
			version !== refreshVersion ||
			pageCount !== get(subscriptionFeedPagesStore) ||
			previousFeed !== get(feedCacheStore).subscription
		) {
			return;
		}
		feedCacheStore.update((cache) => ({ ...cache, subscription: refreshedVideos }));
	} catch (error) {
		if (!signal.aborted) console.error('Failed to update subscription feed', error);
	}
}

/** Keeps the cached feed current while home shows it, and loads its next pages. */
export function createSubscriptionFeed() {
	let controller = new AbortController();
	let cachedFeedRefresh: Promise<void> | undefined;

	return {
		/** Returns the function that stops it. */
		start(refreshCachedFeed: boolean): () => void {
			const started = new AbortController();
			controller = started;
			cachedFeedRefresh = refreshCachedFeed ? refreshSubscriptionFeed(started.signal) : undefined;
			const unsubscribe = onSubscriptionFeedUpdated(() => {
				if (getSubscriptionProvider() !== 'invidious') void refreshSubscriptionFeed(started.signal);
			});
			return () => {
				started.abort();
				unsubscribe();
			};
		},

		async loadMore(event: InfiniteEvent) {
			const { signal } = controller;
			await cachedFeedRefresh;
			if (signal.aborted) return;
			try {
				const result = await loadNextFeedPage(signal);
				if (signal.aborted) return;
				if (result === 'loaded') event.detail.loaded();
				else event.detail.complete();
			} catch (error) {
				if (signal.aborted) return;
				console.error('Failed to load the next subscription page', error);
				event.detail.error();
			}
		}
	};
}

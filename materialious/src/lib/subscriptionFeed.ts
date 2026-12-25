import { get } from 'svelte/store';
import { getFeed } from '#lib/api/index';
import type { PlaylistPageVideo, Video, VideoBase } from '#lib/api/model';
import { onSubscriptionFeedUpdated } from '#lib/api/youtubejs/subscriptions';
import { getSubscriptionProvider } from '#lib/backend';
import type { InfiniteEvent } from '#lib/components/InfiniteLoading.svelte';
import { localDb } from '#lib/dexie';
import { feedCacheStore, subscriptionFeedPagesStore } from '#lib/store';

export type SubscriptionVideo = VideoBase | Video | PlaylistPageVideo;

const PAGE_SIZE = 100;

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

async function fetchVideos(maxResults: number, fetchOptions?: RequestInit) {
	const feed = await getFeed(maxResults, 1, fetchOptions);
	return sortVideosByFavourites([...feed.notifications, ...feed.videos]);
}

/** Replaces the cached feed with its first page. */
export async function loadSubscriptionFeed() {
	const videos = await fetchVideos(PAGE_SIZE);
	subscriptionFeedPagesStore.set(1);
	feedCacheStore.update((cache) => ({ ...cache, subscription: videos }));
}

/** Keeps the cached feed current while a page shows it, and loads its next pages. */
export function createSubscriptionFeed() {
	let controller = new AbortController();
	let cachedFeedRefresh: Promise<void> | undefined;
	let refreshVersion = 0;

	async function refresh() {
		const pageCount = get(subscriptionFeedPagesStore);
		const previousFeed = get(feedCacheStore).subscription;
		const version = ++refreshVersion;
		const { signal } = controller;
		try {
			const refreshedVideos = await fetchVideos(PAGE_SIZE * pageCount, { signal });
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

	return {
		/** Returns the function that stops it. */
		start(refreshCachedFeed: boolean): () => void {
			controller = new AbortController();
			const { signal } = controller;
			cachedFeedRefresh = refreshCachedFeed ? refresh() : undefined;
			const unsubscribe = onSubscriptionFeedUpdated(() => {
				if (!signal.aborted && getSubscriptionProvider() !== 'invidious') void refresh();
			});
			const started = controller;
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
				const nextPage = get(subscriptionFeedPagesStore) + 1;
				const feed = await getFeed(PAGE_SIZE, nextPage, { signal });
				if (signal.aborted) return;
				// Invidious puts unread videos in `notifications`, so a full page can have no `videos`.
				const newVideos = [...feed.notifications, ...feed.videos];
				if (newVideos.length === 0) {
					event.detail.complete();
					return;
				}

				const cachedVideos = get(feedCacheStore).subscription;
				// Cleared by an account change: a later page on its own must not become the cached feed.
				if (!cachedVideos) {
					event.detail.complete();
					return;
				}

				subscriptionFeedPagesStore.set(nextPage);
				feedCacheStore.update((cache) => ({
					...cache,
					subscription: [...cachedVideos, ...newVideos]
				}));
				event.detail.loaded();
			} catch (error) {
				if (signal.aborted) return;
				console.error('Failed to load the next subscription page', error);
				event.detail.error();
			}
		}
	};
}

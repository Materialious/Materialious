import { getFeed } from '#lib/api/index';
import type { PlaylistPageVideo, Video, VideoBase } from '#lib/api/model';
import { localDb } from '#lib/dexie';
import { feedCacheStore, feedLoadingStore, subscriptionFeedPagesStore } from '#lib/store';
import { feedPageSize, restartSubscriptionFeed } from '#lib/subscriptionFeed';
import { isAndroidTv } from '#lib/utils';
import { error } from '@sveltejs/kit';
import { get } from 'svelte/store';

type supportedVideos = (VideoBase | Video | PlaylistPageVideo)[];

export async function _sortVideosByFavourites(videos: supportedVideos): Promise<supportedVideos> {
	if (!window.indexedDB) return videos;

	const favouritedChannels = (await localDb.favouriteChannels.toArray()).map(
		(channel) => channel.channelId
	);

	if (favouritedChannels.length === 0) {
		return videos;
	}

	const regularVideos: supportedVideos = [];
	const favouriteVideos: supportedVideos = [];

	videos.forEach((video) => {
		if (favouritedChannels.includes(video.authorId)) {
			video.promotedBy = 'favourited';
			favouriteVideos.push(video);
		} else {
			regularVideos.push(video);
		}
	});

	return [...favouriteVideos, ...regularVideos];
}

export async function _fetchSubscriptionVideos(maxResults: number, fetchOptions?: RequestInit) {
	const feed = await getFeed(maxResults, 1, fetchOptions);
	return _sortVideosByFavourites([...feed.notifications, ...feed.videos]);
}

export async function load() {
	if (isAndroidTv() && get(feedCacheStore).subscription !== undefined) {
		return { refreshCachedFeed: true };
	}

	restartSubscriptionFeed();
	feedLoadingStore.set(true);

	try {
		const videos = await _fetchSubscriptionVideos(feedPageSize);
		subscriptionFeedPagesStore.set(1);
		feedCacheStore.update((cache) => ({ ...cache, subscription: videos }));
	} catch (e) {
		error(500, e instanceof Error ? e.message : String(e));
	} finally {
		feedLoadingStore.set(false);
	}

	return { refreshCachedFeed: false };
}

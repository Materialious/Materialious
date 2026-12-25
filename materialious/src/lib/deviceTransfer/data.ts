import { localDb, requestPersistentStorage } from '#lib/dexie';
import { watchHistoryEnabledStore } from '#lib/store';
import { get } from 'svelte/store';
import {
	mergeCategories,
	mergeFavourites,
	mergeHistory,
	mergePlaylists,
	mergeSubscriptions
} from './merge';
import type { TransferData } from './payload';

const tables = [
	localDb.watchHistory,
	localDb.channelSubscriptions,
	localDb.favouriteChannels,
	localDb.playlists,
	localDb.categories
];

/** Stored history can hold nulls or missing fields from older versions. */
function cleanHistory(history: TransferData['history']): TransferData['history'] {
	return history.map((video) => ({
		author: video.author ?? '',
		authorId: video.authorId || undefined,
		watched: new Date(video.watched),
		lengthSeconds: Math.max(0, Number(video.lengthSeconds) || 0),
		progress: Math.max(0, Number(video.progress) || 0),
		id: video.id || video.videoId,
		title: video.title ?? '',
		thumbnail: absoluteImage(video.thumbnail),
		videoId: video.videoId,
		type: 'historyVideo'
	}));
}

function absoluteImage(url: string | undefined): string {
	return url && /^(https?:)?\/\//i.test(url) ? url : '';
}

function cleanPlaylists(playlists: TransferData['playlists']): TransferData['playlists'] {
	return playlists.map((playlist) => ({
		...playlist,
		videos: playlist.videos.map((video) => ({
			...video,
			authorId: video.authorId ?? '',
			thumbnail: absoluteImage(video.thumbnail),
			lengthSeconds: Math.max(0, Number(video.lengthSeconds) || 0),
			viewCount: Math.max(0, Number(video.viewCount) || 0)
		}))
	}));
}

export async function readTransferData(): Promise<TransferData> {
	return localDb.transaction('r', tables, async () => ({
		history: get(watchHistoryEnabledStore)
			? cleanHistory(await localDb.watchHistory.toArray())
			: [],
		subscriptions: (await localDb.channelSubscriptions.toArray()).map(
			({ channelId, channelName }) => ({ channelId, channelName })
		),
		favourites: await localDb.favouriteChannels.toArray(),
		playlists: cleanPlaylists(await localDb.playlists.toArray()),
		categories: await localDb.categories.toArray()
	}));
}

/** Merge another device's data into this one, all or nothing. */
export async function applyTransferData(remote: TransferData, includeHistory: boolean) {
	requestPersistentStorage();
	await localDb.transaction('rw', tables, async () => {
		if (includeHistory) {
			const history = mergeHistory(await localDb.watchHistory.toArray(), remote.history);
			await localDb.watchHistory.clear();
			await localDb.watchHistory.bulkPut(history);
		}

		const subscriptions = await localDb.channelSubscriptions.toArray();
		const subscribed = new Set(subscriptions.map((channel) => channel.channelId));
		await localDb.channelSubscriptions.bulkPut(
			mergeSubscriptions(subscriptions, remote.subscriptions)
				.filter((channel) => !subscribed.has(channel.channelId))
				.map((channel) => ({ ...channel, lastRSSFetch: new Date(0) }))
		);
		await localDb.favouriteChannels.bulkPut(
			mergeFavourites(await localDb.favouriteChannels.toArray(), remote.favourites)
		);
		await localDb.playlists.bulkPut(
			mergePlaylists(await localDb.playlists.toArray(), remote.playlists)
		);

		const categories = mergeCategories(await localDb.categories.toArray(), remote.categories);
		await localDb.categories.clear();
		await localDb.categories.bulkPut(categories);
	});
}

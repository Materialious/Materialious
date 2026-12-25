import { isSameCategoryName } from '../categories.ts';
import type { TransferData } from './payload';

type History = TransferData['history'];
type Subscriptions = TransferData['subscriptions'];
type Favourites = TransferData['favourites'];
type Playlists = TransferData['playlists'];
type Playlist = Playlists[number];
type Categories = TransferData['categories'];
type Category = Categories[number];

export const historyLimit = 1000;

function mergeBy<T>(
	local: T[],
	remote: T[],
	key: (item: T) => string,
	combine: (local: T, remote: T) => T
): T[] {
	const merged = new Map(local.map((item) => [key(item), item]));
	for (const item of remote) {
		const existing = merged.get(key(item));
		merged.set(key(item), existing ? combine(existing, item) : item);
	}
	return [...merged.values()];
}

/** The most recent watch wins; the further progress settles a tie the same way on both devices. */
export function mergeHistory(local: History, remote: History): History {
	const merged = mergeBy(
		local,
		remote,
		(video) => video.videoId,
		(a, b) => {
			const difference = b.watched.getTime() - a.watched.getTime() || b.progress - a.progress;
			return difference > 0 ? b : a;
		}
	);
	merged.sort((a, b) => b.watched.getTime() - a.watched.getTime());
	return merged.slice(0, historyLimit);
}

export function mergeSubscriptions(local: Subscriptions, remote: Subscriptions): Subscriptions {
	return mergeBy(
		local,
		remote,
		(channel) => channel.channelId,
		(existing) => existing
	);
}

export function mergeFavourites(local: Favourites, remote: Favourites): Favourites {
	return mergeBy(
		local,
		remote,
		(channel) => channel.channelId,
		(a, b) => (b.created < a.created ? b : a)
	);
}

function isNewer<T extends { updated: Date }>(a: T, b: T): boolean {
	const difference = a.updated.getTime() - b.updated.getTime();
	// Any fixed rule settles a tie, as long as both devices reach the same answer.
	return difference === 0 ? JSON.stringify(a) > JSON.stringify(b) : difference > 0;
}

function mergePlaylist(a: Playlist, b: Playlist): Playlist {
	const [newer, older] = isNewer(a, b) ? [a, b] : [b, a];
	const present = new Set(newer.videos.map((video) => video.id));
	return {
		...newer,
		created: a.created < b.created ? a.created : b.created,
		videos: [...newer.videos, ...older.videos.filter((video) => !present.has(video.id))]
	};
}

export function mergePlaylists(local: Playlists, remote: Playlists): Playlists {
	return mergeBy(local, remote, (playlist) => playlist.playlistId, mergePlaylist);
}

function combineCategories(kept: Category, other: Category): Category {
	return {
		...kept,
		channelIds: [...new Set([...kept.channelIds, ...other.channelIds])],
		created: kept.created < other.created ? kept.created : other.created,
		updated: kept.updated > other.updated ? kept.updated : other.updated
	};
}

/** The newer name wins and channels are combined. Categories sharing a name become one. */
export function mergeCategories(local: Categories, remote: Categories): Categories {
	const merged = mergeBy(
		local,
		remote,
		(category) => category.id,
		(a, b) => (isNewer(a, b) ? combineCategories(a, b) : combineCategories(b, a))
	);
	// Sorted so both devices keep the same one.
	merged.sort((a, b) => a.created.getTime() - b.created.getTime() || (a.id < b.id ? -1 : 1));

	const unique: Categories = [];
	for (const category of merged) {
		const index = unique.findIndex((other) => isSameCategoryName(other.name, category.name));
		if (index === -1) unique.push(category);
		else unique[index] = combineCategories(unique[index], category);
	}
	return unique;
}

import type { TransferData } from './payload';

type History = TransferData['history'];
type Subscriptions = TransferData['subscriptions'];
type Favourites = TransferData['favourites'];
type Playlists = TransferData['playlists'];
type Playlist = Playlists[number];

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

function isNewer(a: Playlist, b: Playlist): boolean {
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

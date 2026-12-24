import type { Table } from 'dexie';
import Dexie from 'dexie';
import type { Video, VideoWatchHistory } from './api/model';

export interface FavouriteChannels {
	channelId: string;
	created: Date;
}

export interface ChannelSubscriptions {
	channelId: string;
	channelName: string;
	lastRSSFetch: Date;
}

/**
 * When a channel's videos were last fetched. Kept apart from subscriptions because channels
 * from a Materialious account are fetched on this device without being local subscriptions.
 */
export interface ChannelFetchState {
	channelId: string;
	lastFetch: Date;
	nextFetch?: Date;
	failureCount?: number;
}

export interface LocalPlaylistVideo {
	/** Identifies this entry, as a playlist can hold the same video more than once. */
	id: string;
	videoId: string;
	title: string;
	author: string;
	authorId: string;
	thumbnail: string;
	lengthSeconds: number;
	viewCount: number;
}

export interface LocalPlaylist {
	playlistId: string;
	title: string;
	created: Date;
	updated: Date;
	videos: LocalPlaylistVideo[];
}

export interface ChannelAvatars {
	channelId: string;
	avatarUrl: string;
	updated: Date;
}

export class MaterialiousDb extends Dexie {
	favouriteChannels!: Table<FavouriteChannels>;
	channelSubscriptions!: Table<ChannelSubscriptions>;
	subscriptionFeed!: Table<Video>;
	watchHistory!: Table<VideoWatchHistory>;
	channelAvatars!: Table<ChannelAvatars>;
	channelFetchState!: Table<ChannelFetchState>;
	playlists!: Table<LocalPlaylist>;

	constructor() {
		super('materialious');
		this.version(5).stores({
			favouriteChannels: 'channelId',
			channelSubscriptions: 'channelId',
			subscriptionFeed: 'videoId, authorId, published',
			watchHistory: 'videoId, authorId',
			channelAvatars: 'channelId'
		});
		this.version(6)
			.stores({
				channelFetchState: 'channelId',
				playlists: 'playlistId'
			})
			.upgrade(async (transaction) => {
				const subscriptions = await transaction.table('channelSubscriptions').toArray();
				await transaction.table('channelFetchState').bulkPut(
					subscriptions.map((subscription) => ({
						channelId: subscription.channelId,
						lastFetch: subscription.lastRSSFetch,
						nextFetch: subscription.nextRSSFetch,
						failureCount: subscription.rssFailureCount
					}))
				);
			});
	}
}

export const localDb = new MaterialiousDb();

/** Ask the browser not to evict local data under storage pressure. Safe to ignore if refused. */
export function requestPersistentStorage() {
	void navigator.storage?.persist?.().catch(() => {});
}

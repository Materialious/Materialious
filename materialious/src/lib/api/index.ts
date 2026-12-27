import {
	addPlaylistVideoBackend,
	deletePersonalPlaylistBackend,
	getPersonalPlaylistsBackend,
	getPlaylistBackend,
	isMaterialiousPlaylist,
	postPersonalPlaylistBackend,
	renamePersonalPlaylistBackend,
	removePlaylistVideoBackend
} from './backend/playlist';
import { getVideoYTjs, getVideoPageYTjs, continueVideoPlayerYTjs } from '#lib/api/youtubejs/video';
import { get } from 'svelte/store';
import {
	invidiousAuthStore,
	invidiousHistoryEnabledStore,
	personalPlaylistsCacheStore,
	playlistCacheStore,
	playerYouTubeEmbedFallback,
	playerYouTubeJsAlways,
	watchHistoryEnabledStore
} from '../store';
import type {
	ChannelPage,
	Comments,
	Feed,
	PlaylistPage,
	PlaylistPageVideo,
	ResolvedUrl,
	SearchSuggestion,
	Subscription,
	Video,
	VideoPlay,
	SearchOptions,
	SearchResults,
	CommentsOptions,
	ChannelOptions,
	ChannelContent,
	VideoWatchHistory
} from './model';
import { commentsSetDefaults, searchSetDefaults, useEngineFallback } from './misc';
import { getSearchYTjs } from './youtubejs/search';
import {
	getSubscriptionAccounts,
	getSubscriptionProvider,
	isInvidiousAccountActive,
	isMaterialiousAccountActive,
	isUnrestrictedPlatform,
	isYTBackend
} from '#lib/backend';
import type { SubscriptionProvider } from '#lib/accountProviders';
import { getSearchSuggestionsYTjs } from './youtubejs/searchSuggestions';
import { getResolveUrlYTjs } from './youtubejs/misc';
import { getCommentsYTjs } from './youtubejs/comments';
import { getChannelContentYTjs, getChannelYTjs } from './youtubejs/channel';
import {
	amSubscribedYTjs,
	deleteUnsubscribeYTjs,
	fetchSubscribedChannel,
	getFeedYTjs,
	getSubscriptionsYTjs,
	postSubscribeYTjs,
	removeChannelFromFeed
} from './youtubejs/subscriptions';
import { getPlaylistYTjs } from './youtubejs/playlist';
import {
	buildDownloadURL,
	getDownloadFormatsElectron,
	isElectron,
	startElectronDownload,
	startWebDownload
} from './youtubejs/download';
import type { AvailableFormats, DownloadResult, DownloadSelection } from './youtubejs/download';
import { getDownloadFormatsAndroid, startAndroidDownload } from '#lib/android/download';
import { Capacitor } from '@capacitor/core';
import {
	getCompanionFormats,
	isCompanionAvailable,
	startCompanionDownload
} from './invidious/download';
import { isOwnBackend } from '#lib/shared/index';
import {
	amSubscribedBackend,
	deleteUnsubscribeBackend,
	getSubscriptionsBackend,
	postSubscribeBackend
} from './backend/subscriptions';
import { getFeedInvidious, getPopularInvidious, getSubscriptionsInvidious } from './invidious/feed';
import { getResolveUrlInvidious } from './invidious/misc';
import { getVideoInvidious } from './invidious/video';
import { getCommentsInvidious } from './invidious/comments';
import {
	getChannelContentInvidious,
	getChannelInvidious,
	searchChannelContentInvidious
} from './invidious/channel';
import { getSearchSuggestionsInvidious } from './invidious/searchSuggestions';
import { getHashtagInvidious } from './invidious/hashtag';
import { getSearchInvidious } from './invidious/search';
import { notificationsMarkAsReadInvidious } from './invidious/notifcations';
import {
	amSubscribedInvidious,
	deleteUnsubscribeInvidious,
	postSubscribeInvidious
} from './invidious/subscribe';
import { postHistoryInvidious } from './invidious/history';
import {
	addPlaylistVideoInvidious,
	deletePersonalPlaylistInvidious,
	findPlaylistVideoEntriesInvidious,
	getPersonalPlaylistsInvidious,
	getPlaylistInvidious,
	postPersonalPlaylistInvidious,
	renamePersonalPlaylistInvidious,
	removePlaylistVideoInvidious
} from './invidious/playlist';
import {
	deleteWatchHistoryBackend,
	deleteWatchHistoryItemBackend,
	getVideoWatchHistoryBackend,
	getWatchHistoryBackend,
	saveWatchHistoryBackend,
	updateWatchHistoryBackend
} from './backend/history';
import {
	addPlaylistVideoLocal,
	deletePersonalPlaylistLocal,
	getPersonalPlaylistsLocal,
	getPlaylistLocal,
	isLocalPlaylist,
	postPersonalPlaylistLocal,
	renamePersonalPlaylistLocal,
	removePlaylistVideoLocal
} from './local/playlist';
import { localDb } from '#lib/dexie';
import { getBestThumbnail } from '#lib/images';
import type { ThumbnailVideo } from '#lib/thumbnail';
import { backendFetch } from './backend/request';
import { historyOffset, isUnfinished } from '../watchProgress';

export async function getPopular(fetchOptions?: RequestInit): Promise<Video[]> {
	// Doesn't exist in YTjs.
	if (isYTBackend()) {
		return [];
	}

	return getPopularInvidious(fetchOptions);
}

export async function getResolveUrl(url: string): Promise<ResolvedUrl> {
	if (isYTBackend() || useEngineFallback('ResolveUrl')) {
		return getResolveUrlYTjs(url);
	}

	return getResolveUrlInvidious(url);
}

export async function getVideo(
	videoId: string,
	local: boolean = false,
	fetchOptions?: RequestInit,
	tryLocalPlayback = false
): Promise<VideoPlay> {
	if (
		(get(playerYouTubeJsAlways) && isUnrestrictedPlatform()) ||
		isYTBackend() ||
		useEngineFallback('Video')
	) {
		return getVideoYTjs(videoId);
	}

	return getVideoInvidious(videoId, local, fetchOptions, tryLocalPlayback);
}

export async function getVideoPage(
	videoId: string,
	local: boolean = false,
	fetchOptions?: RequestInit
): Promise<VideoPlay> {
	if (
		(get(playerYouTubeJsAlways) && isUnrestrictedPlatform()) ||
		isYTBackend() ||
		useEngineFallback('Video')
	) {
		return getVideoPageYTjs(videoId);
	}

	return getVideoInvidious(videoId, local, fetchOptions, get(playerYouTubeEmbedFallback));
}

export async function continueVideoPlayer(videoId: string) {
	if (
		(get(playerYouTubeJsAlways) && isUnrestrictedPlatform()) ||
		isYTBackend() ||
		useEngineFallback('Video')
	) {
		return continueVideoPlayerYTjs(videoId);
	}

	return null;
}

export async function getComments(
	videoId: string,
	options: CommentsOptions,
	fetchOptions?: RequestInit
): Promise<Comments> {
	commentsSetDefaults(options);

	if (isYTBackend() || useEngineFallback('Comments')) {
		return getCommentsYTjs(videoId, options);
	}

	return getCommentsInvidious(videoId, options, fetchOptions);
}

export async function getChannel(
	channelId: string,
	fetchOptions?: RequestInit
): Promise<ChannelPage> {
	if (isYTBackend() || useEngineFallback('Channel')) {
		return getChannelYTjs(channelId);
	}

	return getChannelInvidious(channelId, fetchOptions);
}

export async function getChannelContent(
	channelId: string,
	options: ChannelOptions,
	fetchOptions?: RequestInit
): Promise<ChannelContent> {
	if (typeof options.type === 'undefined') options.type = 'videos';

	if (isYTBackend() || useEngineFallback('ChannelContent')) {
		return getChannelContentYTjs(channelId, options);
	}

	return getChannelContentInvidious(channelId, options, fetchOptions);
}

export async function searchChannelContent(
	channelId: string,
	search: string,
	fetchOptions?: RequestInit
): Promise<Video[]> {
	// Not Implemented in YTjs
	if (isYTBackend()) {
		return [];
	}

	return searchChannelContentInvidious(channelId, search, fetchOptions);
}

export async function getSearchSuggestions(
	search: string,
	fetchOptions?: RequestInit
): Promise<SearchSuggestion> {
	if (isYTBackend() || useEngineFallback('SearchSuggestions')) {
		return getSearchSuggestionsYTjs(search);
	}

	return getSearchSuggestionsInvidious(search, fetchOptions);
}

export async function getHashtag(tag: string, page: number = 0): Promise<{ results: Video[] }> {
	// TODO: Implement in YTjs
	if (isYTBackend()) return { results: [] };

	return getHashtagInvidious(tag, page);
}

export async function getSearch(
	search: string,
	options: SearchOptions,
	fetchOptions?: RequestInit
): Promise<SearchResults> {
	searchSetDefaults(options);

	if (isYTBackend() || useEngineFallback('Search')) {
		return getSearchYTjs(search, options);
	}

	return getSearchInvidious(search, options, fetchOptions);
}

export async function getFeed(
	maxResults: number,
	page: number,
	fetchOptions: RequestInit = {}
): Promise<Feed> {
	if (getSubscriptionProvider() !== 'invidious') {
		return getFeedYTjs(maxResults, page);
	}

	return getFeedInvidious(maxResults, page, fetchOptions);
}

export async function notificationsMarkAsRead(fetchOptions: RequestInit = {}) {
	// Not support functionality of YTjs
	if (isYTBackend()) return;

	return notificationsMarkAsReadInvidious(fetchOptions);
}

export async function getSubscriptions(fetchOptions: RequestInit = {}): Promise<Subscription[]> {
	return getSubscriptionsFrom(getSubscriptionProvider(), fetchOptions);
}

export async function getSubscriptionsFrom(
	provider: SubscriptionProvider,
	fetchOptions: RequestInit = {}
): Promise<Subscription[]> {
	switch (provider) {
		case 'invidious':
			return getSubscriptionsInvidious(fetchOptions);
		case 'materialious':
			return (await getSubscriptionsBackend()).map((sub) => {
				return {
					author: sub.channelName,
					authorId: sub.channelId
				};
			});
		case 'local':
			return getSubscriptionsYTjs();
	}
}

export async function amSubscribed(
	authorId: string,
	fetchOptions: RequestInit = {}
): Promise<boolean> {
	switch (getSubscriptionProvider()) {
		case 'invidious':
			return amSubscribedInvidious(authorId, fetchOptions);
		case 'materialious':
			return amSubscribedBackend(authorId);
		case 'local':
			return amSubscribedYTjs(authorId);
	}
}

export async function subscribeOn(
	provider: SubscriptionProvider,
	authorId: string,
	authorName: string | undefined = undefined,
	fetchOptions: RequestInit = {}
): Promise<void> {
	if (provider === 'invidious') return postSubscribeInvidious(authorId, fetchOptions);

	const name = authorName || (await getChannel(authorId, fetchOptions)).author;
	if (provider === 'materialious') return postSubscribeBackend(authorId, name);
	return postSubscribeYTjs(authorId, name);
}

/** Runs on every mirror and returns the ones that failed. */
async function updateMirrors(
	mirrors: SubscriptionProvider[],
	update: (provider: SubscriptionProvider) => Promise<void>
): Promise<SubscriptionProvider[]> {
	const results = await Promise.allSettled(mirrors.map(update));
	return mirrors.filter((provider, index) => {
		const result = results[index];
		if (result.status === 'fulfilled') return false;
		console.error(`Failed to update subscriptions on ${provider}`, result.reason);
		return true;
	});
}

/** Throws if the main account fails. Returns any other accounts that couldn't be updated. */
export async function postSubscribe(
	authorId: string,
	authorName: string | undefined = undefined,
	fetchOptions: RequestInit = {}
): Promise<SubscriptionProvider[]> {
	const { main, mirrors } = getSubscriptionAccounts();
	await subscribeOn(main, authorId, authorName, fetchOptions);
	if (main === 'materialious') fetchSubscribedChannel(authorId);

	return updateMirrors(mirrors, (provider) =>
		subscribeOn(provider, authorId, authorName, fetchOptions)
	);
}

/** Throws if the main account fails. Returns any other accounts that couldn't be updated. */
export async function deleteUnsubscribe(
	authorId: string,
	fetchOptions: RequestInit = {}
): Promise<SubscriptionProvider[]> {
	const unsubscribeFrom = async (provider: SubscriptionProvider): Promise<void> => {
		if (provider === 'invidious') return deleteUnsubscribeInvidious(authorId, fetchOptions);
		if (provider === 'materialious') return deleteUnsubscribeBackend(authorId);
		return deleteUnsubscribeYTjs(authorId);
	};

	const { main, mirrors } = getSubscriptionAccounts();
	await unsubscribeFrom(main);
	if (main === 'materialious') await removeChannelFromFeed(authorId);

	return updateMirrors(mirrors, unsubscribeFrom);
}

export async function getWatchHistory(
	options: {
		page?: number;
		videoIds?: string[];
		unfinished?: boolean;
		fetchOptions?: RequestInit;
	} = {
		page: undefined,
		videoIds: undefined,
		fetchOptions: undefined
	}
): Promise<VideoWatchHistory[]> {
	if (!get(watchHistoryEnabledStore)) return [];

	if (isMaterialiousAccountActive()) {
		return getWatchHistoryBackend(options);
	}

	let watchHistory = await localDb.watchHistory.toArray();
	watchHistory.sort((a, b) => b.watched.getTime() - a.watched.getTime());

	if (options.videoIds) {
		watchHistory = watchHistory.filter((item) => options.videoIds?.includes(item.videoId));
	}

	const cullAfter = 1000;
	if (watchHistory.length > cullAfter) {
		const videosToDelete = watchHistory.slice(cullAfter);
		const videoIdsToDelete = videosToDelete.map((video) => video.videoId);
		await localDb.watchHistory.where('videoId').anyOf(videoIdsToDelete).delete();

		// Don't display culled videos.
		watchHistory = watchHistory.slice(0, cullAfter);
	}

	if (options.unfinished) watchHistory = watchHistory.filter(isUnfinished);

	const maxResults = 100;

	const start = historyOffset(options.page, maxResults);
	const end = start + maxResults;

	watchHistory = watchHistory.slice(start, end);

	return watchHistory;
}

export async function getVideoWatchHistory(
	videoId: string
): Promise<VideoWatchHistory | undefined> {
	if (!get(watchHistoryEnabledStore)) return;

	if (isMaterialiousAccountActive()) {
		return getVideoWatchHistoryBackend(videoId);
	}

	return await localDb.watchHistory.get(videoId);
}

export async function deleteWatchHistory() {
	if (isMaterialiousAccountActive()) {
		return deleteWatchHistoryBackend();
	}

	await localDb.watchHistory.clear();
}

export async function deleteWatchHistoryItem(videoId: string) {
	if (isMaterialiousAccountActive()) {
		return deleteWatchHistoryItemBackend(videoId);
	}

	await localDb.watchHistory.delete(videoId);
}

export async function updateWatchHistory(
	videoId: string,
	progress: number,
	fetchOptions: RequestInit = {}
) {
	if (!get(watchHistoryEnabledStore)) return;

	if (get(invidiousHistoryEnabledStore) && isInvidiousAccountActive()) {
		// Progress is saved repeatedly, and the main copy is kept below.
		postHistoryInvidious(videoId, fetchOptions).catch(() => {});
	}

	if (isMaterialiousAccountActive()) {
		return updateWatchHistoryBackend(videoId, progress);
	}

	await localDb.watchHistory.update(videoId, { progress, watched: new Date() });
}

export async function saveWatchHistory(video: ThumbnailVideo, progress: number = 0) {
	if (!get(watchHistoryEnabledStore)) return;

	if (isMaterialiousAccountActive()) {
		return saveWatchHistoryBackend(video, progress);
	}

	if (await localDb.watchHistory.get(video.videoId)) return;

	await localDb.watchHistory.add({
		author: video.author,
		authorId: video.authorId,
		watched: new Date(),
		lengthSeconds: video.lengthSeconds,
		progress,
		id: video.videoId,
		title: video.title,
		thumbnail:
			'videoThumbnails' in video ? getBestThumbnail(video.videoThumbnails) : video.thumbnail,
		videoId: video.videoId,
		type: 'historyVideo'
	});
}

export async function getPlaylist(
	playlistId: string,
	page: number = 1,
	fetchOptions: RequestInit = {}
): Promise<PlaylistPage> {
	if (isMaterialiousPlaylist(playlistId)) return getPlaylistBackend(playlistId, page, fetchOptions);
	if (isLocalPlaylist(playlistId)) return getPlaylistLocal(playlistId, page);
	if (isYTBackend() || useEngineFallback('Playlist')) {
		return await getPlaylistYTjs(playlistId);
	}

	return getPlaylistInvidious(playlistId, page, fetchOptions);
}

let personalPlaylistVersion = 0;

export function invalidatePersonalPlaylists() {
	personalPlaylistVersion++;
	personalPlaylistsCacheStore.set(null);
	playlistCacheStore.set({});
}

export async function ensurePersonalPlaylists(): Promise<void> {
	if (get(personalPlaylistsCacheStore)) return;
	try {
		await getPersonalPlaylists({ priority: 'low' });
	} catch {
		// Leave the cache empty so a later interaction can retry.
	}
}

export async function getPersonalPlaylists(
	fetchOptions: RequestInit = {}
): Promise<PlaylistPage[]> {
	const cached = get(personalPlaylistsCacheStore);
	if (cached) return cached;

	const version = personalPlaylistVersion;
	const requests: Promise<PlaylistPage[]>[] = [];
	requests.push(
		isMaterialiousAccountActive()
			? getPersonalPlaylistsBackend(fetchOptions)
			: getPersonalPlaylistsLocal()
	);
	if (get(invidiousAuthStore) && !isYTBackend()) {
		requests.push(getPersonalPlaylistsInvidious(fetchOptions));
	}
	const results = await Promise.allSettled(requests);
	if (version !== personalPlaylistVersion) throw new Error('Playlist account changed');
	const successful = results.filter((result) => result.status === 'fulfilled');
	if (requests.length && !successful.length) {
		const failure = results.find((result) => result.status === 'rejected');
		throw failure?.reason;
	}
	const playlists = successful.flatMap((result) => result.value);
	personalPlaylistsCacheStore.set(playlists);
	return playlists;
}

export async function deletePersonalPlaylist(playlistId: string) {
	if (isMaterialiousPlaylist(playlistId)) await deletePersonalPlaylistBackend(playlistId);
	else if (isLocalPlaylist(playlistId)) await deletePersonalPlaylistLocal(playlistId);
	else await deletePersonalPlaylistInvidious(playlistId);
	invalidatePersonalPlaylists();
}

export async function renamePersonalPlaylist(playlistId: string, title: string) {
	if (isMaterialiousPlaylist(playlistId)) await renamePersonalPlaylistBackend(playlistId, title);
	else if (isLocalPlaylist(playlistId)) await renamePersonalPlaylistLocal(playlistId, title);
	else await renamePersonalPlaylistInvidious(playlistId, title);
	invalidatePersonalPlaylists();
}

export type PlaylistProvider = 'invidious' | 'materialious' | 'local';

export async function postPersonalPlaylist(
	title: string,
	privacy: 'public' | 'private' | 'unlisted',
	fetchOptions: RequestInit = {},
	provider: PlaylistProvider = 'invidious'
) {
	let playlistId: string;
	if (provider === 'materialious') {
		if (privacy !== 'private') throw new Error('Materialious playlists are private');
		playlistId = await postPersonalPlaylistBackend(title, fetchOptions);
	} else if (provider === 'local') {
		playlistId = await postPersonalPlaylistLocal(title);
	} else playlistId = await postPersonalPlaylistInvidious(title, privacy, fetchOptions);
	invalidatePersonalPlaylists();
	return playlistId;
}

export async function addPlaylistVideo(
	playlistId: string,
	videoId: string,
	fetchOptions: RequestInit = {}
) {
	const local = isLocalPlaylist(playlistId);
	if (local || isMaterialiousPlaylist(playlistId)) {
		const video = await getVideo(videoId, false, fetchOptions);
		const entry = {
			type: 'video' as const,
			videoId,
			title: video.title,
			author: video.author,
			authorId: video.authorId,
			lengthSeconds: video.lengthSeconds,
			videoThumbnails: video.videoThumbnails,
			viewCount: video.viewCount
		};
		if (local) await addPlaylistVideoLocal(playlistId, entry);
		else await addPlaylistVideoBackend(playlistId, entry, fetchOptions);
	} else await addPlaylistVideoInvidious(playlistId, videoId, fetchOptions);
	invalidatePersonalPlaylists();
}

// Personal playlists from Invidious only embed their first 100 videos, so a
// video further in is looked up directly before deciding add vs remove.
export async function findPersonalPlaylistVideoEntries(
	playlist: PlaylistPage,
	videoId: string,
	fetchOptions: RequestInit = {}
): Promise<PlaylistPageVideo[]> {
	const entries = playlist.videos.filter((video) => video.videoId === videoId);
	if (
		entries.length > 0 ||
		isMaterialiousPlaylist(playlist.playlistId) ||
		isLocalPlaylist(playlist.playlistId) ||
		playlist.videoCount <= playlist.videos.length
	)
		return entries;
	return findPlaylistVideoEntriesInvidious(playlist.playlistId, videoId, fetchOptions);
}

export async function removePlaylistVideo(
	playlistId: string,
	indexId: string,
	fetchOptions: RequestInit = {}
) {
	if (isMaterialiousPlaylist(playlistId))
		await removePlaylistVideoBackend(playlistId, indexId, fetchOptions);
	else if (isLocalPlaylist(playlistId)) await removePlaylistVideoLocal(playlistId, indexId);
	else await removePlaylistVideoInvidious(playlistId, indexId, fetchOptions);
	invalidatePersonalPlaylists();
}

function isAndroid(): boolean {
	return Capacitor.getPlatform() === 'android';
}

export async function getDownloadFormats(video: VideoPlay): Promise<AvailableFormats> {
	if (isAndroid()) {
		return await getDownloadFormatsAndroid(video.videoId);
	}

	if (isElectron()) {
		return await getDownloadFormatsElectron(video.videoId);
	}

	if (isOwnBackend()) {
		const resp = await backendFetch('/api/download/formats', {
			method: 'POST',
			body: JSON.stringify({ videoId: video.videoId }),
			credentials: 'same-origin'
		});

		if (!resp.ok) {
			throw new Error('Failed to fetch download formats');
		}

		return await resp.json();
	}

	if (isCompanionAvailable()) {
		return getCompanionFormats(video);
	}

	throw new Error('Downloads are not supported in this environment');
}

export function isDownloadSupported(): boolean {
	return (
		isAndroid() ||
		isElectron() ||
		(isOwnBackend() !== null && !isYTBackend()) ||
		isCompanionAvailable()
	);
}

export async function startDownload(
	video: VideoPlay,
	selection: DownloadSelection,
	onProgress?: (progress: number) => void
): Promise<DownloadResult> {
	if (isAndroid()) {
		return await startAndroidDownload(video.videoId, selection, onProgress);
	}

	if (isElectron()) {
		return await startElectronDownload(video.videoId, selection, onProgress);
	}

	if (isOwnBackend()) {
		return await startWebDownload(video.videoId, selection, onProgress);
	}

	if (isCompanionAvailable()) {
		return startCompanionDownload(video, selection);
	}

	throw new Error('Downloads are not supported in this environment');
}

export { buildDownloadURL };
export type { AvailableFormats, DownloadResult, DownloadSelection } from './youtubejs/download';

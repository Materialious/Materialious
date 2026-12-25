import { localDb, requestPersistentStorage, type ChannelSubscriptions } from '#lib/dexie';
import { cleanNumber } from '#lib/numbers';
import { relativeTimestamp } from '#lib/time';
import { get } from 'svelte/store';
import type { Feed, Subscription, Thumbnail, Video } from '../model';
import {
	engineCooldownYTStore,
	engineCullYTStore,
	engineMaxConcurrentChannelsStore,
	invidiousInstanceStore
} from '#lib/store';
import { getFeedSource, getSubscriptionProvider, isYTBackend } from '#lib/backend';
import { getSubscriptionsBackend } from '../backend/subscriptions';
import { getChannelContentInvidious } from '../invidious/channel';
import { HTTPError } from '../invidious/request';

const REQUEST_SPACING_MS = 1000;
const MAX_CONCURRENT_REQUESTS = 4;
const REQUEST_TIMEOUT_MS = 15000;
const GLOBAL_RETRY_KEY = 'materialiousRSSRetryAt';
const FEED_OWNER_KEY = 'materialiousFeedOwner';

type QueuedRequest = { channelId: string; resolve: (success: boolean) => void };

let refreshPromise: Promise<void> | null = null;
// Raised to discard fetches for a previous account or source.
let feedGeneration = 0;
let activeRequests = 0;
let nextRequestAt = 0;
let queueTimer: ReturnType<typeof setTimeout> | null = null;
let updateTimer: ReturnType<typeof setTimeout> | null = null;
const memoryGlobalRetryAt = new Map<string, number>();
const requestQueue: QueuedRequest[] = [];
const pendingChannels = new Map<string, Promise<boolean>>();
const unsubscribedChannels = new Set<string>();
const feedUpdateListeners = new Set<() => void>();

// Each source is limited separately, so a struggling instance doesn't hold back YouTube.
function globalRetryKey(): string {
	if (getFeedSource() === 'youtube') return GLOBAL_RETRY_KEY;
	return `${GLOBAL_RETRY_KEY}:${get(invidiousInstanceStore)}`;
}

function globalRetryAt(key = globalRetryKey()): number {
	const inMemory = memoryGlobalRetryAt.get(key) ?? 0;
	try {
		return Math.max(inMemory, Number(localStorage.getItem(key)) || 0);
	} catch {
		return inMemory;
	}
}

function setGlobalRetryAt(key: string, timestamp: number) {
	const retryAt = Math.max(globalRetryAt(key), timestamp);
	memoryGlobalRetryAt.set(key, retryAt);
	try {
		localStorage.setItem(key, String(retryAt));
	} catch {
		// Request spacing still applies when storage is unavailable.
	}
}

function notifyFeedUpdated() {
	if (updateTimer) return;
	updateTimer = setTimeout(() => {
		updateTimer = null;
		for (const listener of feedUpdateListeners) listener();
	}, 500);
}

export function onSubscriptionFeedUpdated(listener: () => void): () => void {
	feedUpdateListeners.add(listener);
	return () => feedUpdateListeners.delete(listener);
}

export function cancelChannelRSS(channelId: string) {
	unsubscribedChannels.add(channelId);
}

export function resumeChannelRSS(channelId: string) {
	unsubscribedChannels.delete(channelId);
}

/** Drop queued fetches and ignore the results of running ones. */
function cancelPendingFetches() {
	feedGeneration++;
	refreshPromise = null;
	pendingChannels.clear();
	for (const request of requestQueue.splice(0)) request.resolve(false);
}

function pumpQueue() {
	if (queueTimer || requestQueue.length === 0) return;
	if (globalRetryAt() > Date.now()) {
		for (const request of requestQueue.splice(0)) request.resolve(false);
		return;
	}
	const configured = Number(get(engineMaxConcurrentChannelsStore));
	const maxConcurrent = Math.min(MAX_CONCURRENT_REQUESTS, Math.max(1, configured || 1));
	if (activeRequests >= maxConcurrent) return;
	const delay = nextRequestAt - Date.now();
	if (delay > 0) {
		queueTimer = setTimeout(() => {
			queueTimer = null;
			pumpQueue();
		}, delay);
		return;
	}
	const request = requestQueue.shift();
	if (!request) return;
	activeRequests++;
	nextRequestAt = Date.now() + REQUEST_SPACING_MS;
	void fetchChannelRSS(request.channelId)
		.then(request.resolve, (error) => {
			console.error('Failed to update subscription RSS', error);
			request.resolve(false);
		})
		.finally(() => {
			activeRequests--;
			pumpQueue();
		});
	pumpQueue();
}

function retryAfter(response: Response): number {
	const value = response.headers.get('Retry-After');
	if (!value) return 0;
	const seconds = Number(value);
	return Number.isFinite(seconds) ? Date.now() + seconds * 1000 : Date.parse(value) || 0;
}

async function markFetchFailure(
	channelId: string,
	retryKey: string,
	generation: number,
	response?: Response
) {
	if (unsubscribedChannels.has(channelId)) return;
	const rateLimited = response?.status === 403 || response?.status === 429;
	await localDb.transaction('rw', localDb.channelFetchState, async () => {
		const existing = await localDb.channelFetchState.get(channelId);
		if (unsubscribedChannels.has(channelId)) return;
		const failures = Math.min((existing?.failureCount ?? 0) + 1, 8);
		const baseDelay = rateLimited ? 15 * 60 * 1000 : 5 * 60 * 1000;
		const retryAt = Math.max(
			Date.now() + Math.min(baseDelay * 2 ** (failures - 1), 24 * 60 * 60 * 1000),
			response ? retryAfter(response) : 0
		);
		if (rateLimited) setGlobalRetryAt(retryKey, retryAt);
		if (generation !== feedGeneration) return;
		await localDb.channelFetchState.put({
			channelId,
			lastFetch: existing?.lastFetch ?? new Date(0),
			nextFetch: new Date(retryAt),
			failureCount: failures
		});
	});
}

export async function getSubscriptionsYTjs(): Promise<Subscription[]> {
	const subscriptions: Subscription[] = [];
	await localDb.channelSubscriptions.each((subscription) => {
		subscriptions.push({
			author: subscription.channelName,
			authorId: subscription.channelId
		});
	});
	return subscriptions;
}

export async function amSubscribedYTjs(authorId: string): Promise<boolean> {
	return (await localDb.channelSubscriptions.where('channelId').equals(authorId).count()) > 0;
}

export async function postSubscribeYTjs(authorId: string, authorName: string) {
	requestPersistentStorage();
	resumeChannelRSS(authorId);
	await localDb.transaction(
		'rw',
		localDb.channelSubscriptions,
		localDb.channelFetchState,
		async () => {
			await localDb.channelSubscriptions.put({
				channelId: authorId,
				channelName: authorName,
				lastRSSFetch: new Date(0)
			});
			await localDb.channelFetchState.delete(authorId);
		}
	);
	void parseChannelRSS(authorId);
}

export async function deleteUnsubscribeYTjs(authorId: string) {
	await localDb.channelSubscriptions.delete(authorId);
	await removeChannelFromFeed(authorId);
}

export async function removeChannelFromFeed(authorId: string) {
	cancelChannelRSS(authorId);
	await localDb.channelFetchState.delete(authorId);
	await localDb.subscriptionFeed.where('authorId').equals(authorId).delete();
	notifyFeedUpdated();
}

/** Fetch a channel that was just subscribed to in an account. */
export function fetchSubscribedChannel(authorId: string) {
	resumeChannelRSS(authorId);
	void parseChannelRSS(authorId);
}

export function parseChannelRSS(channelId: string): Promise<boolean> {
	const pending = pendingChannels.get(channelId);
	if (pending) return pending;
	const request = new Promise<boolean>((resolve) => {
		requestQueue.push({ channelId, resolve });
		pumpQueue();
	});
	pendingChannels.set(channelId, request);
	void request.then(() => {
		if (pendingChannels.get(channelId) === request) pendingChannels.delete(channelId);
	});
	return request;
}

type ChannelVideos = { videos: Video[]; channelName?: string };

/** A failed fetch, with the response when the server sent one. */
class ChannelFetchError extends Error {
	response?: Response;

	constructor(response?: Response) {
		super('Unable to fetch channel videos');
		this.response = response;
	}
}

async function fetchInvidiousVideos(channelId: string): Promise<ChannelVideos> {
	try {
		const content = await getChannelContentInvidious(
			channelId,
			{ type: 'videos' },
			{ priority: 'low', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
		);
		const videos = 'videos' in content ? content.videos : [];
		return {
			// The feed is indexed by channel, so make sure every video carries its ID.
			videos: videos.map((video) => ({ ...video, authorId: channelId })),
			channelName: videos[0]?.author
		};
	} catch (error) {
		throw new ChannelFetchError(error instanceof HTTPError ? error.response : undefined);
	}
}

/** Loads thumbnails through the instance, as every other video on the Invidious engine does. */
function instanceThumbnails(videoId: string): Thumbnail[] {
	const base = `${get(invidiousInstanceStore)}/vi/${encodeURIComponent(videoId)}`;
	return [
		{ url: `${base}/mqdefault.jpg`, width: 320, height: 180 },
		{ url: `${base}/maxres.jpg`, width: 1280, height: 720 }
	];
}

async function fetchYouTubeVideos(channelId: string): Promise<ChannelVideos> {
	let response: Response;
	let responseText: string;
	try {
		response = await fetch(
			'https://www.youtube.com/feeds/videos.xml?channel_id=' + encodeURIComponent(channelId),
			{ priority: 'low', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
		);
		responseText = await response.text();
	} catch {
		throw new ChannelFetchError();
	}
	if (!response.ok) throw new ChannelFetchError(response);

	const xmlDoc = new DOMParser().parseFromString(responseText, 'application/xml');
	if (
		xmlDoc.documentElement.localName !== 'feed' ||
		xmlDoc.getElementsByTagName('parsererror').length
	) {
		throw new ChannelFetchError();
	}
	const entries = Array.from(xmlDoc.getElementsByTagName('entry'));
	const channelName =
		xmlDoc.documentElement.getElementsByTagName('author')[0]?.getElementsByTagName('name')[0]
			?.textContent || undefined;
	const videos: Video[] = [];
	for (const entry of entries) {
		const videoId = entry.getElementsByTagName('yt:videoId')[0]?.textContent;
		const title = entry.getElementsByTagName('title')[0]?.textContent;
		const publishedAt = Date.parse(entry.getElementsByTagName('published')[0]?.textContent ?? '');
		if (!videoId || !title || !Number.isFinite(publishedAt)) {
			throw new ChannelFetchError();
		}
		const description =
			entry.getElementsByTagName('media:description')[0]?.textContent || 'No description available';
		const videoThumbnails: Thumbnail[] = isYTBackend()
			? Array.from(
					entry.getElementsByTagName('media:group')[0]?.getElementsByTagName('media:thumbnail') ||
						[]
				).map((thumbElement) => ({
					url: thumbElement.getAttribute('url') || '',
					width: parseInt(thumbElement.getAttribute('width') || '0'),
					height: parseInt(thumbElement.getAttribute('height') || '0')
				}))
			: instanceThumbnails(videoId);
		const viewCountText =
			entry.getElementsByTagName('media:statistics')[0]?.getAttribute('views') || '0';
		const viewCount = parseInt(viewCountText) || 0;
		videos.push({
			type: 'video',
			videoId,
			title,
			videoThumbnails,
			author: channelName ?? 'Unknown',
			authorId: channelId,
			description,
			descriptionHtml: description,
			published: publishedAt / 1000,
			publishedText: relativeTimestamp(publishedAt, false),
			liveNow: false,
			premium: false,
			isUpcoming: false,
			lengthSeconds: 0,
			viewCountText: cleanNumber(viewCount),
			viewCount,
			authorUrl: '/channel/' + channelId,
			authorVerified: false
		});
	}

	return { videos, channelName };
}

async function fetchChannelRSS(channelId: string): Promise<boolean> {
	if (unsubscribedChannels.has(channelId) || globalRetryAt() > Date.now()) return false;
	const generation = feedGeneration;
	const fetchState = await localDb.channelFetchState.get(channelId);
	if (fetchState?.nextFetch && new Date(fetchState.nextFetch).getTime() > Date.now()) {
		return false;
	}
	if (generation !== feedGeneration) return false;

	// The source can change while the request is running.
	const retryKey = globalRetryKey();
	let result: ChannelVideos;
	try {
		result = await (getFeedSource() === 'youtube'
			? fetchYouTubeVideos(channelId)
			: fetchInvidiousVideos(channelId));
	} catch (error) {
		await markFetchFailure(
			channelId,
			retryKey,
			generation,
			error instanceof ChannelFetchError ? error.response : undefined
		);
		return false;
	}

	const { videos, channelName } = result;
	let stored = false;
	await localDb.transaction(
		'rw',
		localDb.channelSubscriptions,
		localDb.channelFetchState,
		localDb.subscriptionFeed,
		async () => {
			if (generation !== feedGeneration || unsubscribedChannels.has(channelId)) return;
			if (videos.length) await localDb.subscriptionFeed.bulkPut(videos);
			await localDb.channelFetchState.put({ channelId, lastFetch: new Date(), failureCount: 0 });
			// Only touches channels subscribed on this device; it never adds one.
			if (channelName) await localDb.channelSubscriptions.update(channelId, { channelName });
			stored = true;
		}
	);
	if (!stored || unsubscribedChannels.has(channelId)) return false;
	notifyFeedUpdated();
	return true;
}

export async function clearFeedYTjs() {
	cancelPendingFetches();
	await localDb.transaction('rw', localDb.subscriptionFeed, localDb.channelFetchState, async () => {
		await localDb.subscriptionFeed.clear();
		// Without this, channels would count as fresh and the feed would stay empty.
		await localDb.channelFetchState.clear();
	});
}

/** Fetch every channel again. Stored videos stay until then, in case the fetches fail. */
export async function markFeedStale() {
	cancelPendingFetches();
	await localDb.channelFetchState.clear();
}

/** The stored feed belongs to one account; don't show it to another. */
async function clearFeedFromOtherOwner() {
	const owner = getSubscriptionProvider();
	let previousOwner: string | null = null;
	try {
		previousOwner = localStorage.getItem(FEED_OWNER_KEY);
		localStorage.setItem(FEED_OWNER_KEY, owner);
	} catch {
		// Without storage there is no owner to compare with.
	}
	if (previousOwner && previousOwner !== owner) await clearFeedYTjs();
}

async function getStaleSubscriptions(): Promise<string[]> {
	const channelSubscriptions: ChannelSubscriptions[] =
		getSubscriptionProvider() === 'materialious'
			? await getSubscriptionsBackend()
			: await localDb.channelSubscriptions.toArray();
	const fetchStates = new Map(
		(await localDb.channelFetchState.toArray()).map((state) => [state.channelId, state])
	);
	const now = Date.now();
	const cooldownTime = get(engineCooldownYTStore) * 60 * 60 * 1000;
	const stale: { channelId: string; lastFetch: number }[] = [];
	for (const { channelId } of channelSubscriptions) {
		const state = fetchStates.get(channelId);
		const lastFetch = new Date(state?.lastFetch ?? 0).getTime();
		const retryAt = new Date(state?.nextFetch ?? 0).getTime();
		if (!unsubscribedChannels.has(channelId) && now >= retryAt && now - lastFetch > cooldownTime) {
			stale.push({ channelId, lastFetch });
		}
	}
	stale.sort((a, b) => a.lastFetch - b.lastFetch);
	return stale.map(({ channelId }) => channelId);
}

async function refreshStaleChannels(): Promise<void> {
	if (globalRetryAt() > Date.now()) return;
	const generation = feedGeneration;
	const staleChannels = await getStaleSubscriptions();
	if (generation !== feedGeneration) return;
	await Promise.all(staleChannels.map((channelId) => parseChannelRSS(channelId)));
}

/** Resolves once every channel that is due has been fetched, right away if none are. */
export function ensureRefreshRunning(): Promise<void> {
	if (!refreshPromise) {
		const refresh = refreshStaleChannels()
			.catch((error) => console.error('Failed to refresh subscriptions', error))
			.finally(() => {
				if (refreshPromise === refresh) refreshPromise = null;
			});
		refreshPromise = refresh;
	}
	return refreshPromise;
}

/** Fetch channels that were just added, such as by copying from another device. */
export function refreshSubscriptionFeed(addedChannelIds: string[]) {
	for (const channelId of addedChannelIds) resumeChannelRSS(channelId);
	notifyFeedUpdated();
	if (getSubscriptionProvider() !== 'invidious') void ensureRefreshRunning();
}

export async function getFeedYTjs(maxResults: number, page: number): Promise<Feed> {
	await clearFeedFromOtherOwner();
	void ensureRefreshRunning();
	const videos = await localDb.subscriptionFeed.toArray();
	videos.sort((a, b) => b.published - a.published);
	const start = (page - 1) * maxResults;
	const sliced = videos.slice(start, start + maxResults);
	if (page === 1) {
		const cullAfter = get(engineCullYTStore);
		if (videos.length > cullAfter) {
			const videoIdsToDelete = videos.slice(cullAfter).map((video) => video.videoId);
			await localDb.subscriptionFeed.where('videoId').anyOf(videoIdsToDelete).delete();
		}
	}
	return { notifications: [], videos: sliced };
}

import sodium from 'libsodium-wrappers-sumo';
import { decryptWithMasterKey, encryptWithMasterKey, getRawKey, getSecureHash } from './encryption';
import type { VideoWatchHistory } from '../model';
import { getBestThumbnail } from '#lib/images';
import type { ThumbnailVideo } from '#lib/thumbnail';
import { backendFetch } from './request';
import { isUnfinished } from '#lib/watchProgress';

export async function updateWatchHistoryBackend(videoId: string, progress: number) {
	await sodium.ready;
	const rawKey = await getRawKey();
	if (!rawKey) return;

	const videoHash = await getSecureHash(videoId, rawKey);

	await backendFetch(`/api/user/history/${videoHash}`, {
		method: 'POST',
		body: JSON.stringify({
			watched: new Date(),
			progress
		})
	});
}

async function decryptWatchHistory(
	history: Record<string, string | number>
): Promise<VideoWatchHistory> {
	const author = (await decryptWithMasterKey(
		history.authorNonce as string,
		history.authorCipher as string
	)) as string;
	const authorId =
		history.authorIdNonce && history.authorIdCipher
			? ((await decryptWithMasterKey(
					history.authorIdNonce as string,
					history.authorIdCipher as string
				)) as string)
			: undefined;
	const title = (await decryptWithMasterKey(
		history.titleNonce as string,
		history.titleCipher as string
	)) as string;
	const thumbnail = (await decryptWithMasterKey(
		history.thumbnailNonce as string,
		history.thumbnailCipher as string
	)) as string;
	const videoId = (await decryptWithMasterKey(
		history.videoIdNonce as string,
		history.videoIdCipher as string
	)) as string;

	return {
		author,
		authorId,
		title,
		thumbnail,
		videoId,
		watched: new Date(history.watched),
		lengthSeconds: history.lengthSeconds as number,
		id: history.id as string,
		progress: history.progress as number,
		type: 'historyVideo'
	};
}

export async function getVideoWatchHistoryBackend(
	videoId: string
): Promise<VideoWatchHistory | undefined> {
	await sodium.ready;
	const rawKey = await getRawKey();
	if (!rawKey) return;

	const videoHash = await getSecureHash(videoId, rawKey);

	const resp = await backendFetch(`/api/user/history/${videoHash}`, {
		method: 'GET'
	});

	if (!resp.ok) return;

	return await decryptWatchHistory(await resp.json());
}

export async function getWatchHistoryBackend(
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
	await sodium.ready;
	const rawKey = await getRawKey();
	if (!rawKey) return [];

	const videoHashes: string[] = [];
	if (options.videoIds) {
		for (const videoId of options.videoIds) {
			videoHashes.push(await getSecureHash(videoId, rawKey));
		}
	}

	const params = new URLSearchParams();

	if (options.page) {
		params.set('page', options.page.toString());
	}

	if (options.videoIds && options.videoIds.length > 0) {
		params.set('videoHashes', videoHashes.join(','));
	}

	if (options.unfinished) params.set('unfinished', 'true');

	const resp = await backendFetch(`/api/user/history?${params.toString()}`, options.fetchOptions);
	if (!resp.ok) return [];

	const rawHistory = await resp.json();

	const history: VideoWatchHistory[] = [];

	for (const item of rawHistory) {
		history.push(await decryptWatchHistory(item));
	}

	// Older servers ignore the parameter.
	return options.unfinished ? history.filter(isUnfinished) : history;
}

export async function deleteWatchHistoryBackend() {
	await backendFetch('/api/user/history', { method: 'DELETE' });
}

export async function deleteWatchHistoryItemBackend(videoId: string) {
	await sodium.ready;
	const rawKey = await getRawKey();
	if (!rawKey) return;

	const videoHash = await getSecureHash(videoId, rawKey);

	await backendFetch(`/api/user/history/${videoHash}`, { method: 'DELETE' });
}

export async function saveWatchHistoryBackend(video: ThumbnailVideo, progress: number = 0) {
	await sodium.ready;
	const rawKey = await getRawKey();
	if (!rawKey) return;

	const videoHash = await getSecureHash(video.videoId, rawKey);

	const title = await encryptWithMasterKey(video.title);
	const author = await encryptWithMasterKey(video.author);
	const authorId = video.authorId ? await encryptWithMasterKey(video.authorId) : undefined;
	const thumbnail = await encryptWithMasterKey(
		'videoThumbnails' in video ? getBestThumbnail(video.videoThumbnails) : video.thumbnail
	);
	const videoId = await encryptWithMasterKey(video.videoId);

	await backendFetch('/api/user/history', {
		method: 'POST',
		body: JSON.stringify({
			id: videoHash,
			watched: new Date(),
			progress: progress,
			title: {
				cipher: title?.cipher,
				nonce: title?.nonce
			},
			author: {
				cipher: author?.cipher,
				nonce: author?.nonce
			},
			...(authorId && {
				authorId: {
					cipher: authorId.cipher,
					nonce: authorId.nonce
				}
			}),
			thumbnail: {
				cipher: thumbnail?.cipher,
				nonce: thumbnail?.nonce
			},
			videoId: {
				cipher: videoId?.cipher,
				nonce: videoId?.nonce
			},
			lengthSeconds: video.lengthSeconds
		})
	});
}

import { get } from 'svelte/store';
import type { VideoPlay } from '../model';
import { buildPath, fetchErrorHandle } from './request';
import { getVideoYTjs } from '../youtubejs/video';
import { runWithTimeout } from '../timeout';
import { playerYouTubeJsFallback } from '#lib/store';
import { isUnrestrictedPlatform } from '#lib/backend';
import { associateAvatar } from '#lib/thumbnail';

// Both cover headers and body. Without a fallback, slow instances get longer.
const FALLBACK_TIMEOUT_MS = 20_000;
const TIMEOUT_MS = 30_000;

export async function getVideoInvidious(
	videoId: string,
	local: boolean = false,
	fetchOptions?: RequestInit,
	tryLocalPlayback = false
): Promise<VideoPlay> {
	const path = buildPath(`videos/${videoId}`);
	path.searchParams.set('local', local.toString());

	const request = async (signal?: AbortSignal | null) => {
		const resp = await fetch(path, { ...fetchOptions, signal });
		await fetchErrorHandle(resp);
		return await resp.json();
	};

	const callerSignal = fetchOptions?.signal;
	const canFallBack =
		(tryLocalPlayback || get(playerYouTubeJsFallback)) && isUnrestrictedPlatform();

	let respJson;
	try {
		respJson = await runWithTimeout(
			request,
			canFallBack ? FALLBACK_TIMEOUT_MS : TIMEOUT_MS,
			callerSignal
		);
		// Proxies and bot checks can answer 200 with something that isn't a video.
		if (typeof respJson?.videoId !== 'string') {
			throw new Error('Invidious returned an invalid video response');
		}
	} catch (invidiousError) {
		if (!canFallBack || callerSignal?.aborted) throw invidiousError;
		console.warn('[Invidious] Video request failed, using YouTube.js', invidiousError);
		// If this fails too, its error wins: YouTube's reason says more about the video.
		return await getVideoYTjs(videoId);
	}

	try {
		await associateAvatar(respJson.authorId, respJson.authorThumbnails);
	} catch (error) {
		console.warn('[Invidious] Unable to store channel avatar', error);
	}

	// Invidious omits `type` on recommended videos; ItemsList needs it to render them.
	respJson.recommendedVideos?.forEach((video: { type?: string }) => (video.type ??= 'video'));

	return respJson;
}

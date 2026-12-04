import { get } from 'svelte/store';
import type { VideoPlay } from '../model';
import { buildPath, fetchErrorHandle } from './request';
import { getVideoYTjs } from '../youtubejs/video';
import { playerYouTubeJsFallback } from '#lib/store';
import { isUnrestrictedPlatform } from '#lib/backend';
import { associateAvatar } from '#lib/thumbnail';

export async function getVideoInvidious(
	videoId: string,
	local: boolean = false,
	fetchOptions?: RequestInit,
	tryLocalPlayback = false
): Promise<VideoPlay> {
	const path = buildPath(`videos/${videoId}`);
	path.searchParams.set('local', local.toString());

	let resp: Response;
	try {
		resp = await fetch(path, fetchOptions);
	} catch (error) {
		if (tryLocalPlayback && isUnrestrictedPlatform()) return getVideoYTjs(videoId);
		throw error;
	}

	if (!resp.ok && (tryLocalPlayback || get(playerYouTubeJsFallback)) && isUnrestrictedPlatform()) {
		return await getVideoYTjs(videoId);
	} else {
		await fetchErrorHandle(resp);
	}

	const respJson = await resp.json();

	if (resp.ok) {
		await associateAvatar(respJson.authorId, respJson.authorThumbnails);

		// Invidious omits `type` on recommended videos; ItemsList needs it to render them.
		respJson.recommendedVideos?.forEach((video: { type?: string }) => (video.type ??= 'video'));
	}

	return respJson;
}

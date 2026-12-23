import {
	getComments,
	getPersonalPlaylists,
	getVideoPage,
	continueVideoPlayer,
	saveWatchHistory
} from '#lib/api/index';
import { loadEntirePlaylist } from '#lib/playlist';
import {
	deArrowEnabledStore,
	invidiousAuthStore,
	playerProxyVideosStore,
	playerState,
	returnYTDislikesInstanceStore,
	returnYtDislikesStore
} from '#lib/store';
import { parseDescription } from '#lib/description';
import { error } from '@sveltejs/kit';
import { get } from 'svelte/store';
import { getDislikesRYD } from './api/ytd';
import { getDeArrow } from './api/dearrow';
import { takePendingVideoNextYTjs } from './api/youtubejs/video';
import type { VideoPlay } from './api/model';
import { HTTPError } from './api/invidious/request';
import { runWithTimeout } from './api/timeout';

const PLAYLIST_TIMEOUT_MS = 20_000;

type SearchParamsSource = { searchParams: Pick<URLSearchParams, 'get'> };

export function playbackFailureReason(error: unknown): string {
	if (error instanceof HTTPError) {
		return `${error.response.status} - ${error.apiError || error.response.statusText || 'Request failed'}`;
	}
	return error instanceof Error ? error.message : String(error);
}

/**
 * Placeholder for a video whose data could not be loaded, so that the player
 * can show the reason along with its retry and fallback options.
 */
export function unavailablePlaybackVideo(videoId: string, error: unknown): VideoPlay | undefined {
	if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return;
	return {
		type: 'video',
		videoId,
		title: videoId,
		videoThumbnails: [],
		author: '',
		authorId: '',
		authorUrl: '',
		authorVerified: false,
		lengthSeconds: 0,
		viewCountText: '',
		viewCount: 0,
		description: '',
		descriptionHtml: '',
		published: 0,
		publishedText: '',
		liveNow: false,
		premium: false,
		isUpcoming: false,
		keywords: [],
		likeCount: 0,
		dislikeCount: 0,
		rating: 0,
		subCountText: '',
		allowRatings: false,
		isListed: 0,
		isFamilyFriendly: false,
		allowedRegions: [],
		genre: '',
		genreUrl: '',
		adaptiveFormats: [],
		formatStreams: [],
		recommendedVideos: [],
		authorThumbnails: [],
		captions: [],
		playbackUnavailable: true,
		playbackFailureReason: playbackFailureReason(error)
	};
}

export async function getWatchPage(videoId: string, url: SearchParamsSource) {
	const playerStateRetrieved = get(playerState);

	let video: VideoPlay;
	let pendingVideoNext: ReturnType<typeof takePendingVideoNextYTjs> = null;

	if (
		playerStateRetrieved &&
		playerStateRetrieved.data.video.videoId === videoId &&
		!playerStateRetrieved.data.video.playbackUnavailable
	) {
		video = playerStateRetrieved.data.video;
	} else {
		try {
			video = await getVideoPage(videoId, get(playerProxyVideosStore), { priority: 'high' });
			pendingVideoNext = takePendingVideoNextYTjs(videoId);
		} catch (errorMessage: any) {
			const unavailable = unavailablePlaybackVideo(videoId, errorMessage);
			if (!unavailable) error(500, errorMessage);
			return {
				video: unavailable,
				content: parseDescription(videoId, ''),
				playlistId: url.searchParams.get('playlist'),
				streamed: { comments: null }
			};
		}
	}

	saveWatchHistory(video);

	if (get(deArrowEnabledStore)) {
		try {
			const deArrow = await getDeArrow(videoId, { priority: 'low' });
			for (const title of deArrow.titles) {
				if (title.locked || title.votes > 0 || !title.original) {
					video = {
						...video,
						title: title.title.replace('>', '')
					};
					break;
				}
			}
		} catch {
			// Continue regardless of error.
		}
	}

	let comments;
	try {
		comments = video.liveNow ? null : getComments(videoId, { sort_by: 'top' }, { priority: 'low' });
	} catch {
		comments = null;
	}

	return {
		video: video,
		content: parseDescription(video.videoId, video.descriptionHtml, video.fallbackPatch),
		playlistId: url.searchParams.get('playlist'),
		streamed: {
			comments: comments,
			videoNext: pendingVideoNext?.then((nextFields) =>
				nextFields
					? {
							fields: nextFields,
							content: parseDescription(
								video.videoId,
								nextFields.descriptionHtml,
								video.fallbackPatch
							)
						}
					: null
			)
		}
	};
}

export async function getWatchPlayer(
	videoId: string,
	url: SearchParamsSource,
	watchPage: ReturnType<typeof getWatchPage>
) {
	const playlistId = url.searchParams.get('playlist');

	if (playlistId) {
		try {
			await runWithTimeout(() => loadEntirePlaylist(playlistId), PLAYLIST_TIMEOUT_MS);
		} catch (error) {
			// The video can play without its playlist.
			console.warn('Unable to load playlist:', error);
		}
	}

	let personalPlaylists;
	if (get(invidiousAuthStore)) {
		personalPlaylists = getPersonalPlaylists({ priority: 'low' });
	} else {
		personalPlaylists = null;
	}

	let returnYTDislikes;
	const returnYTDislikesInstance = get(returnYTDislikesInstanceStore);
	if (returnYTDislikesInstance && returnYTDislikesInstance !== '') {
		try {
			returnYTDislikes = get(returnYtDislikesStore)
				? getDislikesRYD(videoId, { priority: 'low' })
				: null;
		} catch {
			// Continue regardless of error
		}
	}

	const { video } = await watchPage;
	const playerData =
		video.ytjs || video.playbackUnavailable ? null : await continueVideoPlayer(videoId);

	return {
		playerData,
		personalPlaylists,
		returnYTDislikes,
		playlistId
	};
}

export async function getWatchDetails(videoId: string, url: SearchParamsSource) {
	const watchPage = getWatchPage(videoId, url);
	const page = await watchPage;
	const player = await getWatchPlayer(videoId, url, watchPage).catch((error: unknown) => {
		page.video.playbackFailureReason = playbackFailureReason(error);
		return { playerData: null, personalPlaylists: null, returnYTDislikes: null };
	});

	if (player.playerData) {
		page.video.dashUrl = player.playerData.dashUrl ?? page.video.dashUrl;
		page.video.adaptiveFormats = player.playerData.adaptiveFormats;
		page.video.captions = player.playerData.captions;
		page.video.hlsUrl = player.playerData.hlsUrl ?? page.video.hlsUrl;
		page.video.ytjs = player.playerData.ytjs;
	}

	return {
		video: page.video,
		content: page.content,
		playlistId: page.playlistId,
		streamed: {
			personalPlaylists: player.personalPlaylists,
			returnYTDislikes: player.returnYTDislikes,
			comments: page.streamed.comments
		}
	};
}

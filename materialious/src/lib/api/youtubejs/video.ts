import { androidPoTokenMinter } from '#lib/android/youtube/minter';
import type {
	AdaptiveFormats,
	Captions,
	Image,
	StoryBoard,
	Thumbnail,
	VideoBase,
	VideoPlay
} from '#lib/api/model';
import { convertToSeconds, timeAgo } from '#lib/time';
import { Capacitor } from '@capacitor/core';
import type { Types } from 'youtubei.js';
import { Innertube, Utils, YT, YTNodes, Platform } from 'youtubei.js';
import { getInnertube } from '.';
import { isUnrestrictedPlatform } from '#lib/backend';
import { webPoTokenMinter } from '#lib/web/youtube/minter';
import { associateAvatar } from '#lib/thumbnail';
import { removeUnsupportedSabrFormats } from '#lib/player/sabr/formats';

Platform.shim.eval = async (data: Types.BuildScriptResult) => new Function(data.output)();

export interface VideoIntermediate {
	innertube: Innertube;
	video: YT.VideoInfo;
	clientPlaybackNonce: string;
	rawPlayerResponse: import('youtubei.js').ApiResponse;
	authorThumbnails: Image[];
	descString: string;
	recommendedVideos: VideoBase[];
	storyboard: StoryBoard[];
}

const videoIntermediateCache = new Map<string, VideoIntermediate>();

type VideoNextFields = Pick<
	VideoPlay,
	| 'description'
	| 'descriptionHtml'
	| 'publishedText'
	| 'likeCount'
	| 'subCountText'
	| 'recommendedVideos'
>;

// Spread over just under a minute, the time the watch page waits for recommendations.
const NEXT_RETRY_DELAYS_MS = [2000, 4000, 8000, 12000, 12000, 12000];

const pendingVideoNext = new Map<string, Promise<VideoNextFields | null>>();

function getRecommendedVideosYTjs(video: YT.VideoInfo): VideoBase[] {
	const recommendedVideos: VideoBase[] = [];
	video.watch_next_feed?.forEach((recommended) => {
		if (
			!recommended.is(YTNodes.LockupView) ||
			recommended.content_type !== 'VIDEO' ||
			!recommended.metadata ||
			!recommended.content_image?.is(YTNodes.ThumbnailView) ||
			!recommended.metadata.metadata ||
			recommended.metadata.metadata.metadata_rows.length < 2
		)
			return;

		let lengthSeconds: number = 0;
		recommended.content_image.overlays.forEach((overlay) => {
			if (overlay.is(YTNodes.ThumbnailBottomOverlayView)) {
				overlay.badges.forEach((badge) => {
					if (
						badge.is(YTNodes.ThumbnailBadgeView) &&
						badge.badge_style === 'THUMBNAIL_OVERLAY_BADGE_STYLE_DEFAULT'
					) {
						lengthSeconds = convertToSeconds(badge.text);
					}
				});
			}
		});

		const viewCountText = (
			recommended.metadata.metadata.metadata_rows[1]?.metadata_parts?.[0]?.text?.text ?? ''
		).split(' ')[0];

		recommendedVideos.push({
			videoThumbnails: (recommended?.content_image.image as Thumbnail[]) || [],
			videoId: recommended.content_id ?? '',
			title: recommended.metadata?.title?.toString() ?? '',
			viewCountText,
			author: recommended.metadata.metadata.metadata_rows[0]?.metadata_parts?.[0]?.text?.text ?? '',
			lengthSeconds,
			authorId:
				recommended.metadata?.image?.renderer_context?.command_context?.on_tap?.payload?.browseId ||
				'',
			type: 'video'
		});
	});

	return recommendedVideos;
}

function getVideoNextFieldsYTjs(video: YT.VideoInfo): VideoNextFields {
	const description =
		video.secondary_info?.description?.toString() || video.basic_info.short_description || '';

	const microformatPublishedAt = Date.parse(video.basic_info.publish_date ?? '');
	const microformatPublishedText = Number.isFinite(microformatPublishedAt)
		? timeAgo(microformatPublishedAt)
		: '';

	return {
		description,
		descriptionHtml: video.secondary_info?.description?.toHTML() || description,
		publishedText: video.primary_info?.published?.toString() || microformatPublishedText,
		likeCount: video.basic_info.like_count || 0,
		subCountText: video.secondary_info?.owner?.subscriber_count?.text || '',
		recommendedVideos: getRecommendedVideosYTjs(video)
	};
}

function hasVideoNextInfo(video: YT.VideoInfo): boolean {
	return !!video.primary_info || !!video.secondary_info;
}

/**
 * Retries `/next` in the background after the page has already been built
 * from `/player`, so playback is never blocked on it. Resolves to `null` once
 * every retry has failed.
 */
async function retryVideoNextYTjs(
	innertube: Innertube,
	watchEndpoint: YTNodes.NavigationEndpoint,
	rawPlayerResponse: import('youtubei.js').ApiResponse,
	clientPlaybackNonce: string
): Promise<VideoNextFields | null> {
	for (const [attempt, delayMs] of NEXT_RETRY_DELAYS_MS.entries()) {
		await new Promise((resolve) => setTimeout(resolve, delayMs));

		try {
			const rawNextResponse = await callVideoNextYTjs(innertube, watchEndpoint);
			const video = new YT.VideoInfo(
				[rawPlayerResponse, rawNextResponse],
				innertube.actions,
				clientPlaybackNonce
			);

			if (!hasVideoNextInfo(video)) {
				throw new Error('/next response is missing video info');
			}

			console.debug(`[YTjs] /next succeeded on retry ${attempt + 1}`);
			return getVideoNextFieldsYTjs(video);
		} catch (error) {
			console.debug(`[YTjs] /next retry ${attempt + 1} failed`, error);
		}
	}

	console.warn('[YTjs] /next retries exhausted, continuing with /player only');
	return null;
}

function callVideoNextYTjs(innertube: Innertube, watchEndpoint: YTNodes.NavigationEndpoint) {
	return watchEndpoint.call(innertube.actions, {
		override_endpoint: '/next',
		contentCheckOk: true,
		racyCheckOk: true
	});
}

/**
 * Hands over the background `/next` retry started by `getVideoPageYTjs`, if
 * the first `/next` attempt failed for this video. Can only be taken once.
 */
export function takePendingVideoNextYTjs(videoId: string): Promise<VideoNextFields | null> | null {
	const pending = pendingVideoNext.get(videoId) ?? null;
	pendingVideoNext.delete(videoId);
	return pending;
}

export async function getVideoPageYTjs(videoId: string, retryNext = true): Promise<VideoPlay> {
	if (!isUnrestrictedPlatform()) {
		throw new Error('Platform not supported');
	}

	const innertube = await getInnertube();

	const clientPlaybackNonce = Utils.generateRandomString(16);

	const watchEndpoint = new YTNodes.NavigationEndpoint({ watchEndpoint: { videoId } });
	const [rawPlayerResponse, rawNextResponse] = await Promise.all([
		watchEndpoint.call(innertube.actions, {
			contentCheckOk: true,
			racyCheckOk: true,
			playbackContext: {
				contentPlaybackContext: {
					signatureTimestamp: innertube.session.player?.signature_timestamp
				}
			}
		}),
		callVideoNextYTjs(innertube, watchEndpoint).catch((error) => {
			console.warn('[YTjs] /next failed, continuing with /player only', error);
			return undefined;
		})
	]);
	const video = new YT.VideoInfo(
		rawNextResponse ? [rawPlayerResponse, rawNextResponse] : [rawPlayerResponse],
		innertube.actions,
		clientPlaybackNonce
	);

	if (
		video.playability_status?.status === 'ERROR' ||
		!video.basic_info.id ||
		!video.basic_info.title
	) {
		throw new Error(
			video.playability_status?.reason || 'Unable to pull video info from youtube.js'
		);
	}

	pendingVideoNext.delete(videoId);
	if (retryNext && !hasVideoNextInfo(video)) {
		pendingVideoNext.set(
			videoId,
			retryVideoNextYTjs(innertube, watchEndpoint, rawPlayerResponse, clientPlaybackNonce)
		);
	}

	const nextFields = getVideoNextFieldsYTjs(video);
	const descString = nextFields.description;
	const recommendedVideos = nextFields.recommendedVideos;

	let authorThumbnails: Image[] = [];
	if (video.basic_info.channel_id) {
		try {
			const channel = await innertube.getChannel(video.basic_info.channel_id);
			authorThumbnails = (channel.metadata.avatar as Image[] | undefined) ?? [];
			await associateAvatar(video.basic_info.channel_id, authorThumbnails);
		} catch (error) {
			// The avatar is not required to play the video.
			console.warn('[YTjs] Unable to load channel avatar', error);
		}
	}

	const storyboard: StoryBoard[] = [];
	if (video.storyboards && 'boards' in video.storyboards) {
		video.storyboards.boards.forEach((board) => {
			storyboard.push({
				templateUrl: board.template_url,
				url: board.template_url,
				count: board.storyboard_count,
				height: board.thumbnail_height,
				width: board.thumbnail_width,
				interval: board.interval,
				storyboardCount: board.storyboard_count,
				storyboardHeight: board.thumbnail_height,
				storyboardWidth: board.thumbnail_width,
				columns: board.columns,
				rows: board.rows
			});
		});
	}

	const intermediate: VideoIntermediate = {
		innertube,
		video,
		clientPlaybackNonce,
		rawPlayerResponse,
		authorThumbnails,
		descString,
		recommendedVideos,
		storyboard
	};

	videoIntermediateCache.set(videoId, intermediate);

	return {
		type: 'video',
		title: video.primary_info?.title?.toString() || video.basic_info.title || '',
		viewCount: Number(video.basic_info.view_count || 0),
		viewCountText: video.basic_info.view_count?.toString() || '0',
		likeCount: nextFields.likeCount,
		dislikeCount: 0,
		allowRatings: false,
		rating: 0,
		isListed: 0,
		isFamilyFriendly: video.basic_info.is_family_safe || true,
		genre: video.basic_info.category || '',
		genreUrl: '',
		dashUrl: undefined,
		adaptiveFormats: [],
		formatStreams: [],
		recommendedVideos: recommendedVideos,
		authorThumbnails: authorThumbnails,
		captions: [],
		authorId: video.basic_info.channel_id || '',
		authorUrl: `/channel/${video.basic_info.channel_id}`,
		authorVerified: false,
		description: descString,
		descriptionHtml: nextFields.descriptionHtml,
		published: 0,
		publishedText: nextFields.publishedText,
		premiereTimestamp: video.basic_info.is_upcoming
			? Math.floor(video.basic_info.start_timestamp?.getTime() || 0 / 1000)
			: undefined,
		hlsUrl: video.streaming_data?.hls_manifest_url || undefined,
		liveNow: video.basic_info.is_live || false,
		premium: isMembersOnlyVideo(video),
		storyboards: storyboard,
		isUpcoming: video?.playability_status?.status !== 'OK',
		videoId: videoId,
		videoThumbnails: video.basic_info.thumbnail as Thumbnail[],
		author: video.basic_info.author || 'Unknown',
		lengthSeconds: video.basic_info.duration || 0,
		subCountText: nextFields.subCountText,
		keywords: video.basic_info.keywords || [],
		allowedRegions: [],
		ytjs: undefined,
		fallbackPatch: 'youtubejs'
	};
}

function isMembersOnlyVideo(video: YT.VideoInfo): boolean {
	return (video as any)?.playability_status?.error_screen?.offer_id === 'sponsors_only_video';
}

/**
 * Throws YouTube's own reason (e.g. a sign-in or bot check) when the response
 * has nothing to play. Premieres and members-only videos are expected to have
 * no streams; the watch page shows a placeholder for them instead of a player.
 */
function assertPlayable(video: YT.VideoInfo) {
	const streams = video.streaming_data;
	if (
		streams?.adaptive_formats.length ||
		streams?.dash_manifest_url ||
		streams?.hls_manifest_url ||
		isMembersOnlyVideo(video) ||
		(video.basic_info.is_upcoming &&
			(video.basic_info.start_timestamp?.getTime() ?? 0) > Date.now())
	)
		return;

	const { status, reason } = video.playability_status ?? {};
	throw new Error(
		reason ||
			(status && status !== 'OK'
				? `YouTube refused playback (${status})`
				: 'YouTube returned no playable streams for this video')
	);
}

const PO_TOKEN_REQUEST_KEY = 'O43z0dpjhgX20SCx4KAo';

/**
 * Mints a WebPO playback token bound to `videoId` (the content binding WEB
 * uses for SABR and caption requests). Every call runs a fresh BotGuard
 * challenge.
 *
 * Whether YouTube accepts the token is only known from the stream protection
 * status of SABR responses, not from this call succeeding.
 */
export async function mintPoTokenForVideo(videoId: string, forceRefresh = false): Promise<string> {
	let platformMinter: (
		requestKey: string,
		contentBinding: string,
		forceRefresh: boolean
	) => Promise<string>;

	const platform = Capacitor.getPlatform();
	switch (platform) {
		case 'electron':
			platformMinter = window.electronAPI.generatePoToken;
			break;
		case 'android':
			platformMinter = androidPoTokenMinter;
			break;
		default:
			platformMinter = webPoTokenMinter;
			break;
	}

	const startedAt = Date.now();
	try {
		const token = await platformMinter(PO_TOKEN_REQUEST_KEY, videoId, forceRefresh);
		if (!token) throw new Error('Minted an empty playback token');
		console.debug('[PoToken] Minted playback token', {
			platform,
			videoId,
			forceRefresh,
			durationMs: Date.now() - startedAt
		});
		return token;
	} catch (error) {
		console.warn('[PoToken] Unable to mint playback token', {
			platform,
			videoId,
			forceRefresh,
			durationMs: Date.now() - startedAt,
			error: error instanceof Error ? error.message : String(error)
		});
		throw new Error('Unable to mint a playback token', { cause: error });
	}
}

export async function continueVideoPlayerYTjs(
	videoId: string,
	refreshPoToken = false
): Promise<{
	dashUrl?: string;
	adaptiveFormats: AdaptiveFormats[];
	captions: Captions[];
	hlsUrl?: string;
	ytjs: import('#lib/api/model.js').Ytjs;
}> {
	const intermediate = videoIntermediateCache.get(videoId);
	if (!intermediate) {
		const full = await getVideoYTjs(videoId, refreshPoToken);
		return {
			dashUrl: full.dashUrl,
			adaptiveFormats: full.adaptiveFormats,
			captions: full.captions,
			hlsUrl: full.hlsUrl,
			ytjs: full.ytjs!
		};
	}

	videoIntermediateCache.delete(videoId);

	const { innertube, clientPlaybackNonce } = intermediate;
	let { video, rawPlayerResponse } = intermediate;

	// WEB can return a playable live response with no DASH/HLS manifests.
	// VISIONOS supplies the live manifests used by the upstream Shaka example.
	if (
		video.basic_info.is_live &&
		!video.streaming_data?.dash_manifest_url &&
		!video.streaming_data?.hls_manifest_url
	) {
		const livePlayerResponse = await innertube.actions.execute('/player', {
			videoId,
			client: 'VISIONOS',
			contentCheckOk: true,
			racyCheckOk: true,
			playbackContext: {
				contentPlaybackContext: {
					signatureTimestamp: innertube.session.player?.signature_timestamp
				}
			}
		});
		const liveVideo = new YT.VideoInfo(
			[livePlayerResponse],
			innertube.actions,
			clientPlaybackNonce
		);
		if (liveVideo.playability_status?.status !== 'OK') {
			throw new Error(liveVideo.playability_status?.reason || 'Live stream is unavailable');
		}
		if (
			!liveVideo.streaming_data?.dash_manifest_url &&
			!liveVideo.streaming_data?.hls_manifest_url
		) {
			throw new Error('No DASH or HLS manifest was provided for this live video');
		}

		video = liveVideo;
		rawPlayerResponse = livePlayerResponse;
	}

	assertPlayable(video);

	const { clientName, clientVersion } = innertube.session.context.client;
	console.debug('[PoToken] Preparing SABR playback', { videoId, clientName, clientVersion });

	// SABR starts only after this token exists, so the first media request
	// already carries an attestation for this video.
	const poToken = await mintPoTokenForVideo(videoId, refreshPoToken);
	const poTokenMintedAt = Date.now();

	let dashUri: string | undefined;

	if (video.streaming_data) {
		video.streaming_data.adaptive_formats = removeUnsupportedSabrFormats(
			video.streaming_data.adaptive_formats
		);
	}

	const adaptiveFormats: AdaptiveFormats[] = [];
	video.streaming_data?.adaptive_formats.forEach((format) => {
		adaptiveFormats.push({
			index: format.index_range?.start?.toString() || '',
			bitrate: format.bitrate?.toString() || '',
			init: format.init_range?.start?.toString() || '',
			url: format.url || '',
			itag: format.itag?.toString() || '',
			type: format.mime_type,
			clen: '',
			lmt: '',
			projectionType: 0,
			resolution: format.width && format.height ? `${format.height}p` : undefined,
			size: format.width && format.height ? `${format.width}x${format.height}` : undefined
		});
	});

	const isPostLiveDVR =
		!!video.basic_info.is_post_live_dvr ||
		(video.basic_info.is_live_content &&
			!!(video.streaming_data?.dash_manifest_url || video.streaming_data?.hls_manifest_url));

	if (video.streaming_data) {
		if (video.basic_info.is_live) {
			dashUri = video.streaming_data.dash_manifest_url
				? `${video.streaming_data.dash_manifest_url}/mpd_version/7`
				: video.streaming_data.hls_manifest_url;
		} else if (isPostLiveDVR) {
			dashUri = video.streaming_data.hls_manifest_url
				? video.streaming_data.hls_manifest_url
				: `${video.streaming_data.dash_manifest_url}/mpd_version/7`;
		} else {
			const manifest = await video.toDash({
				manifest_options: {
					is_sabr: true,
					include_thumbnails: false
				}
			});
			dashUri = `data:application/dash+xml;base64,${btoa(manifest)}`;
		}
	}

	const captions: Captions[] = [];
	video.captions?.caption_tracks?.forEach((caption) => {
		const url = new URL(caption.base_url);

		url.searchParams.set('potc', '1');
		url.searchParams.set('pot', poToken);
		url.searchParams.set('c', innertube.session.context.client.clientName);
		url.searchParams.set('fmt', 'vtt');

		url.searchParams.delete('xosf');

		captions.push({
			label: caption.name?.toString() || '',
			language_code: caption.language_code,
			url: url.toString(),
			autoGenerated: caption.kind === 'asr'
		});
	});

	return {
		dashUrl: dashUri,
		adaptiveFormats,
		captions,
		hlsUrl: video.streaming_data?.hls_manifest_url || undefined,
		ytjs: {
			innertube: innertube,
			video: video,
			clientPlaybackNonce: clientPlaybackNonce,
			rawApiResponse: rawPlayerResponse,
			playbackPoToken: poToken,
			playbackPoTokenMintedAt: poTokenMintedAt
		}
	};
}

export async function getVideoYTjs(videoId: string, refreshPoToken = false): Promise<VideoPlay> {
	const pageVideo = await getVideoPageYTjs(videoId, false);
	const playerData = await continueVideoPlayerYTjs(videoId, refreshPoToken);

	return {
		...pageVideo,
		dashUrl: playerData.dashUrl,
		adaptiveFormats: playerData.adaptiveFormats,
		captions: playerData.captions,
		hlsUrl: playerData.hlsUrl,
		ytjs: playerData.ytjs
	};
}

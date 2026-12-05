import type { VideoPlay } from '#lib/api/model';
import {
	SabrStreamingAdapter,
	type OnReloadPlayerResponseCb
} from 'googlevideo/sabr-streaming-adapter';
import type shaka from 'shaka-player/dist/shaka-player.ui';
import { ShakaPlayerAdapter } from './ShakaPlayerAdapter';
import { Constants, YT } from 'youtubei.js';
import { buildSabrFormat } from 'googlevideo/utils';
import { isUnrestrictedPlatform } from '#lib/backend';
import { mintPoTokenForVideo } from '#lib/api/youtubejs/video';
import { PlaybackPoTokenSession } from './poTokenSession';

const PLAYER_RELOAD_RETRIES = 3;
const PO_TOKEN_REFRESH_COOLDOWN_MS = 15_000;

function usesManifestPlayback(video: VideoPlay): boolean {
	const info = video.ytjs?.video;
	return !!(
		video.liveNow ||
		info?.basic_info.is_live ||
		info?.basic_info.is_post_live_dvr ||
		(info?.basic_info.is_live_content &&
			(info.streaming_data?.dash_manifest_url || info.streaming_data?.hls_manifest_url))
	);
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface SabrSession {
	refresh(): Promise<void>;
	dispose(): void;
	isBackingOff(): boolean;
}

export async function injectSabr(
	video: VideoPlay,
	player: shaka.Player,
	signal: AbortSignal,
	onSegmentActivity?: (active: boolean) => void
): Promise<SabrSession | null> {
	// Live and post-live DVR manifests go straight through Shaka. Do not
	// rewrite their media GETs into SABR/UMP POSTs or start SABR recovery.
	if (signal.aborted || !video.ytjs || !isUnrestrictedPlatform() || usesManifestPlayback(video))
		return null;

	const { innertube, playbackPoToken, playbackPoTokenMintedAt, video: videoInfo } = video.ytjs;
	let disposed = false;

	function checkActive() {
		signal.throwIfAborted();
		if (disposed) throw new DOMException('Playback ended', 'AbortError');
	}

	const tokenSession = new PlaybackPoTokenSession({
		videoId: video.videoId,
		initialToken: playbackPoToken,
		initialTokenMintedAt: playbackPoTokenMintedAt,
		mint: (forceRefresh) => mintPoTokenForVideo(video.videoId, forceRefresh),
		signal,
		refreshCooldownMs: PO_TOKEN_REFRESH_COOLDOWN_MS,
		log: (message, details) => {
			// Pending/rejected attestation must be visible at the default log level.
			const status = details?.status;
			const level = status === 2 || status === 3 ? 'warn' : status === 1 ? 'info' : 'debug';
			console[level](`[SABR] ${message}`, { videoId: video.videoId, ...details });
		}
	});

	async function refresh(): Promise<void> {
		try {
			await tokenSession.refresh();
		} catch (error) {
			if (tokenSession.isActive) console.warn('[SABR] Playback token refresh failed');
			throw error;
		}
	}

	const shakaPlayerAdapter = new ShakaPlayerAdapter(onSegmentActivity);

	const sabrAdapter = new SabrStreamingAdapter({
		playerAdapter: shakaPlayerAdapter,
		clientInfo: {
			osName: video.ytjs.innertube.session.context.client.osName,
			osVersion: video.ytjs.innertube.session.context.client.osVersion,
			clientName: parseInt(
				Constants.CLIENT_NAME_IDS[
					video.ytjs.innertube.session.context.client
						.clientName as keyof typeof Constants.CLIENT_NAME_IDS
				]
			),
			clientVersion: video.ytjs.innertube.session.context.client.clientVersion
		}
	});

	shakaPlayerAdapter.setStreamProtectionHandler((status) =>
		tokenSession.onStreamProtectionStatus(status).catch((error) => {
			if (tokenSession.isActive) console.warn('[SABR] Playback token refresh failed');
			throw error;
		})
	);
	shakaPlayerAdapter.setMediaDeliveredHandler((bytes) => tokenSession.onMediaDelivered(bytes));

	// Every SABR request carries the session's current token. While a
	// replacement is being minted, requests wait for it instead of reusing the
	// token that was just rejected.
	sabrAdapter.onMintPoToken(() => tokenSession.getTokenForRequest());

	const reloadPlayerResponse = async (
		reloadContext: Parameters<OnReloadPlayerResponseCb>[0]
	): Promise<void> => {
		checkActive();

		const reloadedInfo = await innertube.actions.execute('/player', {
			videoId: video.videoId,
			contentCheckOk: true,
			racyCheckOk: true,
			playbackContext: {
				contentPlaybackContext: {
					signatureTimestamp: innertube.session.player?.signature_timestamp
				},
				reloadPlaybackContext: reloadContext
			}
		});

		const parsedInfo = new YT.VideoInfo([reloadedInfo], innertube.actions, videoInfo.cpn);

		const streamingUrl = parsedInfo.streaming_data?.server_abr_streaming_url;
		if (!streamingUrl) {
			throw new Error('Reloaded player response did not include a SABR streaming URL');
		}

		const decipheredUrl = await innertube.session.player!.decipher(streamingUrl);
		if (!decipheredUrl) {
			throw new Error('Unable to decipher reloaded SABR streaming URL');
		}

		checkActive();
		sabrAdapter.setStreamingURL(decipheredUrl);

		const ustreamerConfig =
			parsedInfo.player_config?.media_common_config.media_ustreamer_request_config
				?.video_playback_ustreamer_config ??
			videoInfo.player_config?.media_common_config.media_ustreamer_request_config
				?.video_playback_ustreamer_config;

		if (ustreamerConfig) sabrAdapter.setUstreamerConfig(ustreamerConfig);
	};

	sabrAdapter.onReloadPlayerResponse(async (reloadContext) => {
		let lastError: unknown;

		for (let attempt = 0; attempt < PLAYER_RELOAD_RETRIES; attempt++) {
			try {
				await reloadPlayerResponse(reloadContext);
				return;
			} catch (error) {
				checkActive();
				lastError = error;
				console.warn(
					`[SABR] Failed to reload player response (attempt ${attempt + 1}/${PLAYER_RELOAD_RETRIES})`
				);

				if (attempt < PLAYER_RELOAD_RETRIES - 1) {
					await sleep(500 * (attempt + 1));
				}
			}
		}

		throw lastError instanceof Error ? lastError : new Error('Unable to reload player response');
	});

	if (videoInfo.streaming_data) {
		sabrAdapter.setStreamingURL(
			await video.ytjs.innertube.session.player!.decipher(
				videoInfo.streaming_data?.server_abr_streaming_url
			)
		);
		sabrAdapter.setUstreamerConfig(
			videoInfo.player_config?.media_common_config.media_ustreamer_request_config
				?.video_playback_ustreamer_config
		);
		sabrAdapter.setServerAbrFormats(videoInfo.streaming_data.adaptive_formats.map(buildSabrFormat));
	}

	if (signal.aborted) {
		sabrAdapter.dispose();
		return null;
	}
	sabrAdapter.attach(player);

	return {
		refresh,
		isBackingOff: () => shakaPlayerAdapter.isBackingOff(),
		dispose() {
			disposed = true;
			console.debug('[SABR] Session ended', tokenSession.diagnostics);
			tokenSession.dispose();
			sabrAdapter.dispose();
		}
	};
}

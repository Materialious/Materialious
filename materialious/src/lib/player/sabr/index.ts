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

const PLAYER_RELOAD_RETRIES = 3;
const PO_TOKEN_REFRESH_COOLDOWN_MS = 15_000;
// Status 2 is reported on every response while attestation is pending, so
// throttle the proactive refreshes it triggers (even failed ones).
const PENDING_REFRESH_INTERVAL_MS = 15_000;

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

	const { innertube, playbackPoToken, video: videoInfo } = video.ytjs;
	let poToken = playbackPoToken;
	let pendingMint: Promise<string> | undefined;
	let lastRefreshAt = 0;
	let disposed = false;

	function checkActive() {
		signal.throwIfAborted();
		if (disposed) throw new DOMException('Playback ended', 'AbortError');
	}

	async function mint(forceRefresh: boolean): Promise<string> {
		checkActive();
		if (pendingMint) return pendingMint;
		poToken = undefined;
		pendingMint = mintPoTokenForVideo(video.videoId, forceRefresh, innertube).then((token) => {
			checkActive();
			poToken = token;
			return token;
		});
		try {
			return await pendingMint;
		} finally {
			pendingMint = undefined;
		}
	}

	async function refresh(): Promise<void> {
		if (disposed || signal.aborted) return;
		if (pendingMint) {
			await pendingMint;
			return;
		}
		if (Date.now() - lastRefreshAt < PO_TOKEN_REFRESH_COOLDOWN_MS) return;

		try {
			await mint(true);
			lastRefreshAt = Date.now();
			console.debug('[SABR] Playback token refreshed locally');
		} catch (error) {
			if (!disposed && !signal.aborted) console.warn('[SABR] Playback token refresh failed');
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

	let lastProtectionStatus: number | undefined;
	let lastPendingRefreshAt = 0;
	shakaPlayerAdapter.setStreamProtectionHandler(async (status) => {
		if (status !== lastProtectionStatus) {
			console.debug('[SABR] Server stream protection status:', status);
			lastProtectionStatus = status;
		}
		if (status === 2) {
			const now = Date.now();
			if (now - lastPendingRefreshAt < PENDING_REFRESH_INTERVAL_MS) return;
			lastPendingRefreshAt = now;
			void refresh().catch(() => {});
		} else if (status === 3) {
			await refresh();
		}
	});

	sabrAdapter.onMintPoToken(async () => {
		checkActive();
		return pendingMint ?? poToken ?? mint(false);
	});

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
			poToken = undefined;
			sabrAdapter.dispose();
		}
	};
}

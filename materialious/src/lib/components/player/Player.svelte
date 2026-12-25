<script lang="ts">
	import { page } from '$app/state';
	import { getBestThumbnail } from '#lib/images';
	import { videoLength } from '#lib/numbers';
	import { generateChapterWebVTT, type ParsedDescription } from '#lib/description';
	import { Capacitor, SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core';
	import { bindAction } from '#lib/keybinds';
	import { MediaSession } from '@capgo/capacitor-media-session';
	import { AndroidPictureInPicture } from '#lib/android/plugins/androidPictureInPicture';
	import shaka from 'shaka-player/dist/shaka-player.ui';
	import { KeepAwake } from '@capgo/capacitor-keep-awake';
	import { SponsorBlock, type Category, type Segment } from 'sponsorblock-api';
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { get } from 'svelte/store';
	import { Slider } from 'melt/builders';
	import type { VideoPlay } from '#lib/api/model';
	import {
		autoSleepEnabledStore,
		autoSleepVideosStore,
		autoSleepMinutesStore,
		playerAlwaysLoopStore,
		playerAudioOnlyByDefault,
		playerAndroidAutoFullscreen,
		playerAndroidRotateOnTilt,
		playerAndroidLockOrientation,
		playerAndroidPauseOnNetworkChange,
		playerAndroidAutoPip,
		playerAndroidTvAllowOtherCodecs,
		playerAutoPlayStore,
		playerDefaultLanguage,
		playerDefaultPlaybackSpeed,
		playerPreferredVolumeStore,
		playerProxyVideosStore,
		playerSavePlaybackPositionStore,
		playerState,
		playerIsInWindowFullscreen,
		playerYouTubeJsFallback,
		playerYouTubeEmbedFallback,
		sleepTimerActiveStore,
		sponsorBlockCategoriesStore,
		sponsorBlockDisplayToastStore,
		sponsorBlockSegmentSubmissionsEnabledStore,
		sponsorBlockStore,
		sponsorBlockUrlStore
	} from '#lib/store';
	import { setStatusBarColor } from '#lib/theme/index';
	import { getVideoYTjs } from '#lib/api/youtubejs/video';
	import {
		goToNextVideo,
		goToPreviousVideo,
		hasNextVideo,
		restoreDefaultLanguage,
		restoreQualityPreference,
		toggleSubtitles
	} from '#lib/player/index';
	import { inactivityTracker } from '#lib/player/autoSleep';
	import { manifestDomainInclusion } from '#lib/player/manifest';
	import { injectSabr, type SabrSession } from '#lib/player/sabr/index';
	import { registerHlsTransmuxer } from '#lib/player/hls';
	import {
		isPermanentHttpError,
		PlaybackProgress,
		streamingRetryLimit
	} from '#lib/player/playbackErrors';
	import { addToast, toaster, type ToastData } from '#lib/components/Toast.svelte';
	import { getPublicEnv } from '#lib/env';
	import { isAndroidTv, isMobile } from '#lib/utils';
	import { isUnrestrictedPlatform, isYTBackend } from '#lib/backend';
	import { isOwnBackend } from '#lib/shared/index';
	import type { DraftSegment, SponsorBlockSubmissionReceipt } from '#lib/sponsorblock';
	import SponsorBlockSubmissionMenu from './settings/SponsorBlockSubmissionMenu.svelte';
	import Settings, { setActiveAudioTrack, setActiveVideoTrack } from './settings/Settings.svelte';
	import AutoSleepPrompt from './AutoSleepPrompt.svelte';
	import CaptionSettings from './settings/CaptionSettings.svelte';
	import Airplay from './settings/Airplay.svelte';
	import Pip from './settings/Pip.svelte';
	import FullscreenToggle from './settings/FullscreenToggle.svelte';
	import Timeline from './Timeline.svelte';
	import TouchControls from './TouchControls.svelte';
	import YouTubeEmbed from './YouTubeEmbed.svelte';
	import { Network, type ConnectionStatus } from '@capacitor/network';
	import { ScreenOrientation, type ScreenOrientationResult } from '@capacitor/screen-orientation';
	import { Motion } from '@capacitor/motion';
	import ClosedCaptions from './ClosedCaptions.svelte';
	import { getVideo, getVideoWatchHistory, updateWatchHistory } from '#lib/api/index';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';

	interface Props {
		data: { video: VideoPlay; content: ParsedDescription; playlistId: string | null };
		currentTime?: number;
		userManualSeeking?: boolean;
		isEmbed?: boolean;
		playerElement?: HTMLMediaElement | undefined;
		showControls?: boolean;
		// Android TV: keeps the control bar on screen while the page has focus inside it.
		holdControls?: boolean;
		playerIsPip?: boolean;
		// Lets the TV page reach the Shaka instance for its settings panel.
		onShakaPlayer?: (player: shaka.Player | undefined) => void;
		onYouTubeEmbedChange?: (active: boolean) => void;
		// Android TV: SponsorBlock segments, shared with the TV controls overlay.
		segments?: Segment[];
		// TV gets its own control overlay (TvControls) instead of the inline bar.
	}

	let {
		data,
		isEmbed = false,
		playerIsPip = false,
		playerElement = $bindable(undefined),
		currentTime = $bindable(0),
		userManualSeeking = $bindable(false),
		showControls = $bindable(false),
		holdControls = false,
		onShakaPlayer = undefined,
		onYouTubeEmbedChange = undefined,
		segments = $bindable([])
	}: Props = $props();

	// Keep a snapshot for the final save after the parent clears its player state.
	let historyVideo = untrack(() => data.video);

	let audioOnlyOverride = $state<{ videoId: string; value: boolean } | null>(null);
	let audioOnly = $derived(
		audioOnlyOverride?.videoId === data.video.videoId
			? audioOnlyOverride.value
			: $playerAudioOnlyByDefault
	);

	$effect(() => {
		const videoId = data.video.videoId;
		if (
			untrack(() => audioOnlyOverride) !== null &&
			untrack(() => audioOnlyOverride?.videoId) !== videoId
		) {
			audioOnlyOverride = null;
		}
	});

	let segmentManualSkip: Segment | undefined = $state();
	let draftSegments: DraftSegment[] = $state([]);
	let draftSegmentStartTime: number | undefined = $state(undefined);
	let selectedDraftSegmentIndex: number | undefined = $state(undefined);
	let submittingDraftSegments = $state(false);
	let pendingSponsorBlockSubmission: SponsorBlockSubmissionReceipt | undefined =
		$state.raw(undefined);
	let draftVideoID: string | undefined;

	$effect(() => {
		// Drafts and receipts belong to a single video, never the next one.
		const videoID = data.video.videoId;
		if (draftVideoID === videoID) return;
		draftVideoID = videoID;
		draftSegments = [];
		draftSegmentStartTime = undefined;
		selectedDraftSegmentIndex = undefined;
		pendingSponsorBlockSubmission = undefined;
		submittingDraftSegments = false;
	});

	$effect(() => {
		if (!$sponsorBlockSegmentSubmissionsEnabledStore) {
			draftSegments = [];
			draftSegmentStartTime = undefined;
			selectedDraftSegmentIndex = undefined;
			pendingSponsorBlockSubmission = undefined;
			submittingDraftSegments = false;
		}
	});

	let watchProgressInterval: ReturnType<typeof setInterval>;
	let keepAwakeSupported = $state(false);

	async function requestKeepAwake() {
		if (!keepAwakeSupported) return;
		try {
			await KeepAwake.keepAwake();
		} catch {
			// Continue regardless
		}
	}

	async function onVisibilityChange() {
		if (isDestroyed || document.visibilityState !== 'visible') return;
		if (playerElement && !playerElement.paused) await requestKeepAwake();
	}

	async function releaseKeepAwake() {
		if (!keepAwakeSupported) return;
		try {
			await KeepAwake.allowSleep();
		} catch {
			// Continue regardless
		}
	}

	type PlaybackErrorSource = 'sabr' | 'invidious' | 'youtubejs' | 'youtubeEmbed' | 'unknown';

	interface PlaybackError {
		source: PlaybackErrorSource;
		detail?: string;
	}

	let playbackError = $state<PlaybackError | null>(null);
	let youtubeJsFallbackAttemptedFor: string | null = null;
	let isRetryingPlayback = $state(false);
	let localFallbackInProgress = $state(false);
	let embedAttempted = false;
	// Set when the user presses Retry. The error is shown once first; only a
	// failed user retry falls back to the YouTube embed automatically. Stays set
	// until the video really plays, as segments can still fail after loading.
	let userRetryPending = false;
	let embed = $state<{ startTime: number; autoplay: boolean }>();
	let embedUnload: Promise<void> | undefined;
	let embedSeek: ((seconds: number) => void) | undefined;
	let embedCurrentTime = 0;
	let embedHasProgress = false;

	let player: shaka.Player;
	let isDestroyed = false;
	let autoSleepPrompt: AutoSleepPrompt | undefined = $state();
	let youtubeEmbed: YouTubeEmbed | undefined = $state();
	let loadController: AbortController | undefined;
	let sabrAdapter: SabrSession | null = null;
	let sabrSegmentActive = false;
	let sabrSegmentActivityAt = 0;
	let playerLoadedListenerAdded = false;
	let sponsorSkipListenerAdded = false;
	let sponsorSkipRequestID = 0;

	const STALL_CHECK_INTERVAL_MS = 1_000;
	const IDLE_SABR_STALL_TIMEOUT_MS = 2_000;
	const STALL_TIMEOUT_MS = 12_000;
	const MAX_STALL_RECOVERY_ATTEMPTS = 3;
	const PERMANENT_ERROR_WINDOW_MS = 30_000;

	let stallWatchdogInterval: ReturnType<typeof setInterval> | undefined;
	let stallWatchdogLastTime = 0;
	let stallWatchdogLastProgress = Date.now();
	let stallRecoveryAttempts = 0;
	let stallRecoveryInProgress = false;
	let lastStallRecoveryAt = 0;

	let streamingFailureRetries = 0;
	let streamingFailureRetryTimer: ReturnType<typeof setTimeout> | undefined;
	let lastStreamingFailureAt = 0;
	let lastHandledPermanentErrorAt: number | undefined;
	// Also set while a new stream is being prepared, to ignore late errors from
	// the one it replaces.
	let streamingFailureExhausted = false;
	let sabrSessionRecoveryAttempted = false;
	let stallRecoveryExhausted = false;

	let androidInitialNetworkStatus: ConnectionStatus | undefined;
	let androidOriginalOrigination: ScreenOrientationResult | undefined;

	let playerContainer: HTMLElement;
	let playerCurrentPlaybackState = $state(false);
	let playerMaxKnownTime = $state(data.video.lengthSeconds);
	// Position a pending player.load() will start at. Until that load finishes,
	// the media element still reports 0, which recovery and history saving
	// must not mistake for the playback position.
	let pendingStartTime: number | undefined;
	// Whether the media element belongs to the current stream, and whether that
	// stream has really played.
	let streamLoaded = false;
	let playbackAdvanced = false;
	const playbackProgress = new PlaybackProgress();
	let playerIsStarting = $state(true);
	let playerIsBuffering = $state(false);
	let playerVolume = $state($playerPreferredVolumeStore);
	let playerVideoEndTimePretty: string = $state('');
	let playerIsFullscreen = $state(false);
	let playerInitalInteract = $state(true);
	let isAndroidPictureInPicture = $state(false);
	let pictureInPictureListener: { remove: () => Promise<void> } | undefined;
	let networkListener: { remove: () => Promise<void> } | undefined;
	// Set while auto fullscreen is waiting for the video's dimensions.
	let pendingAutoFullscreen: (() => void) | undefined;

	const playerVolumeSlider = new Slider({
		onValueChange: (volumeToSet) => {
			if (!playerElement) return;
			showPlayerUI();
			playerElement.volume = volumeToSet;
		},
		value: () => playerVolume,
		max: 1,
		min: 0,
		step: 0.01
	});

	function saveVolumePreference() {
		if (!playerElement) return;
		playerVolume = playerElement.volume;
		playerPreferredVolumeStore.set(playerElement.volume);
	}

	function restoreVolumePreference() {
		if (!playerElement) return;
		playerElement.volume = $playerPreferredVolumeStore;
		playerVolume = playerElement.volume;
	}

	function adjustVolume(change: number) {
		if (!playerElement) {
			return;
		}

		const volume = Math.round(playerElement.volume * 100) + change;
		playerElement.volume = Math.max(0, Math.min(100, volume)) / 100;
		showPlayerUI();
		return false;
	}

	$effect(() => {
		const automaticPipEnabled = $playerAndroidAutoPip;
		if (Capacitor.getPlatform() === 'android') {
			AndroidPictureInPicture.setAutoPipEnabled({ enabled: automaticPipEnabled });
		}
	});

	let unbindKeys: (() => void)[] = [];

	function bindPlayerAction(...args: Parameters<typeof bindAction>) {
		// onMount is async; don't bind if the player was destroyed meanwhile.
		if (!isDestroyed) unbindKeys.push(bindAction(...args));
	}

	onMount(() => inactivityTracker.recordVideoStart());

	onMount(() => {
		// Android TV reserves arrow keys for remote-control navigation.
		if (isAndroidTv()) {
			return;
		}

		bindPlayerAction('volumeUp', () => adjustVolume(5));
		bindPlayerAction('volumeDown', () => adjustVolume(-5));
	});

	// Toasts are global, so SponsorBlock ones are tracked here to keep them on the video page.
	let sponsorToastIds: string[] = [];
	let manualSkipToast: { segmentUUID: string; id: string } | undefined;

	function addSponsorToast(toastData: ToastData): string {
		const { id } = addToast({ data: toastData });
		sponsorToastIds.push(id);
		return id;
	}

	function clearManualSkip() {
		segmentManualSkip = undefined;
		if (manualSkipToast) toaster.removeToast(manualSkipToast.id);
		manualSkipToast = undefined;
	}

	function dismissSponsorToasts() {
		sponsorToastIds.forEach((id) => toaster.removeToast(id));
		sponsorToastIds = [];
		manualSkipToast = undefined;
	}

	$effect(() => {
		// The mini player keeps playing on other pages; its toasts must not follow it.
		if (playerIsPip) untrack(dismissSponsorToasts);
	});

	function skipSegment(segment: Segment) {
		const position = embed ? embedCurrentTime : playerElement?.currentTime;
		if (position === undefined || position < segment.startTime || position > segment.endTime)
			return;
		if (embed) {
			if (!embedSeek) return;
			embedSeek(segment.endTime + 1);
		} else if (playerElement) {
			if (Math.round(position) >= Math.round(playerElement.duration)) return;
			playerElement.currentTime = segment.endTime + 1;
		}
		clearManualSkip();
		if (!playerIsPip && !get(sponsorBlockDisplayToastStore)) {
			addSponsorToast({ text: `${$_('skipping')} ${segment.category}` });
		}
	}

	function checkSponsorSegment(position: number) {
		if (!$sponsorBlockStore || !$sponsorBlockCategoriesStore) return;
		const segment = segments.find(({ startTime, endTime, category }) => {
			const trigger = $sponsorBlockCategoriesStore[category];
			return (
				(trigger === 'automatic' || trigger === 'manual') &&
				position >= startTime &&
				position <= endTime
			);
		});
		if (!segment) {
			clearManualSkip();
			return;
		}

		const trigger = $sponsorBlockCategoriesStore[segment.category];
		if (trigger === 'automatic') {
			skipSegment(segment);
		} else if (trigger === 'manual') {
			if (segmentManualSkip?.UUID !== segment.UUID) {
				clearManualSkip();
				segmentManualSkip = segment;
			}
			// Checked separately so returning from the mini player mid-segment still offers the skip.
			if (!playerIsPip && manualSkipToast?.segmentUUID !== segment.UUID) {
				manualSkipToast = {
					segmentUUID: segment.UUID,
					id: addSponsorToast({
						text: `${$_('upcomingSegment')} ${segment.category}`,
						action: { action: () => skipSegment(segment), text: $_('skip') }
					})
				};
			}
		}
	}

	async function setupSponsorSkip() {
		if (
			isDestroyed ||
			!$sponsorBlockUrlStore ||
			!$sponsorBlockCategoriesStore ||
			!$sponsorBlockStore
		)
			return;
		const categories = Object.keys($sponsorBlockCategoriesStore) as Category[];
		if (!categories.length) return;

		const videoId = data.video.videoId;
		const requestID = ++sponsorSkipRequestID;
		try {
			const sponsorBlock = new SponsorBlock('', { baseURL: $sponsorBlockUrlStore });
			const fetched = await sponsorBlock.getSegments(videoId, categories);
			if (isDestroyed || data.video.videoId !== videoId || requestID !== sponsorSkipRequestID)
				return;
			segments = fetched;
		} catch (error) {
			console.error('Sponsorskip errored with:', error);
		}

		if (isDestroyed || sponsorSkipListenerAdded || !playerElement) return;
		sponsorSkipListenerAdded = true;
		playerElement.addEventListener('timeupdate', () => {
			if (playerElement && !embed) checkSponsorSegment(playerElement.currentTime);
		});
	}

	function timeFromUrl(): number | undefined {
		const value = page.url.searchParams.get('time') ?? page.url.searchParams.get('t');
		if (value === null || value.trim() === '') return undefined;
		const time = Number(value);
		return Number.isFinite(time) && time >= 0 ? time : undefined;
	}

	$effect(() => {
		const time = timeFromUrl();
		if (time !== undefined && playerElement) playerElement.currentTime = time;
	});

	function toggleFullscreen() {
		if (Capacitor.getPlatform() === 'android' && $playerIsInWindowFullscreen) {
			playerIsInWindowFullscreen.set(false);
		} else if (document.fullscreenElement) {
			document.exitFullscreen();
			playerIsFullscreen = false;
		} else {
			playerContainer.requestFullscreen();
			playerIsFullscreen = true;
		}
	}

	function toggleInWindowFullscreen() {
		playerIsInWindowFullscreen.update((v) => !v);
	}

	function isRetryableStreamingError(error: shaka.util.Error): boolean {
		if (!error) return false;

		// Aborted operations are intentional (seek/teardown) and must not
		// trigger recovery.
		if (error.code === shaka.util.Error.Code.OPERATION_ABORTED) return false;

		if (error.severity === shaka.util.Error.Severity.RECOVERABLE) return true;

		return (
			error.category === shaka.util.Error.Category.NETWORK ||
			error.code === shaka.util.Error.Code.SEGMENT_MISSING ||
			error.code === shaka.util.Error.Code.MEDIA_SOURCE_OPERATION_FAILED
		);
	}

	function currentPlaybackErrorSource(): PlaybackErrorSource {
		if (sabrAdapter) return 'sabr';
		if (data.video.fallbackPatch === 'youtubejs') return 'youtubejs';
		return 'invidious';
	}

	function playbackErrorMessage(source: PlaybackErrorSource): string {
		switch (source) {
			case 'sabr':
				return $_('player.playbackErrorSabr');
			case 'invidious':
				return $_('player.playbackErrorInvidious');
			case 'youtubejs':
				return $_('player.playbackErrorYoutubeJs');
			case 'youtubeEmbed':
				return $_('player.youtubeEmbedUnavailable');
			default:
				return $_('player.playbackErrorUnknown');
		}
	}

	function errorDetail(error: unknown): string | undefined {
		if (error === undefined || error === null) return undefined;

		if (typeof error === 'string') return error;

		if (error instanceof Error) {
			return error.message || error.name;
		}

		if (typeof error === 'object') {
			const shakaError = error as { category?: unknown; code?: unknown; message?: unknown };
			const message = typeof shakaError.message === 'string' ? shakaError.message : undefined;
			const code = [shakaError.category, shakaError.code]
				.filter((value) => value !== undefined && value !== null)
				.join(' / ');

			if (message || code) {
				return [code, message].filter(Boolean).join(' - ');
			}

			try {
				return JSON.stringify(error);
			} catch {
				// Continue with String() below
			}
		}

		return String(error);
	}

	function canUseLocalFallback(): boolean {
		return (
			($playerYouTubeJsFallback || $playerYouTubeEmbedFallback) &&
			isUnrestrictedPlatform() &&
			!isYTBackend() &&
			!data.video.playbackUnavailable &&
			data.video.fallbackPatch !== 'youtubejs' &&
			youtubeJsFallbackAttemptedFor !== data.video.videoId
		);
	}

	/**
	 * Surfaces a playback failure on the player itself so the user always sees
	 * why the video will not play and can retry instead of the whole app
	 * crashing on an unhandled rejection.
	 */
	function reportPlaybackError(source: PlaybackErrorSource, error: unknown) {
		if (isDestroyed || embed || (localFallbackInProgress && source === 'invidious')) return;
		if (source === 'sabr') {
			const code = error instanceof shaka.util.Error ? error.code : undefined;
			console.error('[Player] SABR playback failed', { code });
		} else {
			console.error(`[Player] ${source} playback failed:`, error);
		}

		// Stop all automatic recovery loops; the user is now in control.
		streamingFailureExhausted = true;
		stallRecoveryExhausted = true;

		if (streamingFailureRetryTimer) {
			clearTimeout(streamingFailureRetryTimer);
			streamingFailureRetryTimer = undefined;
		}

		stopStallWatchdog();

		playbackError = {
			source,
			detail:
				source === 'sabr'
					? error instanceof shaka.util.Error
						? String(error.code)
						: undefined
					: errorDetail(error)
		};

		if (
			source !== 'youtubejs' &&
			source !== 'sabr' &&
			source !== 'youtubeEmbed' &&
			canUseLocalFallback()
		) {
			youtubeJsFallbackAttemptedFor = data.video.videoId;
			localFallbackInProgress = true;
			void reloadVideo(undefined, true)
				.catch((error) => reportPlaybackError('youtubejs', error))
				.finally(() => {
					localFallbackInProgress = false;
				});
			return;
		}

		if (
			$playerYouTubeEmbedFallback &&
			userRetryPending &&
			!embedAttempted &&
			source !== 'youtubeEmbed'
		) {
			startEmbed();
		}
	}

	function canEmbed(): boolean {
		return /^[a-zA-Z0-9_-]{11}$/.test(data.video.videoId);
	}

	function startEmbed() {
		if (!canEmbed()) return;
		embedAttempted = true;
		userRetryPending = false;
		playbackError = null;
		const startTime = data.video.liveNow ? 0 : (timeFromUrl() ?? playbackPosition());
		embedCurrentTime = startTime;
		embedHasProgress = false;
		streamLoaded = false;
		embed = { startTime, autoplay: playerElement?.paused === false || $playerAutoPlayStore };
		onYouTubeEmbedChange?.(true);
		clearManualSkip();
		loadController?.abort();
		sabrAdapter?.dispose();
		sabrAdapter = null;
		playerElement?.pause();
		embedUnload = player?.unload().catch(() => {});
		if (!watchProgressInterval && !data.video.liveNow) {
			watchProgressInterval = setInterval(savePlayerbackHistory, 60_000);
		}
		void setupSponsorSkip();
	}

	function handleEmbedError(code?: number) {
		pendingStartTime = embedCurrentTime;
		embed = undefined;
		onYouTubeEmbedChange?.(false);
		embedSeek = undefined;
		reportPlaybackError('youtubeEmbed', code === undefined ? undefined : String(code));
	}

	function handleEmbedEnded() {
		if (playerElement?.loop && embedSeek) {
			embedSeek(0);
			return;
		}
		void autoplayNextVideo();
	}

	// A manual sleep timer already decides when playback stops.
	const autoSleepActive = $derived($autoSleepEnabledStore && !$sleepTimerActiveStore);

	function hasAutoplayedTooLong() {
		return autoSleepActive && inactivityTracker.reachedVideos($autoSleepVideosStore);
	}

	async function autoplayNextVideo() {
		if (hasAutoplayedTooLong()) {
			const hasNext = await hasNextVideo(data.video, data.playlistId);
			if (isDestroyed) return;
			// Loading the playlist takes a moment, in which the user may have come back.
			if (hasNext && hasAutoplayedTooLong()) {
				autoSleepPrompt?.show(autoplayNextVideo);
				return;
			}
		}

		inactivityTracker.recordAutoplay();
		await goToNextVideo(data.video, data.playlistId);
	}

	/** Runs while playing, so time spent paused never opens the prompt. */
	function pauseWhenInactive() {
		if (!autoSleepActive || !inactivityTracker.reachedMinutes($autoSleepMinutesStore)) return;

		if (embed) {
			youtubeEmbed?.pause();
			autoSleepPrompt?.show(() => youtubeEmbed?.play());
		} else if (playerElement && !playerElement.paused && !playerElement.ended) {
			playerElement.pause();
			autoSleepPrompt?.show(() => playerElement?.play());
		}
	}

	function onPointerMove(event: PointerEvent) {
		// Browsers also report moves when the page shifts under a resting cursor.
		if (event.movementX !== 0 || event.movementY !== 0) inactivityTracker.recordInteraction();
	}

	function onWindowBlur() {
		// Clicks inside the YouTube embed are only visible as focus moving into it.
		// On TV the embed is focused automatically, so that says nothing there.
		if (!isAndroidTv() && document.activeElement instanceof HTMLIFrameElement) {
			inactivityTracker.recordInteraction();
		}
	}

	/** Media keys and notification buttons don't reach the page as input events. */
	function asInteraction<Args extends unknown[]>(action: (...args: Args) => unknown) {
		return (...args: Args) => {
			inactivityTracker.recordInteraction();
			void action(...args);
		};
	}

	function recoverSabrSession(error: shaka.util.Error): boolean {
		if (currentPlaybackErrorSource() !== 'sabr') return false;
		if (stallRecoveryInProgress) return true;
		if (sabrSessionRecoveryAttempted) return false;

		// Segment retries reuse the current SABR URL and playback response. If
		// that session has expired, fetch fresh YouTube.js playback data once.
		sabrSessionRecoveryAttempted = true;
		streamingFailureExhausted = true;
		console.warn('[Player] Streaming retries exhausted; rebuilding the SABR session', {
			code: error.code
		});
		void reloadVideo(playbackPosition(), true);
		return true;
	}

	function scheduleStreamingRetry(error: shaka.util.Error) {
		if (isDestroyed || embed || error?.code === shaka.util.Error.Code.OPERATION_ABORTED) return;
		if (sabrAdapter) console.warn('[Player] SABR streaming request failed', { code: error.code });
		else console.error('Streaming failure:', error);

		// Once we have handed control back to the user, or are rebuilding the
		// stream, do not stack up more retries/toasts until it is reloaded.
		if (streamingFailureExhausted) return;

		if (!isRetryableStreamingError(error)) {
			if (recoverSabrSession(error)) return;
			reportPlaybackError(currentPlaybackErrorSource(), error);
			return;
		}

		const now = Date.now();
		if (streamingFailureRetries > 0 && now - lastStreamingFailureAt > 30_000) {
			streamingFailureRetries = 0;
		}
		lastStreamingFailureAt = now;

		const retryLimit = streamingRetryLimit(error, data.video.liveNow);

		// A retry is already scheduled; let it run instead of stacking them up.
		if (streamingFailureRetryTimer && retryLimit > 0) return;

		if (streamingFailureRetries >= retryLimit) {
			if (streamingFailureRetryTimer) {
				clearTimeout(streamingFailureRetryTimer);
				streamingFailureRetryTimer = undefined;
			}
			if (recoverSabrSession(error)) return;
			reportPlaybackError(currentPlaybackErrorSource(), error);
			return;
		}

		streamingFailureRetries++;
		const delay = Math.min(1000 * 2 ** (streamingFailureRetries - 1), 10_000);

		streamingFailureRetryTimer = setTimeout(() => {
			streamingFailureRetryTimer = undefined;
			if (isDestroyed || !player) return;

			try {
				if (!player.retryStreaming(0)) {
					if (recoverSabrSession(error)) return;
					reportPlaybackError(currentPlaybackErrorSource(), error);
				}
			} catch (retryError) {
				reportPlaybackError(currentPlaybackErrorSource(), retryError);
			}
		}, delay);
	}

	/** Stops Shaka's own retries of requests that cannot succeed. */
	function handleNetworkRetry(event: Event) {
		const { error } = event as Event & { error?: unknown };
		if (isPermanentHttpError(error)) event.preventDefault();
	}

	/**
	 * After a refused segment Shaka works through the other qualities, backing
	 * off longer each time. One refusal may only affect that quality; a second
	 * one means the whole source is bad, so switch if there is something better.
	 */
	function handleRefusedVariant(error: shaka.util.Error) {
		if (streamingFailureExhausted || data.video.liveNow || !isPermanentHttpError(error)) return;

		const now = Date.now();
		const previous = lastHandledPermanentErrorAt;
		lastHandledPermanentErrorAt = now;
		if (previous === undefined || now - previous > PERMANENT_ERROR_WINDOW_MS) return;

		if (recoverSabrSession(error)) return;
		if (canUseLocalFallback()) reportPlaybackError(currentPlaybackErrorSource(), error);
	}

	function handlePlayerError(event: Event) {
		const error = (event as CustomEvent).detail as shaka.util.Error;
		if (isDestroyed || embed || error?.code === shaka.util.Error.Code.OPERATION_ABORTED) return;
		if (error?.handled) {
			handleRefusedVariant(error);
			return;
		}
		if (sabrAdapter) console.warn('[Player] SABR error', { code: error.code });
		else console.error('Player error:', error);

		if (error?.severity !== shaka.util.Error.Severity.CRITICAL) return;
		if (isRetryableStreamingError(error)) {
			// Shaka emits this event before failureCallback. In particular, token
			// request-filter failures are marked CRITICAL even when retryable.
			scheduleStreamingRetry(error);
			event.preventDefault();
			return;
		}
		if (streamingFailureExhausted) return;
		reportPlaybackError(currentPlaybackErrorSource(), error);
	}

	function startStallWatchdog() {
		if (isDestroyed) return;
		if (stallWatchdogInterval) clearInterval(stallWatchdogInterval);

		stallWatchdogLastTime = playerElement?.currentTime ?? 0;
		stallWatchdogLastProgress = Date.now();
		stallWatchdogInterval = setInterval(checkForStall, STALL_CHECK_INTERVAL_MS);
	}

	function stopStallWatchdog() {
		if (stallWatchdogInterval) clearInterval(stallWatchdogInterval);
		stallWatchdogInterval = undefined;
	}

	function checkForStall() {
		if (
			isDestroyed ||
			!player ||
			!playerElement ||
			stallRecoveryInProgress ||
			stallRecoveryExhausted ||
			streamingFailureExhausted
		)
			return;

		if (playerElement.paused || playerElement.seeking || playerElement.ended) {
			stallWatchdogLastProgress = Date.now();
			return;
		}

		if (document.visibilityState !== 'visible' || navigator.onLine === false) {
			stallWatchdogLastProgress = Date.now();
			return;
		}

		if (sabrAdapter?.isBackingOff()) {
			stallWatchdogLastProgress = Date.now();
			return;
		}

		const now = Date.now();
		const currentTime = playerElement.currentTime;

		if (Math.abs(currentTime - stallWatchdogLastTime) > 0.05) {
			stallWatchdogLastTime = currentTime;
			stallWatchdogLastProgress = now;

			if (now - lastStallRecoveryAt > 10_000) {
				stallRecoveryAttempts = 0;
			}
			return;
		}

		const idleSabr =
			!!sabrAdapter &&
			(player.isBuffering() ||
				playerIsBuffering ||
				playerElement.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) &&
			!sabrSegmentActive;
		const lastProgress = idleSabr
			? Math.max(stallWatchdogLastProgress, sabrSegmentActivityAt)
			: stallWatchdogLastProgress;
		if (now - lastProgress < (idleSabr ? IDLE_SABR_STALL_TIMEOUT_MS : STALL_TIMEOUT_MS)) return;

		void recoverFromStall(idleSabr);
	}

	async function recoverFromStall(idleSabr = false) {
		if (isDestroyed || !player || !playerElement) return;
		const videoId = data.video.videoId;

		stallRecoveryInProgress = true;
		stallRecoveryAttempts++;
		lastStallRecoveryAt = Date.now();
		stallWatchdogLastProgress = Date.now();

		console.warn(`[Player] Playback stalled, recovery attempt ${stallRecoveryAttempts}`);

		try {
			if (
				!playbackAdvanced &&
				currentPlaybackErrorSource() === 'invidious' &&
				canUseLocalFallback()
			) {
				// Never played at all; more attempts at this source only add waiting.
				reportPlaybackError('invidious', new Error('Playback stalled'));
			} else if (!idleSabr && stallRecoveryAttempts === 1) {
				// Refresh attestation/PoToken first, then let Shaka refetch.
				await sabrAdapter?.refresh();
				if (isDestroyed || data.video.videoId !== videoId) return;
				player.retryStreaming(0);
			} else if (stallRecoveryAttempts < MAX_STALL_RECOVERY_ATTEMPTS) {
				// Shaka only retries streams with a pending error. Rebuild an idle
				// session immediately so a silent SABR stall can resume.
				await reloadVideo(playbackPosition());
			} else {
				reportPlaybackError(currentPlaybackErrorSource(), new Error('Playback stalled'));
			}
		} catch (error) {
			if (isDestroyed || data.video.videoId !== videoId) return;
			console.error('[Player] Stall recovery failed:', error);
			// Keep the next watchdog attempt available after a transient mint failure.
			if (stallRecoveryAttempts >= MAX_STALL_RECOVERY_ATTEMPTS) {
				reportPlaybackError(currentPlaybackErrorSource(), error);
			}
		} finally {
			stallRecoveryInProgress = false;
			stallWatchdogLastProgress = Date.now();
			stallWatchdogLastTime = playerElement?.currentTime ?? 0;
		}
	}

	async function loadVideo(resumeTime?: number) {
		if (isDestroyed || embed) return;
		if (data.video.playbackUnavailable) {
			reportPlaybackError('unknown', data.video.playbackFailureReason);
			return;
		}
		if (!player) {
			reportPlaybackError('unknown', new Error('Browser not supported for playback'));
			return;
		}
		stopStallWatchdog();
		loadController?.abort();
		const controller = new AbortController();
		loadController = controller;
		sabrSegmentActive = false;
		sabrSegmentActivityAt = 0;
		streamLoaded = false;
		playbackAdvanced = false;
		playbackProgress.reset();
		// Keep a known resume position through SABR setup so recovery that
		// runs before player.load() finishes resumes there, not at 0.
		pendingStartTime = data.video.liveNow ? undefined : resumeTime;
		// A new stream is being loaded; discard any pending retry from the
		// previous one and give streaming failures a fresh budget.
		if (streamingFailureRetryTimer) {
			clearTimeout(streamingFailureRetryTimer);
			streamingFailureRetryTimer = undefined;
		}
		streamingFailureRetries = 0;
		lastStreamingFailureAt = 0;
		lastHandledPermanentErrorAt = undefined;
		streamingFailureExhausted = true;

		if (sabrAdapter) {
			sabrAdapter.dispose();
			sabrAdapter = null;
		}

		try {
			const adapter = await injectSabr(data.video, player, controller.signal, (active) => {
				if (controller.signal.aborted) return;
				sabrSegmentActive = active;
				sabrSegmentActivityAt = Date.now();
			});
			if (controller.signal.aborted) {
				adapter?.dispose();
				return;
			}
			sabrAdapter = adapter;
		} catch (error) {
			if (controller.signal.aborted) return;
			reportPlaybackError('sabr', error);
			return;
		}

		if (data.video.fallbackPatch === 'youtubejs' && !isYTBackend()) {
			addToast({ data: { text: $_('player.youtubeJsFallBack') } });
		}

		setupSponsorSkip();

		if (!playerLoadedListenerAdded) {
			playerLoadedListenerAdded = true;

			player.addEventListener('loaded', () => {
				restoreQualityPreference(player);
				restoreDefaultLanguage(player);

				setActiveAudioTrack(player);
				setActiveVideoTrack(player);

				if ($playerAutoPlayStore) playerElement?.play();
			});
		}

		try {
			if (!data.video.liveNow) {
				if (watchProgressInterval) {
					clearInterval(watchProgressInterval);
				}
				// Auto save watch progress every minute.
				watchProgressInterval = setInterval(() => savePlayerbackHistory(), 60000);

				let dashUrl: string;

				// Due to CORs issues with redirects, hosted instances of Materialious
				// dirctly provide the companion instance
				// while clients can just use the reirect provided by Invidious' API
				if (
					data.video.fallbackPatch !== 'youtubejs' &&
					getPublicEnv('DEFAULT_COMPANION_INSTANCE')
				) {
					dashUrl = `${getPublicEnv('DEFAULT_COMPANION_INSTANCE')}/api/manifest/dash/id/${data.video.videoId}`;
				} else {
					if (!data.video.dashUrl) {
						reportPlaybackError(
							currentPlaybackErrorSource(),
							new Error(
								data.video.playbackFailureReason ?? 'No DASH manifest was provided for this video'
							)
						);
						return;
					}
					dashUrl = data.video.dashUrl;
				}

				if (!data.video.fallbackPatch && (!isUnrestrictedPlatform() || $playerProxyVideosStore)) {
					dashUrl += '?local=true';
				}

				if (
					(Capacitor.getPlatform() === 'android' ||
						(isOwnBackend() && Capacitor.getPlatform() === 'web')) &&
					$playerProxyVideosStore &&
					!data.video.fallbackPatch
				) {
					dashUrl = await manifestDomainInclusion(dashUrl);
				}

				const startTime = resumeTime ?? (await getPlaybackHistory());
				if (controller.signal.aborted) return;
				pendingStartTime = startTime;
				streamingFailureExhausted = false;
				await player.load(dashUrl, startTime);
				if (!controller.signal.aborted) streamLoaded = true;

				if (data.content.timestamps) {
					try {
						player.addChaptersTrack(
							`data:text/vtt;base64,${btoa(generateChapterWebVTT(data.content.timestamps, playerMaxKnownTime))}`,
							get(playerDefaultLanguage)
						);
					} catch {
						// Continue regardless
					}
				}
			} else {
				if (data.video.fallbackPatch === 'youtubejs') {
					if (!data.video.dashUrl) {
						reportPlaybackError(
							'youtubejs',
							new Error(
								data.video.playbackFailureReason ?? 'No DASH manifest was provided for this video'
							)
						);
						return;
					}
					streamingFailureExhausted = false;
					await player.load(data.video.dashUrl);
				} else {
					if (!data.video.hlsUrl) {
						reportPlaybackError(
							'invidious',
							new Error(
								data.video.playbackFailureReason ??
									'No HLS manifest was provided for this live video'
							)
						);
						return;
					}
					streamingFailureExhausted = false;
					await player.load(data.video.hlsUrl + '?local=true');
				}
				if (!controller.signal.aborted) streamLoaded = true;
			}
		} catch (error) {
			if (controller.signal.aborted) return;
			reportPlaybackError(currentPlaybackErrorSource(), error);
			return;
		}

		// A segment can fail before load() resolves; recovery is then under way.
		if (controller.signal.aborted || streamingFailureExhausted) return;
		if ($playerDefaultPlaybackSpeed && playerElement) {
			playerElement.playbackRate = $playerDefaultPlaybackSpeed;
		}

		// The stream is loaded; clear any previous error and resume normal
		// recovery behaviour. Whether it really plays is tracked separately.
		playbackError = null;
		stallRecoveryExhausted = false;
		startStallWatchdog();
	}

	async function reloadVideo(resumeTime?: number, forceYoutubeJs = false) {
		if (isDestroyed) return;
		const videoId = data.video.videoId;
		// A reload triggered by the user (or the initial fallback) should also
		// reset the stall recovery budget; an internal stall recovery must keep
		// it so that we can escalate instead of looping forever.
		if (resumeTime === undefined) {
			stallRecoveryAttempts = 0;
			stallRecoveryExhausted = false;
			sabrSessionRecoveryAttempted = false;
		}

		const targetTime = resumeTime ?? playbackPosition();
		const wasPlaying = playerElement ? !playerElement.paused : false;
		const source = currentPlaybackErrorSource();
		const refreshPoToken = resumeTime !== undefined && source === 'sabr';

		try {
			const video =
				forceYoutubeJs || data.video.fallbackPatch === 'youtubejs' || !!data.video.ytjs
					? await getVideoYTjs(videoId, refreshPoToken)
					: await getVideo(videoId);
			if (isDestroyed || embed || data.video.videoId !== videoId) return;
			data.video = video;
			// The previous data may be a placeholder (lengthSeconds 0) from a
			// failed page load; take the real length from the fresh response.
			if (!video.liveNow && video.lengthSeconds > 0) playerMaxKnownTime = video.lengthSeconds;
		} catch (error) {
			if (isDestroyed || data.video.videoId !== videoId) return;
			if (refreshPoToken && stallRecoveryInProgress) throw error;
			reportPlaybackError(forceYoutubeJs ? 'youtubejs' : source, error);
			return;
		}

		const resumeOnLoad =
			(refreshPoToken || (forceYoutubeJs && targetTime > 0)) && !data.video.liveNow
				? targetTime
				: undefined;
		await loadVideo(resumeOnLoad);

		if (isDestroyed || data.video.videoId !== videoId || playbackError) return;

		if (resumeOnLoad === undefined && targetTime > 0 && playerElement) {
			playerElement.currentTime = targetTime;
		}

		if (wasPlaying) {
			try {
				await playerElement?.play();
			} catch {
				// Autoplay can be rejected by the browser; playback state is
				// still valid so there is nothing else to do here.
			}
		}
	}

	async function retryPlayback(forceYoutubeJs = false) {
		if (isRetryingPlayback || localFallbackInProgress) return;

		embedAttempted = false;
		userRetryPending = true;
		youtubeJsFallbackAttemptedFor = forceYoutubeJs ? data.video.videoId : null;
		isRetryingPlayback = true;
		streamingFailureExhausted = false;
		stallRecoveryExhausted = false;

		try {
			await embedUnload;
			await reloadVideo(undefined, forceYoutubeJs);
		} catch (error) {
			reportPlaybackError(currentPlaybackErrorSource(), error);
		} finally {
			isRetryingPlayback = false;
		}
	}

	function toggleVideoPlaybackStatus() {
		if (playerCurrentPlaybackState) {
			playerElement?.pause();
		} else {
			playerElement?.play();
		}
	}

	function seekToLiveEdge() {
		if (!playerElement || !data.video.liveNow) return;

		const seekable = playerElement.seekable;
		if (seekable.length === 0) return;

		const liveEdge = seekable.end(seekable.length - 1);
		if (!Number.isFinite(liveEdge)) return;

		playerElement.currentTime = liveEdge;
		currentTime = liveEdge;
	}

	let showPlayerUiTimeout: ReturnType<typeof setTimeout>;
	let controlsHiddenManually = $state(false);
	let hideControlsButton = $state<HTMLButtonElement>();
	const HIDE_CONTROLS_MOUSE_DELAY_MS = 2_000;
	let ignoreMouseUntil = 0;

	function hidePlayerUI() {
		if (showPlayerUiTimeout) clearTimeout(showPlayerUiTimeout);
		ignoreMouseUntil = performance.now() + HIDE_CONTROLS_MOUSE_DELAY_MS;
		controlsHiddenManually = true;
		showControls = false;
		playerInitalInteract = true;

		// Keep keyboard interaction in the player after its focused button disappears.
		if (playerContainer.contains(document.activeElement)) {
			playerContainer.focus({ preventScroll: true });
		}
	}

	function onPlayerMouseActivity() {
		// Let the user move the cursor away after hiding without revealing the UI again.
		if (performance.now() < ignoreMouseUntil) return;
		showPlayerUI();
	}

	function onHideControlsKey(event: KeyboardEvent) {
		// Native button activation must not also trigger a global playback shortcut.
		if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
	}

	async function onPlayerKeyDown(event: KeyboardEvent) {
		if (
			event.key !== 'Tab' ||
			showControls ||
			isAndroidTv() ||
			!playerContainer?.contains(document.activeElement)
		)
			return;
		showPlayerUI();
		if (!event.shiftKey && hideControlsButton) {
			event.preventDefault();
			await tick();
			hideControlsButton.focus({ preventScroll: true });
		}
	}

	function showPlayerUI() {
		// TV: the watch page owns control visibility (D-pad pin/pause/seek state). A
		// second owner here, plus mouse enter/leave from a stationary pointer, made the
		// bar flicker.
		if (isAndroidTv()) return;

		controlsHiddenManually = false;
		showControls = true;

		if (showPlayerUiTimeout) clearTimeout(showPlayerUiTimeout);

		showPlayerUiTimeout = setTimeout(() => {
			// A paused video keeps its control bar on screen.
			if (holdControls || playerElement?.paused) return;

			showControls = false;
			playerInitalInteract = true;
		}, 5000);
	}

	// Uses the video's intrinsic size, independent of backend and player layout.
	// Assumes landscape until metadata has loaded.
	function videoOrientation(): 'landscape' | 'portrait' {
		const video = playerElement as HTMLVideoElement | undefined;
		if (!video?.videoWidth || !video?.videoHeight) return 'landscape';
		return video.videoWidth >= video.videoHeight ? 'landscape' : 'portrait';
	}

	async function lockToVideoOrientation() {
		const orientation = videoOrientation();
		const current = await ScreenOrientation.orientation();
		if (isDestroyed || (!document.fullscreenElement && !get(playerIsInWindowFullscreen))) return;
		await ScreenOrientation.lock({
			orientation: current.type.startsWith(orientation) ? current.type : `${orientation}-primary`
		});
	}

	// The player is keyed by video ID, so this runs once for each newly opened video.
	onMount(() => {
		if (
			Capacitor.getPlatform() !== 'android' ||
			isAndroidTv() ||
			isEmbed ||
			playerIsPip ||
			audioOnly ||
			!$playerAndroidAutoFullscreen
		)
			return;

		const video = playerElement as HTMLVideoElement | undefined;
		const enterFullscreen = () => {
			// Metadata can arrive after the user moved to the mini player or
			// went fullscreen manually; don't override either.
			if (isDestroyed || playerIsPip || document.fullscreenElement) return;
			playerIsInWindowFullscreen.set(true);
		};

		// Locking to the video's aspect ratio needs its dimensions, so wait for metadata.
		if (!video || !$playerAndroidLockOrientation || (video.videoWidth && video.videoHeight)) {
			enterFullscreen();
			return;
		}

		const onReady = () => {
			video.removeEventListener('loadedmetadata', onReady);
			pendingAutoFullscreen = undefined;
			enterFullscreen();
		};
		video.addEventListener('loadedmetadata', onReady);
		// The YouTube embed fallback never loads metadata into the video element.
		pendingAutoFullscreen = onReady;
		return () => {
			video.removeEventListener('loadedmetadata', onReady);
			pendingAutoFullscreen = undefined;
		};
	});

	$effect(() => {
		if (embed) pendingAutoFullscreen?.();
	});

	$effect(() => {
		if (Capacitor.getPlatform() !== 'android' || isAndroidTv() || isEmbed) return;
		const active =
			$playerAndroidRotateOnTilt && !playerIsPip && !isAndroidPictureInPicture && !audioOnly;
		if (!active) return;

		let disposed = false;
		let lastTilt:
			| 'portrait-primary'
			| 'portrait-secondary'
			| 'landscape-primary'
			| 'landscape-secondary'
			| undefined;
		let candidate: typeof lastTilt;
		let candidateSince = 0;
		let listener: Awaited<ReturnType<typeof Motion.addListener>> | undefined;
		void Motion.addListener('accel', ({ accelerationIncludingGravity: gravity }) => {
			if (disposed || !gravity || gravity.x == null || gravity.y == null || gravity.z == null)
				return;
			if (!document.fullscreenElement && !get(playerIsInWindowFullscreen)) {
				lastTilt = undefined;
				candidate = undefined;
				return;
			}
			// Ignore a flat device and require a stable tilt before switching sides.
			if (Math.abs(gravity.z) > 7) return;
			const tilt =
				Math.abs(gravity.x) > 6 && Math.abs(gravity.x) > Math.abs(gravity.y) + 2
					? gravity.x > 0
						? 'landscape-primary'
						: 'landscape-secondary'
					: Math.abs(gravity.y) > 6 && Math.abs(gravity.y) > Math.abs(gravity.x) + 2
						? gravity.y > 0
							? 'portrait-primary'
							: 'portrait-secondary'
						: undefined;
			const lockedOrientation = get(playerAndroidLockOrientation) ? videoOrientation() : undefined;
			if (!tilt || (lockedOrientation && !tilt.startsWith(lockedOrientation))) {
				candidate = undefined;
				return;
			}
			if (tilt !== candidate) {
				candidate = tilt;
				candidateSince = Date.now();
				return;
			}
			if (tilt === lastTilt || Date.now() - candidateSince < 500) return;
			lastTilt = tilt;
			void ScreenOrientation.lock({ orientation: tilt });
		})
			.then((handle) => {
				if (disposed) void handle.remove();
				else listener = handle;
			})
			.catch((error) => console.warn('[Player] Motion listener unavailable', error));
		return () => {
			disposed = true;
			void listener?.remove();
		};
	});

	$effect(() => {
		if (Capacitor.getPlatform() !== 'android' || isAndroidTv() || isEmbed) return;
		if ($playerIsInWindowFullscreen && !playerIsPip && !isAndroidPictureInPicture && !audioOnly) {
			if ($playerAndroidLockOrientation) void lockToVideoOrientation();
			void SystemBars.setStyle({ style: SystemBarsStyle.Light });
			void SystemBars.hide({ bar: SystemBarType.NavigationBar });
			void SystemBars.hide({ bar: SystemBarType.StatusBar });
			return () => {
				void setStatusBarColor();
				void ScreenOrientation.unlock();
			};
		}
	});

	async function onAndroidFullscreenChange() {
		const isFullScreen = !!document.fullscreenElement;

		if (isFullScreen) {
			// Ensure bar color is black while in fullscreen
			await SystemBars.setStyle({ style: SystemBarsStyle.Light });
			await SystemBars.hide({
				bar: SystemBarType.NavigationBar
			});
			await SystemBars.hide({
				bar: SystemBarType.StatusBar
			});
		} else {
			await setStatusBarColor();
		}

		if (!isFullScreen) {
			await ScreenOrientation.unlock();
			return;
		}
		if ($playerAndroidLockOrientation) await lockToVideoOrientation();
	}

	async function androidHandleRotate() {
		// Don't gate on adaptiveFormats: they can be empty when this runs (and for
		// manifest-only playback), which silently disabled rotation entirely.
		if (Capacitor.getPlatform() !== 'android' || isAndroidTv()) return;

		androidOriginalOrigination = await ScreenOrientation.orientation();

		// onMount is async; don't attach if the player was destroyed meanwhile.
		if (isDestroyed) return;
		document.addEventListener('fullscreenchange', onAndroidFullscreenChange);
	}

	onMount(async () => {
		shaka.polyfill.installAll();
		registerHlsTransmuxer();
		if (!shaka.Player.isBrowserSupported()) {
			reportPlaybackError('unknown', new Error('Browser not supported for playback'));
			return;
		}

		player = new shaka.Player();
		onShakaPlayer?.(player);

		if (isAndroidTv() && !$playerAndroidTvAllowOtherCodecs) {
			// Shaka matches the AVC prefix (avc1 and avc3) before ranking variants.
			// If no playable variant matches, it keeps the available codecs.
			player.configure({ preferredVideo: [{ codec: 'avc' }, { hdrLevel: 'AUTO' }] });
		}

		player.configure({
			abr: {
				enabled: true,
				restrictions: {
					// Only caps what Auto may pick; manual selection can still choose any
					// track. ABR only looks at bandwidth, so on low-RAM Android TVs it can
					// climb to a resolution the decoder/UI then can't keep up with and the
					// playback stalls. abr.restrictToScreenSize isn't enough here: it still
					// allows the first resolution covering the screen (2560x1280 for a 2:1
					// video).
					maxPixels: isAndroidTv()
						? Math.round(screen.width * devicePixelRatio) *
							Math.round(screen.height * devicePixelRatio)
						: Infinity
				},
				// SABR servers pace delivery by the client's reported bandwidth
				// estimate; a low anchor throttles high resolutions to ~9 Mbps even on
				// a fast wire. Anchor high on TV so high-resolution tracks can deliver.
				defaultBandwidthEstimate: isAndroidTv() ? 50_000_000 : undefined,
				// TV decoders can't keep up with tracks above the screen size.
				restrictToScreenSize: isAndroidTv()
			},
			streaming: {
				failureCallback: (error: shaka.util.Error) => {
					scheduleStreamingRetry(error);
				},
				bufferingGoal: 60,
				rebufferingGoal: 5,
				bufferBehind: 300,
				// Keep Shaka's default threshold. It controls proximity to a
				// buffered edge, not the maximum size of a gap jump.
				gapDetectionThreshold: 0.5,
				// Let Shaka reset a stall without moving the playhead. The watchdog
				// below refreshes SABR attestation after longer stalls.
				stallEnabled: true,
				stallSkip: 0,
				retryParameters: {
					maxAttempts: 8,
					fuzzFactor: 0.5,
					timeout: 30 * 1000
				}
			}
		});

		if (playerElement) playerElement.loop = $playerAlwaysLoopStore;

		if ($playerState) {
			playerState.set({ ...$playerState, playerElement: playerElement });
		}

		// Change instantly to stop video from being loud for a second
		restoreVolumePreference();

		try {
			if (playerElement) await player.attach(playerElement);
		} catch (error) {
			reportPlaybackError(currentPlaybackErrorSource(), error);
			return;
		}

		player?.addEventListener('error', handlePlayerError);
		player?.getNetworkingEngine()?.addEventListener('retry', handleNetworkRetry);

		playerElement?.addEventListener('volumechange', saveVolumePreference);

		const { isSupported } = await KeepAwake.isSupported();
		keepAwakeSupported = isSupported;

		// onMount is async; don't attach if the player was destroyed meanwhile.
		if (!isDestroyed) document.addEventListener('visibilitychange', onVisibilityChange);

		if (Capacitor.getPlatform() === 'android' && !isAndroidTv()) {
			pictureInPictureListener = await AndroidPictureInPicture.addListener(
				'pictureInPictureModeChanged',
				({ isInPictureInPictureMode }) => {
					if (isDestroyed) return;
					isAndroidPictureInPicture = isInPictureInPictureMode;
					if (!page.url.pathname.includes('/watch'))
						goto(resolve('/(app)/watch/[slug]', { slug: data.video.videoId }));
				}
			);
			// onMount is async; if the player was destroyed meanwhile, onDestroy has
			// already run, so remove the listener here instead.
			if (isDestroyed) {
				void pictureInPictureListener.remove();
				pictureInPictureListener = undefined;
				return;
			}
			await androidHandleRotate();

			androidInitialNetworkStatus = await Network.getStatus();

			networkListener = await Network.addListener('networkStatusChange', (networkStatus) => {
				if (isDestroyed) return;
				if (
					androidInitialNetworkStatus?.connectionType !== networkStatus.connectionType &&
					$playerAndroidPauseOnNetworkChange
				) {
					playerElement?.pause();
					addToast({ data: { text: $_('player.pauseOnNetworkChange'), icon: 'wifi_off' } });
				}
			});
			if (isDestroyed) {
				void networkListener.remove();
				networkListener = undefined;
				return;
			}

			await MediaSession.setMetadata({
				title: data.video.title,
				artist: data.video.author,
				artwork: [
					{
						src: getBestThumbnail(data.video.videoThumbnails, 800, 800),
						sizes: '800x800',
						type: 'image/jpeg'
					}
				]
			});
			await MediaSession.setPlaybackState({
				playbackState: playerElement?.paused ? 'paused' : 'playing'
			});
			await MediaSession.setActionHandler(
				{ action: 'play' },
				asInteraction(() => playerElement?.play())
			);
			await MediaSession.setActionHandler(
				{ action: 'pause' },
				asInteraction(() => playerElement?.pause())
			);
			await MediaSession.setActionHandler(
				{ action: 'stop' },
				asInteraction(() => {
					if (playerElement) {
						playerElement.pause();
						playerElement.currentTime = 0;
					}
				})
			);
			if (data.playlistId) {
				await MediaSession.setActionHandler(
					{ action: 'nexttrack' },
					asInteraction(() => goToNextVideo(data.video, data.playlistId!))
				);
				await MediaSession.setActionHandler(
					{ action: 'previoustrack' },
					asInteraction(() => goToPreviousVideo(data.playlistId!))
				);
			}

			playerElement?.addEventListener('play', () => {
				MediaSession.setPlaybackState({ playbackState: 'playing' });
				AndroidPictureInPicture.setPlaybackActive({ active: true });
			});

			playerElement?.addEventListener('pause', () => {
				MediaSession.setPlaybackState({ playbackState: 'paused' });
				AndroidPictureInPicture.setPlaybackActive({ active: false });
			});

			playerElement?.addEventListener('ended', () => {
				MediaSession.setPlaybackState({ playbackState: 'none' });
				AndroidPictureInPicture.setPlaybackActive({ active: false });
			});
		} else if ('mediaSession' in navigator) {
			const metadataArtwork: MediaImage[] = [];
			data.video.videoThumbnails.forEach((thumbnail) => {
				metadataArtwork.push({
					type: 'image/jpeg',
					sizes: `${thumbnail.width}x${thumbnail.height}`,
					src: thumbnail.url
				});
			});

			navigator.mediaSession.metadata = new MediaMetadata({
				title: data.video.title,
				artist: data.video.author,
				artwork: metadataArtwork
			});

			navigator.mediaSession.setActionHandler(
				'play',
				asInteraction(() => playerElement?.play())
			);

			navigator.mediaSession.setActionHandler(
				'pause',
				asInteraction(() => playerElement?.pause())
			);

			navigator.mediaSession.setActionHandler(
				'seekbackward',
				asInteraction((details) => {
					if (!playerElement) return;

					playerElement.currentTime = Math.max(
						playerElement.currentTime - (details.seekOffset || 10),
						0
					);
				})
			);

			navigator.mediaSession.setActionHandler(
				'seekforward',
				asInteraction((details) => {
					if (!playerElement) return;

					playerElement.currentTime = Math.min(
						playerElement.currentTime + (details.seekOffset || 10),
						playerElement.duration
					);
				})
			);

			navigator.mediaSession.setActionHandler(
				'seekto',
				asInteraction((details) => {
					if (!playerElement) return;

					if (details.fastSeek && 'fastSeek' in playerElement) {
						playerElement.fastSeek(details.seekTime ?? 0);
					} else {
						playerElement.currentTime = details.seekTime ?? 0;
					}
				})
			);

			navigator.mediaSession.setActionHandler(
				'stop',
				asInteraction(() => {
					if (!playerElement) return;
					playerElement.pause();
					playerElement.currentTime = 0;
				})
			);

			if (data.playlistId) {
				navigator.mediaSession.setActionHandler(
					'previoustrack',
					asInteraction(() => {
						goToPreviousVideo(data.playlistId);
					})
				);

				navigator.mediaSession.setActionHandler(
					'nexttrack',
					asInteraction(async () => {
						await goToNextVideo(data.video, data.playlistId);
					})
				);
			}
		}

		bindPlayerAction('togglePlay', () => {
			if (!playerElement) return;

			if (playerElement.paused) {
				playerElement.play();
			} else {
				playerElement.pause();
			}

			showPlayerUI();

			return false;
		});

		if (!isAndroidTv()) {
			bindPlayerAction('skipSponsor', () => {
				if (segmentManualSkip) {
					skipSegment(segmentManualSkip);
					showPlayerUI();
				}
			});
		}

		bindPlayerAction('toggleSubtitles', () => {
			toggleSubtitles();
			showPlayerUI();
			return false;
		});

		bindPlayerAction('toggleFullscreen', () => {
			toggleFullscreen();
			showPlayerUI();
			return false;
		});

		bindPlayerAction('speedDown', () => {
			if (!playerElement) return;
			playerElement.playbackRate = playerElement.playbackRate - 0.25;
			showPlayerUI();
			return false;
		});

		bindPlayerAction('speedUp', () => {
			if (!playerElement) return;
			playerElement.playbackRate = playerElement.playbackRate + 0.25;
			showPlayerUI();
			return false;
		});

		bindPlayerAction('frameBack', () => {
			if (!playerElement) return;

			const currentTrack = player.getVariantTracks().find((track) => track.active);
			const frameTime = 1 / (currentTrack?.frameRate || 30);
			playerElement.currentTime -= frameTime;

			showPlayerUI();
		});

		bindPlayerAction('frameForward', () => {
			if (!playerElement) return;

			const currentTrack = player.getVariantTracks().find((track) => track.active);
			const frameTime = 1 / (currentTrack?.frameRate || 30);
			playerElement.currentTime += frameTime;

			showPlayerUI();
		});

		playerElement?.addEventListener('pause', async () => {
			playerCurrentPlaybackState = false;
			playerIsBuffering = false;
			savePlayerbackHistory();
			await releaseKeepAwake();
			showPlayerUI();
		});

		playerElement?.addEventListener('ended', async () => {
			playerCurrentPlaybackState = false;
			playerIsBuffering = false;
			await releaseKeepAwake();
			await autoplayNextVideo();
		});

		playerElement?.addEventListener('playing', async () => {
			// Playback can also be resumed with a media key.
			autoSleepPrompt?.close();
			playerCurrentPlaybackState = true;
			playerIsBuffering = false;
			if (Capacitor.getPlatform() === 'android') {
				await AndroidPictureInPicture.setPlaybackActive({ active: true });
			}
			await requestKeepAwake();
		});

		playerElement?.addEventListener('waiting', () => {
			playerCurrentPlaybackState = false;
			playerIsBuffering = true;
			showPlayerUI();
		});

		playerElement?.addEventListener('durationchange', () => {
			if (!playerElement || data.video.liveNow || data.video.lengthSeconds > 0) return;
			const duration = playerElement.duration;
			if (Number.isFinite(duration) && duration > 0) playerMaxKnownTime = duration;
		});

		playerElement?.addEventListener('seeking', () => playbackProgress.interrupt());

		playerElement?.addEventListener('timeupdate', () => {
			if (!playerElement) return;
			trackPlaybackProgress();
			pauseWhenInactive();

			if (!userManualSeeking) {
				currentTime = playerElement.currentTime ?? 0;
			}

			if (playerMaxKnownTime === 0 || currentTime > playerMaxKnownTime) {
				playerMaxKnownTime = Number(playerElement.currentTime);
			}

			const remainingTime = playerMaxKnownTime - playerElement.currentTime;
			const videoEnds = new Date(Date.now() + remainingTime * 1000);

			playerVideoEndTimePretty = videoEnds.toLocaleTimeString([], {
				hour: '2-digit',
				minute: '2-digit',
				hour12: true
			});
		});

		try {
			await loadVideo();
		} catch (error: unknown) {
			// loadVideo handles its own failures; this is a final safety net so an
			// unexpected rejection can never take down the whole app.
			reportPlaybackError(currentPlaybackErrorSource(), error);
		}
	});

	async function getPlaybackHistory(): Promise<number> {
		const urlTime = timeFromUrl();
		if (urlTime !== undefined) return urlTime;
		if (!$playerSavePlaybackPositionStore) return 0;

		let toSetTime = 0;

		const watchHistory = await getVideoWatchHistory(data.video.videoId);
		if (watchHistory && watchHistory.progress < playerMaxKnownTime - 10) {
			toSetTime = watchHistory.progress;
		}

		return toSetTime;
	}

	/**
	 * Shaka only moves to the start position once it has media, which may be
	 * well after load() resolves (or never, if the segments fail).
	 */
	function settlePendingStart() {
		if (streamLoaded && playerElement && playerElement.currentTime > 0) {
			pendingStartTime = undefined;
		}
	}

	function trackPlaybackProgress() {
		if (!streamLoaded || !playerElement) return;
		settlePendingStart();
		if (playbackAdvanced) return;
		if (
			playbackProgress.sample(
				playerElement.currentTime,
				playerElement.paused || playerElement.seeking
			)
		) {
			playbackAdvanced = true;
			userRetryPending = false;
		}
	}

	function playbackPosition(): number {
		if (embed) return embedCurrentTime;
		settlePendingStart();
		return pendingStartTime ?? playerElement?.currentTime ?? 0;
	}

	function savePlayerbackHistory() {
		if (!isDestroyed) historyVideo = data.video;
		if (historyVideo.liveNow || !$playerSavePlaybackPositionStore) return;
		if (embed) {
			if (embedHasProgress) updateWatchHistory(historyVideo.videoId, embedCurrentTime);
			return;
		}
		if (!playerElement) return;
		settlePendingStart();
		// Nothing has loaded, or a load (or SABR recovery reload) has not reached
		// its start position yet; saving now would overwrite the stored progress with 0.
		if (!streamLoaded || pendingStartTime !== undefined) return;

		updateWatchHistory(historyVideo.videoId, playerElement.currentTime);
	}

	onDestroy(async () => {
		// Invalidate pending recovery before any asynchronous platform cleanup.
		isDestroyed = true;
		dismissSponsorToasts();
		// Remove synchronously so later cleanup failures can't leave them attached.
		document.removeEventListener('fullscreenchange', onAndroidFullscreenChange);
		document.removeEventListener('visibilitychange', onVisibilityChange);
		pictureInPictureListener
			?.remove()
			.catch((error) => console.warn('[Player] PiP listener cleanup failed', error));
		pictureInPictureListener = undefined;
		networkListener
			?.remove()
			.catch((error) => console.warn('[Player] Network listener cleanup failed', error));
		networkListener = undefined;
		if (embed) onYouTubeEmbedChange?.(false);
		if (Capacitor.getPlatform() === 'android' && !isAndroidTv()) {
			playerIsInWindowFullscreen.set(false);
		}
		loadController?.abort();
		stopStallWatchdog();
		if (streamingFailureRetryTimer) clearTimeout(streamingFailureRetryTimer);

		try {
			savePlayerbackHistory();
		} catch {
			// Continue regardless of error
		}

		unbindKeys.forEach((unbind) => unbind());
		unbindKeys = [];

		if (watchProgressInterval) clearInterval(watchProgressInterval);
		stopStallWatchdog();
		if (streamingFailureRetryTimer) clearTimeout(streamingFailureRetryTimer);
		if (sabrAdapter) sabrAdapter.dispose();
		if (showPlayerUiTimeout) clearTimeout(showPlayerUiTimeout);

		if (player) {
			// destroy() also unloads. Start it before platform cleanup, which can fail.
			const destruction = player.destroy();
			onShakaPlayer?.(undefined);
			try {
				await destruction;
			} catch (error) {
				console.warn('[Player] Media cleanup failed', error);
			}
		}

		try {
			await releaseKeepAwake();

			if (Capacitor.getPlatform() === 'android') {
				await AndroidPictureInPicture.setPlaybackActive({ active: false });
				await setStatusBarColor();
				await MediaSession.setPlaybackState({ playbackState: 'none' });

				if (androidOriginalOrigination) await ScreenOrientation.unlock();
			}
		} catch (error) {
			console.warn('[Player] Platform cleanup failed', error);
		}
	});
</script>

<svelte:window
	onkeydown={onPlayerKeyDown}
	onkeydowncapture={inactivityTracker.recordInteraction}
	onpointerdowncapture={inactivityTracker.recordInteraction}
	onpointermovecapture={onPointerMove}
	onwheelcapture={inactivityTracker.recordInteraction}
	onblur={onWindowBlur}
/>

<div
	id="player-container"
	class:contain-video={!isAndroidTv()}
	class:full-window={$playerIsInWindowFullscreen || isAndroidPictureInPicture}
	class:tv-contain-video={isAndroidTv()}
	class:audio-only={audioOnly}
	class:hide-cursor={!showControls && !audioOnly}
	class:controls-hidden-manually={controlsHiddenManually && !audioOnly}
	role="region"
	aria-label={data.video.title}
	tabindex="-1"
	onfocusin={(event) => {
		if (event.target !== playerContainer) showPlayerUI();
	}}
	onmouseenter={onPlayerMouseActivity}
	onmousemove={onPlayerMouseActivity}
	onscroll={showPlayerUI}
	onmouseleave={() => {
		if (isAndroidTv()) return;
		showControls = false;
		playerInitalInteract = true;
	}}
	bind:this={playerContainer}
>
	<AutoSleepPrompt bind:this={autoSleepPrompt} />
	<video
		class:embedded-video-hidden={!!embed}
		class:audio-only={audioOnly}
		controls={false}
		bind:this={playerElement}
		poster={getBestThumbnail(data.video.videoThumbnails, 9999, 9999)}
		oncanplay={() => (playerIsStarting = false)}
	></video>
	{#if embed}
		<YouTubeEmbed
			bind:this={youtubeEmbed}
			videoId={data.video.videoId}
			title={data.video.title}
			focusOnReady={isAndroidTv()}
			{...embed}
			onPlaybackTime={(time, seek) => {
				embedCurrentTime = time;
				embedHasProgress ||= time > 0;
				embedSeek = seek;
				checkSponsorSegment(time);
				pauseWhenInactive();
			}}
			onEnded={handleEmbedEnded}
			onError={handleEmbedError}
		/>
	{:else}
		<ClosedCaptions video={data.video} {playerElement} {showControls} />
		{#if !playerIsPip && !audioOnly && !isAndroidPictureInPicture && !isAndroidTv()}
			<div id="player-top-controls" class="hide" class:show={showControls} inert={!showControls}>
				<button
					type="button"
					class="circle surface-container-highest"
					aria-label={$_('player.controls.hideUI')}
					title={$_('player.controls.hideUI')}
					onclick={hidePlayerUI}
					onkeydown={onHideControlsKey}
					onkeyup={onHideControlsKey}
					bind:this={hideControlsButton}
				>
					<i aria-hidden="true">visibility_off</i>
				</button>
				{#if isEmbed}
					<div class="chip surface-container-highest player-title">{data.video.title}</div>
				{/if}
				<div id="mobile-time">
					<p class="chip surface-container-highest s">
						{#if data.video.liveNow}
							{$_('thumbnail.live')}
						{:else}
							{videoLength(currentTime)} / {videoLength(playerMaxKnownTime)}
						{/if}
					</p>
					{#if playerVideoEndTimePretty}
						<p class="chip surface-container-highest">{playerVideoEndTimePretty}</p>
					{/if}
				</div>
			</div>
		{/if}
		{#if !playerIsPip && !isAndroidPictureInPicture && !audioOnly}
			<TouchControls
				{playerElement}
				{showPlayerUI}
				{toggleVideoPlaybackStatus}
				{toggleFullscreen}
				showLoadingIndicator={!playbackError && (playerIsStarting || playerIsBuffering)}
				bind:playerInitalInteract
				bind:playerMaxKnownTime
			/>
		{/if}
		{#if !playerIsPip && !isAndroidPictureInPicture && !isAndroidTv()}
			<svelte:element
				this={audioOnly ? 'article' : 'div'}
				id="player-controls"
				class="hide"
				class:show={showControls || audioOnly}
				class:surface-container-low={audioOnly}
			>
				{#if audioOnly}
					<div id="mobile-time">
						<p class="chip surface-container-highest s">
							{#if data.video.liveNow}
								{$_('thumbnail.live')}
							{:else}
								{videoLength(currentTime)} / {videoLength(playerMaxKnownTime)}
							{/if}
						</p>
						{#if playerVideoEndTimePretty}
							<p class="chip surface-container-highest">{playerVideoEndTimePretty}</p>
						{/if}
					</div>
				{/if}
				<Timeline
					{playerElement}
					{currentTime}
					{showPlayerUI}
					{segments}
					{draftSegments}
					{draftSegmentStartTime}
					{selectedDraftSegmentIndex}
					{playerIsPip}
					video={data.video}
					content={data.content}
					bind:userManualSeeking
					bind:playerMaxKnownTime
				/>
				<nav>
					{#if !isAndroidTv()}
						<nav class="no-wrap">
							<button class="surface-container-highest" onclick={toggleVideoPlaybackStatus}>
								<i>
									{#if playerCurrentPlaybackState}
										pause
									{:else}
										play_arrow
									{/if}
								</i>
							</button>
							{#if !isMobile() && !playerIsPip}
								<div class="volume-control m l">
									<i aria-hidden="true">{playerVolume === 0 ? 'volume_off' : 'volume_up'}</i>
									<div class="player-slider volume" {...playerVolumeSlider.root}>
										<div class="track">
											<div class="range"></div>
											<div {...playerVolumeSlider.thumb} aria-label="Volume"></div>
										</div>
									</div>
								</div>
							{/if}
						</nav>
					{/if}

					<div class="max"></div>

					<nav class="no-wrap">
						{#if data.video.liveNow}
							<button class="chip m l" style="height: 100%;" onclick={seekToLiveEdge}>
								{$_('thumbnail.live')}
							</button>
						{:else}
							<p class="chip m l" style="height: 100%;">
								{videoLength(currentTime)} / {videoLength(playerMaxKnownTime)}
							</p>
						{/if}
						{#if !isAndroidTv() && !playerIsPip}
							{#if !audioOnly}
								<CaptionSettings video={data.video} />
							{/if}
							{#if playerElement}
								{#if $sponsorBlockSegmentSubmissionsEnabledStore}
									<SponsorBlockSubmissionMenu
										{playerElement}
										videoID={data.video.videoId}
										bind:segments={draftSegments}
										bind:segmentStart={draftSegmentStartTime}
										bind:selectedSegmentIndex={selectedDraftSegmentIndex}
										bind:isSubmitting={submittingDraftSegments}
										bind:pendingSubmission={pendingSponsorBlockSubmission}
										onSubmitted={(videoID) => {
											if (!isDestroyed && data.video.videoId === videoID) void setupSponsorSkip();
										}}
									/>
								{/if}
								<Settings
									{player}
									{playerElement}
									{audioOnly}
									onAudioOnlyChange={(value) => {
										audioOnlyOverride = { videoId: data.video.videoId, value };
									}}
								/>
								<Airplay {playerElement} />
								{#if !audioOnly}
									<Pip {playerElement} />
								{/if}
							{/if}
							{#if !audioOnly && Capacitor.getPlatform() !== 'android'}
								<button
									class="surface-container-highest"
									class:primary={$playerIsInWindowFullscreen}
									onclick={toggleInWindowFullscreen}
								>
									<i>fit_screen</i>
								</button>
							{/if}
							{#if !audioOnly}
								<FullscreenToggle
									{toggleFullscreen}
									playerIsFullscreen={playerIsFullscreen ||
										(Capacitor.getPlatform() === 'android' && $playerIsInWindowFullscreen)}
								/>
							{/if}
						{/if}
					</nav>
				</nav>
			</svelte:element>
		{/if}
		{#if playbackError}
			<div class="player-error" role="alert">
				<div class="player-error-content surface-container-highest">
					<nav class="player-error-actions">
						<button
							onclick={() => retryPlayback()}
							disabled={isRetryingPlayback || localFallbackInProgress}
						>
							<i>{isRetryingPlayback ? 'hourglass_top' : 'refresh'}</i>
							{isRetryingPlayback ? $_('player.retrying') : $_('player.retry')}
						</button>
						{#if playbackError.source !== 'youtubeEmbed' && canEmbed()}
							<button
								class="border"
								onclick={startEmbed}
								disabled={isRetryingPlayback || localFallbackInProgress}
							>
								<i>smart_display</i>
								{$_('player.watchAsEmbed')}
							</button>
						{/if}
						<a
							class="button border"
							href={`https://www.youtube.com/watch?v=${data.video.videoId}`}
							target="_blank"
							rel="noopener noreferrer"
						>
							<i>open_in_new</i>
							{$_('player.watchOnYouTube')}
						</a>
					</nav>
					<h5>{$_('player.playbackErrorTitle')}</h5>
					<p>{playbackErrorMessage(playbackError.source)}</p>
					{#if playbackError.detail}
						<p class="player-error-detail">{playbackError.detail}</p>
					{/if}
					{#if isUnrestrictedPlatform() && !isYTBackend() && data.video.fallbackPatch !== 'youtubejs'}
						<p>{$_('player.retryText')}</p>
						<nav class="player-error-actions">
							<button
								class="border"
								onclick={() => retryPlayback(true)}
								disabled={isRetryingPlayback || localFallbackInProgress}
							>
								{$_('player.enableYoutubejsTemp')}
							</button>
							<button
								class="border"
								onclick={() => {
									playerYouTubeJsFallback.set(true);
									retryPlayback(true);
								}}
								disabled={isRetryingPlayback || localFallbackInProgress}
							>
								{$_('player.enableYoutubejsPerm')}
							</button>
						</nav>
					{/if}
				</div>
			</div>
		{/if}
	{/if}
</div>

{#if data.video.premium}
	<article class="video-placeholder">
		<p>{$_('premium')}</p>
	</article>
	<div class="space"></div>
{/if}

<style>
	.embedded-video-hidden {
		display: none;
	}

	#player-container {
		position: relative;
		width: 100%;
	}

	.full-window {
		max-height: none !important;
		max-width: none !important;
		height: 100dvh;
	}

	#player-controls {
		position: absolute;
		bottom: 0;
		left: 0;
		right: 0;
		padding: 10px;
	}

	#mobile-time {
		margin-left: auto;
		flex-shrink: 0;
	}

	#player-top-controls {
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		z-index: 2;
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 10px;
		pointer-events: none;
	}

	#player-top-controls button {
		flex-shrink: 0;
		margin: 0;
		pointer-events: auto;
	}

	.player-title {
		display: block;
		min-width: 0;
		margin: 0;
		font-size: 18px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.controls-hidden-manually #player-controls,
	.controls-hidden-manually #player-top-controls {
		opacity: 0 !important;
		visibility: hidden !important;
		transition: none !important;
	}

	#mobile-time .chip {
		border: none;
		margin: 0;
	}

	.contain-video {
		max-height: 80vh;
		max-width: calc(80vh * 16 / 9);
		overflow: hidden;
		position: relative;
		flex: 1;
		background-color: black;
		aspect-ratio: 16 / 9;
	}

	.tv-contain-video {
		height: 100vh;
		width: calc(100vh * 16 / 9);
		max-width: 100vw;
		max-height: 100vh;
		overflow: hidden;
		position: relative;
		flex: 1;
		background-color: black;
		aspect-ratio: 16 / 9;
	}

	.contain-video.audio-only,
	.tv-contain-video.audio-only {
		width: 100%;
		max-width: none;
		max-height: none;
		height: auto;
		min-height: 76px;
		aspect-ratio: auto;
		overflow: visible;
		background-color: transparent;
	}

	.audio-only video {
		display: none;
	}

	.audio-only #player-controls {
		position: relative;
		bottom: auto;
		left: auto;
		right: auto;
		margin: 2rem 0 0;
	}

	.audio-only #mobile-time {
		position: static;
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
		padding: 0 0 1rem;
	}

	.audio-only:focus-within {
		z-index: 10;
	}

	video[poster] {
		height: 100%;
		width: 100%;
	}

	video {
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		max-height: 100%;
		max-width: 100%;
		object-fit: contain;
		background-color: black;
	}

	.chip {
		background-color: var(--surface-container-highest);
		color: var(--on-surface);
		border: none;
	}

	.hide-cursor {
		cursor: none;
	}

	.player-error {
		position: absolute;
		inset: 0;
		z-index: 20;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 16px;
		background-color: rgba(0, 0, 0, 0.72);
		text-align: center;
		overflow-y: auto;
	}

	.player-error-content {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
		width: 100%;
		max-width: 560px;
		max-height: 100%;
		padding: 20px;
		border-radius: var(--border-radius);
		overflow-y: auto;
	}

	.player-error-content h5,
	.player-error-content p {
		margin: 0;
	}

	.player-error-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		justify-content: center;
	}

	.player-error-detail {
		max-width: 100%;
		font-size: 0.85em;
		opacity: 0.8;
		word-break: break-word;
		white-space: pre-wrap;
	}
</style>

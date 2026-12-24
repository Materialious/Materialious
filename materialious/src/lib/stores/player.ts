import { writable, type Writable } from 'svelte/store';
import { persist } from '@macfja/svelte-persistent-store';
import { createStorage } from './storage';
import type { VideoPlay } from '../api/model';
import type { ParsedDescription } from '../description';

export const playerAutoPlayStore = persist(writable(true), createStorage(), 'autoPlay');
export const playerAudioOnlyByDefault = persist(
	writable(false),
	createStorage(),
	'audioOnlyByDefault'
);
export const playerAlwaysLoopStore = persist(writable(false), createStorage(), 'alwaysLoop');
export const playerProxyVideosStore = persist(writable(true), createStorage(), 'proxyVideos');
export const playerSavePlaybackPositionStore = persist(
	writable(true),
	createStorage(),
	'savePlaybackPosition'
);
export const playerFitScreenByDefaultStore = persist(
	writable(false),
	createStorage(),
	'fitScreenByDefault'
);
export const playerTheatreModeByDefaultStore = persist(
	writable(false),
	createStorage(),
	'theatreModeByDefault'
);
export const playerDefaultQualityStore = persist(
	writable('auto'),
	createStorage(),
	'defaultQuality'
);
export const playerAndroidTvAllowOtherCodecs = persist(
	writable(false),
	createStorage(),
	'androidTvAllowOtherCodecs'
);
export const playerAutoplayNextByDefaultStore = persist(
	writable(false),
	createStorage(),
	'autoplayNextByDefault'
);
export const playerYouTubeJsFallback = persist(
	writable(true),
	createStorage(),
	'youTubeJsFallback'
);
export const playerYouTubeEmbedFallback = persist(
	writable(false),
	createStorage(),
	'youTubeEmbedFallback'
);
export const playerYouTubeJsAlways = persist(writable(false), createStorage(), 'youTubeJsAlways');
export const playerAndroidAutoFullscreen = persist(
	writable(false),
	createStorage(),
	'androidAutoFullscreen'
);
export const playerAndroidRotateOnTilt = persist(
	writable(true),
	createStorage(),
	'androidRotateOnTilt'
);
export const playerAndroidLockOrientation = persist(
	writable(true),
	createStorage(),
	'androidLockOrientation'
);
export const playerDefaultLanguage = persist(
	writable('original'),
	createStorage(),
	'defaultLanguage'
);
export const playerCCByDefault = persist(writable(false), createStorage(), 'CCByDefault');
export const playerDefaultSubtitleLanguage = persist(
	writable('original'),
	createStorage(),
	'defaultSubtitleLanguage'
);
export const playerDefaultPlaybackSpeed: Writable<number> = persist(
	writable(1),
	createStorage(),
	'defaultPlaybackSpeed'
);
export const playerMiniplayerEnabled = persist(
	writable(true),
	createStorage(),
	'miniplayerEnabled'
);
export const playerAndroidPauseOnNetworkChange = persist(
	writable(true),
	createStorage(),
	'pauseOnNetworkChange'
);
export const playerAndroidAutoPip = persist(writable(true), createStorage(), 'androidAutoPip');
export const playerPreferredVolumeStore: Writable<number> = persist(
	writable(0.5),
	createStorage(),
	'preferredVolume'
);
export const playerPlaylistHistory: Writable<string[]> = writable([]);

export interface PlayerState {
	data: { video: VideoPlay; content: ParsedDescription; playlistId: string | null };
	playerElement?: HTMLMediaElement | undefined;
}

export const playerState: Writable<PlayerState | undefined> = writable(undefined);
export const playerLoadingStore: Writable<boolean> = writable(false);

export const sleepTimerShakeToReset = persist(
	writable(false),
	createStorage(),
	'sleepTimerShakeToReset'
);
export const sleepTimerVibrateBeforeEnd = persist(
	writable(false),
	createStorage(),
	'sleepTimerVibrateBeforeEnd'
);

/** Pauses playback when nobody has touched the app for a while. A limit of 0 is off. */
export const autoSleepEnabledStore = persist(writable(false), createStorage(), 'autoSleepEnabled');
export const autoSleepVideosStore = persist(writable(3), createStorage(), 'autoSleepVideos');
export const autoSleepMinutesStore = persist(writable(120), createStorage(), 'autoSleepMinutes');

export interface SleepTimerState {
	duration: number;
	remaining: number;
	warningVibrated: boolean;
}
export const sleepTimerStore = writable<SleepTimerState | undefined>(undefined);
/** Whether a manually started sleep timer is counting down. */
export const sleepTimerActiveStore = writable(false);
export const playerTheatreModeIsActive = writable(false);
export const playerIsInWindowFullscreen = writable(false);

export const playlistSettingsStore: Writable<Record<string, { shuffle: boolean; loop: boolean }>> =
	writable({});

export interface SubtitleSettings {
	fontSize: number;
	color: string;
	backgroundColor: string;
	textShadow: string;
	offset: number;
	fontFamily?: string;
	alignment?: 'start' | 'center' | 'end';
	backgroundOpacity: number;
}

export const defaultSubtitleSettings: SubtitleSettings = {
	fontSize: 3,
	color: '#ffffff',
	backgroundColor: 'rgba(0, 0, 0, 0.8)',
	textShadow: '2px 2px 2px rgba(0,0,0,0.8)',
	offset: 0,
	fontFamily: 'var(--font)',
	alignment: 'center',
	backgroundOpacity: 0.8
};

export const subtitleSettings = persist(
	writable<SubtitleSettings>(defaultSubtitleSettings),
	createStorage(),
	'subtitleSettings'
);

export type ActiveCaptionTrack = string | null;
export const activeCaptionTrack = writable<ActiveCaptionTrack>(null);

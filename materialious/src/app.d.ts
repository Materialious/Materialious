import type { InvidiousCredentials, InvidiousLoginResult } from '@materialious/shared/invidious';

declare global {
	interface Window {
		materialiousCompanionFetch?: typeof fetch;
	}

	namespace App {
		// interface Error {}
		interface Locals {
			userId: string;
			sessionId?: string;
			captchaKey: string;
			captchaSignature: string;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
	interface Window {
		yt?: {
			config_: { [key: string]: unknown };
		};
		electronAPI: {
			platform: string;
			customTitleBarSupported: boolean;
			loginInvidious: (credentials: InvidiousCredentials) => Promise<InvidiousLoginResult>;
			generatePoToken: (
				requestKey: string,
				contentBinding: string,
				forceRefresh?: boolean
			) => Promise<string>;
			setAllowInsecureSSL: (allowInsecureSSL: boolean) => Promise<boolean>;
			windowControl: (action: 'minimize' | 'maximize' | 'close') => void;
			isWindowMaximized: () => Promise<boolean>;
			getCustomTitleBar: () => Promise<boolean>;
			setCustomTitleBar: (enabled: boolean) => Promise<boolean>;
			onWindowState: (callback: (state: { maximized: boolean }) => void) => () => void;
			selfUpdateSupported: boolean;
			updates: {
				getState: () => Promise<unknown>;
				check: () => Promise<void>;
				install: () => Promise<void>;
				dismissPrompt: () => Promise<void>;
				setAutomatic: (enabled: boolean) => Promise<void>;
				setChecksDisabled: (disabled: boolean) => Promise<void>;
				onState: (callback: (state: unknown) => void) => () => void;
			};
			getDownloadFormats: (videoId: string) => Promise<{
				title: string;
				formats: {
					itag: number;
					mimeType: string;
					codec: string | null;
					container: string;
					qualityLabel?: string;
					width?: number;
					height?: number;
					bitrate: number;
					hasAudio: boolean;
					hasVideo: boolean;
					hasText: boolean;
				}[];
			}>;
			downloadVideo: (payload: {
				videoId: string;
				selection: {
					type: 'video' | 'audio' | 'video+audio' | 'merged';
					quality?: string;
					format?: string;
					codec?: string;
				};
			}) => Promise<{ canceled?: boolean; path?: string; error?: string }>;
			onDownloadProgress: (callback: (videoId: string, progress: number) => void) => void;
			removeDownloadProgressListener: () => void;
		};
	}
}

export {};

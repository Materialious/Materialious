import { Capacitor } from '@capacitor/core';
import { getPublicEnv } from '#lib/env';
import { isAndroidTv } from '#lib/platform';

// Self update code only ships in the Android TV and desktop builds. The standard Android
// and web builds alias both updater modules to empty stubs (see vite.config.ts).
export type SelfUpdater = {
	checkForUpdate: (prompt?: boolean) => Promise<void>;
	installUpdate: () => Promise<void>;
	watchUpdates?: () => void;
	dismissUpdatePrompt?: () => void;
	setAutomaticUpdates?: (enabled: boolean) => Promise<void>;
	// Desktop only: the main process stores the choice because it checks before the UI loads.
	setUpdateChecksDisabled?: (disabled: boolean) => Promise<void>;
};

export function isTvUpdateBuild(): boolean {
	return getPublicEnv('ANDROID_TV_BUILD') === 'true';
}

export function isDesktopUpdateBuild(): boolean {
	return (
		getPublicEnv('ELECTRON_BUILD') === 'true' &&
		Capacitor.getPlatform() === 'electron' &&
		typeof window !== 'undefined' &&
		window.electronAPI?.selfUpdateSupported === true
	);
}

// Whether this install can update itself, so the Update settings tab applies.
export function isSelfUpdateAvailable(): boolean {
	return (isTvUpdateBuild() && isAndroidTv()) || isDesktopUpdateBuild();
}

export async function loadUpdater(): Promise<SelfUpdater | undefined> {
	if (isTvUpdateBuild()) return import('#lib/android/tvUpdater');
	if (isDesktopUpdateBuild()) return import('#lib/desktop/updater');
}

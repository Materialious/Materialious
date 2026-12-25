import { writable, type Writable } from 'svelte/store';
import { persist } from '@macfja/svelte-persistent-store';
import { createStorage } from './storage';
import { normalizeContentRegion } from '../regions';
import type { TitleCase } from '../letterCasing';
import type { SavedHomeSections } from '../homeSections';
import type { CustomTheme, LegacyCustomTheme, SavedColors } from '../theme/variants';

/** `null` follows the device's color scheme. */
export const darkModeStore: Writable<null | boolean> = persist(
	writable(null),
	createStorage(),
	'darkMode'
);
export const themeColorStore: Writable<null | string> = persist(
	writable(null),
	createStorage(),
	'themeColor'
);

export const showWarningStore = persist(writable(true), createStorage(), 'showWarning');

export const interfaceRegionStore: Writable<string> = persist(
	writable('US'),
	createStorage(),
	'interfaceRegion'
);

// Older versions allowed any ISO 3166-1 country, including ones YouTube does
// not support as content regions. Migrate those persisted values to the default.
interfaceRegionStore.subscribe((region) => {
	const normalized = normalizeContentRegion(region) ?? 'US';
	if (normalized !== region) interfaceRegionStore.set(normalized);
});

export const interfaceSearchSuggestionsStore = persist(
	writable(true),
	createStorage(),
	'searchSuggestions'
);
export const interfaceForceCase: Writable<TitleCase> = persist(
	writable('original'),
	createStorage(),
	'forceCase'
);
export const interfaceAutoExpandComments: Writable<boolean> = persist(
	writable(true),
	createStorage(),
	'autoExpandComments'
);
export const interfaceAutoExpandDesc: Writable<boolean> = persist(
	writable(false),
	createStorage(),
	'autoExpandDesc'
);
export const interfaceHideShorts: Writable<boolean> = persist(
	writable(false),
	createStorage(),
	'hideShorts'
);
export const interfaceAutoExpandChapters: Writable<boolean> = persist(
	writable(false),
	createStorage(),
	'autoExpandChapters'
);
export const interfaceWatchOnYouTubeButton: Writable<boolean> = persist(
	writable(false),
	createStorage(),
	'watchOnYouTubeButton'
);
export const interfaceAmoledTheme = persist(writable(false), createStorage(), 'amoledTheme');
export const interfaceDisplayThumbnailAvatars = persist(
	writable(false),
	createStorage(),
	'disableThumbnailAvatars'
);
export const interfaceDefaultPage = persist(writable('/'), createStorage(), 'defaultPage');
/** `null` until home is customized. */
export const homeSectionsStore: Writable<SavedHomeSections> = persist(
	writable(null),
	createStorage(),
	'homeSections'
);
export const interfaceSearchHistoryEnabled = persist(
	writable(false),
	createStorage(),
	'searchHistoryEnabled'
);
// This device preference controls TLS verification. Older account syncs could save strings here.
const allowInsecureRequests = writable(false);
export const interfaceAllowInsecureRequests = persist<boolean>(
	{
		...allowInsecureRequests,
		set(value) {
			allowInsecureRequests.set(value === true);
		}
	},
	createStorage(),
	'allowInsecureRequests'
);
// The Electron desktop app draws its own title bar/top toolbar by default,
// with the native one available as a fallback.
export const interfaceCustomTitleBar = persist(writable(true), createStorage(), 'customTitleBar');
export const interfaceAndroidUseNativeShare = persist(
	writable(true),
	createStorage(),
	'androidUseNativeShare'
);
export const interfaceAdvancedThemingStore: Writable<SavedColors> = persist(
	writable({}),
	createStorage(),
	'advancedTheming'
);
export const interfaceBorderRadiusStore: Writable<number> = persist(
	writable(0.5),
	createStorage(),
	'borderRadius'
);
export const customThemesStore: Writable<(CustomTheme | LegacyCustomTheme)[]> = persist(
	writable([]),
	createStorage(),
	'customThemes'
);
export const interfacePreserveTranslation: Writable<boolean> = persist(
	writable(false),
	createStorage(),
	'preserveTranslation'
);

export const interfaceMobileBackButtonStore: Writable<boolean> = persist(
	writable(false),
	createStorage(),
	'showMobileBackButton'
);

export const hideSearchStore: Writable<boolean> = writable(false);
/** Text in the search bar, shared so it survives navigation. */
export const searchQueryStore: Writable<string> = writable('');

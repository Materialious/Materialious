import { writable, type Writable } from 'svelte/store';
import { persist } from '@macfja/svelte-persistent-store';
import { createStorage } from './storage';

export const watchHistoryEnabledStore: Writable<boolean> = persist(
	writable(true),
	createStorage(),
	'watchHistoryEnabled'
);

// Year the December donation banner was last dismissed, so it stays hidden until next year.
export const donateBannerDismissedYearStore: Writable<number> = persist(
	writable(0),
	createStorage(),
	'donateBannerDismissedYear'
);

// Set by "Don't ask again" to hide the donation banner for good.
export const donateBannerNeverShowStore: Writable<boolean> = persist(
	writable(false),
	createStorage(),
	'donateBannerNeverShow'
);

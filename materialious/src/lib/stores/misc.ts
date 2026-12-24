import { writable, type Writable } from 'svelte/store';
import { persist } from '@macfja/svelte-persistent-store';
import { createStorage } from './storage';
import type { FeedSource, SubscriptionTarget } from '../accountProviders';

export const watchHistoryEnabledStore: Writable<boolean> = persist(
	writable(true),
	createStorage(),
	'watchHistoryEnabled'
);

export const invidiousHistoryEnabledStore: Writable<boolean> = persist(
	writable(true),
	createStorage(),
	'invidiousHistoryEnabled'
);

export const subscriptionTargetStore: Writable<SubscriptionTarget> = persist(
	writable('all'),
	createStorage(),
	'subscriptionTarget'
);

export const localFeedSourceStore: Writable<FeedSource> = persist(
	writable('invidious'),
	createStorage(),
	'localFeedSource'
);

// Year the December donation banner was last dismissed, so it stays hidden until next year.
export const donateBannerDismissedYearStore: Writable<number> = persist(
	writable(0),
	createStorage(),
	'donateBannerDismissedYear'
);

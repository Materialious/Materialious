import { writable, type Writable } from 'svelte/store';
import { persist } from '@macfja/svelte-persistent-store';
import { createStorage } from './storage';
import { ensureNoTrailingSlash } from '../utils';
import { getPublicEnv } from '../env';

export const invidiousInstanceStore: Writable<string | undefined> = persist(
	writable(
		!getPublicEnv('DEFAULT_INVIDIOUS_INSTANCE')
			? undefined
			: ensureNoTrailingSlash(getPublicEnv('DEFAULT_INVIDIOUS_INSTANCE'))
	),
	createStorage(),
	'invidiousInstance'
);

export const backendInUseStore: Writable<'ivg' | 'yt'> = persist(
	writable('ivg'),
	createStorage(),
	'backendInUse'
);

export const invidiousAuthStore: Writable<null | {
	username: string;
	token: string;
	instance?: string;
}> = persist(writable(null), createStorage(), 'authToken');

// The Invidious API can't clear notifications, so dismissal is stored on this device.
export const notificationsClearedAtStore: Writable<number> = persist(
	writable(0),
	createStorage(),
	'notificationsClearedAt'
);

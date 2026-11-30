import { writable } from 'svelte/store';
import { persist } from '@macfja/svelte-persistent-store';
import { createStorage } from './storage';

export type UpdateState = {
	status:
		| 'idle'
		| 'checking'
		| 'current'
		| 'available'
		| 'downloading'
		| 'ready'
		| 'installing'
		| 'error';
	version?: string;
	url?: string;
	progress?: number;
	message?: string;
	prompt?: boolean;
	// Desktop only: download in the background and install on quit.
	automatic?: boolean;
};

export const updateState = writable<UpdateState>({ status: 'idle' });

// Skip the update check on launch (and the desktop background checks). Manual checks still run.
// On desktop the main process owns this setting and the store mirrors it.
export const updateChecksDisabled = persist(
	writable(false),
	createStorage(),
	'disableUpdateChecks'
);

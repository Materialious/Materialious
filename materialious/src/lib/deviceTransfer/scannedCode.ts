import { writable } from 'svelte/store';
import { isTransferLink, parseTransferInput } from './code';

/** A code from a scanned link, waiting for settings to pick it up. */
export const scannedTransferCode = writable<string | null>(null);

export function readTransferCodeFromAddress() {
	const { hash } = window.location;
	if (isTransferLink(hash)) scannedTransferCode.set(parseTransferInput(hash));
}

import { get } from 'svelte/store';
import { z } from 'zod';
import {
	decryptWithMasterKey,
	encryptWithMasterKey,
	getRawKey,
	getSecureHash
} from './api/backend/encryption';
import { backendFetch } from './api/backend/request';
import { isMaterialiousAccountActive } from './backend';
import { mergeCategoryChanges, sameCategories } from './categoryMerge';
import { categoriesKey } from './categories';
import { categoriesStore } from './categoryStore';
import { categorySchema } from './deviceTransfer/payload';
import { mergeCategories } from './deviceTransfer/merge';
import { localDb, type ChannelCategory } from './dexie';
import {
	disableSettingsSyncStore,
	hydrateSettings,
	materialiousBackendStore,
	rawMasterKeyStore
} from './store';
import { configBackendCache } from './stores/backend';

const path = `/api/user/keyValue/${categoriesKey}`;
const lastSyncedKey = 'materialiousCategoriesSynced';
const syncDelayMs = 1000;

const categoriesSchema = z.array(categorySchema);
const lastSyncedSchema = z.object({ owner: z.string(), categories: categoriesSchema });

/** The account can't hold these categories, so trying again won't help. */
export class CategoriesTooLargeError extends Error {}

/** Dates as numbers, which is what `categorySchema` reads. */
function toPlain(categories: ChannelCategory[]) {
	return categories.map((category) => ({
		...category,
		created: category.created.getTime(),
		updated: category.updated.getTime()
	}));
}

/** What this device and the account last agreed on, to tell which of them changed since. */
function readLastSynced(): z.output<typeof lastSyncedSchema> | null {
	try {
		return lastSyncedSchema.parse(JSON.parse(localStorage.getItem(lastSyncedKey) ?? ''));
	} catch {
		return null;
	}
}

function writeLastSynced(owner: string, categories: ChannelCategory[]) {
	try {
		localStorage.setItem(lastSyncedKey, JSON.stringify({ owner, categories: toPlain(categories) }));
	} catch (error) {
		console.error('Failed to remember the synced categories', error);
	}
}

/** `none` if the account has no categories yet, `unsupported` if its server is too old for them. */
async function fetchCategories(): Promise<ChannelCategory[] | 'none' | 'unsupported'> {
	const resp = await backendFetch(path);
	if (resp.status === 404) return 'none';
	if (resp.status === 400) return 'unsupported';
	// Anything unreadable must not pass for an empty account, or it would be overwritten.
	if (!resp.ok) throw new Error(`Failed to load categories: ${resp.status}`);
	const { valueCipher, valueNonce } = await resp.json();
	const json = await decryptWithMasterKey(valueNonce, valueCipher);
	if (json === undefined) throw new Error('Not logged in to Materialious');
	return categoriesSchema.parse(JSON.parse(json));
}

async function uploadCategories(categories: ChannelCategory[]) {
	const encrypted = await encryptWithMasterKey(JSON.stringify(toPlain(categories)));
	if (!encrypted) throw new Error('Not logged in to Materialious');
	const resp = await backendFetch(path, {
		method: 'POST',
		body: JSON.stringify({ valueCipher: encrypted.cipher, valueNonce: encrypted.nonce })
	});
	if (resp.status === 400 || resp.status === 413) throw new CategoriesTooLargeError();
	if (!resp.ok) throw new Error(`Failed to save categories: ${resp.status}`);
}

function canSync(): boolean {
	return isMaterialiousAccountActive() && !get(disableSettingsSyncStore);
}

async function getOwner(): Promise<string | undefined> {
	const rawKey = await getRawKey();
	return rawKey && getSecureHash('categories', rawKey);
}

async function sync(onlyIfEdited: boolean) {
	await hydrateSettings();
	if (!canSync()) return;
	const masterKey = get(rawMasterKeyStore);
	const owner = await getOwner();
	if (!owner) return;

	const lastSynced = readLastSynced();
	if (onlyIfEdited && lastSynced?.owner === owner) {
		if (sameCategories(await localDb.categories.toArray(), lastSynced.categories)) return;
	}

	const fetched = await fetchCategories();
	if (fetched === 'unsupported') return;
	const remote = fetched === 'none' ? [] : fetched;
	if (!canSync() || get(rawMasterKeyStore) !== masterKey) return;

	const merged = await localDb.transaction('rw', localDb.categories, async () => {
		// Read here so an edit made during the request isn't lost.
		const local = await localDb.categories.toArray();
		let result: ChannelCategory[];
		if (!lastSynced) result = mergeCategories(local, remote);
		else if (lastSynced.owner !== owner) result = remote;
		else result = mergeCategoryChanges(lastSynced.categories, local, remote);

		if (!sameCategories(local, result)) {
			await localDb.categories.clear();
			await localDb.categories.bulkPut(result);
		}
		return result;
	});

	if (!sameCategories(merged, remote)) {
		if (!canSync() || get(rawMasterKeyStore) !== masterKey) return;
		await uploadCategories(merged);
	}
	writeLastSynced(owner, merged);
}

/** Keep categories the same on every device signed in to the Materialious account. */
export function startCategorySync(onTooLarge: () => void): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let checkAccount = false;
	let queue = Promise.resolve();
	let warned = false;

	function schedule(account: boolean) {
		checkAccount ||= account;
		clearTimeout(timer);
		timer = setTimeout(() => {
			const onlyIfEdited = !checkAccount;
			checkAccount = false;
			queue = queue
				.then(() => sync(onlyIfEdited))
				.catch((error) => {
					// Kept on this device, and tried again at the next edit or start.
					console.error('Failed to sync categories', error);
					if (!(error instanceof CategoriesTooLargeError) || warned) return;
					warned = true;
					onTooLarge();
				});
		}, syncDelayMs);
	}

	const unsubscribers = [
		categoriesStore.subscribe(() => schedule(false)),
		...[
			rawMasterKeyStore,
			configBackendCache,
			materialiousBackendStore,
			disableSettingsSyncStore
		].map((store) => store.subscribe(() => schedule(true)))
	];
	return () => {
		clearTimeout(timer);
		unsubscribers.forEach((unsubscribe) => unsubscribe());
	};
}

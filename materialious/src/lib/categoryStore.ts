import { liveQuery } from 'dexie';
import { readable, type Readable } from 'svelte/store';
import { checkCategoryName } from './categories';
import { localDb, requestPersistentStorage, type ChannelCategory } from './dexie';
import { createId } from './id';

function byCreated(a: ChannelCategory, b: ChannelCategory): number {
	return a.created.getTime() - b.created.getTime() || (a.id < b.id ? -1 : 1);
}

/** The categories on this device, oldest first. */
export const categoriesStore: Readable<ChannelCategory[]> = readable<ChannelCategory[]>(
	[],
	(set) => {
		if (typeof window === 'undefined' || !window.indexedDB) return;
		const subscription = liveQuery(() => localDb.categories.toArray()).subscribe({
			next: (categories) => set(categories.sort(byCreated)),
			error: (error) => console.error('Failed to read categories', error)
		});
		return () => subscription.unsubscribe();
	}
);

async function assertName(name: string, ownId?: string) {
	const problem = checkCategoryName(name, await localDb.categories.toArray(), ownId);
	if (problem) throw new Error(`Invalid category name: ${problem}`);
}

export async function createCategory(name: string, channelIds: string[] = []): Promise<string> {
	requestPersistentStorage();
	const id = createId();
	const now = new Date();
	await localDb.transaction('rw', localDb.categories, async () => {
		await assertName(name);
		await localDb.categories.add({
			id,
			name: name.trim(),
			channelIds: [...new Set(channelIds)],
			created: now,
			updated: now
		});
	});
	return id;
}

export async function renameCategory(id: string, name: string): Promise<void> {
	await localDb.transaction('rw', localDb.categories, async () => {
		await assertName(name, id);
		await localDb.categories.update(id, { name: name.trim(), updated: new Date() });
	});
}

export async function deleteCategory(id: string): Promise<void> {
	await localDb.categories.delete(id);
}

/** Put channels in a category, or take them out. */
export async function setInCategory(
	id: string,
	channelIds: string[],
	included: boolean
): Promise<void> {
	await localDb.transaction('rw', localDb.categories, async () => {
		const category = await localDb.categories.get(id);
		if (!category) return;
		const next = new Set(category.channelIds);
		for (const channelId of channelIds) {
			if (included) next.add(channelId);
			else next.delete(channelId);
		}
		await localDb.categories.update(id, { channelIds: [...next], updated: new Date() });
	});
}

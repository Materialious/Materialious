import { mergeCategories } from './deviceTransfer/merge.ts';
import type { ChannelCategory } from './dexie';

function canonical(categories: ChannelCategory[]): string {
	return JSON.stringify(
		categories
			.map(({ id, name, channelIds }) => [id, name, [...channelIds].sort()])
			.sort(([a], [b]) => (a < b ? -1 : 1))
	);
}

/** Whether both hold the same categories, whatever their order. */
export function sameCategories(a: ChannelCategory[], b: ChannelCategory[]): boolean {
	return canonical(a) === canonical(b);
}

function mergeCategory(
	base: ChannelCategory,
	local: ChannelCategory,
	remote: ChannelCategory
): ChannelCategory {
	const before = new Set(base.channelIds);
	const here = new Set(local.channelIds);
	const channelIds = new Set(remote.channelIds);
	for (const id of here) if (!before.has(id)) channelIds.add(id);
	for (const id of before) if (!here.has(id)) channelIds.delete(id);

	const renamedHere = local.name !== base.name;
	const renamedThere = remote.name !== base.name;
	const useLocalName = renamedHere && (!renamedThere || local.updated > remote.updated);
	return {
		...remote,
		name: useLocalName ? local.name : remote.name,
		channelIds: [...channelIds],
		updated: local.updated > remote.updated ? local.updated : remote.updated
	};
}

/**
 * Apply what changed on this device since `base`, the last synced copy, to the account's
 * categories. A category deleted on either side stays deleted.
 */
export function mergeCategoryChanges(
	base: ChannelCategory[],
	local: ChannelCategory[],
	remote: ChannelCategory[]
): ChannelCategory[] {
	const before = new Map(base.map((category) => [category.id, category]));
	const here = new Map(local.map((category) => [category.id, category]));
	const there = new Set(remote.map((category) => category.id));

	const kept = remote.flatMap((category) => {
		const old = before.get(category.id);
		const mine = here.get(category.id);
		if (!mine) return old ? [] : [category];
		return [mergeCategory(old ?? { ...mine, channelIds: [] }, mine, category)];
	});
	const created = local.filter(({ id }) => !before.has(id) && !there.has(id));
	return mergeCategories(kept, created);
}

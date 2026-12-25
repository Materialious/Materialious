import type { ChannelCategory } from './dexie';

export const maxCategoryNameLength = 50;

/** Where a Materialious account keeps its encrypted categories in the key-value storage. */
export const categoriesKey = 'channelCategories';

/** Shown alongside the user's categories. Their ids are hex, so these can't clash. */
export const allCategories = 'all';
export const uncategorised = 'uncategorised';

type CategoryChannels = Pick<ChannelCategory, 'id' | 'channelIds'>;

/** The items whose channel is in the category. An unknown category shows everything. */
export function filterByCategory<T extends { authorId: string }>(
	items: T[],
	categories: CategoryChannels[],
	selected: string
): T[] {
	if (selected === uncategorised) {
		const categorised = new Set(categories.flatMap((category) => category.channelIds));
		return items.filter((item) => !categorised.has(item.authorId));
	}
	const category = categories.find(({ id }) => id === selected);
	if (!category) return items;
	const channels = new Set(category.channelIds);
	return items.filter((item) => channels.has(item.authorId));
}

/** The selection to use, as the selected category may since have been deleted. */
export function resolveSelectedCategory(categories: { id: string }[], selected: string): string {
	if (categories.length === 0) return allCategories;
	if (selected === uncategorised) return selected;
	return categories.some(({ id }) => id === selected) ? selected : allCategories;
}

export function isSameCategoryName(a: string, b: string): boolean {
	return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export function checkCategoryName(
	name: string,
	categories: Pick<ChannelCategory, 'id' | 'name'>[],
	ownId?: string
): 'empty' | 'tooLong' | 'taken' | null {
	const trimmed = name.trim();
	if (!trimmed) return 'empty';
	if (trimmed.length > maxCategoryNameLength) return 'tooLong';
	const taken = categories.some(
		(category) => category.id !== ownId && isSameCategoryName(category.name, trimmed)
	);
	return taken ? 'taken' : null;
}

/** In the order they are offered before anyone moves them. */
export const homeSectionIds = [
	'continueWatching',
	'favourites',
	'subscriptions',
	'popular'
] as const;

export type HomeSectionId = (typeof homeSectionIds)[number];
export type HomeSection = { id: HomeSectionId; enabled: boolean };
/** Can hold sections from other versions, or be hand-written. `null` follows the default. */
export type SavedHomeSections = { id: string; enabled: boolean }[] | null;

function isHomeSectionId(id: string): id is HomeSectionId {
	return (homeSectionIds as readonly string[]).includes(id);
}

function defaultHomeSections(popularAvailable: boolean): HomeSection[] {
	const shown: HomeSectionId = popularAvailable ? 'popular' : 'subscriptions';
	return homeSectionIds.map((id) => ({ id, enabled: id === shown }));
}

/** Every known section in the user's order, including ones the current engine cannot show. */
export function getHomeSections(
	saved: SavedHomeSections | undefined,
	popularAvailable: boolean
): HomeSection[] {
	if (!saved) return defaultHomeSections(popularAvailable);

	const sections: HomeSection[] = [];
	for (const { id, enabled } of saved) {
		if (isHomeSectionId(id) && !sections.some((section) => section.id === id)) {
			sections.push({ id, enabled });
		}
	}
	for (const id of homeSectionIds) {
		if (!sections.some((section) => section.id === id)) sections.push({ id, enabled: false });
	}
	return sections;
}

/** The sections to show on home, in order. */
export function getEnabledSections(
	sections: HomeSection[],
	popularAvailable: boolean
): HomeSectionId[] {
	const enabled = sections.filter((section) => section.enabled).map((section) => section.id);
	if (popularAvailable) return enabled;

	const available = enabled.filter((id) => id !== 'popular');
	// Popular alone would leave home blank after switching to an engine without it.
	return enabled.length > 0 && available.length === 0 ? ['subscriptions'] : available;
}

/** Swaps a section with its neighbour in the list the user sees. */
export function moveHomeSection(
	sections: HomeSection[],
	id: HomeSectionId,
	direction: -1 | 1,
	popularAvailable: boolean
): HomeSection[] {
	const listed = sections.filter((section) => popularAvailable || section.id !== 'popular');
	const neighbour = listed[listed.findIndex((section) => section.id === id) + direction];
	if (!neighbour) return sections;

	const from = sections.findIndex((section) => section.id === id);
	const to = sections.indexOf(neighbour);
	const moved = [...sections];
	[moved[from], moved[to]] = [moved[to], moved[from]];
	return moved;
}

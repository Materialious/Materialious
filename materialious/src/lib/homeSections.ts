/** In the order they are offered before anyone moves them. */
export const homeSectionIds = [
	'continueWatching',
	'favourites',
	'subscriptions',
	'popular'
] as const;

export type HomeSectionId = (typeof homeSectionIds)[number];
/** One large video with the next ones beside it, one line that scrolls sideways, or a grid. */
export const homeSectionLayouts = ['spotlight', 'row', 'grid'] as const;
export type HomeSectionLayout = (typeof homeSectionLayouts)[number];
export const MAX_GRID_ROWS = 10;
export type HomeSection = {
	id: HomeSectionId;
	enabled: boolean;
	layout: HomeSectionLayout;
	/** Only for grids. Without it, the grid decides from its place on the page. */
	maxRows?: number;
};
/** Can hold sections from other versions, or be hand-written. `null` follows the default. */
export type SavedHomeSections =
	{ id: string; enabled: boolean; layout?: HomeSectionLayout; maxRows?: number }[] | null;

function isHomeSectionId(id: string): id is HomeSectionId {
	return (homeSectionIds as readonly string[]).includes(id);
}

const defaultLayouts: Record<HomeSectionId, HomeSectionLayout> = {
	continueWatching: 'spotlight',
	favourites: 'row',
	subscriptions: 'row',
	popular: 'grid'
};

function defaultHomeSections(): HomeSection[] {
	return homeSectionIds.map((id) => ({
		id,
		enabled: id !== 'popular',
		layout: defaultLayouts[id]
	}));
}

/** Every known section in the user's order, including ones the current engine cannot show. */
export function getHomeSections(saved: SavedHomeSections | undefined): HomeSection[] {
	if (!saved) return defaultHomeSections();

	const sections: HomeSection[] = [];
	for (const { id, enabled, layout, maxRows } of saved) {
		if (isHomeSectionId(id) && !sections.some((section) => section.id === id)) {
			sections.push({
				id,
				enabled,
				layout: layout ?? defaultLayouts[id],
				...(maxRows && { maxRows })
			});
		}
	}
	for (const id of homeSectionIds) {
		if (!sections.some((section) => section.id === id)) {
			sections.push({ id, enabled: false, layout: defaultLayouts[id] });
		}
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

/** Videos next to each other in a grid. Matches the columns in ContentColumn.svelte. */
export function gridColumns(width: number, androidTv: boolean): number {
	if (width <= 600) return 1;
	if (androidTv) return 3;
	if (width <= 992) return 2;
	return width <= 1750 ? 3 : 6;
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

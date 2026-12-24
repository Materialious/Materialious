import type { ThemeColors, ThemeKey } from './index';
import { contrast, isPresetApplied, pickOn, type Preset } from './presets/shared';

export type ThemeMode = 'light' | 'dark';

/** Colors for light and dark mode. Themes saved by older versions only have one of them. */
export type ThemeVariants = Partial<Record<ThemeMode, ThemeColors>>;

/** Either colors for each mode, or one set used in both as older versions and `advancedTheming` do. */
export type SavedColors = ThemeColors | ThemeVariants;

export type Theme = {
	id: string;
	label: string;
	variants: ThemeVariants;
};

export type CustomTheme = Theme & { borderRadius: number };

/** How custom themes were saved before they had light and dark colors. */
export type LegacyCustomTheme = Preset & { borderRadius: number };

export const themeModes: ThemeMode[] = ['light', 'dark'];

export function toMode(isDark: boolean): ThemeMode {
	return isDark ? 'dark' : 'light';
}

export function hasVariants(saved: SavedColors): saved is ThemeVariants {
	return 'light' in saved || 'dark' in saved;
}

export function colorsForMode(saved: SavedColors, mode: ThemeMode): ThemeColors {
	return hasVariants(saved) ? (saved[mode] ?? {}) : saved;
}

export function readCustomTheme(saved: CustomTheme | LegacyCustomTheme): CustomTheme {
	if ('variants' in saved) return saved;

	return {
		id: saved.id,
		label: saved.label,
		variants: { [toMode(saved.dark)]: saved.colors },
		borderRadius: saved.borderRadius
	};
}

/** Pairs each dark preset with the light preset of its family. */
export function pairPresets(presets: Preset[]): Theme[] {
	return presets
		.filter((preset) => preset.dark)
		.map((dark) => ({
			id: dark.id,
			label: dark.label.replace(/ Dark$/, ''),
			variants: {
				light: presets.find((preset) => !preset.dark && preset.family === dark.family)?.colors,
				dark: dark.colors
			}
		}));
}

/** Whether saved colors are the theme's. A single set of colors only has to match the current mode. */
export function isThemeApplied(theme: Theme, saved: SavedColors, mode: ThemeMode): boolean {
	const modes = hasVariants(saved) ? themeModes.filter((key) => theme.variants[key]) : [mode];

	return (
		modes.length > 0 &&
		modes.every((key) => {
			const colors = theme.variants[key];
			return !!colors && isPresetApplied({ colors }, colorsForMode(saved, key));
		})
	);
}

export type ColorGroup = { id: string; keys: ThemeKey[] };

/** The colors that change the look the most. Each sets every key that should stay the same color. */
export const mainColors: ColorGroup[] = [
	{ id: 'accent', keys: ['--primary'] },
	{ id: 'page', keys: ['--surface', '--background'] },
	{ id: 'panels', keys: ['--surface-container'] },
	{ id: 'cards', keys: ['--surface-container-highest'] },
	{ id: 'text', keys: ['--on-surface', '--on-background'] },
	{ id: 'secondaryText', keys: ['--on-surface-variant'] }
];

/** Changes for one of `mainColors`, keeping text on the accent color readable. */
export function changeMainColor(group: ColorGroup, color: string, current: ThemeColors) {
	const changes: ThemeColors = Object.fromEntries(group.keys.map((key) => [key, color]));

	if (group.id === 'accent') {
		const candidates = [current['--on-primary'], current['--surface'], current['--on-surface']];
		changes['--on-primary'] = pickOn(
			color,
			candidates.filter((candidate) => candidate !== undefined)
		);
	}

	return changes;
}

const textPairs: [ThemeKey, ThemeKey, number][] = [
	['--on-primary', '--primary', 4.5],
	['--on-secondary', '--secondary', 4.5],
	['--on-tertiary', '--tertiary', 4.5],
	['--on-error', '--error', 4.5],
	['--on-primary-container', '--primary-container', 4.5],
	['--on-secondary-container', '--secondary-container', 4.5],
	['--on-tertiary-container', '--tertiary-container', 4.5],
	['--on-error-container', '--error-container', 4.5],
	['--on-surface', '--surface', 4.5],
	['--on-surface', '--surface-container', 4.5],
	['--on-surface', '--surface-container-highest', 4.5],
	['--on-surface-variant', '--surface', 3],
	['--on-surface-variant', '--surface-container-highest', 3]
];

/** Text colors that are hard to read on their background. */
export function findUnreadable(colors: ThemeColors): { text: ThemeKey; background: ThemeKey }[] {
	return textPairs
		.filter(([text, background, minimum]) => {
			const [foreground, behind] = [colors[text]?.trim(), colors[background]?.trim()];
			return !!foreground && !!behind && contrast(foreground, behind) < minimum;
		})
		.map(([text, background]) => ({ text, background }));
}

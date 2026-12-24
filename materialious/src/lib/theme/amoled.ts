import type { ThemeColors, ThemeKey } from './index';

/**
 * Everything is pure black so its pixels are switched off, except a faint fill on buttons, fields
 * and cards. The outlines that set elements apart are in `global.css`, under `.amoled`.
 */
export const amoledColors = {
	'--background': '#000000',
	'--surface': '#000000',
	'--surface-dim': '#000000',
	'--surface-container-lowest': '#000000',
	'--surface-container-low': '#000000',
	'--surface-container': '#000000',
	'--surface-container-high': '#0a0a0a',
	'--surface-container-highest': '#141414',
	'--outline-variant': '#5e5e5e'
} satisfies ThemeColors;

const legacyKeys: ThemeKey[] = [
	'--surface',
	'--surface-container-lowest',
	'--surface-container-low',
	'--surface-container',
	'--surface-container-high',
	'--surface-container-highest'
];

/**
 * Enabling AMOLED used to save a palette with every surface set to `#000`. Replaces those saved
 * colors with the current palette. The color picker only saves six digit hex values, so colors
 * someone picked themselves are left alone.
 */
export function upgradeLegacyAmoled(colors: ThemeColors): ThemeColors {
	const isLegacy = legacyKeys.every((key) => colors[key]?.trim() === '#000');
	return isLegacy ? { ...colors, ...amoledColors } : colors;
}

/** Whether saved colors use the AMOLED surfaces, whatever their accent colors are. */
export function hasAmoledSurfaces(colors: ThemeColors): boolean {
	const upgraded = upgradeLegacyAmoled(colors);
	return Object.entries(amoledColors).every(
		([key, value]) => upgraded[key as ThemeKey]?.trim() === value
	);
}

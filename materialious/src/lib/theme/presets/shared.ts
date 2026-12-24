import type { ThemeColors } from '../index';

export type Preset = {
	id: string;
	family: string;
	label: string;
	dark: boolean;
	colors: ThemeColors;
};

export type CustomPreset = Preset & {
	borderRadius: number;
};

/**
 * Palette colours a preset maps onto Material roles.
 *
 * Surface tones are ordered from the page outwards: in dark themes
 * `backgroundDarker` < `backgroundAlt` < `surfaceLow` < `surfaceHigh` (each lighter),
 * in light themes `background` > `backgroundAlt` > `backgroundDarker` > `surfaceLow` > `surfaceHigh`
 * (each darker). On-colours are derived, picking whichever palette text colour is readable.
 */
export type MaterialSeed = {
	primary: string;
	primaryContainer: string;
	secondary: string;
	secondaryContainer: string;
	tertiary: string;
	tertiaryContainer: string;
	error: string;
	errorContainer: string;
	background: string;
	backgroundAlt: string;
	backgroundDarker: string;
	surfaceLow: string;
	/** Tone between `surfaceLow` and `surfaceHigh`; defaults to their midpoint. */
	surfaceMid?: string;
	surfaceHigh: string;
	onSurface: string;
	onSurfaceVariant: string;
	outline: string;
	outlineVariant: string;
	/** Defaults to `primary`. */
	inversePrimary?: string;
};

/** WCAG AA minimum for normal text. */
const MIN_TEXT_CONTRAST = 4.5;

function parseHex(hex: string): [number, number, number] {
	let value = hex.replace('#', '');
	if (value.length === 3) value = [...value].map((c) => c + c).join('');
	return [0, 2, 4].map((i) => parseInt(value.substring(i, i + 2), 16)) as [number, number, number];
}

function relativeLuminance(hex: string): number {
	const [r, g, b] = parseHex(hex).map((channel) => {
		const c = channel / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two hex colours (1–21). */
export function contrast(a: string, b: string): number {
	const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
	return (light + 0.05) / (dark + 0.05);
}

/** Midpoint of two hex colours. */
export function mix(a: string, b: string): string {
	const [ca, cb] = [parseHex(a), parseHex(b)];
	return `#${ca
		.map((v, i) =>
			Math.round((v + cb[i]) / 2)
				.toString(16)
				.padStart(2, '0')
		)
		.join('')}`;
}

/**
 * First palette colour readable on `background`; if none is, the most readable
 * of the palette colours, white and black.
 */
function pickOn(background: string, candidates: string[]): string {
	const readable = candidates.find((c) => contrast(c, background) >= MIN_TEXT_CONTRAST);
	if (readable) return readable;

	return [...candidates, '#ffffff', '#000000'].reduce((best, c) =>
		contrast(c, background) > contrast(best, background) ? c : best
	);
}

export function buildTheme(seed: MaterialSeed, dark: boolean): ThemeColors {
	// Filled accents read best with the page colour on them; containers with the text colour.
	const onAccent = (accent: string) => pickOn(accent, [seed.background, seed.onSurface]);
	const onContainer = (container: string) => pickOn(container, [seed.onSurface, seed.background]);

	const surfaceMid = seed.surfaceMid ?? mix(seed.surfaceLow, seed.surfaceHigh);

	return {
		'--primary': seed.primary,
		'--on-primary': onAccent(seed.primary),
		'--primary-container': seed.primaryContainer,
		'--on-primary-container': onContainer(seed.primaryContainer),
		'--secondary': seed.secondary,
		'--on-secondary': onAccent(seed.secondary),
		'--secondary-container': seed.secondaryContainer,
		'--on-secondary-container': onContainer(seed.secondaryContainer),
		'--tertiary': seed.tertiary,
		'--on-tertiary': onAccent(seed.tertiary),
		'--tertiary-container': seed.tertiaryContainer,
		'--on-tertiary-container': onContainer(seed.tertiaryContainer),
		'--error': seed.error,
		'--on-error': onAccent(seed.error),
		'--error-container': seed.errorContainer,
		'--on-error-container': onContainer(seed.errorContainer),
		'--background': seed.background,
		'--on-background': seed.onSurface,
		'--surface': seed.background,
		'--on-surface': seed.onSurface,
		'--surface-variant': seed.surfaceLow,
		'--on-surface-variant': seed.onSurfaceVariant,
		'--outline': seed.outline,
		'--outline-variant': seed.outlineVariant,
		'--shadow': '#000000',
		'--scrim': '#000000',
		// Snackbars and tooltips: the opposite tone of the page.
		'--inverse-surface': seed.onSurface,
		'--inverse-on-surface': seed.background,
		'--inverse-primary': seed.inversePrimary ?? seed.primary,
		'--surface-dim': dark ? seed.background : seed.backgroundDarker,
		'--surface-bright': dark ? seed.surfaceHigh : seed.background,
		'--surface-container-lowest': dark ? seed.backgroundDarker : seed.background,
		'--surface-container-low': seed.backgroundAlt,
		'--surface-container': dark ? seed.surfaceLow : seed.backgroundDarker,
		'--surface-container-high': dark ? surfaceMid : seed.surfaceLow,
		'--surface-container-highest': seed.surfaceHigh
	};
}

/** Whether saved theme colors are the preset's, ignoring keys that weren't saved. */
export function isPresetApplied(preset: Preset, colors: ThemeColors): boolean {
	if (!colors['--surface'] || !colors['--primary']) return false;

	return (Object.keys(preset.colors) as (keyof ThemeColors)[]).every((key) => {
		const saved = colors[key]?.trim().toLowerCase();
		return !saved || saved === preset.colors[key]?.trim().toLowerCase();
	});
}

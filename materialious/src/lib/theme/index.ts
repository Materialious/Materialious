import { Capacitor, SystemBarType } from '@capacitor/core';
import ui from 'beercss';
import { derived, get, readable } from 'svelte/store';
import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import {
	darkModeStore,
	interfaceAdvancedThemingStore,
	interfaceAmoledTheme,
	themeColorStore
} from '../store';
import { amoledColors, hasAmoledSurfaces, upgradeLegacyAmoled } from './amoled';
import { colorsForMode, toMode, type ThemeMode, type ThemeVariants } from './variants';

export type ThemeKey =
	| '--primary'
	| '--on-primary'
	| '--primary-container'
	| '--on-primary-container'
	| '--secondary'
	| '--on-secondary'
	| '--secondary-container'
	| '--on-secondary-container'
	| '--tertiary'
	| '--on-tertiary'
	| '--tertiary-container'
	| '--on-tertiary-container'
	| '--error'
	| '--on-error'
	| '--error-container'
	| '--on-error-container'
	| '--background'
	| '--on-background'
	| '--surface'
	| '--on-surface'
	| '--surface-variant'
	| '--on-surface-variant'
	| '--outline'
	| '--outline-variant'
	| '--shadow'
	| '--scrim'
	| '--inverse-surface'
	| '--inverse-on-surface'
	| '--inverse-primary'
	| '--surface-dim'
	| '--surface-bright'
	| '--surface-container-lowest'
	| '--surface-container-low'
	| '--surface-container'
	| '--surface-container-high'
	| '--surface-container-highest';

export type ThemeColors = Partial<Record<ThemeKey, string>>;

const prefersDark = readable(false, (set) => {
	if (typeof window === 'undefined') return;
	const query = window.matchMedia('(prefers-color-scheme: dark)');
	const update = () => set(query.matches);
	update();
	query.addEventListener('change', update);
	return () => query.removeEventListener('change', update);
});

/** Whether dark mode is on screen, following the device unless a mode was chosen. */
export const isDarkStore = derived(
	[darkModeStore, prefersDark],
	([chosen, devicePrefersDark]) => chosen ?? devicePrefersDark
);

/** The saved colors for the mode on screen, empty when the theme comes from the theme color. */
export const activeColorsStore = derived(
	[interfaceAdvancedThemingStore, isDarkStore],
	([saved, isDark]) => colorsForMode(saved, toMode(isDark))
);

/** Whether AMOLED is on screen, including custom themes saved from it. */
export const amoledActiveStore = derived(
	[isDarkStore, interfaceAmoledTheme, activeColorsStore],
	([isDark, isAmoled, colors]) =>
		isDark && (Object.keys(colors).length > 0 ? hasAmoledSurfaces(colors) : isAmoled)
);

function parseDeclarations(css: string): ThemeColors {
	return Object.fromEntries(
		css
			.split(';')
			.filter(Boolean)
			.map((declaration) => declaration.split(':').map((part) => part.trim()))
	);
}

/** The light and dark colors of the theme color, or of the default theme when none is chosen. */
export async function getBaseTheme(
	themeColor: string | null = get(themeColorStore)
): Promise<Record<ThemeMode, ThemeColors>> {
	if (themeColor) return generateTheme(themeColor);

	const generated = await ui('theme');
	if (typeof generated !== 'object') return { light: {}, dark: {} };

	return {
		light: parseDeclarations(generated.light),
		dark: parseDeclarations(generated.dark)
	};
}

/** Generates light and dark colors from one color, without changing the theme on screen. */
export async function generateTheme(color: string): Promise<Record<ThemeMode, ThemeColors>> {
	const generated = await globalThis.materialDynamicColors(color);

	const toColors = (scheme: object): ThemeColors =>
		Object.fromEntries(
			Object.entries(scheme).map(([name, value]) => [
				`--${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`,
				value
			])
		);

	return { light: toColors(generated.light), dark: toColors(generated.dark) };
}

/** Generates whichever mode a theme has no colors for from its main color in the other mode. */
export async function completeVariants(
	variants: ThemeVariants
): Promise<Record<ThemeMode, ThemeColors>> {
	const { light, dark } = variants;
	if (light && dark) return { light, dark };

	const primary = (light ?? dark)?.['--primary'];
	const generated = primary ? await generateTheme(primary) : await getBaseTheme();
	return { light: light ?? generated.light, dark: dark ?? generated.dark };
}

export async function setStatusBarColor() {
	if (Capacitor.getPlatform() !== 'android') return;
	await SystemBars.setStyle({
		style: get(isDarkStore) ? SystemBarsStyle.Dark : SystemBarsStyle.Light
	});
	await SystemBars.show({
		bar: SystemBarType.NavigationBar
	});
	await SystemBars.show({
		bar: SystemBarType.StatusBar
	});
}

/** Shows the saved theme for the current mode. */
export function applyTheme() {
	const isDark = get(isDarkStore);
	const colors = colorsForMode(get(interfaceAdvancedThemingStore), toMode(isDark));

	clearThemeColors();
	// Restores the colors generated from the theme color, which any saved colors go on top of.
	ui('mode', toMode(isDark));

	if (Object.keys(colors).length > 0) {
		setThemeColors(colors);
	} else if (isDark && get(interfaceAmoledTheme)) {
		setThemeColors(amoledColors);
	}
}

function setThemeColors(theme: ThemeColors) {
	for (const [themeKey, themeValue] of Object.entries(upgradeLegacyAmoled(theme))) {
		setThemeColor(themeKey as ThemeKey, themeValue.trim());
	}
}

function clearThemeColors() {
	const allKeys: ThemeKey[] = [
		'--primary',
		'--on-primary',
		'--primary-container',
		'--on-primary-container',
		'--secondary',
		'--on-secondary',
		'--secondary-container',
		'--on-secondary-container',
		'--tertiary',
		'--on-tertiary',
		'--tertiary-container',
		'--on-tertiary-container',
		'--error',
		'--on-error',
		'--error-container',
		'--on-error-container',
		'--background',
		'--on-background',
		'--surface',
		'--on-surface',
		'--surface-variant',
		'--on-surface-variant',
		'--outline',
		'--outline-variant',
		'--shadow',
		'--scrim',
		'--inverse-surface',
		'--inverse-on-surface',
		'--inverse-primary',
		'--surface-dim',
		'--surface-bright',
		'--surface-container-lowest',
		'--surface-container-low',
		'--surface-container',
		'--surface-container-high',
		'--surface-container-highest'
	];
	for (const key of allKeys) {
		document.documentElement.style.removeProperty(key);
		document.body.style.removeProperty(key);
	}
}

function setThemeColor(theme: ThemeKey, color: string) {
	document.documentElement.style.setProperty(theme, color.trim());
	document.body.style.setProperty(theme, color.trim());
}

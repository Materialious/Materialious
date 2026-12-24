import { Capacitor, SystemBarType } from '@capacitor/core';
import ui from 'beercss';
import { derived, get } from 'svelte/store';
import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import { darkModeStore, interfaceAdvancedThemingStore, interfaceAmoledTheme } from '../store';
import { amoledColors, hasAmoledSurfaces, upgradeLegacyAmoled } from './amoled';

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

/** Whether AMOLED is on screen, including custom themes saved from it. */
export const amoledActiveStore = derived(
	[darkModeStore, interfaceAmoledTheme, interfaceAdvancedThemingStore],
	([isDark, isAmoled, colors]) =>
		!!isDark && (Object.keys(colors).length > 0 ? hasAmoledSurfaces(colors) : isAmoled)
);

export async function getDynamicTheme(mode?: string): Promise<ThemeColors> {
	const givenSettings = await ui('theme');

	if (typeof givenSettings !== 'object') return {};

	// @ts-expect-error Works as expected
	const themes: string = givenSettings[mode ? mode : (ui('mode') as string)];
	const themeVars: Record<string, string> = {};
	for (const keyVar of themes.split(';')) {
		const [key, value] = keyVar.split(':');
		themeVars[key] = window.getComputedStyle(document.body).getPropertyValue(key) ?? value;
	}

	delete themeVars[''];

	return themeVars;
}

/** The dark colors generated from the theme color, even while other colors are applied. */
export async function getGeneratedDarkTheme(): Promise<ThemeColors> {
	const generated = await ui('theme');
	if (typeof generated !== 'object') return {};

	return Object.fromEntries(
		generated.dark
			.split(';')
			.filter(Boolean)
			.map((declaration) => declaration.split(':').map((part) => part.trim()))
	);
}

export async function setStatusBarColor() {
	if (Capacitor.getPlatform() !== 'android') return;
	await SystemBars.setStyle({
		style: get(darkModeStore) ? SystemBarsStyle.Dark : SystemBarsStyle.Light
	});
	await SystemBars.show({
		bar: SystemBarType.NavigationBar
	});
	await SystemBars.show({
		bar: SystemBarType.StatusBar
	});
}

export function setAmoledTheme() {
	// Restores the colors generated from the theme color, which AMOLED is layered on top of.
	setTheme();

	if (get(interfaceAmoledTheme) && get(darkModeStore)) {
		setThemeColors(amoledColors);
	}
}

export function setTheme() {
	const isDark = get(darkModeStore);

	if (isDark === null) {
		if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
			darkModeStore.set(true);
			ui('mode', 'dark');
		} else {
			darkModeStore.set(false);
			ui('mode', 'light');
		}
	} else {
		if (isDark) {
			ui('mode', 'dark');
		} else {
			ui('mode', 'light');
		}
	}
}

export function setThemeColors(theme: ThemeColors) {
	for (const [themeKey, themeValue] of Object.entries(upgradeLegacyAmoled(theme))) {
		setThemeColor(themeKey as ThemeKey, themeValue.trim());
	}
}

export function clearThemeColors() {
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

export function setThemeColor(theme: ThemeKey, color: string) {
	document.documentElement.style.setProperty(theme, color.trim());
	document.body.style.setProperty(theme, color.trim());
}

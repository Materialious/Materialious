// Checks light and dark theme pairing, themes saved by older versions, and the theme editor's colors.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

// These modules use bundler-style extensionless imports; resolve them to .ts here.
registerHooks({
	resolve(specifier, context, nextResolve) {
		if (specifier.startsWith('.') && !/\.[a-z]+$/.test(specifier)) {
			try {
				return nextResolve(`${specifier}.ts`, context);
			} catch {
				return nextResolve(`${specifier}/index.ts`, context);
			}
		}
		return nextResolve(specifier, context);
	}
});

const { presets, themes } = await import('../src/lib/theme/presets/index.ts');
const { contrast } = await import('../src/lib/theme/presets/shared.ts');
const {
	changeMainColor,
	colorsForMode,
	findUnreadable,
	isThemeApplied,
	mainColors,
	readCustomTheme
} = await import('../src/lib/theme/variants.ts');
const { hexToHue, hueToHex } = await import('../src/lib/theme/hue.ts');

test('every built-in theme has light and dark colors, and no preset is left out', () => {
	for (const theme of themes) {
		assert.ok(theme.variants.light, `${theme.label} light`);
		assert.ok(theme.variants.dark, `${theme.label} dark`);
	}

	const paired = new Set(themes.flatMap(({ variants }) => [variants.light, variants.dark]));
	for (const preset of presets) assert.ok(paired.has(preset.colors), preset.label);
});

test('a saved pair identifies one theme in both modes, even when themes share light colors', () => {
	for (const theme of themes) {
		for (const mode of ['light', 'dark'] as const) {
			const matches = themes.filter((other) => isThemeApplied(other, theme.variants, mode));
			assert.deepEqual(
				matches.map(({ id }) => id),
				[theme.id]
			);
		}
	}
});

test('one set of saved colors is used in both modes and matches its theme', () => {
	const [theme] = themes;
	const saved = theme.variants.dark!;
	assert.equal(colorsForMode(saved, 'light'), saved);
	assert.equal(colorsForMode(theme.variants, 'light'), theme.variants.light);
	assert.ok(isThemeApplied(theme, saved, 'dark'));
	assert.ok(!isThemeApplied(theme, saved, 'light'));
	assert.ok(!isThemeApplied(theme, {}, 'dark'));
});

test('themes saved by older versions are kept', () => {
	const colors = { '--primary': '#123456' } as const;
	assert.deepEqual(
		readCustomTheme({
			id: 'a',
			family: 'Custom',
			label: 'Old',
			dark: false,
			colors,
			borderRadius: 1
		}),
		{ id: 'a', label: 'Old', variants: { light: colors }, borderRadius: 1 }
	);
});

test('changing the accent keeps text on it readable', () => {
	const accent = mainColors.find(({ id }) => id === 'accent')!;
	for (const color of ['#ffffff', '#000000', '#ffff00', '#00008b']) {
		const changes = changeMainColor(accent, color, themes[0].variants.dark!);
		assert.ok(contrast(changes['--on-primary']!, color) >= 4.5, color);
	}
});

test('only unreadable text is reported', () => {
	for (const { colors, label } of presets) assert.deepEqual(findUnreadable(colors), [], label);
	assert.deepEqual(findUnreadable({ '--surface': '#ffffff', '--on-surface': '#eeeeee' }), [
		{ text: '--on-surface', background: '--surface' }
	]);
});

test('the hue slider keeps its position', () => {
	for (let hue = 0; hue < 360; hue++) {
		const difference = Math.abs(hexToHue(hueToHex(hue)) - hue);
		assert.ok(Math.min(difference, 360 - difference) <= 1, String(hue));
	}
	assert.equal(hexToHue('#888'), 0);
});

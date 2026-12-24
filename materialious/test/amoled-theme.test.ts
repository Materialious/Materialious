// Checks the AMOLED palette keeps the page black while raised surfaces stay visible and readable.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { amoledColors, hasAmoledSurfaces, upgradeLegacyAmoled } from '../src/lib/theme/amoled.ts';
import { contrast } from '../src/lib/theme/presets/shared.ts';

const ladder = [
	'--surface-container-lowest',
	'--surface-container-low',
	'--surface-container',
	'--surface-container-high',
	'--surface-container-highest'
] as const;

test('the page, sidebar, dialogs and menus are pure black', () => {
	for (const key of ['--surface', '--background', '--surface-container'] as const) {
		assert.equal(amoledColors[key], '#000000', key);
	}
});

test('buttons and cards have a fill that is visible but close to black', () => {
	const fill = contrast(amoledColors['--surface-container-highest'], '#000000');
	assert.ok(fill > 1.1 && fill < 1.25, String(fill));
});

test('borders are visible on the page and dialogs', () => {
	for (const key of ['--surface', '--surface-container'] as const) {
		assert.ok(contrast(amoledColors['--outline-variant'], amoledColors[key]) >= 3, key);
	}
});

test('secondary text is readable on every surface', () => {
	for (const key of ladder) assert.ok(contrast('#cac4cf', amoledColors[key]) >= 7, key);
});

test('saved all-black palettes are upgraded and keep their accent', () => {
	const legacy = Object.fromEntries(['--surface', ...ladder].map((key) => [key, '#000']));
	assert.deepEqual(upgradeLegacyAmoled({ ...legacy, '--primary': '#ff0000' }), {
		'--primary': '#ff0000',
		...amoledColors
	});
});

test('custom colors are left alone', () => {
	const custom = Object.fromEntries(['--surface', ...ladder].map((key) => [key, '#000000']));
	assert.equal(upgradeLegacyAmoled(custom), custom);
});

test('AMOLED surfaces are recognised with any accent, including saved all-black ones', () => {
	const legacy = Object.fromEntries(['--surface', ...ladder].map((key) => [key, '#000']));
	assert.ok(hasAmoledSurfaces({ ...amoledColors, '--primary': '#ff0000' }));
	assert.ok(hasAmoledSurfaces(legacy));
	assert.ok(!hasAmoledSurfaces({ ...amoledColors, '--surface': '#2e3440' }));
	assert.ok(!hasAmoledSurfaces({}));
});

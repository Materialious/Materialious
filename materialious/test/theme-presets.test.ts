// Checks every built-in theme preset is readable: each on-colour against its
// background, text on every surface tone, and a consistent surface ladder.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

// The preset modules use bundler-style extensionless imports; resolve them to .ts here.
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

const { presets } = await import('../src/lib/theme/presets/index.ts');
const { contrast, isPresetApplied } = await import('../src/lib/theme/presets/shared.ts');

const TEXT = 4.5;
const NON_TEXT = 3;

const SURFACE_LADDER = [
	'--surface-container-lowest',
	'--surface-container-low',
	'--surface-container',
	'--surface-container-high',
	'--surface-container-highest'
] as const;

function luminance(hex: string): number {
	// contrast against black is monotonic in luminance
	return contrast(hex, '#000000');
}

for (const preset of presets) {
	test(`${preset.label} is readable`, () => {
		const c = preset.colors as Record<string, string>;
		const failures: string[] = [];

		const expect = (fg: string, bg: string, min: number) => {
			const ratio = contrast(c[fg], c[bg]);
			if (ratio < min) {
				failures.push(`${fg} on ${bg}: ${ratio.toFixed(2)} < ${min} (${c[fg]} on ${c[bg]})`);
			}
		};

		for (const role of ['primary', 'secondary', 'tertiary', 'error']) {
			expect(`--on-${role}`, `--${role}`, TEXT);
			expect(`--on-${role}-container`, `--${role}-container`, TEXT);
		}
		expect('--inverse-on-surface', '--inverse-surface', TEXT);
		expect('--on-surface', '--surface', TEXT);
		expect('--on-surface', '--surface-variant', TEXT);
		for (const level of SURFACE_LADDER) expect('--on-surface', level, TEXT);
		expect('--on-surface-variant', '--surface', NON_TEXT);
		expect('--on-surface-variant', '--surface-container-highest', NON_TEXT);
		expect('--outline', '--surface', NON_TEXT);

		assert.deepEqual(failures, []);
	});

	test(`${preset.label} surface containers step away from the page`, () => {
		const c = preset.colors as Record<string, string>;
		const tones = SURFACE_LADDER.map((level) => luminance(c[level]));

		for (let i = 1; i < tones.length; i++) {
			const ordered = preset.dark ? tones[i] >= tones[i - 1] : tones[i] <= tones[i - 1];
			assert.ok(
				ordered,
				`${SURFACE_LADDER[i]} ${c[SURFACE_LADDER[i]]} should be ${preset.dark ? 'lighter' : 'darker'} than ${SURFACE_LADDER[i - 1]} ${c[SURFACE_LADDER[i - 1]]}`
			);
		}
		assert.notEqual(
			c['--surface-container'],
			c['--surface-container-high'],
			'--surface-container and --surface-container-high are identical'
		);
	});
}

test('saved colors identify exactly the preset they came from', () => {
	for (const preset of presets) {
		const matches = presets.filter((other) => isPresetApplied(other, { ...preset.colors }));
		assert.deepEqual(
			matches.map((match) => match.id),
			[preset.id]
		);
	}
});

test('no preset is active without saved colors or after changing one', () => {
	assert.ok(!isPresetApplied(presets[0], {}));
	assert.ok(!isPresetApplied(presets[0], { ...presets[0].colors, '--primary': '#123456' }));
});

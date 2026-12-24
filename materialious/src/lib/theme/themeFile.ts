import { z } from 'zod';
import { zBoolean, zNumber, zThemeColors, zThemeVariants } from '#lib/externalSettings/settings';
import { toMode, type CustomTheme } from './variants';

const zThemeFile = z.object({
	name: z.string(),
	variants: zThemeVariants,
	borderRadius: zNumber.default(0.5)
});

/** Files exported before themes had light and dark colors. */
const zLegacyThemeFile = z.object({
	name: z.string(),
	dark: zBoolean.default(true),
	colors: zThemeColors,
	borderRadius: zNumber.default(0.5)
});

export function serializeThemeFile(theme: Omit<CustomTheme, 'id'>): string {
	return JSON.stringify({
		name: theme.label,
		variants: theme.variants,
		borderRadius: theme.borderRadius
	});
}

export function parseThemeFile(content: string): Omit<CustomTheme, 'id'> | undefined {
	let fileJson: unknown;
	try {
		fileJson = JSON.parse(content);
	} catch {
		return undefined;
	}

	const file = zThemeFile.safeParse(fileJson);
	if (file.success) {
		const { name, variants, borderRadius } = file.data;
		return { label: name, variants, borderRadius };
	}

	const legacy = zLegacyThemeFile.safeParse(fileJson);
	if (legacy.success) {
		const { name, dark, colors, borderRadius } = legacy.data;
		return { label: name, variants: { [toMode(dark)]: colors }, borderRadius };
	}

	return undefined;
}

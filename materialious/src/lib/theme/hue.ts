/** Hue (0–359) of a hex color. Greys have no hue, so they return 0. */
export function hexToHue(hex: string): number {
	const digits = hex.trim().replace('#', '');
	const full = digits.length === 3 ? [...digits].map((digit) => digit + digit).join('') : digits;
	const [r, g, b] = [0, 2, 4].map((start) => parseInt(full.slice(start, start + 2), 16) / 255);

	const max = Math.max(r, g, b);
	const range = max - Math.min(r, g, b);
	if (!range) return 0;

	let sector: number;
	if (max === r) sector = (g - b) / range;
	else if (max === g) sector = (b - r) / range + 2;
	else sector = (r - g) / range + 4;

	return (Math.round(sector * 60) + 360) % 360;
}

/** A vivid color of a hue, so every position on the slider gives a clearly different theme. */
export function hueToHex(hue: number): string {
	const saturation = 0.8;
	const lightness = 0.6;
	const amplitude = saturation * Math.min(lightness, 1 - lightness);

	const channel = (offset: number) => {
		const k = (offset + hue / 30) % 12;
		const value = lightness - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1));
		return Math.round(value * 255)
			.toString(16)
			.padStart(2, '0');
	};

	return `#${channel(0)}${channel(8)}${channel(4)}`;
}

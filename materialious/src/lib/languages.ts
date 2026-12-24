// ISO 639 lookups only know bare codes, but audio tracks carry regional ones
// ("en-US", "es-419"), so names come from Intl instead.
export function languageName(code: string | null | undefined, locale = 'en'): string {
	if (!code || code === 'und') return '';

	try {
		return (
			new Intl.DisplayNames([locale], { type: 'language', languageDisplay: 'standard' }).of(code) ??
			code
		);
	} catch {
		// Not a valid language tag.
		return code;
	}
}

export function audioTrackName(
	track: { language?: string | null; label?: string | null },
	locale = 'en'
): string {
	const label = track.label?.trim() ?? '';
	const name = languageName(track.language, locale);
	if (!label || !name) return label || name;

	// YouTube labels usually name the language already, e.g. "English (US) original".
	const base = track.language?.split('-')[0];
	const labelNamesLanguage = [languageName(base, locale), languageName(base)].some((language) =>
		label.toLowerCase().includes(language.toLowerCase())
	);

	return labelNamesLanguage ? label : `${name} - ${label}`;
}

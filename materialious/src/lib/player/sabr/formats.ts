// No runtime imports: this module is unit tested with Node's type stripping.

/**
 * Removes formats SABR playback cannot use.
 *
 * Voice-boost audio (xtag `vb=1`) is unsupported
 * (https://github.com/LuanRT/googlevideo/issues/42). On multi-language videos
 * its xtags also carry the language and track type, so it must be detected by
 * the parsed flag, not by comparing the whole xtags string. If it slips
 * through, googlevideo gives it the same unique id as its normal twin, the
 * adapter reports the wrong audio format as selected and fully buffered, and
 * the server answers every request with a backoff and no media.
 */
export function removeUnsupportedSabrFormats<T extends { is_vb?: boolean }>(formats: T[]): T[] {
	return formats.filter((format) => !format.is_vb);
}

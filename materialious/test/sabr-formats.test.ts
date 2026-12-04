import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Misc } from 'youtubei.js';
import { buildSabrFormat, getUniqueFormatId } from 'googlevideo/utils';

import { removeUnsupportedSabrFormats } from '../src/lib/player/sabr/formats.ts';

// xtags from video 3uYCyKt4nDI (22 auto-dubbed tracks): the original English
// track and its voice-boost twin, plus one dubbed track.
const ORIGINAL_EN = 'ChEKBWFjb250EghvcmlnaW5hbAoNCgRsYW5nEgVlbi1VUw';
const ORIGINAL_EN_VB = 'ChEKBWFjb250EghvcmlnaW5hbAoNCgRsYW5nEgVlbi1VUwoHCgJ2YhIBMQ';
const DUBBED_DE = 'ChQKBWFjb250EgtkdWJiZWQtYXV0bwoNCgRsYW5nEgVkZS1ERQ';
const SINGLE_TRACK_VB = 'CgcKAnZiEgEx';

function audioFormat(itag: number, xtags: string | undefined, trackId?: string) {
	return new Misc.Format({
		itag,
		mimeType: 'audio/webm; codecs="opus"',
		bitrate: 128000,
		averageBitrate: 120000,
		lastModified: '1',
		contentLength: '1000',
		approxDurationMs: '1000',
		audioQuality: 'AUDIO_QUALITY_MEDIUM',
		xtags,
		...(trackId
			? {
					audioTrack: {
						displayName: trackId,
						id: trackId,
						audioIsDefault: trackId.startsWith('en')
					}
				}
			: {})
	});
}

const multiTrack = () => [
	audioFormat(251, ORIGINAL_EN, 'en-US.4'),
	audioFormat(251, ORIGINAL_EN_VB, 'en-US.4'),
	audioFormat(251, DUBBED_DE, 'de-DE.10')
];

test('voice-boost twins of multi-language tracks collide on googlevideo unique ids', () => {
	// The failure mode: the adapter maps Shaka's active track to a SABR format
	// by this id, picks the voice-boost twin, and the server never sends media.
	const ids = multiTrack().map((f) => getUniqueFormatId(buildSabrFormat(f)));
	assert.equal(new Set(ids).size, 2);
});

test('voice-boost formats are removed on multi-language videos', () => {
	const kept = removeUnsupportedSabrFormats(multiTrack());
	assert.deepEqual(
		kept.map((f) => f.xtags),
		[ORIGINAL_EN, DUBBED_DE]
	);
});

test('voice-boost formats are still removed on single-language videos', () => {
	const kept = removeUnsupportedSabrFormats([
		audioFormat(251, undefined),
		audioFormat(251, SINGLE_TRACK_VB)
	]);
	assert.deepEqual(
		kept.map((f) => f.xtags),
		[undefined]
	);
});

test('after filtering, every SABR format has a unique id', () => {
	const ids = removeUnsupportedSabrFormats(multiTrack()).map((f) =>
		getUniqueFormatId(buildSabrFormat(f))
	);
	assert.equal(new Set(ids).size, ids.length);
});

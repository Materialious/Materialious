import assert from 'node:assert/strict';
import { test } from 'node:test';
import { audioTrackName, languageName } from '../src/lib/languages.ts';

test('regional language codes have a name', () => {
	assert.equal(languageName('en'), 'English');
	assert.equal(languageName('en-US'), 'English (United States)');
	assert.match(languageName('es-419'), /^Spanish/);
	assert.equal(languageName('de-DE', 'de'), 'Deutsch (Deutschland)');
});

test('unknown language codes never throw', () => {
	assert.equal(languageName('und'), '');
	assert.equal(languageName(undefined), '');
	assert.equal(languageName('not a tag'), 'not a tag');
});

test('audio tracks are never blank when a label or language is known', () => {
	assert.equal(audioTrackName({ language: 'en-US', label: '' }), 'English (United States)');
	assert.equal(audioTrackName({ language: 'fr', label: null }), 'French');
	assert.equal(audioTrackName({ language: 'und', label: 'Commentary' }), 'Commentary');
	assert.equal(audioTrackName({ language: 'fr', label: 'dubbed' }), 'French - dubbed');
});

test('the language is not repeated when the label already names it', () => {
	const track = { language: 'en-US', label: 'English (US) original' };
	assert.equal(audioTrackName(track), 'English (US) original');
	assert.equal(audioTrackName(track, 'de'), 'English (US) original');
});

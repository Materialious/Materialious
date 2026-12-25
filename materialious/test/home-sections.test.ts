import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	getEnabledSections,
	getHomeSections,
	homeSectionIds,
	moveHomeSection
} from '../src/lib/homeSections.ts';
import { historyOffset, isUnfinished } from '../src/lib/watchProgress.ts';

const ids = (sections: { id: string }[]) => sections.map((section) => section.id);

test('home is unchanged until it is customized', () => {
	for (const saved of [null, undefined]) {
		assert.deepEqual(getEnabledSections(getHomeSections(saved, true), true), ['popular']);
		assert.deepEqual(getEnabledSections(getHomeSections(saved, false), false), ['subscriptions']);
	}
});

test('keeps the saved order and lists missing sections as hidden', () => {
	const sections = getHomeSections(
		[
			{ id: 'popular', enabled: true },
			{ id: 'continueWatching', enabled: true }
		],
		true
	);
	assert.deepEqual(ids(sections), ['popular', 'continueWatching', 'favourites', 'subscriptions']);
	assert.deepEqual(getEnabledSections(sections, true), ['popular', 'continueWatching']);
});

test('ignores unknown and repeated sections', () => {
	const sections = getHomeSections(
		[
			{ id: 'trending', enabled: true },
			{ id: 'popular', enabled: false },
			{ id: 'popular', enabled: true }
		],
		true
	);
	assert.equal(sections.length, homeSectionIds.length);
	assert.deepEqual(getEnabledSections(sections, true), []);
});

test('leaves Popular out when the engine has none', () => {
	const only = getHomeSections([{ id: 'popular', enabled: true }], false);
	assert.deepEqual(getEnabledSections(only, false), ['subscriptions']);

	const both = getHomeSections(
		[
			{ id: 'continueWatching', enabled: true },
			{ id: 'popular', enabled: true }
		],
		false
	);
	assert.deepEqual(getEnabledSections(both, false), ['continueWatching']);

	const none = getHomeSections([], false);
	assert.deepEqual(getEnabledSections(none, false), []);
});

test('moves sections and stops at the ends', () => {
	const sections = getHomeSections(null, true);
	assert.deepEqual(ids(moveHomeSection(sections, 'popular', -1, true)), [
		'continueWatching',
		'favourites',
		'popular',
		'subscriptions'
	]);
	assert.equal(moveHomeSection(sections, 'continueWatching', -1, true), sections);
	assert.equal(moveHomeSection(sections, 'popular', 1, true), sections);
});

test('moves past Popular while it is not listed', () => {
	const sections = getHomeSections(
		[
			{ id: 'continueWatching', enabled: true },
			{ id: 'popular', enabled: true },
			{ id: 'subscriptions', enabled: true }
		],
		false
	);
	const moved = moveHomeSection(sections, 'continueWatching', 1, false);
	assert.deepEqual(ids(moved), ['subscriptions', 'popular', 'continueWatching', 'favourites']);
});

test('a video is unfinished between ten seconds in and ten seconds left', () => {
	const at = (progress: number, lengthSeconds = 600) => isUnfinished({ progress, lengthSeconds });
	assert.equal(at(9), false);
	assert.equal(at(10), true);
	assert.equal(at(589), true);
	assert.equal(at(590), false);
	assert.equal(at(600), false);
	// Marked as watched by older versions, and live.
	assert.equal(at(1), false);
	assert.equal(at(300, 0), false);
});

test('history pages count from one', () => {
	assert.equal(historyOffset(undefined, 100), 0);
	assert.equal(historyOffset(null, 100), 0);
	assert.equal(historyOffset('0', 100), 0);
	assert.equal(historyOffset('1', 100), 0);
	assert.equal(historyOffset('2', 100), 100);
	assert.equal(historyOffset('3', 100), 200);
	for (const page of ['-1', 'abc', 'Infinity', '']) assert.equal(historyOffset(page, 100), 0);
});

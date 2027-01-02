import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	getEnabledSections,
	getHomeSections,
	gridColumns,
	homeSectionIds,
	moveHomeSection
} from '../src/lib/homeSections.ts';
import {
	historyOffset,
	isUnfinished,
	minutesLeft,
	watchProgressPercent
} from '../src/lib/watchProgress.ts';

const ids = (sections: { id: string }[]) => sections.map((section) => section.id);

test('shows everything but Popular until it is customized', () => {
	const shown = ['continueWatching', 'favourites', 'subscriptions'];
	for (const saved of [null, undefined]) {
		assert.deepEqual(getEnabledSections(getHomeSections(saved), true), shown);
		assert.deepEqual(getEnabledSections(getHomeSections(saved), false), shown);
	}
});

test('each section has its own layout unless changed', () => {
	const layouts = (saved: Parameters<typeof getHomeSections>[0]) =>
		Object.fromEntries(getHomeSections(saved).map(({ id, layout }) => [id, layout]));
	const defaults = {
		continueWatching: 'spotlight',
		favourites: 'row',
		subscriptions: 'row',
		popular: 'grid'
	};
	assert.deepEqual(layouts(null), defaults);
	// Saved without a layout.
	assert.deepEqual(layouts([{ id: 'continueWatching', enabled: true }]), defaults);
	assert.deepEqual(
		layouts([
			{ id: 'popular', enabled: true, layout: 'row' },
			{ id: 'continueWatching', enabled: true, layout: 'grid' }
		]),
		{ ...defaults, popular: 'row', continueWatching: 'grid' }
	);
});

test('shows at least one minute left', () => {
	assert.equal(minutesLeft({ progress: 300, lengthSeconds: 600 }), 5);
	assert.equal(minutesLeft({ progress: 585, lengthSeconds: 600 }), 1);
});

test('shows how much of a video was watched as a percentage', () => {
	assert.equal(watchProgressPercent({ progress: 150, lengthSeconds: 600 }), 25);
	assert.equal(watchProgressPercent({ progress: 900, lengthSeconds: 600 }), 100);
	assert.equal(watchProgressPercent({ progress: -10, lengthSeconds: 600 }), 0);
	assert.equal(watchProgressPercent({ progress: 10, lengthSeconds: 0 }), undefined);
	assert.equal(watchProgressPercent({ progress: Number.NaN, lengthSeconds: 600 }), 0);
});

test('keeps a row limit only when one is set', () => {
	const [popular, watching] = getHomeSections([
		{ id: 'popular', enabled: true, maxRows: 2 },
		{ id: 'continueWatching', enabled: true }
	]);
	assert.equal(popular.maxRows, 2);
	assert.equal('maxRows' in watching, false);
	assert.equal(moveHomeSection([popular, watching], 'popular', 1, true)[1].maxRows, 2);
});

test('counts grid columns at each screen size', () => {
	const columns = [600, 601, 992, 993, 1750, 1751].map((width) => gridColumns(width, false));
	assert.deepEqual(columns, [1, 2, 2, 3, 3, 6]);
	assert.equal(gridColumns(960, true), 3);
	assert.equal(gridColumns(1920, true), 3);
});

test('keeps the saved order and lists missing sections as hidden', () => {
	const sections = getHomeSections([
		{ id: 'popular', enabled: true },
		{ id: 'continueWatching', enabled: true }
	]);
	assert.deepEqual(ids(sections), ['popular', 'continueWatching', 'favourites', 'subscriptions']);
	assert.deepEqual(getEnabledSections(sections, true), ['popular', 'continueWatching']);
});

test('ignores unknown and repeated sections', () => {
	const sections = getHomeSections([
		{ id: 'trending', enabled: true },
		{ id: 'popular', enabled: false },
		{ id: 'popular', enabled: true }
	]);
	assert.equal(sections.length, homeSectionIds.length);
	assert.deepEqual(getEnabledSections(sections, true), []);
});

test('leaves Popular out when the engine has none', () => {
	const only = getHomeSections([{ id: 'popular', enabled: true }]);
	assert.deepEqual(getEnabledSections(only, false), ['subscriptions']);

	const both = getHomeSections([
		{ id: 'continueWatching', enabled: true },
		{ id: 'popular', enabled: true }
	]);
	assert.deepEqual(getEnabledSections(both, false), ['continueWatching']);

	const none = getHomeSections([]);
	assert.deepEqual(getEnabledSections(none, false), []);
});

test('moves sections and stops at the ends', () => {
	const sections = getHomeSections(null);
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
	const sections = getHomeSections([
		{ id: 'continueWatching', enabled: true },
		{ id: 'popular', enabled: true },
		{ id: 'subscriptions', enabled: true }
	]);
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

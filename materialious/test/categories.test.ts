import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mergeCategoryChanges, sameCategories } from '../src/lib/categoryMerge.ts';

import {
	allCategories,
	checkCategoryName,
	filterByCategory,
	resolveSelectedCategory,
	uncategorised
} from '../src/lib/categories.ts';

const categories = [
	{ id: '1', name: 'Music', channelIds: ['a', 'b'] },
	{ id: '2', name: 'Tech', channelIds: ['b'] },
	{ id: '3', name: 'Empty', channelIds: [] }
];
const videos = ['c', 'b', 'a', 'b'].map((authorId, index) => ({ authorId, videoId: `${index}` }));
const shown = (selected: string) =>
	filterByCategory(videos, categories, selected).map((video) => video.videoId);

test('shows only the videos of a category, in feed order', () => {
	assert.deepEqual(shown('1'), ['1', '2', '3']);
	assert.deepEqual(shown('2'), ['1', '3']);
	assert.deepEqual(shown('3'), []);
});

test('all and unknown categories show everything', () => {
	assert.deepEqual(shown(allCategories), ['0', '1', '2', '3']);
	assert.deepEqual(shown('deleted'), ['0', '1', '2', '3']);
});

test('uncategorised shows channels in no category', () => {
	assert.deepEqual(shown(uncategorised), ['0']);
});

test('a deleted selection falls back to all', () => {
	assert.equal(resolveSelectedCategory(categories, '2'), '2');
	assert.equal(resolveSelectedCategory(categories, 'deleted'), allCategories);
	assert.equal(resolveSelectedCategory(categories, uncategorised), uncategorised);
	assert.equal(resolveSelectedCategory([], uncategorised), allCategories);
});

test('names must be present, short and unique', () => {
	assert.equal(checkCategoryName('  ', categories), 'empty');
	assert.equal(checkCategoryName('x'.repeat(51), categories), 'tooLong');
	assert.equal(checkCategoryName(' MUSIC ', categories), 'taken');
	assert.equal(checkCategoryName('music', categories, '1'), null);
	assert.equal(checkCategoryName('News', categories), null);
});

const synced = (id: string, name: string, channelIds: string[], updated = 1) => ({
	id,
	name,
	channelIds,
	created: new Date(Number(id)),
	updated: new Date(updated)
});
const summary = (list: ReturnType<typeof synced>[]) =>
	list.map(({ id, name, channelIds }) => [id, name, [...channelIds].sort().join('')]);

test('changes to different channels on two devices are both kept', () => {
	const merged = mergeCategoryChanges(
		[synced('1', 'Music', ['a', 'b'])],
		[synced('1', 'Music', ['b', 'c'], 5)],
		[synced('1', 'Songs', ['a', 'b', 'd'], 3)]
	);
	assert.deepEqual(summary(merged), [['1', 'Songs', 'bcd']]);
});

test('the later rename wins', () => {
	const base = [synced('1', 'Old', [])];
	const early = [synced('1', 'Early', [], 2)];
	const late = [synced('1', 'Late', [], 3)];
	assert.equal(mergeCategoryChanges(base, early, late)[0].name, 'Late');
	assert.equal(mergeCategoryChanges(base, late, early)[0].name, 'Late');
});

test('deletions carry over and are not undone by the other device', () => {
	const base = [synced('1', 'Music', ['a']), synced('2', 'Tech', ['b'])];
	assert.deepEqual(summary(mergeCategoryChanges(base, [base[1]], base)), [['2', 'Tech', 'b']]);
	assert.deepEqual(summary(mergeCategoryChanges(base, base, [base[1]])), [['2', 'Tech', 'b']]);
});

test('categories created on both devices are kept, and shared names combined', () => {
	const merged = mergeCategoryChanges(
		[],
		[synced('1', 'Music', ['a']), synced('3', 'Films', ['f'])],
		[synced('2', 'music', ['b'])]
	);
	assert.deepEqual(summary(merged), [
		['1', 'Music', 'ab'],
		['3', 'Films', 'f']
	]);
});

test('syncing without changes changes nothing', () => {
	const base = [synced('1', 'Music', ['a', 'b'])];
	assert.ok(sameCategories(mergeCategoryChanges(base, base, base), base));
	assert.ok(sameCategories(base, [synced('1', 'Music', ['b', 'a'], 9)]));
	assert.ok(!sameCategories(base, [synced('1', 'Music', ['a'])]));
});

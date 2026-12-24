import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	isLoginForInstance,
	missingSubscriptions,
	resolveFeedSource,
	resolveSubscriptionAccounts,
	subscriptionTargets,
	type SubscriptionTarget
} from '../src/lib/accountProviders.ts';

const resolve = (
	youtubeEngine: boolean,
	materialious: boolean,
	invidious: boolean,
	target: SubscriptionTarget = 'all'
) => {
	const { main, mirrors } = resolveSubscriptionAccounts({
		youtubeEngine,
		materialious,
		invidious,
		target
	});
	return [main, ...mirrors];
};

test('uses local subscriptions without a login, whatever the setting', () => {
	for (const target of subscriptionTargets) {
		assert.deepEqual(resolve(true, false, false, target), ['local']);
		assert.deepEqual(resolve(false, false, false, target), ['local']);
	}
});

test('YouTube engine ignores an Invidious login and the setting', () => {
	for (const target of subscriptionTargets) {
		assert.deepEqual(resolve(true, false, true, target), ['local']);
		assert.deepEqual(resolve(true, true, true, target), ['materialious']);
		assert.deepEqual(resolve(true, true, false, target), ['materialious']);
	}
});

test('Invidious engine saves to every logged-in account by default, Invidious first', () => {
	assert.deepEqual(resolve(false, true, true), ['invidious', 'materialious']);
	assert.deepEqual(resolve(false, false, true), ['invidious']);
	assert.deepEqual(resolve(false, true, false), ['materialious']);
});

test('Invidious engine saves only to the chosen place', () => {
	assert.deepEqual(resolve(false, true, true, 'invidious'), ['invidious']);
	assert.deepEqual(resolve(false, true, true, 'materialious'), ['materialious']);
	assert.deepEqual(resolve(false, true, true, 'local'), ['local']);
});

test('falls back to the default when the chosen account is logged out', () => {
	assert.deepEqual(resolve(false, true, false, 'invidious'), ['materialious']);
	assert.deepEqual(resolve(false, false, true, 'materialious'), ['invidious']);
});

test('only uses YouTube for the feed when chosen and reachable, or on its engine', () => {
	const source = (youtubeEngine: boolean, canReachYouTube: boolean, s: 'invidious' | 'youtube') =>
		resolveFeedSource({ youtubeEngine, canReachYouTube, source: s });
	assert.equal(source(true, true, 'invidious'), 'youtube');
	assert.equal(source(false, true, 'invidious'), 'invidious');
	assert.equal(source(false, true, 'youtube'), 'youtube');
	assert.equal(source(false, false, 'youtube'), 'invidious');
});

test('a login only counts for its own instance', () => {
	const instance = 'https://one.example';
	assert.equal(isLoginForInstance(null, instance), false);
	assert.equal(isLoginForInstance({}, instance), true);
	assert.equal(isLoginForInstance({ instance }, `${instance}/`), true);
	assert.equal(isLoginForInstance({ instance }, 'https://two.example'), false);
	assert.equal(isLoginForInstance({ instance }, undefined), false);
});

test('finds missing channels once each and skips unreadable ones', () => {
	const from = ['a', 'b', 'b', '', 'c'].map((authorId) => ({ authorId }));
	assert.deepEqual(missingSubscriptions(from, [{ authorId: 'a' }]), [
		{ authorId: 'b' },
		{ authorId: 'c' }
	]);
	assert.deepEqual(missingSubscriptions(from, from), []);
});

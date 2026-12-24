import assert from 'node:assert/strict';
import { test } from 'node:test';

import { resolveSubscriptionProvider } from '../src/lib/accountProviders.ts';

const resolve = (youtubeEngine: boolean, materialious: boolean, invidious: boolean) =>
	resolveSubscriptionProvider({ youtubeEngine, materialious, invidious });

test('uses local subscriptions without a login on either engine', () => {
	assert.equal(resolve(true, false, false), 'local');
	assert.equal(resolve(false, false, false), 'local');
});

test('YouTube engine ignores an Invidious login', () => {
	assert.equal(resolve(true, false, true), 'local');
	assert.equal(resolve(true, true, true), 'materialious');
	assert.equal(resolve(true, true, false), 'materialious');
});

test('Invidious engine prefers Invidious, then Materialious', () => {
	assert.equal(resolve(false, true, true), 'invidious');
	assert.equal(resolve(false, false, true), 'invidious');
	assert.equal(resolve(false, true, false), 'materialious');
});

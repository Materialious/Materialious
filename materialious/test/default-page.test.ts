import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createLaunchTracker, findDefaultPage } from '../src/lib/defaultPage.ts';

const invidiousPages = ['/', '/subscriptions', '/playlists', '/history'];
const youtubePages = ['/subscriptions', '/playlists', '/history'];

test('uses the saved page when it exists', () => {
	assert.equal(findDefaultPage('/history', invidiousPages), '/history');
	assert.equal(findDefaultPage('/', invidiousPages), '/');
});

test('accepts hand-written values without the exact slashes', () => {
	assert.equal(findDefaultPage('history', invidiousPages), '/history');
	assert.equal(findDefaultPage('/history/', invidiousPages), '/history');
});

test('falls back to home for removed, external or missing pages', () => {
	for (const saved of ['/trending', 'https://example.com', '//example.com', '', null, undefined]) {
		assert.equal(findDefaultPage(saved, invidiousPages), '/');
		// Home is the subscription feed on the YouTube engine.
		assert.equal(findDefaultPage(saved, youtubePages), '/subscriptions');
	}
	assert.equal(findDefaultPage('/', youtubePages), '/subscriptions');
});

test('opening the app at home is a launch until a page is shown', () => {
	const launch = createLaunchTracker();
	launch.start(true, 'navigate');
	assert.equal(launch.isPending(), true);
	launch.pageShown('/history');
	assert.equal(launch.isPending(), false);
	// Later loads must not restart it, or Home would be unreachable.
	launch.start(true, 'navigate');
	assert.equal(launch.isPending(), false);
});

test('setup and login pages keep the launch pending', () => {
	const launch = createLaunchTracker();
	launch.start(true, 'navigate');
	for (const path of [
		'/setup',
		'/base/login/internal',
		'/login/invidious',
		'/login/invidious/callback'
	]) {
		launch.pageShown(path);
		assert.equal(launch.isPending(), true, path);
	}
	launch.pageShown('/');
	assert.equal(launch.isPending(), false);
});

test('reloading or going back to home stays on home', () => {
	for (const type of ['reload', 'back_forward']) {
		const home = createLaunchTracker();
		home.start(true, type);
		assert.equal(home.isPending(), false);

		// Reloading the login page still has to reach the default page afterwards.
		const login = createLaunchTracker();
		login.start(false, type);
		assert.equal(login.isPending(), true);
	}
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInactivityTracker } from '../src/lib/player/autoSleep.ts';

const MINUTE = 60_000;

function setup() {
	const clock = { now: 1_000 };
	const tracker = createInactivityTracker(() => clock.now);
	const autoplay = () => {
		tracker.recordAutoplay();
		tracker.recordVideoStart();
	};
	return { clock, tracker, autoplay };
}

test('counts autoplayed videos up to the limit', () => {
	const { tracker, autoplay } = setup();
	tracker.recordVideoStart();
	autoplay();
	assert.equal(tracker.reachedVideos(2), false);
	autoplay();
	assert.equal(tracker.reachedVideos(2), true);
});

test('measures inactivity across autoplayed videos', () => {
	const { clock, tracker, autoplay } = setup();
	clock.now += 20 * MINUTE;
	autoplay();
	clock.now += 10 * MINUTE - 1;
	assert.equal(tracker.reachedMinutes(30), false);
	clock.now += 1;
	assert.equal(tracker.reachedMinutes(30), true);
});

test('interaction resets both limits', () => {
	const { clock, tracker, autoplay } = setup();
	autoplay();
	clock.now += 30 * MINUTE;
	tracker.recordInteraction();
	assert.equal(tracker.reachedVideos(1), false);
	assert.equal(tracker.reachedMinutes(30), false);
});

test('a video the user picked resets both limits', () => {
	const { clock, tracker, autoplay } = setup();
	autoplay();
	clock.now += 30 * MINUTE;
	tracker.recordVideoStart();
	assert.equal(tracker.reachedVideos(1), false);
	assert.equal(tracker.reachedMinutes(30), false);
});

test('a limit of 0 is off', () => {
	const { clock, tracker, autoplay } = setup();
	autoplay();
	clock.now += 600 * MINUTE;
	assert.equal(tracker.reachedVideos(0), false);
	assert.equal(tracker.reachedMinutes(0), false);
});

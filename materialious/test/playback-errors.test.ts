import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	httpStatusFromError,
	isPermanentHttpError,
	PlaybackProgress,
	streamingRetryLimit
} from '../src/lib/player/playbackErrors.ts';

const httpError = (status: number) => ({ code: 1001, data: ['https://example.com/seg', status] });

test('reads the status only from HTTP status errors', () => {
	assert.equal(httpStatusFromError(httpError(403)), 403);
	assert.equal(
		httpStatusFromError({ code: 1002, data: ['https://example.com/seg', 403] }),
		undefined
	);
	assert.equal(httpStatusFromError({ code: 1001 }), undefined);
	assert.equal(httpStatusFromError(undefined), undefined);
});

test('separates permanent from temporary failures', () => {
	for (const status of [401, 403, 404, 410]) assert.ok(isPermanentHttpError(httpError(status)));
	for (const status of [408, 429, 500, 502, 503])
		assert.ok(!isPermanentHttpError(httpError(status)));
	// Timeout and connection failure.
	assert.ok(!isPermanentHttpError({ code: 1003, data: [] }));
	assert.ok(!isPermanentHttpError({ code: 1002, data: [] }));
});

test('permanent failures are not retried, except briefly for live streams', () => {
	assert.equal(streamingRetryLimit(httpError(403), false), 0);
	assert.equal(streamingRetryLimit(httpError(404), true), 3);
	assert.equal(streamingRetryLimit(httpError(503), false), 5);
	assert.equal(streamingRetryLimit(httpError(503), true), 5);
});

test('steady playback counts as progress', () => {
	const progress = new PlaybackProgress();
	assert.equal(progress.sample(0, false), false);
	assert.equal(progress.sample(0.25, false), false);
	assert.equal(progress.sample(0.5, false), true);
});

test('seeks, pauses and rewinds do not count as progress', () => {
	const progress = new PlaybackProgress();
	progress.sample(0, false);
	progress.interrupt();
	assert.equal(progress.sample(120, false), false);
	assert.equal(progress.sample(300, true), false);
	assert.equal(progress.sample(300, false), false);
	assert.equal(progress.sample(10, false), false);
});

test('reset forgets the previous stream', () => {
	const progress = new PlaybackProgress();
	progress.sample(0, false);
	assert.equal(progress.sample(1, false), true);
	progress.reset();
	assert.equal(progress.sample(5, false), false);
});

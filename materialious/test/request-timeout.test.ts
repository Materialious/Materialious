import assert from 'node:assert/strict';
import { test } from 'node:test';

import { runWithTimeout } from '../src/lib/api/timeout.ts';

const never = () => new Promise<never>(() => {});

test('returns the task result', async () => {
	assert.equal(await runWithTimeout(async () => 'ok', 1000), 'ok');
});

test('passes task errors through unchanged', async () => {
	const error = new TypeError('Failed to fetch');
	await assert.rejects(
		runWithTimeout(() => Promise.reject(error), 1000),
		(thrown) => thrown === error
	);
});

test('times out and aborts a task that ignores its signal', async () => {
	let taskSignal: AbortSignal | undefined;
	await assert.rejects(
		runWithTimeout((signal) => {
			taskSignal = signal;
			return never();
		}, 10),
		{ name: 'TimeoutError' }
	);
	assert.equal(taskSignal?.aborted, true);
});

test('rejects with the caller reason when the caller aborts', async () => {
	const caller = new AbortController();
	const reason = new Error('navigated away');
	const pending = runWithTimeout(never, 1000, caller.signal);
	caller.abort(reason);
	await assert.rejects(pending, (thrown) => thrown === reason);
});

test('does not start the task when the caller already aborted', async () => {
	let started = false;
	await assert.rejects(
		runWithTimeout(
			async () => {
				started = true;
			},
			1000,
			AbortSignal.abort()
		),
		{ name: 'AbortError' }
	);
	assert.equal(started, false);
});

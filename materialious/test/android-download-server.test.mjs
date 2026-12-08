// Tests the Android on-device download endpoints (nodejsAndroid/handlers/download.js)
// as bundled for the device.
// The SABR download itself is replaced by a fake; the shared merge has its own tests.
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, test } from 'node:test';

const androidDir = fileURLToPath(new URL('../nodejsAndroid/', import.meta.url));
const ready = existsSync(join(androidDir, 'node_modules', 'esbuild'));
const skip = ready ? false : 'run `npm ci` in nodejsAndroid first';

/** Bundles a handler exactly as it ships (shared code and jsdom included), then loads it. */
async function loadBundledHandler(name) {
	const { bundle } = await import(pathToFileURL(join(androidDir, 'build.mjs')).href);
	const outdir = await mkdtemp(join(tmpdir(), 'android-bundle-test-'));
	await bundle({ entryPoints: [join(androidDir, 'handlers', `${name}.js`)], outdir });
	process.once('exit', () => rmSync(outdir, { recursive: true, force: true }));
	return createRequire(import.meta.url)(join(outdir, `${name}.js`));
}

const { createDownloadHandler, parseDownloadRequest } = ready
	? await loadBundledHandler('download')
	: {};

let dataDir;
beforeEach(async () => {
	dataDir = await mkdtemp(join(tmpdir(), 'android-download-test-'));
});
afterEach(async () => {
	await rm(dataDir, { recursive: true, force: true });
});

function fakeDownload({ fail = false, chunks = ['hello ', 'world'] } = {}) {
	const state = { closed: false, selection: undefined, videoId: undefined, tempDir: undefined };
	return {
		state,
		loadDownloadFn: async () => ({
			getDownloadSession: async (videoId) => ({
				getInfo: async (id) => {
					state.videoId = id;
					return { videoId };
				}
			}),
			SabrStream: class {
				getTitle() {
					return 'Fake title';
				}
				getFormats() {
					return [
						{ itag: 137, hasText: false },
						{ itag: 999, hasText: true }
					];
				}
			},
			createDownload: async ({ selection, onProgress, tempDir }) => {
				state.selection = selection;
				state.tempDir = tempDir;
				state.tempDirExists = existsSync(tempDir);
				if (fail) throw new Error('SABR exploded');
				onProgress?.(50);
				return {
					type: 'merged',
					container: 'mp4',
					mimeType: 'video/mp4',
					filename: 'Fake title.mp4',
					stream: new ReadableStream({
						start(controller) {
							for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
							controller.close();
						}
					}),
					close: async () => {
						state.closed = true;
					}
				};
			}
		})
	};
}

async function withServer(handlerOptions, run) {
	const handler = createDownloadHandler({ dataDir, ...handlerOptions });
	const server = http.createServer((req, res) => void handler(req, res));
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const base = `http://127.0.0.1:${server.address().port}`;
	const call = (path, { method = 'GET', body } = {}) =>
		fetch(base + path, {
			method,
			body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
		});
	try {
		return await run(call);
	} finally {
		server.close();
	}
}

async function waitForJob(call, id) {
	for (let i = 0; i < 100; i++) {
		const job = await (await call(`/download/${id}`)).json();
		if (job.state !== 'running') return job;
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	throw new Error('job never finished');
}

test('parseDownloadRequest accepts the web schema and rejects bad input', { skip }, () => {
	assert.deepEqual(
		parseDownloadRequest({ videoId: 'dQw4w9WgXcQ', selection: { type: 'audio', itag: 140 } }),
		{ videoId: 'dQw4w9WgXcQ', selection: { type: 'audio', itag: 140 } }
	);
	assert.deepEqual(parseDownloadRequest({ videoId: 'dQw4w9WgXcQ' }), {
		videoId: 'dQw4w9WgXcQ',
		selection: { type: 'merged' }
	});
	assert.equal(parseDownloadRequest({ videoId: 'short' }), null);
	assert.equal(parseDownloadRequest({ videoId: '../../etc/pa', selection: {} }), null);
	assert.equal(parseDownloadRequest({ videoId: 'dQw4w9WgXcQ', selection: { type: 'x' } }), null);
	assert.equal(parseDownloadRequest({ videoId: 'dQw4w9WgXcQ', selection: { itag: -1 } }), null);
	assert.equal(parseDownloadRequest({ videoId: 'dQw4w9WgXcQ', selection: { codec: 5 } }), null);
});

test('invalid bodies are rejected with 400', { skip }, async () => {
	const { loadDownloadFn } = fakeDownload();
	await withServer({ loadDownloadFn }, async (call) => {
		assert.equal((await call('/download', { method: 'POST', body: 'not json' })).status, 400);
		assert.equal((await call('/download', { method: 'POST', body: { videoId: 'x' } })).status, 400);
		assert.equal(
			(await call('/download/formats', { method: 'POST', body: { videoId: 'x' } })).status,
			400
		);
	});
});

test('formats lists the title and non-text formats', { skip }, async () => {
	const { loadDownloadFn, state } = fakeDownload();
	await withServer({ loadDownloadFn }, async (call) => {
		const res = await call('/download/formats', {
			method: 'POST',
			body: { videoId: 'dQw4w9WgXcQ' }
		});
		assert.equal(res.status, 200);
		assert.deepEqual(await res.json(), {
			title: 'Fake title',
			formats: [{ itag: 137, hasText: false }]
		});
		assert.equal(state.videoId, 'dQw4w9WgXcQ');
	});
});

test('a download job writes the file into the data dir and reports it', { skip }, async () => {
	const { loadDownloadFn, state } = fakeDownload();
	await withServer({ loadDownloadFn }, async (call) => {
		const start = await call('/download', {
			method: 'POST',
			body: { videoId: 'dQw4w9WgXcQ', selection: { type: 'merged', quality: '720p' } }
		});
		assert.equal(start.status, 200);
		const { downloadId } = await start.json();
		const job = await waitForJob(call, downloadId);

		assert.equal(job.state, 'done');
		assert.equal(job.progress, 100);
		assert.equal(job.filename, 'Fake title.mp4');
		assert.equal(job.mimeType, 'video/mp4');
		assert.equal(job.path, join(dataDir, 'downloads', `${downloadId}.mp4`));
		assert.equal(await readFile(job.path, 'utf8'), 'hello world');
		assert.deepEqual(state.selection, { type: 'merged', quality: '720p' });
		assert.equal(state.closed, true);
		// Merge working files go to app storage: os.tmpdir() is not writable on Android.
		assert.equal(state.tempDir, join(dataDir, 'tmp'));
		assert.equal(state.tempDirExists, true);
	});
});

test('a failed job reports the error and leaves no file', { skip }, async () => {
	const { loadDownloadFn } = fakeDownload({ fail: true });
	await withServer({ loadDownloadFn }, async (call) => {
		const { downloadId } = await (
			await call('/download', { method: 'POST', body: { videoId: 'dQw4w9WgXcQ' } })
		).json();
		const job = await waitForJob(call, downloadId);

		assert.equal(job.state, 'error');
		assert.match(job.error, /SABR exploded/);
		assert.equal(job.path, undefined);
		assert.deepEqual(await readdir(join(dataDir, 'downloads')), []);
	});
});

test('DELETE removes the file and forgets the job; unknown ids are 404', { skip }, async () => {
	const { loadDownloadFn } = fakeDownload();
	await withServer({ loadDownloadFn }, async (call) => {
		const { downloadId } = await (
			await call('/download', { method: 'POST', body: { videoId: 'dQw4w9WgXcQ' } })
		).json();
		const job = await waitForJob(call, downloadId);

		assert.equal((await call(`/download/${downloadId}`, { method: 'DELETE' })).status, 204);
		assert.equal(existsSync(job.path), false);
		assert.equal((await call(`/download/${downloadId}`)).status, 404);
		assert.equal((await call(`/download/${downloadId}`, { method: 'DELETE' })).status, 404);
		assert.equal((await call('/download/not-a-job')).status, 404);
	});
});

test('files left over from a previous run are removed on startup', { skip }, async () => {
	await mkdir(join(dataDir, 'downloads'));
	await writeFile(join(dataDir, 'downloads', 'stale.mp4'), 'old');
	await mkdir(join(dataDir, 'tmp', 'materialious-abc123'), { recursive: true });
	const { loadDownloadFn } = fakeDownload();
	await withServer({ loadDownloadFn }, async (call) => {
		await call('/download/not-a-job');
		assert.deepEqual(await readdir(join(dataDir, 'downloads')), []);
		assert.deepEqual(await readdir(join(dataDir, 'tmp')), []);
	});
});

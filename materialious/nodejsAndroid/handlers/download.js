// Downloads videos on the device with the same shared code as the web server
// and Electron (copied into ../shared by scripts/syncAndroidShared.mjs), so
// Android downloads never go through a Materialious backend.
//
// A download is a background job: the WebView starts it, polls its progress,
// hands the finished file's path to the native file saver, then deletes it.

const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { readJsonBody } = require('../httpUtils');

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const DOWNLOAD_TYPES = ['video', 'audio', 'video+audio', 'merged'];
const STRING_FIELDS = ['quality', 'format', 'codec', 'language', 'audioTrackId'];

function parseVideoId(body) {
	return body && typeof body === 'object' && VIDEO_ID.test(body.videoId) ? body.videoId : null;
}

/** Validates a download request; mirrors the web backend's /api/download/ schema. */
function parseDownloadRequest(body) {
	const videoId = parseVideoId(body);
	if (!videoId) return null;
	const input = body.selection ?? {};
	if (typeof input !== 'object' || Array.isArray(input)) return null;

	const selection = { type: input.type ?? 'merged' };
	if (!DOWNLOAD_TYPES.includes(selection.type)) return null;
	if (input.itag !== undefined) {
		if (!Number.isInteger(input.itag) || input.itag <= 0) return null;
		selection.itag = input.itag;
	}
	for (const field of STRING_FIELDS) {
		if (input[field] === undefined) continue;
		if (typeof input[field] !== 'string') return null;
		selection[field] = input[field];
	}
	return { videoId, selection };
}

function loadDownload() {
	return import('../shared/download/index.js');
}

/**
 * Creates the /download handler. The caller must already have checked the
 * Materialious session token.
 */
function createDownloadHandler({ dataDir, loadDownloadFn = loadDownload }) {
	const downloadsDir = path.join(dataDir, 'downloads');
	// Merge working files; os.tmpdir() is not writable in the Android runtime.
	const tempDir = path.join(dataDir, 'tmp');
	const jobs = new Map();
	// Files from a previous run were never handed over; nothing else uses them.
	const ready = Promise.all(
		[downloadsDir, tempDir].map(async (dir) => {
			await fsp.rm(dir, { recursive: true, force: true });
			await fsp.mkdir(dir, { recursive: true });
		})
	);

	async function openVideo(videoId) {
		const download = await loadDownloadFn();
		const session = await download.getDownloadSession(videoId, dataDir);
		return { download, media: await session.getInfo(videoId) };
	}

	async function runJob(job, videoId, selection) {
		let resolved;
		try {
			const { download, media } = await openVideo(videoId);
			if (job.abort.signal.aborted) return;
			resolved = await download.createDownload({
				media,
				selection,
				tempDir,
				abortSignal: job.abort.signal,
				onProgress: (progress) => {
					job.progress = Math.max(job.progress, Math.min(99, progress));
				}
			});
			const filePath = path.join(downloadsDir, `${job.id}.${resolved.container}`);
			job.filePath = filePath;
			job.filename = resolved.filename;
			job.mimeType = resolved.mimeType;
			await pipeline(Readable.fromWeb(resolved.stream), fs.createWriteStream(filePath), {
				signal: job.abort.signal
			});
			job.progress = 100;
			job.state = 'done';
		} catch (err) {
			job.state = 'error';
			job.error = job.abort.signal.aborted ? 'Download canceled' : (err && err.message) || 'Error';
			if (job.filePath) await fsp.rm(job.filePath, { force: true });
			job.filePath = undefined;
			if (!job.abort.signal.aborted) console.error('Download failed:', job.error);
		} finally {
			await resolved?.close?.();
		}
	}

	function jobView(job) {
		return {
			state: job.state,
			progress: job.progress,
			filename: job.filename,
			mimeType: job.mimeType,
			...(job.state === 'done' ? { path: job.filePath } : {}),
			...(job.error ? { error: job.error } : {})
		};
	}

	return async function handleDownloadRequest(req, res) {
		const reply = (status, body) => {
			if (res.headersSent) return;
			if (body === undefined) {
				res.writeHead(status, { 'Cache-Control': 'no-store' });
				return res.end();
			}
			res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
			res.end(JSON.stringify(body));
		};

		await ready;
		const url = new URL(req.url, 'http://localhost');

		try {
			if (req.method === 'POST' && url.pathname === '/download/formats') {
				const videoId = parseVideoId(await readJsonBody(req));
				if (!videoId) return reply(400, { message: 'Invalid request' });
				const { download, media } = await openVideo(videoId);
				const sabr = new download.SabrStream(media);
				return reply(200, {
					title: sabr.getTitle(),
					formats: sabr.getFormats().filter((format) => !format.hasText)
				});
			}

			if (req.method === 'POST' && url.pathname === '/download') {
				const request = parseDownloadRequest(await readJsonBody(req));
				if (!request) return reply(400, { message: 'Invalid request' });
				const job = {
					id: crypto.randomUUID(),
					state: 'running',
					progress: 0,
					abort: new AbortController()
				};
				jobs.set(job.id, job);
				void runJob(job, request.videoId, request.selection);
				return reply(200, { downloadId: job.id });
			}

			const match = /^\/download\/([^/]+)$/.exec(url.pathname);
			const job = match && jobs.get(match[1]);
			if (match && (req.method === 'GET' || req.method === 'DELETE')) {
				if (!job) return reply(404, { message: 'Unknown download' });
				if (req.method === 'GET') return reply(200, jobView(job));
				jobs.delete(job.id);
				job.abort.abort();
				if (job.filePath) await fsp.rm(job.filePath, { force: true });
				return reply(204);
			}

			return reply(404, { message: 'Not found' });
		} catch (err) {
			const status = err.statusCode || 500;
			if (status === 500) console.error('Download request failed:', err && err.message);
			return reply(status, { message: (err && err.message) || 'Error' });
		}
	};
}

module.exports = { createDownloadHandler, parseDownloadRequest };

import { FileSharer } from '@capgo/capacitor-file-sharer';
import { Filesystem } from '@capacitor/filesystem';
import { get } from 'svelte/store';
import type {
	AvailableFormats,
	DownloadResult,
	DownloadSelection
} from '#lib/api/youtubejs/download';
import { corsProxyUrl, originalFetch } from '#lib/fetchProxy';
import { getNativeProxyToken, TOKEN_HEADER } from '#lib/nativeProxyAuth';
import { _ } from '#lib/i18n/index';
import { timeout } from '#lib/utils';

/**
 * Downloads run in the app's on-device Node.js runtime
 * (static/nodejsAndroid/downloadServer.js), never through a Materialious
 * backend. The finished file is copied into Downloads natively, so the video
 * never passes through this WebView.
 */

type DownloadJob = {
	state: 'running' | 'done' | 'error';
	progress: number;
	filename?: string;
	mimeType?: string;
	path?: string;
	error?: string;
};

const POLL_INTERVAL_MS = 1000;

async function nodeRequest(path: string, init: RequestInit = {}): Promise<Response> {
	// Waits for the Node.js runtime and its session handshake.
	const sessionToken = await getNativeProxyToken();
	return await originalFetch(`${corsProxyUrl}${path}`, {
		...init,
		headers: { 'Content-Type': 'application/json', [TOKEN_HEADER]: sessionToken }
	});
}

async function readJson<T>(resp: Response, failure: string): Promise<T> {
	if (resp.ok) return (await resp.json()) as T;
	let message = `${failure} (HTTP ${resp.status})`;
	try {
		message = (await resp.json()).message ?? message;
	} catch {
		// Keep the status-based message.
	}
	throw new Error(message);
}

/**
 * Asks for shared-storage access before downloading. Only Android 10 and older
 * show a prompt; newer versions save through MediaStore and report granted.
 */
async function ensureStoragePermission(): Promise<void> {
	let { publicStorage } = await Filesystem.checkPermissions();
	if (publicStorage !== 'granted') {
		({ publicStorage } = await Filesystem.requestPermissions());
	}
	if (publicStorage !== 'granted') {
		throw new Error(get(_)('player.downloadStoragePermissionDenied'));
	}
}

export async function getDownloadFormatsAndroid(videoId: string): Promise<AvailableFormats> {
	const resp = await nodeRequest('download/formats', {
		method: 'POST',
		body: JSON.stringify({ videoId })
	});
	return await readJson<AvailableFormats>(resp, 'Failed to fetch download formats');
}

export async function startAndroidDownload(
	videoId: string,
	selection: DownloadSelection,
	onProgress?: (progress: number) => void
): Promise<DownloadResult> {
	await ensureStoragePermission();

	const { downloadId } = await readJson<{ downloadId: string }>(
		await nodeRequest('download', {
			method: 'POST',
			body: JSON.stringify({ videoId, selection })
		}),
		'Failed to start download'
	);

	try {
		let job: DownloadJob;
		do {
			await timeout(POLL_INTERVAL_MS);
			job = await readJson<DownloadJob>(
				await nodeRequest(`download/${downloadId}`),
				'Failed to check download'
			);
			if (job.progress >= 0) onProgress?.(job.progress);
		} while (job.state === 'running');

		if (job.state === 'error' || !job.path || !job.filename) {
			throw new Error(job.error ?? 'Download failed');
		}

		await FileSharer.save({
			path: job.path,
			filename: job.filename,
			contentType: job.mimeType,
			android: { saveDirectory: 'downloads' }
		});
		return { path: job.path };
	} finally {
		// Removes the on-device copy whether or not saving worked.
		await nodeRequest(`download/${downloadId}`, { method: 'DELETE' }).catch(() => undefined);
	}
}

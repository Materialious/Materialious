import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { ALL_FORMATS, BufferSource, EncodedPacketSink, FilePathSource, Input } from 'mediabunny';

import { inferMergeContainer, mergeStreams } from '../dist/download/merge.js';

const fixture = (name) => new URL(`./fixtures/${name}`, import.meta.url).pathname;
const webStream = (name) => Readable.toWeb(createReadStream(fixture(name)));

async function tempDirs() {
	return (await readdir(tmpdir())).filter((name) => name.startsWith('materialious-'));
}

async function readAll(stream) {
	const chunks = [];
	for await (const chunk of stream) chunks.push(chunk);
	return Buffer.concat(chunks);
}

async function countPackets(track) {
	let count = 0;
	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	for await (const _ of new EncodedPacketSink(track).packets()) count++;
	return count;
}

async function describeTracks(input) {
	const video = await input.getPrimaryVideoTrack();
	const audio = await input.getPrimaryAudioTrack();
	return {
		videoCodec: video?.codec,
		audioCodec: audio?.codec,
		videoPackets: video ? await countPackets(video) : 0,
		audioPackets: audio ? await countPackets(audio) : 0
	};
}

async function sourceTracks(videoName, audioName) {
	const video = await describeTracks(
		new Input({ source: new FilePathSource(fixture(videoName)), formats: ALL_FORMATS })
	);
	const audio = await describeTracks(
		new Input({ source: new FilePathSource(fixture(audioName)), formats: ALL_FORMATS })
	);
	return {
		videoCodec: video.videoCodec,
		audioCodec: audio.audioCodec,
		videoPackets: video.videoPackets,
		audioPackets: audio.audioPackets
	};
}

const cases = [
	{ container: 'mp4', video: 'video-avc.mp4', audio: 'audio-aac.m4a', mime: 'video/mp4' },
	{ container: 'webm', video: 'video-vp9.webm', audio: 'audio-opus.webm', mime: 'video/webm' },
	{ container: 'mkv', video: 'video-vp9.webm', audio: 'audio-opus.webm', mime: 'video/x-matroska' }
];

for (const { container, video, audio, mime } of cases) {
	test(`merges ${video} and ${audio} into ${container} without losing packets`, async () => {
		const before = await tempDirs();
		const progress = [];
		const merged = await mergeStreams({
			videoStream: webStream(video),
			audioStream: webStream(audio),
			container,
			durationMs: 2000,
			totalBytes: 1,
			onProgress: (value) => progress.push(value)
		});
		const output = await readAll(merged.stream);
		await merged.close();

		const input = new Input({ source: new BufferSource(output), formats: ALL_FORMATS });
		assert.equal(await input.getMimeType().then((type) => type.split(';')[0]), mime);
		assert.deepEqual(await describeTracks(input), await sourceTracks(video, audio));
		assert.equal(progress.at(-1), 100);
		assert.ok(progress.every((value, i) => i === 0 || value >= progress[i - 1]));
		assert.deepEqual(await tempDirs(), before);
	});
}

test('works inside the given tempDir instead of the OS temp dir', async () => {
	// The Android Node runtime cannot write to os.tmpdir().
	const tempDir = await mkdtemp(join(tmpdir(), 'merge-tempdir-test-'));
	const osBefore = await tempDirs();
	try {
		const merged = await mergeStreams({
			videoStream: webStream('video-avc.mp4'),
			audioStream: webStream('audio-aac.m4a'),
			container: 'mp4',
			tempDir
		});
		// The merged file is still being read from the working dir at this point.
		const duringRead = await readdir(tempDir);
		assert.deepEqual(await tempDirs(), osBefore);
		await readAll(merged.stream);
		await merged.close();
		assert.equal(duringRead.length, 1);
		assert.match(duringRead[0], /^materialious-/);
		assert.deepEqual(await readdir(tempDir), []);
	} finally {
		await rm(tempDir, { recursive: true, force: true });
	}
});

test('aborting while downloading rejects and removes the temp dir', async () => {
	const before = await tempDirs();
	const abort = new AbortController();
	const hanging = new ReadableStream({
		start(controller) {
			controller.enqueue(new Uint8Array([0, 0, 0, 0]));
		}
	});
	const pending = mergeStreams({
		videoStream: hanging,
		audioStream: webStream('audio-aac.m4a'),
		container: 'mp4',
		abortSignal: abort.signal
	});
	setTimeout(() => abort.abort(), 50);
	await assert.rejects(pending);
	assert.deepEqual(await tempDirs(), before);
});

test('an empty audio track rejects and removes the temp dir', async () => {
	const before = await tempDirs();
	const empty = new ReadableStream({ start: (controller) => controller.close() });
	await assert.rejects(
		mergeStreams({ videoStream: webStream('video-avc.mp4'), audioStream: empty, container: 'mp4' })
	);
	assert.deepEqual(await tempDirs(), before);
});

test('inferMergeContainer keeps mp4 only for avc+aac', () => {
	const avc = { mimeType: 'video/mp4; codecs="avc1.64002A"' };
	const aac = { mimeType: 'audio/mp4; codecs="mp4a.40.2"' };
	const vp9 = { mimeType: 'video/webm; codecs="vp9"' };
	const opus = { mimeType: 'audio/webm; codecs="opus"' };
	assert.equal(inferMergeContainer(avc, aac, 'mp4'), 'mp4');
	assert.equal(inferMergeContainer(vp9, opus, 'mp4'), 'webm');
	assert.equal(inferMergeContainer(vp9, aac), 'mkv');
});

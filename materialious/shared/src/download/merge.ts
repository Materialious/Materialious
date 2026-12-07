import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import {
	ALL_FORMATS,
	EncodedAudioPacketSource,
	EncodedPacketSink,
	EncodedVideoPacketSource,
	FilePathSource,
	FilePathTarget,
	Input,
	MkvOutputFormat,
	Mp4OutputFormat,
	Output,
	WebMOutputFormat,
	type EncodedPacket,
	type OutputFormat
} from 'mediabunny';
import type { MergeContainer } from './types.js';

function getCodecs(mimeType?: string): string[] {
	if (!mimeType) return [];
	const codecsMatch = mimeType.match(/codecs="([^"]+)"/);
	return codecsMatch ? codecsMatch[1].split(',').map((codec) => codec.trim()) : [];
}

export function inferMergeContainer(
	videoFormat: { mimeType?: string },
	audioFormat: { mimeType?: string },
	preferredContainer?: string
): MergeContainer {
	const videoCodec = getCodecs(videoFormat.mimeType)[0] ?? '';
	const audioCodec = getCodecs(audioFormat.mimeType)[0] ?? '';

	const fitsMp4 = videoCodec.startsWith('avc') && audioCodec.startsWith('mp4a');

	const webmVideo =
		videoCodec.startsWith('vp9') ||
		videoCodec.startsWith('vp09') ||
		videoCodec.startsWith('vp8') ||
		videoCodec.startsWith('av01');
	const webmAudio = audioCodec.startsWith('opus') || audioCodec.startsWith('vorbis');

	// Only honour the requested container when both tracks genuinely fit it;
	// muxing anything else produces broken files (e.g. green screens).
	if (preferredContainer === 'mp4' && fitsMp4) return 'mp4';
	if (preferredContainer === 'webm' && webmVideo && webmAudio) return 'webm';
	if (preferredContainer === 'mkv') return 'mkv';

	if (fitsMp4) return 'mp4';
	if (webmVideo && webmAudio) return 'webm';
	return 'mkv';
}

export type MergeStreamsOptions = {
	videoStream: ReadableStream<Uint8Array>;
	audioStream: ReadableStream<Uint8Array>;
	container: MergeContainer;
	durationMs?: number;
	totalBytes?: number;
	onProgress?: (progress: number) => void;
	abortSignal?: AbortSignal;
	/** Writable directory for working files; defaults to the OS temp dir. */
	tempDir?: string;
};

export type MergedStream = {
	stream: ReadableStream<Uint8Array>;
	close: () => Promise<void>;
};

function createOutputFormat(container: MergeContainer): OutputFormat {
	switch (container) {
		case 'mp4':
			// Same streamable layout ffmpeg produced with frag_keyframe+empty_moov.
			return new Mp4OutputFormat({ fastStart: 'fragmented' });
		case 'webm':
			return new WebMOutputFormat();
		case 'mkv':
			return new MkvOutputFormat();
	}
}

function abortError(): Error {
	return new Error('Download aborted');
}

/**
 * Copies the encoded packets of both tracks into one container without
 * re-encoding (like `ffmpeg -c copy`). Packets are fed in timestamp order so
 * the muxer never has to buffer one track while waiting for the other.
 */
async function muxFiles(options: {
	videoPath: string;
	audioPath: string;
	outputPath: string;
	container: MergeContainer;
	onProgress?: (seconds: number) => void;
	signal: AbortSignal;
}): Promise<void> {
	const videoInput = new Input({
		source: new FilePathSource(options.videoPath),
		formats: ALL_FORMATS
	});
	const audioInput = new Input({
		source: new FilePathSource(options.audioPath),
		formats: ALL_FORMATS
	});
	const output = new Output({
		format: createOutputFormat(options.container),
		target: new FilePathTarget(options.outputPath)
	});

	try {
		const videoTrack = await videoInput.getPrimaryVideoTrack();
		const audioTrack = await audioInput.getPrimaryAudioTrack();
		if (!videoTrack?.codec) throw new Error('Downloaded video track is missing or unsupported');
		if (!audioTrack?.codec) throw new Error('Downloaded audio track is missing or unsupported');

		const videoSource = new EncodedVideoPacketSource(videoTrack.codec);
		const audioSource = new EncodedAudioPacketSource(audioTrack.codec);
		output.addVideoTrack(videoSource, { rotation: await videoTrack.getRotation() });
		output.addAudioTrack(audioSource, { languageCode: await audioTrack.getLanguageCode() });
		await output.start();

		const videoConfig = await videoTrack.getDecoderConfig();
		const audioConfig = await audioTrack.getDecoderConfig();
		if (!videoConfig || !audioConfig) throw new Error('Downloaded track has no decoder config');

		const videoPackets = new EncodedPacketSink(videoTrack).packets();
		const audioPackets = new EncodedPacketSink(audioTrack).packets();
		let video = await videoPackets.next();
		let audio = await audioPackets.next();
		let firstVideo = true;
		let firstAudio = true;

		while (!video.done || !audio.done) {
			if (options.signal.aborted) throw abortError();
			let packet: EncodedPacket;
			if (!video.done && (audio.done || video.value.timestamp <= audio.value.timestamp)) {
				packet = video.value;
				await videoSource.add(packet, firstVideo ? { decoderConfig: videoConfig } : undefined);
				firstVideo = false;
				video = await videoPackets.next();
			} else {
				packet = (audio as IteratorYieldResult<EncodedPacket>).value;
				await audioSource.add(packet, firstAudio ? { decoderConfig: audioConfig } : undefined);
				firstAudio = false;
				audio = await audioPackets.next();
			}
			options.onProgress?.(packet.timestamp);
		}

		videoSource.close();
		audioSource.close();
		await output.finalize();
	} catch (err) {
		if (output.state === 'started' || output.state === 'pending') await output.cancel();
		throw err;
	} finally {
		videoInput.dispose();
		audioInput.dispose();
	}
}

export async function mergeStreams(options: MergeStreamsOptions): Promise<MergedStream> {
	const { videoStream, audioStream, container, durationMs, totalBytes, onProgress, abortSignal } =
		options;
	const tmpDir = await mkdtemp(join(options.tempDir ?? tmpdir(), 'materialious-'));
	const videoPath = join(tmpDir, 'video');
	const audioPath = join(tmpDir, 'audio');
	const outputPath = join(tmpDir, `output.${container}`);
	const abort = new AbortController();
	let downloads: Promise<unknown>[] = [];
	let output: Readable | undefined;
	let cleanupPromise: Promise<void> | undefined;
	const onAbort = () => void cleanup();

	function cleanup(): Promise<void> {
		cleanupPromise ??= (async () => {
			abortSignal?.removeEventListener('abort', onAbort);
			abort.abort();
			output?.destroy();
			await Promise.allSettled(downloads);
			await rm(tmpDir, { recursive: true, force: true });
		})();
		return cleanupPromise;
	}

	let downloadedBytes = 0;
	const makeCounter = () =>
		new Transform({
			transform(chunk: Buffer, _encoding, callback) {
				downloadedBytes += chunk.length;
				if (onProgress && totalBytes) onProgress(Math.min(90, (downloadedBytes / totalBytes) * 90));
				callback(null, chunk);
			}
		});

	abortSignal?.addEventListener('abort', onAbort, { once: true });
	try {
		if (abortSignal?.aborted) throw abortError();
		downloads = [
			pipeline(
				Readable.fromWeb(videoStream as unknown as NodeReadableStream),
				makeCounter(),
				createWriteStream(videoPath),
				{ signal: abort.signal }
			),
			pipeline(
				Readable.fromWeb(audioStream as unknown as NodeReadableStream),
				makeCounter(),
				createWriteStream(audioPath),
				{ signal: abort.signal }
			)
		];
		await Promise.all(downloads);
		if (abort.signal.aborted) throw abortError();

		let lastProgress = totalBytes ? 90 : 0;
		await muxFiles({
			videoPath,
			audioPath,
			outputPath,
			container,
			signal: abort.signal,
			onProgress: (seconds) => {
				if (!onProgress || !durationMs) return;
				const percent = Math.max(0, Math.min(100, ((seconds * 1000) / durationMs) * 100));
				const value = totalBytes ? 90 + percent * 0.1 : percent;
				if (value > lastProgress) {
					lastProgress = value;
					onProgress(value);
				}
			}
		});
		onProgress?.(100);

		output = createReadStream(outputPath);
		// Temp files go as soon as the merged file has been fully read.
		output.once('close', () => void cleanup());
	} catch (err) {
		await cleanup();
		throw abort.signal.aborted && abortSignal?.aborted ? abortError() : err;
	}

	return {
		stream: Readable.toWeb(output) as unknown as ReadableStream<Uint8Array>,
		close: cleanup
	};
}

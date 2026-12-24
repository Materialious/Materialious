// Minimal client for the postMessage protocol YouTube's own IFrame API script
// uses. Talking to the iframe directly avoids running YouTube's script in our
// page. The protocol is undocumented, so everything here must degrade to a
// plain embed when messages are missing or malformed.

export const YOUTUBE_EMBED_ORIGIN = 'https://www.youtube-nocookie.com';

const STATE_ENDED = 0;
const STATE_PLAYING = 1;

// The iframe reports its old position briefly after a seek, which would make
// SponsorBlock skip the same segment again.
const SEEK_SETTLE_MS = 750;

export interface EmbedSessionOptions {
	/** Posts an already serialised message to the iframe. */
	send: (message: string) => void;
	onPlaybackTime: (time: number, seek: (seconds: number) => void) => void;
	onEnded: () => void;
	onError: (code: number) => void;
	now?: () => number;
}

export interface EmbedSession {
	/** Whether the iframe has answered the handshake. */
	readonly connected: boolean;
	/** Asks the iframe to start reporting. Safe to repeat until connected. */
	listen: () => void;
	/** Handles the `data` of a message already verified to be from the iframe. */
	receive: (data: unknown) => void;
	play: () => void;
	pause: () => void;
	/** Forgets the connection, for when the iframe loads a new document. */
	reset: () => void;
}

export function youtubeEmbedUrl(
	videoId: string,
	options: { startTime: number; autoplay: boolean; pageOrigin: string }
): string {
	const url = new URL(`${YOUTUBE_EMBED_ORIGIN}/embed/${encodeURIComponent(videoId)}`);
	url.searchParams.set('enablejsapi', '1');
	url.searchParams.set('playsinline', '1');
	// Electron's custom scheme is not a web origin YouTube accepts.
	if (/^https?:\/\//.test(options.pageOrigin)) url.searchParams.set('origin', options.pageOrigin);
	if (options.startTime > 0) url.searchParams.set('start', String(Math.floor(options.startTime)));
	if (options.autoplay) url.searchParams.set('autoplay', '1');
	return url.href;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseMessage(data: unknown): Record<string, unknown> | undefined {
	if (typeof data !== 'string') return;
	try {
		const message: unknown = JSON.parse(data);
		return isRecord(message) ? message : undefined;
	} catch {
		return;
	}
}

export function createEmbedSession(options: EmbedSessionOptions): EmbedSession {
	const now = options.now ?? Date.now;
	let connected = false;
	let playing = false;
	let playedSinceEnd = false;
	let failed = false;
	let seekAt = -Infinity;

	function send(message: Record<string, unknown>) {
		options.send(JSON.stringify({ ...message, id: 'materialious', channel: 'widget' }));
	}

	function command(func: string, args: unknown[]) {
		send({ event: 'command', func, args });
	}

	function seek(seconds: number) {
		seekAt = now();
		command('seekTo', [seconds, true]);
	}

	function setState(state: unknown) {
		if (typeof state !== 'number') return;
		playing = state === STATE_PLAYING;
		if (playing) {
			playedSinceEnd = true;
		} else if (state === STATE_ENDED && playedSinceEnd) {
			// The end is reported through more than one message.
			playedSinceEnd = false;
			options.onEnded();
		}
	}

	function setTime(time: unknown) {
		if (!playing || typeof time !== 'number' || !Number.isFinite(time)) return;
		if (now() - seekAt < SEEK_SETTLE_MS) return;
		options.onPlaybackTime(time, seek);
	}

	return {
		get connected() {
			return connected;
		},
		listen: () => send({ event: 'listening' }),
		receive(data) {
			const message = parseMessage(data);
			if (!message || typeof message.event !== 'string' || failed) return;
			const { event, info } = message;

			if (event === 'readyToListen') {
				send({ event: 'listening' });
				return;
			}
			if (!connected) {
				connected = true;
				command('addEventListener', ['onStateChange']);
				command('addEventListener', ['onError']);
			}

			if (event === 'initialDelivery' || event === 'infoDelivery') {
				if (!isRecord(info)) return;
				setState(info.playerState);
				setTime(info.currentTime);
			} else if (event === 'onStateChange') {
				setState(info);
			} else if (event === 'onError') {
				const code = Number(info);
				if (!Number.isInteger(code) || code <= 0) return;
				failed = true;
				options.onError(code);
			}
		},
		play: () => command('playVideo', []),
		pause: () => command('pauseVideo', []),
		reset() {
			connected = false;
			playing = false;
			playedSinceEnd = false;
			failed = false;
			seekAt = -Infinity;
		}
	};
}

// shaka.util.Error.Code.BAD_HTTP_STATUS; error.data is [uri, status, ...].
// Kept as a literal so this module does not need Shaka (or a browser) to load.
const BAD_HTTP_STATUS = 1001;

const PERMANENT_HTTP_STATUSES = new Set([401, 403, 404, 410]);

const MAX_TEMPORARY_RETRIES = 5;
// A segment at the live edge can 404 just before it is published.
const MAX_LIVE_PERMANENT_RETRIES = 3;

// Enough to rule out rounding, short enough to count a brief successful start.
const MIN_PROGRESS_SECONDS = 0.5;

interface StreamingError {
	code?: unknown;
	data?: unknown;
}

export function httpStatusFromError(error: unknown): number | undefined {
	if (typeof error !== 'object' || error === null) return undefined;
	const { code, data } = error as StreamingError;
	if (code !== BAD_HTTP_STATUS || !Array.isArray(data)) return undefined;
	return typeof data[1] === 'number' ? data[1] : undefined;
}

/** Whether asking the same URL again is pointless (expired, blocked or gone). */
export function isPermanentHttpError(error: unknown): boolean {
	const status = httpStatusFromError(error);
	return status !== undefined && PERMANENT_HTTP_STATUSES.has(status);
}

/** How often a failed stream may be retried before switching source. */
export function streamingRetryLimit(error: unknown, liveNow: boolean): number {
	if (!isPermanentHttpError(error)) return MAX_TEMPORARY_RETRIES;
	return liveNow ? MAX_LIVE_PERMANENT_RETRIES : 0;
}

/**
 * Detects that a video is really playing. Only time that passes between two
 * uninterrupted samples counts, so jumping to a resume position does not.
 */
export class PlaybackProgress {
	private lastTime: number | undefined;
	private played = 0;

	reset() {
		this.lastTime = undefined;
		this.played = 0;
	}

	/** Call when a seek starts, so that the jump is not counted as playback. */
	interrupt() {
		this.lastTime = undefined;
	}

	sample(currentTime: number, interrupted: boolean): boolean {
		if (interrupted) {
			this.interrupt();
		} else {
			if (this.lastTime !== undefined) this.played += Math.max(0, currentTime - this.lastTime);
			this.lastTime = currentTime;
		}
		return this.played >= MIN_PROGRESS_SECONDS;
	}
}

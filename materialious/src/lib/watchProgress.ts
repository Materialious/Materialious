/** Below this a video counts as opened rather than started. */
export const MIN_WATCHED_SECONDS = 10;
/** The player starts over instead of resuming this close to the end. */
export const MIN_REMAINING_SECONDS = 10;

/** Live videos have no length, so they are never unfinished. */
export function isUnfinished(video: { progress: number; lengthSeconds: number }): boolean {
	return (
		video.progress >= MIN_WATCHED_SECONDS &&
		video.progress < video.lengthSeconds - MIN_REMAINING_SECONDS
	);
}

/** Pages count from 1, and anything else means the first page. */
export function historyOffset(page: number | string | null | undefined, limit: number): number {
	const parsed = Math.floor(Number(page ?? 1));
	return Number.isSafeInteger(parsed) && parsed > 1 ? (parsed - 1) * limit : 0;
}

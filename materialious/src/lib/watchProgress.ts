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

/** At least one, as less than a minute can remain. */
export function minutesLeft(video: { progress: number; lengthSeconds: number }): number {
	return Math.max(1, Math.round((video.lengthSeconds - video.progress) / 60));
}

/** How much of a video was watched, from 0 to 100. */
export function watchProgressPercent(video: {
	progress: number;
	lengthSeconds: number;
}): number | undefined {
	if (!(video.lengthSeconds > 0) || !Number.isFinite(video.lengthSeconds)) return;
	if (!Number.isFinite(video.progress)) return 0;
	return Math.min(100, Math.max(0, (video.progress / video.lengthSeconds) * 100));
}

/** Pages count from 1, and anything else means the first page. */
export function historyOffset(page: number | string | null | undefined, limit: number): number {
	const parsed = Math.floor(Number(page ?? 1));
	return Number.isSafeInteger(parsed) && parsed > 1 ? (parsed - 1) * limit : 0;
}

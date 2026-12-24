/** Tracks how long playback has gone on since the user last did something. */
export function createInactivityTracker(now: () => number = Date.now) {
	let autoplayed = 0;
	let autoplayPending = false;
	let lastInteractionAt = now();

	function recordInteraction() {
		autoplayed = 0;
		autoplayPending = false;
		lastInteractionAt = now();
	}

	return {
		recordInteraction,
		/** Call before moving on to the next video without the user asking for it. */
		recordAutoplay() {
			autoplayed++;
			autoplayPending = true;
		},
		/** Any video that autoplay didn't start was chosen by the user. */
		recordVideoStart() {
			if (!autoplayPending) recordInteraction();
			autoplayPending = false;
		},
		/** Whether this many videos autoplayed without interaction. A limit of 0 is off. */
		reachedVideos(limit: number) {
			return limit > 0 && autoplayed >= limit;
		},
		/** Whether this many minutes passed without interaction. A limit of 0 is off. */
		reachedMinutes(limit: number) {
			return limit > 0 && now() - lastInteractionAt >= limit * 60_000;
		}
	};
}

/** Shared, because the player is recreated for every video. */
export const inactivityTracker = createInactivityTracker();

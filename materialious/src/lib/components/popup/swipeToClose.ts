import { swipeable, type SwipeEndEventDetail } from '@svelte-put/swipeable';
import { on } from 'svelte/events';

interface SwipeToCloseOptions {
	/** Selector for the part of the sheet that can be dragged, so the rest keeps scrolling. */
	handle: string;
	onSwiping: (swiping: boolean) => void;
	onClose: () => void;
}

/** Lets a bottom sheet be dragged down to close. The sheet follows `--swipe-distance-y`. */
export function swipeToClose({ handle, onSwiping, onClose }: SwipeToCloseOptions) {
	return (sheet: HTMLElement) => {
		let swiping = false;

		function setSwiping(value: boolean) {
			swiping = value;
			onSwiping(value);
		}

		const config = (enabled: boolean) => ({
			direction: 'down' as const,
			threshold: '30%' as const,
			followThrough: { duration: 200 },
			disableTouchEvents: false,
			enabled
		});
		const action = swipeable(sheet, config(false));

		// Sheets can be nested, so the handle has to belong to this one.
		function isOnHandle(target: EventTarget | null) {
			if (!(target instanceof Element) || target.closest('button')) return false;
			return target.closest(handle)?.closest('dialog') === sheet;
		}

		const removeListeners = [
			// Runs before swipeable's own listener. Updating also re-measures the threshold.
			// A new swipe has to wait for the last one to settle, which would otherwise cut it off.
			on(
				sheet,
				'pointerdown',
				(event) => action?.update?.(config(!swiping && isOnHandle(event.target))),
				{ capture: true }
			),
			// swipeable doesn't handle cancelled pointers, which would leave the sheet part way down.
			on(sheet, 'pointercancel', (event) => {
				if (swiping) sheet.dispatchEvent(new PointerEvent('pointerup', event));
			}),
			on(sheet, 'swipestart' as keyof HTMLElementEventMap, () => setSwiping(true)),
			on(sheet, 'swipeend' as keyof HTMLElementEventMap, (event) => {
				const { passThreshold, distance } = (event as unknown as CustomEvent<SwipeEndEventDetail>)
					.detail;
				setSwiping(false);
				// The distance is negative when the drag reversed and ended above where it began.
				if (passThreshold && distance > 0) onClose();
			})
		];

		return () => {
			for (const remove of removeListeners) remove();
			action?.destroy?.();
			// swipeable keeps its last distance, which would reopen the sheet off screen.
			sheet.style.removeProperty('--swipe-distance-y');
			if (swiping) setSwiping(false);
		};
	};
}

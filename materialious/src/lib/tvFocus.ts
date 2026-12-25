import { getNextFocus } from '@bbc/tv-lrud-spatial';
import { isAndroidTv } from './platform';
import { keyCodeMap } from './utils';

const LEFT = 37;
const UP = 38;
const RIGHT = 39;

function focusVisibly(element: HTMLElement) {
	element.focus({ preventScroll: true });
	element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function focusMenu() {
	const menu = document.getElementById('left-nav');
	const item = menu?.querySelector<HTMLElement>('a.active') ?? menu?.querySelector('a');
	item?.focus();
}

function sharesRow(a: HTMLElement, b: HTMLElement): boolean {
	const first = a.getBoundingClientRect();
	const second = b.getBoundingClientRect();
	return first.top < second.bottom && second.top < first.bottom;
}

/** Move between the controls in `scope` with the arrow keys of an Android TV remote. */
export function moveTvFocus(event: KeyboardEvent, scope: HTMLElement, leftToMenu = false) {
	const keyCode = keyCodeMap[event.key];
	if (!isAndroidTv() || event.defaultPrevented || !keyCode || event.key === 'Enter') return;

	const from = event.target as HTMLElement;
	const sideways = keyCode === LEFT || keyCode === RIGHT;
	// These keys move the caret, or a slider.
	if (sideways && from instanceof HTMLInputElement) return;

	let next = getNextFocus(from === scope ? null : from, keyCode, scope);
	// Left and right stay on the same row, rather than jumping to one above or below.
	if (next && sideways && from !== scope && !sharesRow(from, next)) next = null;
	event.preventDefault();
	if (next) focusVisibly(next);
	else if (keyCode === LEFT && leftToMenu) focusMenu();
}

/**
 * Arrow keys for a page with a row of controls above a grid of cards. Moves within the grid are
 * left to the grid, which stops the events it handles.
 */
export function moveTvFocusAboveGrid(event: KeyboardEvent, page: HTMLElement, header: HTMLElement) {
	const keyCode = keyCodeMap[event.key];
	if (!isAndroidTv() || event.defaultPrevented || !keyCode) return;

	const from = event.target as HTMLElement;
	if (header.contains(from)) {
		const sideways = keyCode === LEFT || keyCode === RIGHT;
		moveTvFocus(event, sideways ? header : page, true);
		return;
	}
	if (keyCode !== UP) return;

	const next =
		header.querySelector<HTMLElement>('[aria-pressed="true"]') ??
		header.querySelector<HTMLElement>('a, button');
	if (!next) return;
	event.preventDefault();
	focusVisibly(next);
}

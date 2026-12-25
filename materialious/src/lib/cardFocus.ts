import { feedLastItemId } from '#lib/store';
import { isAndroidTv, keyCodeMap, timeout } from '#lib/utils';
import { getNextFocus } from '@bbc/tv-lrud-spatial';
import { get } from 'svelte/store';

/*
 * Arrow keys and focus for lists of cards. A list has `data-item-list`, its cards have the class
 * `item-select`, and a page with several lists wraps them in `data-item-lists`.
 */

const CARD = '.item-select';
const LEFT = 37;

export const cardOf = (element: Element | null) => element?.closest<HTMLElement>(CARD) ?? null;

export function focusCard(card: HTMLElement, block: ScrollLogicalPosition = 'nearest') {
	card.focus({ preventScroll: true });
	card.scrollIntoView({ block, inline: 'nearest' });
}

/** The closest card in the list above or below, on pages with several lists. */
function cardInNextList(
	card: HTMLElement,
	current: HTMLElement,
	direction: -1 | 1
): HTMLElement | null {
	const lists = [
		...(current.closest('[data-item-lists]')?.querySelectorAll<HTMLElement>('[data-item-list]') ??
			[])
	].filter((list) => list === current || list.querySelector(CARD));
	const list = lists[lists.indexOf(current) + direction];
	if (!list) return null;

	const cards = [...list.querySelectorAll<HTMLElement>(CARD)].map((element) => {
		const { top, bottom, left, width } = element.getBoundingClientRect();
		// Cards that share a line can differ in height, so compare the side being entered.
		return { element, side: direction === 1 ? top : bottom, center: left + width / 2 };
	});
	const edge = (direction === 1 ? Math.min : Math.max)(...cards.map(({ side }) => side));
	const { left, width } = card.getBoundingClientRect();
	const distance = (center: number) => Math.abs(center - left - width / 2);
	// The focused card is scaled up, so sides in one line can differ slightly.
	return cards
		.filter(({ side }) => Math.abs(side - edge) < 30)
		.reduce((best, next) => (distance(next.center) < distance(best.center) ? next : best)).element;
}

/** Moves card to card: links and buttons inside a card are not separate stops. */
export function moveBetweenCards(event: KeyboardEvent, list: HTMLElement | undefined) {
	const keyCode = keyCodeMap[event.key];
	if (!keyCode || event.key === 'Enter' || !list) return;

	const card = cardOf(event.target as Element);
	const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
	const nearest = cardOf(getNextFocus(card ?? (event.target as Element), keyCode, list));
	const next =
		card && vertical && (!nearest || nearest === card)
			? cardInNextList(card, list, event.key === 'ArrowDown' ? 1 : -1)
			: nearest;

	if (next && next !== card) {
		event.preventDefault();
		focusCard(next, 'center');
		return;
	}

	// Left edge of the list: go to the side menu (native spatial nav loses focus here).
	const menuItem =
		document.querySelector<HTMLElement>('#left-nav a.active') ??
		document.querySelector<HTMLElement>('#left-nav a');
	if (!next && keyCode === LEFT && isAndroidTv() && menuItem) {
		event.preventDefault();
		menuItem.focus();
	}
}

/** Goes back to the card that was opened, if it is in this list. */
export async function restoreLastItem(list: HTMLElement | undefined, idPrefix: string) {
	const id = get(feedLastItemId);
	if (!id) return;

	// Belongs to another list on the page, which may still be loading.
	if (idPrefix ? !id.startsWith(idPrefix) : id.startsWith('row:')) return;

	const element = document.getElementById(id);

	if (isAndroidTv()) {
		feedLastItemId.set(undefined);
		// A finished video leaves Continue watching, so start at the front of its list instead.
		const target = element ?? (idPrefix ? list?.querySelector<HTMLElement>(CARD) : null);
		if (!target || !list?.contains(target)) return;

		await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
		const active = document.activeElement;
		if (!target.isConnected || (active !== document.body && active?.id !== 'main-content')) {
			return;
		}

		focusCard(target, 'center');
		return;
	}

	if (element) {
		await timeout(100);

		element.scrollIntoView({ behavior: 'instant', block: 'start', inline: 'nearest' });

		await timeout(0);
		const focusable = element.matches('a')
			? element
			: element.querySelector('a, button, [tabindex]');
		if (focusable instanceof HTMLElement) focusable.focus();
	}

	feedLastItemId.set(undefined);
}

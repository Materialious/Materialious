<script lang="ts" module>
	// Matches the breakpoint the rest of the app uses for its mobile layout.
	const MOBILE_QUERY = 'max-width: 1000px';
	const ANCHOR_GAP = 8;
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { _ } from '#lib/i18n/index';
	import { isAndroidTv } from '#lib/platform';
	import { moveTvFocus } from '#lib/tvFocus';
	import { swipeToClose } from './swipeToClose';

	let {
		title,
		width = '28rem',
		onBack,
		onClose,
		children,
		footer
	}: {
		/** Not shown, only announced by screen readers. */
		title: string;
		width?: string;
		/** Shows a back button, for popups with nested views. */
		onBack?: () => void;
		onClose?: () => void;
		children: Snippet;
		footer?: Snippet;
	} = $props();

	const mobile = new MediaQuery(MOBILE_QUERY);

	let dialog: HTMLDialogElement | undefined = $state();
	let anchor: HTMLElement | undefined = $state();
	let isOpen = $state(false);
	let swiping = $state(false);
	let position = $state('');
	let pressedOutside = false;

	const anchored = $derived(anchor !== undefined && !mobile.current);
	const canSwipe = $derived(mobile.current && !isAndroidTv());

	const swipe = swipeToClose({
		handle: '.popup-grab',
		onSwiping: (value) => (swiping = value),
		onClose: close
	});

	/** Opens next to `anchorElement` on desktop, or centered without one. Always a bottom sheet on mobile. */
	export function show(anchorElement?: HTMLElement) {
		if (!dialog || dialog.open) return;
		anchor = anchorElement;
		updatePosition();
		isOpen = true;
		dialog.showModal();
		// Without this the browser focuses (and may outline) the close button.
		dialog.focus();
	}

	export function close() {
		dialog?.close();
	}

	function updatePosition() {
		if (!anchor) return;

		const rect = anchor.getBoundingClientRect();
		const above = rect.top - ANCHOR_GAP;
		const below = window.innerHeight - rect.bottom - ANCHOR_GAP;
		// Lines up with the anchor's right edge, unless that would push it off the left of the screen.
		const right = `max(${ANCHOR_GAP}px, min(${document.documentElement.clientWidth - rect.right}px, 100vw - var(--popup-width) - ${ANCHOR_GAP}px))`;

		position =
			above >= below
				? `--popup-inset: auto ${right} ${window.innerHeight - above}px auto; --popup-space: ${above}px`
				: `--popup-inset: ${rect.bottom + ANCHOR_GAP}px ${right} auto auto; --popup-space: ${below}px`;
	}

	// The backdrop belongs to the dialog element, as does the dialog's own padding.
	function isOutside(event: MouseEvent) {
		if (!dialog || event.target !== dialog) return false;
		const rect = dialog.getBoundingClientRect();
		return (
			event.clientX < rect.left ||
			event.clientX > rect.right ||
			event.clientY < rect.top ||
			event.clientY > rect.bottom
		);
	}

	function onclick(event: MouseEvent) {
		// The press must start outside too, so dragging out of a slider doesn't close.
		if (pressedOutside && isOutside(event)) close();
		pressedOutside = false;
	}

	function onclose() {
		isOpen = false;
		// The browser hands focus back to the opener. Only keyboard users want that:
		// otherwise the next Space press reopens the popup instead of toggling playback.
		const focused = document.activeElement;
		if (focused instanceof HTMLElement && !focused.matches(':focus-visible')) focused.blur();
		onClose?.();
	}

	// Android's back button closes the popup rather than leaving the page.
	$effect(() => {
		if (!isOpen) return;

		const handleBack = (event: Event) => {
			event.preventDefault();
			if (onBack) onBack();
			else close();
		};
		window.addEventListener('materialious:back', handleBack);
		return () => window.removeEventListener('materialious:back', handleBack);
	});
</script>

<svelte:window onresize={() => isOpen && updatePosition()} />

<!-- Keys stay in the popup: player shortcuts would seek while using a slider, and Escape leaves the page. -->
<dialog
	bind:this={dialog}
	class={['popup surface-container', { bottom: mobile.current, anchored, swiping }]}
	style={position}
	style:--popup-width={width}
	tabindex="-1"
	aria-label={title}
	onpointerdown={(event) => (pressedOutside = isOutside(event))}
	{onclick}
	{onclose}
	onkeydown={(event) => {
		event.stopPropagation();
		if (dialog) moveTvFocus(event, dialog);
	}}
	{@attach isOpen && canSwipe && swipe}
>
	{#if isOpen}
		<div class={['popup-grab', { swipeable: canSwipe }]}>
			{#if canSwipe}
				<div class="popup-handle"></div>
			{/if}
			{#if onBack || !canSwipe}
				<nav class="no-wrap popup-header">
					{#if onBack}
						<button
							type="button"
							class={canSwipe ? 'max surface-container-highest no-margin' : 'circle transparent'}
							aria-label={$_('player.controls.back')}
							onclick={onBack}
						>
							<i>arrow_back</i>
							{#if canSwipe}
								<span>{$_('player.controls.back')}</span>
							{/if}
						</button>
					{/if}
					{#if !canSwipe}
						<div class="max"></div>
						<button
							type="button"
							class="circle transparent"
							aria-label={$_('cancel')}
							onclick={close}
						>
							<i>close</i>
						</button>
					{/if}
				</nav>
			{/if}
		</div>

		<div class="popup-body">
			{@render children()}
		</div>

		{#if footer}
			<div class="popup-footer">
				{@render footer()}
			</div>
		{/if}
	{/if}
</dialog>

<style>
	.popup {
		display: flex;
		flex-direction: column;
		inline-size: min(var(--popup-width), calc(100vw - 2rem));
		min-inline-size: 0;
		max-block-size: min(80dvh, 44rem);
		padding: 0 !important;
		overflow: hidden;
		/* Popups can sit inside a `no-wrap` nav, which these would inherit from. */
		white-space: normal;
		text-align: start;
		cursor: auto;
		/* BeerCSS also transitions visibility, and a hidden dialog can't take focus when it opens. */
		transition:
			transform var(--speed3),
			opacity var(--speed3);
	}

	/* BeerCSS keeps native backdrops hidden, which also stops them receiving clicks. */
	.popup[open]::backdrop {
		opacity: 1;
		visibility: visible;
	}

	.popup.anchored {
		inset: var(--popup-inset);
		max-block-size: min(calc(var(--popup-space) - 0.5rem), 30rem);
		transform: translateY(0.5rem);
	}

	.popup.anchored[open] {
		transform: none;
	}

	/* Keep the video visible while changing its settings. */
	.popup.anchored::backdrop {
		background: transparent;
	}

	.popup.bottom {
		inset: auto 0 0;
		inline-size: 100%;
		max-inline-size: 40rem;
		max-block-size: 85dvh;
		margin-inline: auto;
		padding-block-end: env(safe-area-inset-bottom) !important;
		border-end-start-radius: 0 !important;
		border-end-end-radius: 0 !important;
	}

	.popup.bottom[open] {
		transform: translateY(max(0px, var(--swipe-distance-y, 0px)));
	}

	/* The sheet has to stay under the finger rather than ease towards it. */
	.popup.swiping {
		transition: none;
	}

	.popup-grab {
		flex: none;
		border-radius: 0;
	}

	.popup-grab.swipeable {
		/* Leaves enough room around the handle to grab it. */
		padding-block: 1rem;
		touch-action: none;
		user-select: none;
	}

	.popup-handle {
		inline-size: 2rem;
		block-size: 0.25rem;
		margin: 0 auto;
		border-radius: 0.125rem;
		background: var(--on-surface-variant);
		opacity: 0.4;
	}

	.popup-header {
		gap: 0.5rem;
		padding: 0.5rem;
	}

	.popup-grab.swipeable > .popup-header {
		/* Lines the back button up with the popup's content. */
		padding: 1rem 1rem 0;
	}

	.popup-body {
		flex: 0 1 auto;
		min-block-size: 0;
		padding: 0 1rem 1rem;
		overflow: hidden auto;
		overscroll-behavior: contain;
	}

	.popup-footer {
		flex: none;
		padding: 0.75rem 1rem;
		border-block-start: 0.0625rem solid var(--outline-variant);
		border-radius: 0;
	}
</style>

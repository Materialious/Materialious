<script lang="ts">
	import Popup from '#lib/components/popup/Popup.svelte';
	import { _ } from '#lib/i18n/index';

	let popup: Popup | undefined = $state();
	let open = false;
	let keyPressedInPrompt = false;
	let onContinue: (() => void) | undefined;

	export function show(continuePlayback: () => void) {
		if (open) return;
		open = true;
		onContinue = continuePlayback;
		popup?.show();
	}

	export function close() {
		popup?.close();
	}

	function continueWatching() {
		close();
		onContinue?.();
	}

	// The TV player acts on key-up, which can arrive after Enter already closed the prompt.
	function onkeyupcapture(event: KeyboardEvent) {
		if (open || keyPressedInPrompt) event.stopPropagation();
		keyPressedInPrompt = false;
	}
</script>

<svelte:window onkeydowncapture={() => (keyPressedInPrompt = open)} {onkeyupcapture} />

<Popup
	bind:this={popup}
	title={$_('player.autoSleep.title')}
	width="26rem"
	onClose={() => (open = false)}
>
	<h5 class="center-align">{$_('player.autoSleep.title')}</h5>
	<p class="center-align">{$_('player.autoSleep.info')}</p>
	<div class="space"></div>
	<button
		type="button"
		class="round responsive no-margin"
		onclick={continueWatching}
		{@attach (button) => button.focus()}
	>
		{$_('player.autoSleep.continue')}
	</button>
	<div class="small-space"></div>
	<button
		type="button"
		class="round responsive no-margin surface-container-highest"
		onclick={close}
	>
		{$_('player.autoSleep.stop')}
	</button>
</Popup>

<script lang="ts">
	import CategoryOptions from '#lib/components/categories/CategoryOptions.svelte';
	import Popup from '#lib/components/popup/Popup.svelte';
	import { _ } from '#lib/i18n/index';

	let popup: Popup | undefined = $state();
	// Kept from when it opened: changing categories can change what the page has selected.
	let channelIds: string[] = $state.raw([]);
	let creating = $state(false);

	export function show(channels: string[], anchor?: HTMLElement) {
		channelIds = channels;
		creating = false;
		popup?.show(anchor);
	}
</script>

<Popup
	bind:this={popup}
	title={$_('categories.title')}
	width="20rem"
	onBack={creating ? () => (creating = false) : undefined}
>
	<CategoryOptions {channelIds} bind:creating />
</Popup>

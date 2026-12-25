<script lang="ts">
	import BulkToggle from '#lib/components/BulkToggle.svelte';
	import Popup from '#lib/components/popup/Popup.svelte';
	import { isAndroidTv } from '#lib/utils';
	import ItemsList from '#lib/components/layout/ItemsList.svelte';
	import InfiniteLoading, { type InfiniteEvent } from '#lib/components/InfiniteLoading.svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { _ } from '#lib/i18n/index';
	import { deleteWatchHistory, getWatchHistory } from '#lib/api/index';

	let { data } = $props();
	let multipleActions = $state(false);
	let deletePopup: Popup | undefined = $state();

	// Starts over when the filter changes.
	let currentPage = $derived.by(() => {
		void data.unfinished;
		return 1;
	});

	async function toggleUnfinished() {
		multipleActions = false;
		const query = data.unfinished ? '' : '?unfinished=true';
		await goto(resolve('/(app)/history') + query, { replace: true });
	}

	async function loadMore(event: InfiniteEvent) {
		const { unfinished } = data;
		const page = currentPage + 1;

		const history = await getWatchHistory({ page, unfinished });
		if (unfinished !== data.unfinished) return;
		currentPage = page;
		if (history.length === 0) {
			event.detail.complete();
		} else {
			data.videos = [...data.videos, ...history];
			event.detail.loaded();
		}
	}

	async function deleteHistory() {
		deletePopup?.close();
		await deleteWatchHistory();
		data.videos = [];
	}
</script>

{#if data.videos.length > 0 || data.unfinished}
	<nav class={['right-align history-actions', { 'compact-actions': !isAndroidTv() }]}>
		<button
			class="surface-container-highest"
			aria-pressed={data.unfinished}
			onclick={toggleUnfinished}
		>
			<i>{data.unfinished ? 'check' : 'timelapse'}</i>
			<span>{$_('home.unfinishedOnly')}</span>
		</button>
		{#if data.videos.length > 0}
			<BulkToggle bind:active={multipleActions} />
		{/if}
		<!-- Deletes everything, not just the videos listed by the filter. -->
		{#if !data.unfinished}
			<button
				class="surface-container-highest"
				aria-label={$_('deleteAllHistory')}
				aria-haspopup="dialog"
				onclick={(event) => deletePopup?.show(event.currentTarget)}
			>
				<i>clear_all</i>
				<span class="wide">{$_('deleteAllHistory')}</span>
				<span class="narrow">{$_('delete')}</span>
			</button>
		{/if}
	</nav>
	<div class="space"></div>
{/if}

<ItemsList items={data.videos} bind:multipleActions showActionButton={false} />
{#key data.unfinished}
	<InfiniteLoading on:infinite={loadMore} />
{/key}

<Popup bind:this={deletePopup} title={$_('deleteAllHistory')} width="20rem">
	<p>{$_('deleteAllHistoryConfirm')}</p>
	<nav class="right-align">
		<button onclick={deleteHistory}>{$_('delete')}</button>
	</nav>
</Popup>

<style>
	.history-actions {
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.narrow {
		display: none;
	}

	/* The short label keeps the buttons together on one line. */
	@media screen and (max-width: 1000px) {
		.compact-actions .wide {
			display: none;
		}
		.compact-actions .narrow {
			display: inline;
		}
		.history-actions.compact-actions {
			gap: 0.5rem;
		}
	}
	@media screen and (max-width: 400px) {
		.history-actions.compact-actions {
			gap: 0.25rem;
		}
		.history-actions.compact-actions > :global(button) {
			padding: 0 0.5rem;
		}
	}
</style>

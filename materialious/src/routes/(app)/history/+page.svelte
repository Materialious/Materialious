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
			class="surface-container-highest keep-label unfinished"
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
				<span>{$_('deleteAllHistory')}</span>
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

	/* A filter like the subscription categories, so it sits and looks like them. */
	@media screen and (max-width: 1000px) {
		.history-actions.compact-actions {
			flex-wrap: nowrap;
			gap: 0.25rem;
		}
		.compact-actions .unfinished {
			block-size: 2rem;
			margin: 0 auto 0 0.25rem;
			padding: 0 0.75rem;
		}
		.compact-actions .unfinished[aria-pressed='true'] {
			background-color: var(--primary) !important;
			color: var(--on-primary) !important;
		}
	}
</style>

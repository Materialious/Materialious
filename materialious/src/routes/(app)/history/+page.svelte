<script lang="ts">
	import ItemsList from '#lib/components/layout/ItemsList.svelte';
	import InfiniteLoading, { type InfiniteEvent } from '#lib/components/InfiniteLoading.svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { _ } from '#lib/i18n/index';
	import { deleteWatchHistory, getWatchHistory } from '#lib/api/index';

	let { data } = $props();
	let multipleActions = $state(false);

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
		await deleteWatchHistory();
		data.videos = [];
	}
</script>

{#if data.videos.length > 0 || data.unfinished}
	<nav class="right-align history-actions">
		<button
			class="surface-container-highest"
			aria-label={$_('home.unfinishedOnly')}
			aria-pressed={data.unfinished}
			onclick={toggleUnfinished}
		>
			<i>{data.unfinished ? 'check' : 'timelapse'}</i>
			<span class="m l">{$_('home.unfinishedOnly')}</span>
		</button>
		{#if data.videos.length > 0}
			<button
				class="surface-container-highest"
				aria-label="Bulk actions"
				aria-pressed={multipleActions}
				onclick={() => (multipleActions = !multipleActions)}
			>
				<i>checklist</i><span class="m l">Bulk actions</span>
			</button>
		{/if}
		<!-- Deletes everything, not just the videos listed by the filter. -->
		{#if !data.unfinished}
			<button onclick={deleteHistory} class="button surface-container-highest">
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

<style>
	.history-actions {
		gap: 0.75rem;
		flex-wrap: wrap;
	}
</style>

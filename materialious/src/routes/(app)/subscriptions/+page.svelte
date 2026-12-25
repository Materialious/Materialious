<script lang="ts">
	import { feedCacheStore, feedLoadingStore } from '#lib/store';
	import InfiniteLoading from '#lib/components/InfiniteLoading.svelte';
	import ItemsList from '#lib/components/layout/ItemsList.svelte';
	import { resolve } from '$app/paths';
	import { _ } from '#lib/i18n/index';
	import GridSkeleton from '#lib/components/skeleton/GridSkeleton.svelte';
	import { isAndroidTv } from '#lib/utils';
	import { createSubscriptionFeed } from '#lib/subscriptionFeed';
	import { onMount } from 'svelte';

	let { data } = $props();
	let multipleActions = $state(false);
	let videos = $derived($feedCacheStore.subscription ?? []);
	const feed = createSubscriptionFeed();

	onMount(() => feed.start(data.refreshCachedFeed));
</script>

<nav class="right-align">
	{#if !isAndroidTv() && videos.length > 0}
		<button
			class="button surface-container-highest"
			aria-label="Bulk actions"
			aria-pressed={multipleActions}
			onclick={() => (multipleActions = !multipleActions)}
		>
			<i>checklist</i><span class="m l">Bulk actions</span>
		</button>
	{/if}
	<a class="button surface-container-highest" href={resolve('/(app)/subscriptions/manage')}>
		{$_('subscriptions.manageSubscriptions')}
	</a>
</nav>
<div class="space"></div>

{#if !$feedLoadingStore}
	<ItemsList items={videos} bind:multipleActions showActionButton={false} />
	<InfiniteLoading on:infinite={feed.loadMore} />
{:else}
	<GridSkeleton />
{/if}

<script lang="ts">
	import { getFeed } from '#lib/api/index';
	import type { PlaylistPageVideo, Video, VideoBase } from '#lib/api/model';
	import { feedCacheStore, feedLoadingStore } from '#lib/store';
	import InfiniteLoading, { type InfiniteEvent } from '#lib/components/InfiniteLoading.svelte';
	import ItemsList from '#lib/components/layout/ItemsList.svelte';
	import { resolve } from '$app/paths';
	import { _ } from '#lib/i18n/index';
	import PageLoading from '#lib/components/PageLoading.svelte';
	import { isAndroidTv } from '#lib/utils';
	import { isYTBackend } from '#lib/backend';
	import { onSubscriptionFeedUpdated } from '#lib/api/youtubejs/subscriptions';
	import { _sortVideosByFavourites } from './+page';
	import { onMount } from 'svelte';
	import { get } from 'svelte/store';

	let currentPage = 1;
	let multipleActions = $state(false);
	let videos: (VideoBase | Video | PlaylistPageVideo)[] = $derived($feedCacheStore.subscription);

	onMount(() => {
		let mounted = true;
		const unsubscribe = onSubscriptionFeedUpdated(() => {
			if (!isYTBackend()) return;
			void (async () => {
				const feed = await getFeed(100 * currentPage, 1);
				const updated = await _sortVideosByFavourites([...feed.notifications, ...feed.videos]);
				if (mounted) feedCacheStore.set({ ...get(feedCacheStore), subscription: updated });
			})().catch((error) => console.error('Failed to update subscription feed', error));
		});
		return () => {
			mounted = false;
			unsubscribe();
		};
	});

	async function loadMore(event: InfiniteEvent) {
		currentPage++;

		const feed = await getFeed(100, currentPage);
		// Invidious puts unread videos in `notifications`, so a full page can have no `videos`.
		const newVideos = [...feed.notifications, ...feed.videos];
		if (newVideos.length === 0) {
			event.detail.complete();
		} else {
			videos = [...videos, ...newVideos];
			feedCacheStore.set({ ...get(feedCacheStore), subscription: videos });
			event.detail.loaded();
		}
	}
</script>

<nav class="right-align">
	{#if !isAndroidTv() && (videos?.length ?? 0) > 0}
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
	<ItemsList items={videos ?? []} bind:multipleActions showActionButton={false} />
	<InfiniteLoading on:infinite={loadMore} />
{:else}
	<PageLoading />
{/if}

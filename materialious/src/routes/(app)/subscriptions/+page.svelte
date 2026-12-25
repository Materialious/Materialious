<script lang="ts">
	import { getFeed } from '#lib/api/index';
	import type { PlaylistPageVideo, Video, VideoBase } from '#lib/api/model';
	import { feedCacheStore, feedLoadingStore, subscriptionFeedPagesStore } from '#lib/store';
	import InfiniteLoading, { type InfiniteEvent } from '#lib/components/InfiniteLoading.svelte';
	import ItemsList from '#lib/components/layout/ItemsList.svelte';
	import { resolve } from '$app/paths';
	import { _ } from '#lib/i18n/index';
	import GridSkeleton from '#lib/components/skeleton/GridSkeleton.svelte';
	import { isAndroidTv } from '#lib/utils';
	import { getSubscriptionProvider } from '#lib/backend';
	import { onSubscriptionFeedUpdated } from '#lib/api/youtubejs/subscriptions';
	import { _fetchSubscriptionVideos } from './+page';
	import { onMount } from 'svelte';
	import { get } from 'svelte/store';

	let { data } = $props();
	let multipleActions = $state(false);
	let videos: (VideoBase | Video | PlaylistPageVideo)[] = $derived(
		$feedCacheStore.subscription ?? []
	);
	const feedController = new AbortController();
	let cachedFeedRefresh: Promise<void> | undefined;
	let refreshVersion = 0;

	async function refreshFeed() {
		const pageCount = get(subscriptionFeedPagesStore);
		const previousFeed = get(feedCacheStore).subscription;
		const version = ++refreshVersion;
		const { signal } = feedController;
		try {
			const refreshedVideos = await _fetchSubscriptionVideos(100 * pageCount, { signal });
			if (
				signal.aborted ||
				version !== refreshVersion ||
				pageCount !== get(subscriptionFeedPagesStore) ||
				previousFeed !== get(feedCacheStore).subscription
			) {
				return;
			}
			feedCacheStore.update((cache) => ({ ...cache, subscription: refreshedVideos }));
		} catch (error) {
			if (!signal.aborted) console.error('Failed to update subscription feed', error);
		}
	}

	onMount(() => {
		if (data.refreshCachedFeed) cachedFeedRefresh = refreshFeed();
		const unsubscribe = onSubscriptionFeedUpdated(() => {
			if (getSubscriptionProvider() !== 'invidious') void refreshFeed();
		});
		return () => {
			feedController.abort();
			unsubscribe();
		};
	});

	async function loadMore(event: InfiniteEvent) {
		const { signal } = feedController;
		await cachedFeedRefresh;
		if (signal.aborted) return;

		try {
			const nextPage = get(subscriptionFeedPagesStore) + 1;
			const feed = await getFeed(100, nextPage, { signal });
			if (signal.aborted) return;
			// Invidious puts unread videos in `notifications`, so a full page can have no `videos`.
			const newVideos = [...feed.notifications, ...feed.videos];
			if (newVideos.length === 0) {
				event.detail.complete();
				return;
			}

			const cachedVideos = get(feedCacheStore).subscription;
			// Cleared by an account change: a later page on its own must not become the cached feed.
			if (!cachedVideos) {
				event.detail.complete();
				return;
			}

			subscriptionFeedPagesStore.set(nextPage);
			feedCacheStore.update((cache) => ({
				...cache,
				subscription: [...cachedVideos, ...newVideos]
			}));
			event.detail.loaded();
		} catch (error) {
			if (signal.aborted) return;
			console.error('Failed to load the next subscription page', error);
			event.detail.error();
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
	<GridSkeleton />
{/if}

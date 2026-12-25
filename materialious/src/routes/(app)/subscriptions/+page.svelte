<script lang="ts">
	import type { PlaylistPageVideo, Video, VideoBase } from '#lib/api/model';
	import {
		feedCacheStore,
		feedLoadingStore,
		filterContentListStore,
		interfaceHideShorts,
		selectedCategoryStore,
		subscriptionFeedPagesStore
	} from '#lib/store';
	import { allCategories, filterByCategory, resolveSelectedCategory } from '#lib/categories';
	import { categoriesStore } from '#lib/categoryStore';
	import CategoryTabs from '#lib/components/categories/CategoryTabs.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import { isItemFiltered } from '#lib/filtering/index';
	import { moveTvFocusAboveGrid } from '#lib/tvFocus';
	import { feedPageSize, loadCategoryPages, loadNextFeedPage } from '#lib/subscriptionFeed';
	import InfiniteLoading, { type InfiniteEvent } from '#lib/components/InfiniteLoading.svelte';
	import ItemsList from '#lib/components/layout/ItemsList.svelte';
	import { resolve } from '$app/paths';
	import { _ } from '#lib/i18n/index';
	import GridSkeleton from '#lib/components/skeleton/GridSkeleton.svelte';
	import { isAndroidTv } from '#lib/utils';
	import { getSubscriptionProvider } from '#lib/backend';
	import { onSubscriptionFeedUpdated } from '#lib/api/youtubejs/subscriptions';
	import { _fetchSubscriptionVideos } from './+page';
	import { onMount, untrack } from 'svelte';
	import { get } from 'svelte/store';

	// Quiet channels could otherwise request the whole feed from the instance at once.
	const maxPagesWithoutMatch = 10;

	let { data } = $props();
	let multipleActions = $state(false);
	let videos: (VideoBase | Video | PlaylistPageVideo)[] = $derived(
		$feedCacheStore.subscription ?? []
	);
	let hasCategories = $derived($categoriesStore.length > 0);
	let selectedCategory = $derived(
		resolveSelectedCategory($categoriesStore, $selectedCategoryStore)
	);
	let shownVideos = $derived(filterByCategory(videos, $categoriesStore, selectedCategory));
	let visibleCount = $derived.by(() => {
		// `isItemFiltered` reads these without tracking them.
		void $filterContentListStore;
		void $interfaceHideShorts;
		return shownVideos.filter((video) => !isItemFiltered(video)).length;
	});
	/** Nothing more will load for this category, so it can be called empty. */
	let searchedFeed = $state(false);
	let pageElement: HTMLElement | undefined = $state();
	let headerElement: HTMLElement | undefined = $state();
	const feedController = new AbortController();
	let cachedFeedRefresh: Promise<void> | undefined;
	let categoryPages: Promise<void> | undefined;
	let refreshVersion = 0;

	async function refreshFeed() {
		// A page added during the refresh would make it out of date.
		await categoryPages;
		const pageCount = get(subscriptionFeedPagesStore);
		const previousFeed = get(feedCacheStore).subscription;
		const version = ++refreshVersion;
		const { signal } = feedController;
		try {
			const refreshedVideos = await _fetchSubscriptionVideos(feedPageSize * pageCount, { signal });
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

	$effect(() => {
		// New `data` means the feed was loaded again from its first page.
		void data;
		if (hasCategories) categoryPages = untrack(loadPagesForCategories);
	});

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

	// The categories only cover loaded videos, so load a few pages for them.
	async function loadPagesForCategories() {
		const { signal } = feedController;
		await cachedFeedRefresh;
		if (signal.aborted) return;
		try {
			await loadCategoryPages(signal);
		} catch (error) {
			if (!signal.aborted) console.error('Failed to load subscription pages', error);
		}
	}

	async function loadMore(event: InfiniteEvent) {
		const { signal } = feedController;
		const category = selectedCategory;
		const shownBefore = visibleCount;
		await cachedFeedRefresh;

		try {
			// Most of a page can belong to other categories, so continue until something shows.
			for (let page = 0; page < maxPagesWithoutMatch; page++) {
				if (signal.aborted || category !== selectedCategory) return;
				const result = await loadNextFeedPage(signal);
				if (signal.aborted || category !== selectedCategory) return;
				if (result !== 'loaded') break;
				if (category === allCategories || visibleCount > shownBefore) {
					event.detail.loaded();
					return;
				}
			}
			searchedFeed = true;
			event.detail.complete();
		} catch (error) {
			if (signal.aborted || category !== selectedCategory) return;
			console.error('Failed to load the next subscription page', error);
			event.detail.error();
		}
	}

	function selectCategory(id: string) {
		selectedCategoryStore.set(id);
		searchedFeed = false;
		multipleActions = false;
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	bind:this={pageElement}
	onkeydown={(event) => {
		if (pageElement && headerElement) moveTvFocusAboveGrid(event, pageElement, headerElement);
	}}
>
	<div class="feed-header" class:tv={isAndroidTv()} bind:this={headerElement}>
		{#if hasCategories}
			<div class="feed-categories">
				<CategoryTabs selected={selectedCategory} onselect={selectCategory} />
			</div>
		{/if}
		<nav class="right-align feed-actions">
			{#if !isAndroidTv() && shownVideos.length > 0}
				<button
					class="button surface-container-highest bulk-toggle"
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
	</div>
	<div class="space"></div>

	{#if !$feedLoadingStore}
		{#if selectedCategory !== allCategories && visibleCount === 0}
			{#if searchedFeed}
				<EmptyState
					icon="label"
					title={$_('categories.noVideos')}
					description={$_('categories.noVideosDescription')}
				/>
			{/if}
		{:else}
			<ItemsList items={shownVideos} bind:multipleActions showActionButton={false} />
		{/if}
		{#key selectedCategory}
			<InfiniteLoading on:infinite={loadMore} />
		{/key}
	{:else}
		<GridSkeleton />
	{/if}
</div>

<style>
	/* Matches the breakpoint the rest of the app uses for its mobile layout. */
	@media screen and (min-width: 1001px) {
		.feed-header {
			display: flex;
			align-items: center;
			gap: 1rem;
		}
		.feed-categories {
			flex: 0 1 auto;
			min-width: 0;
		}
		.feed-actions {
			flex: none;
			/* BeerCSS adds a top margin to navs that follow something. */
			margin: 0 0 0 auto !important;
		}
	}
	@media screen and (max-width: 1000px) {
		.feed-header {
			display: flex;
			flex-direction: column-reverse;
			gap: 0.5rem;
		}
		.feed-header:not(.tv) .feed-actions {
			/* Overrides BeerCSS's `right-align`, and lines up with the categories. */
			justify-content: flex-start !important;
			padding-inline: 0.25rem;
		}
		.bulk-toggle {
			order: 1;
		}
	}
</style>

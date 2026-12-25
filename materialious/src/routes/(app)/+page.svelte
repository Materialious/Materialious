<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { getPopular, getWatchHistory } from '#lib/api/index';
	import { HTTPError } from '#lib/api/invidious/request';
	import type { VideoWatchHistory } from '#lib/api/model';
	import { isPopularAvailable } from '#lib/backend';
	import InfiniteLoading, { type InfiniteEvent } from '#lib/components/InfiniteLoading.svelte';
	import ItemsList from '#lib/components/layout/ItemsList.svelte';
	import Logo from '#lib/components/Logo.svelte';
	import Search from '#lib/components/Search.svelte';
	import HomeSections from '#lib/components/settings/HomeSections.svelte';
	import GridSkeleton from '#lib/components/skeleton/GridSkeleton.svelte';
	import type { FeedItems } from '#lib/feed';
	import { isItemFiltered } from '#lib/filtering/index';
	import { getEnabledSections, getHomeSections, type HomeSectionId } from '#lib/homeSections';
	import { _ } from '#lib/i18n/index';
	import {
		feedCacheStore,
		filterContentListStore,
		hideSearchStore,
		homeSectionsStore,
		interfaceHideShorts,
		invidiousAuthStore,
		rawMasterKeyStore,
		watchHistoryEnabledStore
	} from '#lib/store';
	import {
		createSubscriptionFeed,
		getFavouriteChannelIds,
		loadSubscriptionFeed
	} from '#lib/subscriptionFeed';
	import { moveTvFocusAboveGrid } from '#lib/tvFocus';
	import { isAndroidTv } from '#lib/utils';
	import { onDestroy, untrack } from 'svelte';
	import { get } from 'svelte/store';

	type Source = 'history' | 'subscription' | 'popular';

	const ROW_LENGTH = 20;
	const sources: Record<HomeSectionId, Source> = {
		continueWatching: 'history',
		favourites: 'subscription',
		subscriptions: 'subscription',
		popular: 'popular'
	};

	const popularAvailable = isPopularAvailable();
	const subscriptionFeed = createSubscriptionFeed();

	let customizeDialog: HTMLDialogElement | undefined = $state();
	let customizing = $state(false);
	let pageElement: HTMLElement | undefined = $state();
	let headerElement: HTMLElement | undefined = $state();
	let multipleActions = $state(false);
	let history: VideoWatchHistory[] | undefined = $state.raw();
	let historyPage = 1;
	let favouriteIds: Set<string> = $state.raw(new Set());
	let failed: Partial<Record<Source, boolean>> = $state({});

	const enabled = $derived(
		getEnabledSections(getHomeSections($homeSectionsStore, popularAvailable), popularAvailable)
	);
	const usesHistory = $derived(enabled.includes('continueWatching'));
	const usesSubscriptions = $derived(
		enabled.includes('subscriptions') || enabled.includes('favourites')
	);
	const usesPopular = $derived(enabled.includes('popular'));
	const subscriptionMissing = $derived($feedCacheStore.subscription === undefined);
	const popularMissing = $derived($feedCacheStore.popular === undefined);

	/** `undefined` while a section loads. */
	const items: Record<HomeSectionId, FeedItems | undefined> = $derived({
		continueWatching: history,
		favourites: $feedCacheStore.subscription?.filter((video) => favouriteIds.has(video.authorId)),
		subscriptions: $feedCacheStore.subscription,
		popular: $feedCacheStore.popular
	});
	const unfiltered = $derived.by(() => {
		// The filter reads these without tracking them.
		void [$filterContentListStore, $interfaceHideShorts];
		return Object.fromEntries(
			enabled.map((id) => [id, items[id]?.filter((item) => !isItemFiltered(item))])
		) as Partial<Record<HomeSectionId, FeedItems>>;
	});
	const visible = $derived(
		enabled.filter((id) => failed[sources[id]] || unfiltered[id]?.length !== 0)
	);
	const fullSection = $derived(visible.at(-1));

	function rowItems(id: HomeSectionId): FeedItems {
		let row = unfiltered[id] ?? [];
		// The feed starts with favourites, which would repeat their own section.
		if (id === 'subscriptions' && visible.includes('favourites')) {
			row = row.filter((item) => !('authorId' in item && favouriteIds.has(item.authorId ?? '')));
		}
		return row.slice(0, ROW_LENGTH);
	}

	async function run(source: Source, load: () => Promise<void>) {
		failed[source] = false;
		try {
			await load();
		} catch (error) {
			console.error(`Failed to load ${source} for home`, error);
			failed[source] = true;
		}
	}

	let historyVersion = 0;
	function loadHistory() {
		return run('history', async () => {
			const version = ++historyVersion;
			const videos = await getWatchHistory({ unfinished: true });
			if (version !== historyVersion) return;
			historyPage = 1;
			history = videos;
		});
	}

	function loadSubscriptions() {
		return run('subscription', loadSubscriptionFeed);
	}

	function setPopular(popular: Awaited<ReturnType<typeof getPopular>>) {
		feedCacheStore.update((cache) => ({ ...cache, popular }));
	}

	function loadPopular() {
		return run('popular', async () => {
			let popular: Awaited<ReturnType<typeof getPopular>>;
			try {
				popular = await getPopular();
			} catch (error) {
				// Turned off by the instance.
				if (!(error instanceof HTTPError) || error.response.status !== 403) throw error;
				popular = [];
			}
			setPopular(popular);
		});
	}

	const loaders: Record<Source, () => Promise<void>> = {
		history: loadHistory,
		subscription: loadSubscriptions,
		popular: loadPopular
	};

	$effect(() => {
		// Another account has its own history.
		void [$rawMasterKeyStore, $watchHistoryEnabledStore];
		if (usesHistory) untrack(() => void loadHistory());
	});

	$effect(() => {
		if (!usesSubscriptions) return;
		untrack(() => {
			void getFavouriteChannelIds()
				.then((ids) => (favouriteIds = ids))
				.catch(() => {});
		});
		return untrack(() => subscriptionFeed.start(!subscriptionMissing));
	});

	// Also runs when an account change clears the cached feed.
	$effect(() => {
		if (usesSubscriptions && subscriptionMissing) untrack(() => void loadSubscriptions());
	});

	$effect(() => {
		if (!usesPopular) return;
		untrack(() => {
			// Show the cached feed while a newer one loads.
			if (!popularMissing) void getPopular().then(setPopular, () => {});
		});
	});

	$effect(() => {
		if (usesPopular && popularMissing) untrack(() => void loadPopular());
	});

	$effect(() => {
		const empty = visible.length === 0;
		if (empty && isAndroidTv()) {
			if (customizing) return;
			const path = get(invidiousAuthStore)
				? resolve('/(app)/subscriptions')
				: resolve('/(app)/search');
			void goto(path, { replace: true });
			return;
		}
		hideSearchStore.set(empty);
	});

	onDestroy(() => hideSearchStore.set(false));

	async function loadMoreHistory(event: InfiniteEvent) {
		const version = historyVersion;
		try {
			const videos = await getWatchHistory({ page: historyPage + 1, unfinished: true });
			if (version !== historyVersion) return;
			if (videos.length === 0) {
				event.detail.complete();
				return;
			}
			historyPage++;
			history = [...(history ?? []), ...videos];
			event.detail.loaded();
		} catch (error) {
			console.error('Failed to load more history', error);
			event.detail.error();
		}
	}

	function seeAllPath(id: HomeSectionId): string | undefined {
		if (id === 'continueWatching') return `${resolve('/(app)/history')}?unfinished=true`;
		if (id === 'popular') return;
		return resolve('/(app)/subscriptions');
	}

	function openCustomize() {
		customizing = true;
		customizeDialog?.showModal();
	}
</script>

{#snippet customizeButton()}
	<button
		class="surface-container-highest"
		aria-label={$_('home.customize')}
		onclick={openCustomize}
	>
		<i>tune</i><span class="m l">{$_('home.customize')}</span>
	</button>
{/snippet}

{#if fullSection}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		bind:this={pageElement}
		onkeydown={(event) => {
			if (pageElement && headerElement) moveTvFocusAboveGrid(event, pageElement, headerElement);
		}}
	>
		<nav class="right-align" bind:this={headerElement}>
			{#if !isAndroidTv() && unfiltered[fullSection]?.length}
				<button
					class="surface-container-highest"
					aria-label="Bulk actions"
					aria-pressed={multipleActions}
					onclick={() => (multipleActions = !multipleActions)}
				>
					<i>checklist</i><span class="m l">Bulk actions</span>
				</button>
			{/if}
			{#if fullSection === 'subscriptions'}
				<a class="button surface-container-highest" href={resolve('/(app)/subscriptions/manage')}>
					{$_('subscriptions.manageSubscriptions')}
				</a>
			{/if}
			{@render customizeButton()}
		</nav>
		<div class="space"></div>

		<div data-item-lists>
			{#each visible as id (id)}
				{@const full = id === fullSection}
				{@const path = seeAllPath(id)}
				<section aria-label={$_(`home.${id}`)}>
					{#if visible.length > 1}
						<header>
							<h6>{$_(`home.${id}`)}</h6>
							{#if path && !full}
								<a class="button transparent" href={path}>
									<span>{$_('home.seeAll')}</span><i>chevron_right</i>
								</a>
							{/if}
						</header>
					{/if}

					{#if failed[sources[id]]}
						<div class="failed">
							<p>{$_('home.loadFailed')}</p>
							<button class="surface-container-highest" onclick={() => loaders[sources[id]]()}>
								<i>refresh</i><span>{$_('player.retry')}</span>
							</button>
						</div>
					{:else if !unfiltered[id]}
						<GridSkeleton count={full ? undefined : isAndroidTv() ? 3 : 6} />
					{:else if full}
						<ItemsList items={items[id]} bind:multipleActions showActionButton={false} />
						{#if id === 'subscriptions'}
							<InfiniteLoading on:infinite={subscriptionFeed.loadMore} />
						{:else if id === 'continueWatching'}
							<InfiniteLoading on:infinite={loadMoreHistory} />
						{/if}
					{:else}
						<ItemsList items={rowItems(id)} row idPrefix="row:{id}:" showActionButton={false} />
					{/if}
				</section>
			{/each}
		</div>
	</div>
{:else if !isAndroidTv()}
	<nav class="right-align">{@render customizeButton()}</nav>
	<div class="center">
		<div class="space"></div>
		<Logo size="200px" />
		<h1>Materialious</h1>
		<Search />
	</div>
{/if}

<dialog
	bind:this={customizeDialog}
	class="padding"
	aria-labelledby="customize-home-title"
	onclose={() => (customizing = false)}
>
	<h6 id="customize-home-title">{$_('home.customize')}</h6>
	{#if customizing}
		<HomeSections />
	{/if}
	<nav class="right-align">
		<button onclick={() => customizeDialog?.close()}>{$_('home.done')}</button>
	</nav>
</dialog>

<style>
	.center {
		height: 50%;
		display: flex;
		justify-content: center;
		align-items: center;
		flex-direction: column;
	}

	section:not(:last-child) {
		margin-bottom: 1.5rem;
	}

	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		min-height: 0;
		padding: 0 1rem;
		margin-bottom: 0.25rem;
		background: none;
	}

	header h6 {
		margin: 0;
	}

	header a {
		flex-shrink: 0;
		margin: 0;
	}

	.failed {
		display: flex;
		align-items: center;
		gap: 1rem;
		padding: 0.75rem;
	}

	dialog {
		width: min(32rem, 95vw);
	}
</style>

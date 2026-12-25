<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { getPopular, getWatchHistory } from '#lib/api/index';
	import { HTTPError } from '#lib/api/invidious/request';
	import type { VideoWatchHistory } from '#lib/api/model';
	import { isPopularAvailable } from '#lib/backend';
	import { moveBetweenCards } from '#lib/cardFocus';
	import SectionSkeleton from '#lib/components/home/SectionSkeleton.svelte';
	import Spotlight from '#lib/components/home/Spotlight.svelte';
	import InfiniteLoading, { type InfiniteEvent } from '#lib/components/InfiniteLoading.svelte';
	import ItemsList from '#lib/components/layout/ItemsList.svelte';
	import Logo from '#lib/components/Logo.svelte';
	import Popup from '#lib/components/popup/Popup.svelte';
	import Search from '#lib/components/Search.svelte';
	import HomeSections from '#lib/components/settings/HomeSections.svelte';
	import GridSkeleton from '#lib/components/skeleton/GridSkeleton.svelte';
	import type { FeedItems } from '#lib/feed';
	import { isItemFiltered } from '#lib/filtering/index';
	import {
		getEnabledSections,
		getHomeSections,
		gridColumns,
		type HomeSectionId,
		type HomeSectionLayout
	} from '#lib/homeSections';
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
		loadFirstVideos,
		loadSubscriptionFeed
	} from '#lib/subscriptionFeed';
	import { moveTvFocusAboveGrid } from '#lib/tvFocus';
	import { isAndroidTv, isMobile } from '#lib/utils';
	import { onDestroy, untrack } from 'svelte';
	import { innerWidth } from 'svelte/reactivity/window';
	import { get } from 'svelte/store';

	type Source = 'history' | 'subscription' | 'popular';

	const ROW_LENGTH = 20;
	/** For grids above other sections, which would otherwise be out of reach. */
	const PREVIEW_LENGTH = 12;
	const sources: Record<HomeSectionId, Source> = {
		continueWatching: 'history',
		favourites: 'subscription',
		subscriptions: 'subscription',
		popular: 'popular'
	};

	const popularAvailable = isPopularAvailable();
	// Lists have no side padding of their own on phones.
	const inset = isMobile() && !isAndroidTv();
	const subscriptionFeed = createSubscriptionFeed();

	let customizePopup: Popup | undefined = $state();
	let customizing = $state(false);
	let pageElement: HTMLElement | undefined = $state();
	let headerElement: HTMLElement | undefined = $state();
	let history: VideoWatchHistory[] | undefined = $state.raw();
	let historyPage = 1;
	let favouriteIds: Set<string> = $state.raw(new Set());
	let failed: Partial<Record<Source, boolean>> = $state({});

	/** Set while an empty feed may only be waiting for its channels. */
	let waitingForVideos = $state(false);

	const sections = $derived(getHomeSections($homeSectionsStore));
	const enabled = $derived(getEnabledSections(sections, popularAvailable));
	const layouts = $derived(
		Object.fromEntries(sections.map(({ id, layout }) => [id, layout])) as Record<
			HomeSectionId,
			HomeSectionLayout
		>
	);
	const usesHistory = $derived(enabled.includes('continueWatching'));
	const usesSubscriptions = $derived(
		enabled.includes('subscriptions') || enabled.includes('favourites')
	);
	const usesPopular = $derived(enabled.includes('popular'));
	const subscriptionMissing = $derived($feedCacheStore.subscription === undefined);
	const popularMissing = $derived($feedCacheStore.popular === undefined);

	const subscriptionVideos = $derived(
		waitingForVideos && !$feedCacheStore.subscription?.length
			? undefined
			: $feedCacheStore.subscription
	);

	/** `undefined` while a section loads. */
	const items: Record<HomeSectionId, FeedItems | undefined> = $derived({
		continueWatching: history,
		favourites: subscriptionVideos?.filter((video) => favouriteIds.has(video.authorId)),
		subscriptions: subscriptionVideos,
		popular: $feedCacheStore.popular
	});
	const unfiltered = $derived.by(() => {
		// The filter reads these without tracking them.
		void [$filterContentListStore, $interfaceHideShorts];
		return Object.fromEntries(
			enabled.map((id) => [id, items[id]?.filter((item) => !isItemFiltered(item))])
		) as Partial<Record<HomeSectionId, FeedItems>>;
	});
	const withVideos = $derived(
		enabled.filter((id) => failed[sources[id]] || unfiltered[id]?.length !== 0)
	);
	const maxRows = $derived(
		Object.fromEntries(sections.map((section) => [section.id, section.maxRows])) as Partial<
			Record<HomeSectionId, number>
		>
	);
	/** Leaves out sections whose only videos are already shown in another one. */
	const visible = $derived(
		withVideos.filter(
			(id) =>
				failed[sources[id]] ||
				!unfiltered[id] ||
				id === findFullSection(withVideos) ||
				previewItems(id).length > 0
		)
	);
	const fullSection = $derived(findFullSection(visible));

	/** The grid at the bottom, which can keep loading unless its rows are limited. */
	function findFullSection(ids: HomeSectionId[]): HomeSectionId | undefined {
		return ids.slice(-1).find((id) => layouts[id] === 'grid' && !maxRows[id]);
	}

	/** For sections that do not show everything. */
	function previewItems(id: HomeSectionId): FeedItems {
		let preview = unfiltered[id] ?? [];
		// The feed starts with favourites, which would repeat their own section.
		if (id === 'subscriptions' && withVideos.includes('favourites')) {
			preview = preview.filter(
				(item) => !('authorId' in item && favouriteIds.has(item.authorId ?? ''))
			);
		}
		if (layouts[id] !== 'grid') return preview.slice(0, ROW_LENGTH);
		const rows = maxRows[id];
		if (rows) {
			return preview.slice(0, rows * gridColumns(innerWidth.current ?? 0, isAndroidTv()));
		}
		// Popular has no page of its own to link to.
		return id === 'popular' ? preview : preview.slice(0, PREVIEW_LENGTH);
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
		waitingForVideos = true;
		return run('subscription', async () => {
			await loadSubscriptionFeed();
			await loadFirstVideos();
		}).finally(() => (waitingForVideos = false));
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
		return untrack(() => {
			const cached = get(feedCacheStore).subscription;
			if (cached?.length === 0) void loadSubscriptions();
			return subscriptionFeed.start(!!cached?.length);
		});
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

	function scrollRow(event: MouseEvent, direction: -1 | 1) {
		const row = (event.currentTarget as HTMLElement)
			.closest('section')
			?.querySelector('[data-item-list]');
		row?.scrollBy({ left: direction * row.clientWidth * 0.8, behavior: 'smooth' });
	}

	function openCustomize(event: MouseEvent & { currentTarget: HTMLElement }) {
		customizing = true;
		customizePopup?.show(event.currentTarget);
	}
</script>

{#snippet customizeButton()}
	<button class="surface-container-highest" aria-haspopup="dialog" onclick={openCustomize}>
		<i>tune</i><span>{$_('home.customize')}</span>
	</button>
{/snippet}

{#if visible.length > 0}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		bind:this={pageElement}
		onkeydown={(event) => {
			if (pageElement && headerElement) moveTvFocusAboveGrid(event, pageElement, headerElement);
		}}
	>
		<nav class={['right-align', { 'compact-actions': !isAndroidTv() }]} bind:this={headerElement}>
			{@render customizeButton()}
		</nav>

		<div data-item-lists>
			{#each visible as id (id)}
				{@const full = id === fullSection}
				{@const row = layouts[id] === 'row'}
				{@const path = full ? undefined : seeAllPath(id)}
				{@const name = $_(`home.${id}`)}
				{@const spotlight = layouts[id] === 'spotlight' && !failed[sources[id]]}
				<section aria-label={name}>
					{#if !spotlight}
						<header>
							<h6>
								{#if path && !isAndroidTv()}
									<a href={path} aria-label="{name}: {$_('home.seeAll')}">
										<span>{name}</span><i>chevron_right</i>
									</a>
								{:else}
									<span>{name}</span>
								{/if}
							</h6>
							{#if row && !isAndroidTv()}
								<nav class="scroll-buttons">
									<button
										class="circle transparent"
										aria-label={$_('home.scrollBack', { section: name })}
										onclick={(event) => scrollRow(event, -1)}
									>
										<i>chevron_left</i>
									</button>
									<button
										class="circle transparent"
										aria-label={$_('home.scrollForward', { section: name })}
										onclick={(event) => scrollRow(event, 1)}
									>
										<i>chevron_right</i>
									</button>
								</nav>
							{/if}
						</header>
					{/if}

					{#if failed[sources[id]]}
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div
							class="failed"
							data-item-list
							onkeydown={(event) => moveBetweenCards(event, event.currentTarget)}
						>
							<p>{$_('home.loadFailed')}</p>
							<button
								class="surface-container-highest item-select"
								onclick={() => loaders[sources[id]]()}
							>
								<i>refresh</i><span>{$_('player.retry')}</span>
							</button>
						</div>
					{:else if !unfiltered[id]}
						{#if spotlight || row}
							<SectionSkeleton {spotlight} />
						{:else}
							<GridSkeleton count={full ? undefined : isAndroidTv() ? 3 : 6} />
						{/if}
					{:else if spotlight}
						<Spotlight items={previewItems(id)} {name} moreHref={path} idPrefix="row:{id}:" />
					{:else if full}
						<div class:inset>
							<ItemsList items={items[id]} showActionButton={false} />
						</div>
						{#if id === 'subscriptions'}
							<InfiniteLoading on:infinite={subscriptionFeed.loadMore} />
						{:else if id === 'continueWatching'}
							<InfiniteLoading on:infinite={loadMoreHistory} />
						{/if}
					{:else}
						<div class:inset={inset && !row}>
							<ItemsList
								items={previewItems(id)}
								{row}
								idPrefix="row:{id}:"
								moreHref={isAndroidTv() ? path : undefined}
								showActionButton={false}
							/>
						</div>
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

<Popup
	bind:this={customizePopup}
	title={$_('home.customize')}
	width="30rem"
	onClose={() => (customizing = false)}
>
	<HomeSections />
</Popup>

<style>
	.center {
		height: 50%;
		display: flex;
		justify-content: center;
		align-items: center;
		flex-direction: column;
	}

	section {
		margin: 0.75rem 0 1.5rem;
	}

	.inset {
		padding: 0 1rem;
	}

	header {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 0;
		padding: 0 1rem;
		margin-bottom: 0.5rem;
		background: none;
	}

	header h6 {
		flex: 1;
		min-width: 0;
		margin: 0;
		overflow: hidden;
		font-size: 1.375rem;
	}

	h6 a {
		display: inline-flex;
		align-items: center;
		max-width: 100%;
		min-height: 2.5rem;
		color: inherit;
	}

	h6 span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.scroll-buttons {
		flex-shrink: 0;
		gap: 0;
		/* BeerCSS adds a top margin to navs that follow something. */
		margin: 0 !important;
	}

	/* Rows are swiped on touch screens, and narrow ones need the space for the title. */
	@media (hover: none), (max-width: 400px) {
		.scroll-buttons {
			display: none;
		}
	}

	.failed {
		display: flex;
		align-items: center;
		gap: 1rem;
		padding: 0.75rem 1rem;
	}

	.failed button:focus-visible {
		outline: 3px solid var(--primary) !important;
	}
</style>

<script lang="ts">
	import BulkToggle from '#lib/components/BulkToggle.svelte';
	import { getSearch } from '#lib/api/index';
	import GridSkeleton from '#lib/components/skeleton/GridSkeleton.svelte';
	import { extractUniqueId } from '#lib/feed';
	import { searchCacheStore } from '#lib/store';
	import { _ } from '#lib/i18n/index';
	import InfiniteLoading, { type InfiniteEvent } from '#lib/components/InfiniteLoading.svelte';
	import ItemsList from '#lib/components/layout/ItemsList.svelte';
	import type { SearchOptions, SearchResults } from '#lib/api/model';
	import { isAndroidTv } from '#lib/utils';

	let { data } = $props();

	const panelId = $props.id();
	let filtersOpen = $state(false);
	let multipleActions = $state(false);

	const defaultFilters: SearchOptions = { type: 'all', sort_by: 'relevance' };
	const filters = [
		{
			key: 'type',
			options: ['all', 'video', 'playlist', 'channel'],
			title: 'filters.type'
		},
		{
			key: 'date',
			options: ['today', 'week', 'month', 'year'],
			title: 'filters.uploadDate'
		},
		{
			key: 'duration',
			options: ['short', 'medium', 'long'],
			title: 'filters.duration'
		},
		{
			key: 'sort_by',
			options: ['relevance', 'rating', 'upload_date', 'view_count'],
			title: 'filters.sortBy'
		},
		{
			key: 'features',
			options: [
				'hd',
				'subtitles',
				'creative_commons',
				'3d',
				'live',
				'purchased',
				'4k',
				'360',
				'location',
				'hdr',
				'vr180'
			],
			title: 'filters.features'
		}
	] as const;

	type FilterKey = (typeof filters)[number]['key'];
	type SearchState = {
		query: string;
		options: SearchOptions;
		page: number;
		cacheId?: string;
		results?: SearchResults;
		failed?: boolean;
	};

	let search: SearchState = $derived({
		query: data.slug,
		options: { ...defaultFilters, type: data.searchType },
		page: 1,
		cacheId: data.searchStoreId
	});
	const results = $derived(search.cacheId ? $searchCacheStore[search.cacheId] : search.results);
	const videoFiltersAvailable = $derived(!isNonVideoSearch(search.options));
	const visibleFilters = $derived(
		filters.filter(({ key }) => key === 'type' || videoFiltersAvailable)
	);
	const activeFilterCount = $derived(
		visibleFilters.filter(({ key }) => search.options[key] !== defaultFilters[key]).length
	);

	function isNonVideoSearch({ type }: SearchOptions) {
		return type === 'playlist' || type === 'channel';
	}

	function fetchResults({ query, options }: SearchState, page: number) {
		const applicableOptions = isNonVideoSearch(options) ? { type: options.type } : options;
		return getSearch(query, { ...applicableOptions, page: page.toString() });
	}

	async function updateSearch(options: SearchOptions) {
		const pending: SearchState = { query: data.slug, options, page: 1 };
		search = pending;

		try {
			const items = await fetchResults(pending, 1);
			if (search === pending) search = { ...pending, results: items };
		} catch {
			if (search === pending) search = { ...pending, failed: true };
		}
	}

	function toggleFilter<Key extends FilterKey>(key: Key, value: SearchOptions[Key]) {
		const selected = search.options[key] === value;
		if (selected && (key === 'type' || key === 'sort_by')) return;

		return updateSearch({
			...search.options,
			[key]: selected ? undefined : value
		});
	}

	async function loadMore(event: InfiniteEvent) {
		const current = search;
		const items = results;
		if (!items?.length) {
			event.detail.complete();
			return;
		}

		const nextPage = current.page + 1;
		const continuation = items.getContinuation;
		try {
			const more = continuation ? await continuation() : await fetchResults(current, nextPage);
			if (search !== current) return;

			const existingIds = new Set(items.map(extractUniqueId));
			const additions = more.filter((item) => !existingIds.has(extractUniqueId(item)));
			if (!additions.length && !more.getContinuation) {
				event.detail.complete();
				return;
			}

			const combined: SearchResults = [...items, ...additions];
			combined.getContinuation = more.getContinuation;
			const { cacheId } = current;
			if (cacheId) searchCacheStore.update((cache) => ({ ...cache, [cacheId]: combined }));
			search = { ...current, page: nextPage, results: combined };

			if (continuation && !more.getContinuation) event.detail.complete();
			else event.detail.loaded();
		} catch {
			if (search === current) event.detail.error();
		}
	}
</script>

<nav class={['search-actions', { 'compact-actions': !isAndroidTv() }]}>
	<button
		type="button"
		class={['surface-container-highest', { fill: filtersOpen }]}
		aria-expanded={filtersOpen}
		aria-controls={panelId}
		aria-label={activeFilterCount
			? $_('filters.activeCount', { label: $_('filters.filters'), count: activeFilterCount })
			: undefined}
		onclick={() => (filtersOpen = !filtersOpen)}
	>
		<i aria-hidden="true">tune</i>
		<span>{$_('filters.filters')}</span>
		{#if activeFilterCount}
			<span class="filter-count" aria-hidden="true">{activeFilterCount}</span>
		{/if}
		<i class="tiny" aria-hidden="true">{filtersOpen ? 'expand_less' : 'expand_more'}</i>
	</button>
	{#if !isAndroidTv() && results?.length}
		<BulkToggle bind:active={multipleActions} />
	{/if}
</nav>

<section id={panelId} class="filter-panel" aria-label={$_('filters.filters')} hidden={!filtersOpen}>
	<div class="filter-groups">
		{#each visibleFilters as { key, options, title } (key)}
			<div
				class={[
					'filter-group',
					{ 'type-group': key === 'type', 'feature-group': key === 'features' }
				]}
			>
				<p id={`${panelId}-${key}`} class="filter-label">{$_(title)}</p>
				<div
					class={['filter-options', { 'type-options': key === 'type' }]}
					role="group"
					aria-labelledby={`${panelId}-${key}`}
				>
					{#each options as option (option)}
						<button
							type="button"
							class="filter-option"
							aria-pressed={search.options[key] === option}
							onclick={() => toggleFilter(key, option)}
						>
							<span>{$_(`filters.options.${option}`)}</span>
						</button>
					{/each}
				</div>
				{#if key === 'type'}
					<button
						type="button"
						class="filter-reset"
						disabled={!activeFilterCount}
						onclick={() => updateSearch({ ...defaultFilters })}
					>
						<i class="tiny" aria-hidden="true">restart_alt</i>
						<span>{$_('filters.reset')}</span>
					</button>
				{/if}
			</div>
		{/each}
		{#if !videoFiltersAvailable}
			<p class="filter-hint">{$_('filters.videoOnly')}</p>
		{/if}
	</div>
</section>

<div class="space"></div>

{#if results}
	<ItemsList items={results} bind:multipleActions showActionButton={false} />
	{#if results.length}
		<InfiniteLoading on:infinite={loadMore} />
	{/if}
{:else if search.failed}
	<div class="search-error">
		<p role="status">{$_('filters.searchFailed')}</p>
		<button type="button" class="small" onclick={() => updateSearch(search.options)}>
			{$_('filters.retry')}
		</button>
	</div>
{:else}
	<GridSkeleton />
{/if}

<style>
	.search-actions {
		justify-content: space-between;
	}

	.filter-count {
		display: grid;
		place-items: center;
		min-inline-size: 1.25rem;
		block-size: 1.25rem;
		padding-inline: 0.2rem;
		border-radius: 1rem;
		background: var(--primary);
		color: var(--on-primary);
		font-size: 0.75rem;
	}

	.filter-panel {
		container-type: inline-size;
		margin-block-start: 0.75rem;
		padding: clamp(0.75rem, 2.5vw, 1.125rem);
		border: 1px solid var(--outline-variant);
		border-radius: var(--border-radius);
		background: var(--surface-container-low);
	}

	.filter-groups {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.625rem 1.25rem;
	}

	.filter-group {
		border-radius: 0;
	}

	.filter-group:not(.type-group) {
		border-block-start: 1px solid var(--outline-variant);
		padding-block-start: 0.625rem;
	}

	.filter-label {
		margin: 0 0 0.375rem;
		color: var(--on-surface);
		font-size: 0.875rem;
		font-weight: 650;
	}

	.type-group {
		display: grid;
		grid-template-areas: 'label reset' 'options options';
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.375rem 0.75rem;
	}

	.type-group .filter-label {
		grid-area: label;
		margin: 0;
	}

	.filter-reset {
		grid-area: reset;
		justify-self: end;
		background: transparent;
		color: var(--primary);
		margin: 0;
		padding-inline: 0.5rem;
		block-size: 2rem;
	}

	.filter-options {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
	}

	.type-options {
		grid-area: options;
		gap: 0.25rem;
		padding: 0.25rem;
		background: var(--surface-container-high);
		border: 1px solid var(--outline-variant);
		border-radius: calc(var(--border-radius) + 0.25rem);
	}

	.filter-option {
		box-sizing: border-box;
		min-block-size: 2.25rem;
		block-size: auto;
		max-inline-size: 100%;
		margin: 0;
		padding: 0.375rem 0.625rem;
		border: 1px solid var(--outline-variant);
		background: transparent;
		color: var(--on-surface-variant);
		text-align: center;
		overflow-wrap: anywhere;
	}

	.filter-option[aria-pressed='true'] {
		background: var(--secondary-container);
		border-color: var(--secondary);
		color: var(--on-secondary-container);
	}

	.type-options .filter-option {
		flex: 1 1 0;
		border-color: transparent;
		padding-inline: 0.375rem;
	}

	.type-options .filter-option[aria-pressed='true'] {
		background: var(--primary);
		color: var(--on-primary);
	}

	.filter-option:focus-visible {
		outline-offset: 1px;
	}

	.filter-hint {
		margin: 0;
		color: var(--on-surface-variant);
		font-size: 0.875rem;
	}

	.search-error {
		display: flex;
		align-items: center;
		justify-content: center;
		flex-wrap: wrap;
		gap: 0.75rem;
		padding: 1rem;
	}

	@media (max-width: 1000px) {
		.search-actions,
		.filter-panel {
			margin-inline: 0.75rem;
		}
	}

	@container (min-width: 52rem) {
		.filter-groups {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}

		.type-group,
		.feature-group,
		.filter-hint {
			grid-column: 1 / -1;
		}

		.type-group {
			grid-template-areas: 'label options reset';
			grid-template-columns: auto minmax(0, 28rem) 1fr;
		}
	}
</style>

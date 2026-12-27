<script lang="ts">
	import BulkToggle from '#lib/components/BulkToggle.svelte';
	import {
		feedLastItemId,
		filterContentListStore,
		filterContentUrlAutoUpdateStore
	} from '#lib/store';
	import ContentColumn from '#lib/components/layout/ContentColumn.svelte';
	import { onMount, tick } from 'svelte';
	import Thumbnail from '#lib/components/thumbnail/VideoThumbnail.svelte';
	import { cardOf, focusCard, moveBetweenCards, restoreLastItem } from '#lib/cardFocus';
	import { _ } from '#lib/i18n/index';
	import { extractUniqueId, type FeedItems } from '#lib/feed';
	import { isAndroidTv, isMobile } from '#lib/utils';
	import ChannelThumbnail from '#lib/components/thumbnail/ChannelThumbnail.svelte';
	import PlaylistThumbnail from '#lib/components/thumbnail/PlaylistThumbnail.svelte';
	import HashtagThumbnail from '#lib/components/thumbnail/HashtagThumbnail.svelte';
	import NoResults from '#lib/components/NoResults.svelte';
	import { isItemFiltered } from '#lib/filtering/index';
	import PlaylistManager from '#lib/components/PlaylistManager.svelte';
	import { SvelteSet } from 'svelte/reactivity';

	interface Props {
		items?: FeedItems;
		playlistId?: string;
		classes?: string;
		multipleActions?: boolean;
		showActionButton?: boolean;
		/** Off for lists inside the player, so they leave the feed's return position alone. */
		rememberLastItem?: boolean;
		/** Show the items as one row that scrolls sideways. */
		row?: boolean;
		/** Keeps element ids unique when a page has several lists. Must start with `row:`. */
		idPrefix?: string;
		/** Ends the list with a link to the rest, for remotes that cannot reach one above it. */
		moreHref?: string;
		/** The item that is playing, marked with `aria-current`. */
		currentItemId?: string;
	}

	let {
		items = [],
		playlistId = '',
		classes = 'page right active',
		multipleActions = $bindable(false),
		showActionButton = true,
		rememberLastItem = true,
		row = false,
		idPrefix = '',
		moreHref,
		currentItemId
	}: Props = $props();

	let gridElement: HTMLElement | undefined = $state();
	let selectedIds = $state(new Set<string>());
	let visibleItems = $derived(items.filter((item) => !isItemFiltered(item)));
	let tvItemKeys = $derived.by(() => {
		if (!isAndroidTv()) return;
		const occurrences: Record<string, number | undefined> = Object.create(null);
		return items.map((item) => {
			const id = extractUniqueId(item);
			const occurrence = occurrences[id] ?? 0;
			occurrences[id] = occurrence + 1;
			return `${id}:${occurrence}`;
		});
	});
	let selectedItems = $derived(
		visibleItems.filter((item) => selectedIds.has(extractUniqueId(item)))
	);
	let selectedVideoIds = $derived(
		selectedItems.filter((item) => 'videoId' in item).map((item) => item.videoId)
	);
	$effect(() => {
		if (!multipleActions) selectedIds = new Set();
	});

	function toggleSelection(id: string) {
		const next = new SvelteSet(selectedIds);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		selectedIds = next;
	}

	function finishSelection() {
		multipleActions = false;
		selectedIds = new Set();
	}

	function hideSelectedVideos(field: 'videoId' | 'authorId') {
		const values = [
			...new Set(
				selectedItems.flatMap((item) => {
					if (!('videoId' in item)) return [];
					if (field === 'videoId') return [item.videoId];
					return 'authorId' in item && item.authorId ? [item.authorId] : [];
				})
			)
		];
		if (!values.length) return;
		const names = [
			...new Set(
				selectedItems.flatMap((item) => {
					if (!('videoId' in item)) return [];
					if (field === 'videoId') return [item.title];
					return 'author' in item && item.author ? [item.author] : [];
				})
			)
		];
		const noteNames = names.length ? names : values;
		const note = `${field === 'videoId' ? 'Hidden videos' : 'Hidden channels'}: ${noteNames.join(', ')}`;
		filterContentListStore.update((filters) => [
			...filters,
			{
				type: 'video',
				conditions: [{ field, operator: 'in', values: [values], note }]
			}
		]);
		filterContentUrlAutoUpdateStore.set(false);
		finishSelection();
	}

	$effect.pre(() => {
		if (!tvItemKeys) return;
		const card = cardOf(document.activeElement);
		if (!card || !gridElement?.contains(card)) return;

		// Moving a keyed card can blur it when the feed is reordered.
		void tick().then(() => {
			if (card.isConnected && document.activeElement === document.body) focusCard(card);
		});
	});

	function handleKeyDown(event: KeyboardEvent) {
		const card = cardOf(event.target as Element);

		// The link to the rest opens by itself.
		if (event.key === 'Enter' && card && !card.matches('a')) {
			event.preventDefault();
			if (multipleActions) toggleSelection(card.id);
			else handleItemSelect(event, card.id);
			return;
		}

		moveBetweenCards(event, gridElement);
	}

	// Focus arriving from outside (native spatial nav) can land on a link inside a card.
	function handleFocusIn(event: FocusEvent) {
		if (!isAndroidTv()) return;
		const card = cardOf(event.target as Element);
		if (card && card !== event.target) card.focus();
	}

	function goToItem(uniqueItemId: string) {
		const articleElement = document.getElementById(uniqueItemId);
		if (articleElement) {
			const clickable = articleElement.querySelector('a, button');
			if (clickable instanceof HTMLElement) {
				clickable.click();
			}
		}
	}

	function handleItemSelect(event: Event, uniqueItemId: string) {
		if (rememberLastItem) feedLastItemId.set(uniqueItemId);

		if (event instanceof KeyboardEvent && event.key === 'Enter') goToItem(uniqueItemId);
	}

	onMount(() => {
		if (rememberLastItem) void restoreLastItem(gridElement, idPrefix);
	});
</script>

<div
	onkeydown={handleKeyDown}
	onfocusin={handleFocusIn}
	class={classes}
	class:item-container={!isMobile() || isAndroidTv()}
	class:row-container={row}
>
	{#if showActionButton && visibleItems.length > 0 && !isAndroidTv()}
		<div class="bulk-actions right-align compact-actions">
			<BulkToggle bind:active={multipleActions} />
		</div>
	{/if}
	{#if multipleActions}
		<div class="bulk-actions surface-container" role="toolbar" aria-label="Bulk actions">
			<div class="bulk-header">
				<div class="bulk-title">
					<strong>Bulk actions</strong>
					<span>{selectedIds.size} selected</span>
				</div>
				<button
					class="surface-container-highest"
					onclick={() => {
						const allSelected = visibleItems.every((item) =>
							selectedIds.has(extractUniqueId(item))
						);
						selectedIds = allSelected ? new Set() : new Set(visibleItems.map(extractUniqueId));
					}}
				>
					{visibleItems.every((item) => selectedIds.has(extractUniqueId(item)))
						? 'Deselect all'
						: 'Select all'}
				</button>
			</div>
			<div class="bulk-controls">
				{#if selectedVideoIds.length > 0}
					<div class="bulk-video-actions">
						<PlaylistManager
							mode="clone"
							videoIds={selectedVideoIds}
							buttonText="Add to playlist"
							buttonIcon="playlist_add"
							buttonClasses="surface-container-highest"
						/>
						<button class="surface-container-highest" onclick={() => hideSelectedVideos('videoId')}
							><i>filter_alt</i>Filter videos</button
						>
						<button class="surface-container-highest" onclick={() => hideSelectedVideos('authorId')}
							><i>person_off</i>Filter channels</button
						>
					</div>
				{/if}
			</div>
		</div>
	{/if}
	{#if items.length === 0}
		<NoResults />
	{/if}
	<div
		class:grid={!row}
		class:item-row={row}
		data-item-list
		bind:this={gridElement}
		role="navigation"
		tabindex="-1"
	>
		{#key $filterContentListStore?.length}
			{#each items as item, index (tvItemKeys?.[index] ?? index)}
				{#if !isItemFiltered(item)}
					{@const uniqueItemId = extractUniqueId(item)}
					{#snippet card()}
						<article
							onclick={(event) => {
								if (multipleActions) {
									event.preventDefault();
									toggleSelection(uniqueItemId);
								} else handleItemSelect(event, idPrefix + uniqueItemId);
							}}
							id={idPrefix + uniqueItemId}
							aria-current={uniqueItemId === currentItemId ? 'true' : undefined}
							class="no-padding item-select border"
							class:bulk-selection={multipleActions}
							class:selected={multipleActions && selectedIds.has(uniqueItemId)}
							style="height: 100%;"
							tabindex="0"
						>
							{#if item.type === 'video' || item.type === 'shortVideo' || item.type === 'stream' || item.type === 'historyVideo'}
								{#key item.videoId}
									<Thumbnail video={item} {playlistId} showAvatar={!row} />
								{/key}
							{:else if item.type === 'channel'}
								<ChannelThumbnail channel={item} />
							{:else if item.type === 'playlist'}
								<PlaylistThumbnail playlist={item} />
							{:else if item.type === 'hashtag'}
								<HashtagThumbnail hashtag={item} />
							{/if}
						</article>
					{/snippet}
					{#if row}
						<div class="row-item" class:tv={isAndroidTv()}>{@render card()}</div>
					{:else}
						<ContentColumn>{@render card()}</ContentColumn>
					{/if}
				{/if}
			{/each}
		{/key}
		{#if moreHref}
			{#snippet more()}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a class="item-select more surface-container-highest" href={moreHref}>
					<span>{$_('home.seeAll')}</span><i>chevron_right</i>
				</a>
			{/snippet}
			{#if row}
				<div class="row-item" class:tv={isAndroidTv()}>{@render more()}</div>
			{:else}
				<ContentColumn>{@render more()}</ContentColumn>
			{/if}
		{/if}
	</div>
</div>

<style>
	.item-container {
		padding: 0 1em;
	}

	.item-container.row-container {
		padding: 0;
	}

	.item-select {
		transition:
			transform 0.15s ease,
			box-shadow 0.15s ease;
	}

	.bulk-actions {
		margin: 0.5rem 0 1rem;
		padding: 1rem;
		border-radius: 1rem;
	}

	.bulk-header,
	.bulk-title,
	.bulk-controls {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.bulk-header {
		justify-content: space-between;
	}

	.bulk-title {
		gap: 0.5rem;
	}

	.bulk-title span,
	.bulk-label {
		font-size: 0.9em;
		opacity: 0.75;
	}

	.bulk-controls {
		margin-top: 0.75rem;
	}

	.bulk-video-actions {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.item-select.selected {
		outline: 2px solid var(--primary);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary) 25%, transparent);
	}

	.item-select.bulk-selection {
		padding: 0.5rem !important;
	}

	.item-container .item-select:focus-within {
		transform: scale(1.05);
		box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
		z-index: 10;
		position: relative;
		outline: 1px solid var(--primary) !important;
	}

	/* The padding leaves room for the focused card, which grows. */
	.item-row {
		display: flex;
		gap: 1rem;
		overflow-x: auto;
		padding: 0.75rem 1rem;
		scroll-padding: 1rem;
		overscroll-behavior-x: contain;
		scrollbar-width: none;
	}

	.row-item {
		flex: 0 0 clamp(15rem, 19%, 20rem);
		min-width: 0;
	}

	.row-item.tv {
		flex-basis: clamp(15rem, 24%, 22rem);
	}

	/* Keeps the menu button inside narrow cards when the details are long. */
	.row-item :global(.author-details nav > div) {
		flex: 1;
		min-width: 0;
	}

	.row-item :global(.video-title .bold) {
		/* Rounded corners would cut into the first and last letters. */
		border-radius: 0 !important;
		display: -webkit-box;
		overflow: hidden;
		line-height: 1.3;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}

	.more {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 100%;
		min-height: 8rem;
		border-radius: var(--border-radius);
	}

	.item-row:focus,
	.grid:focus {
		outline: none !important;
		box-shadow: none !important;
	}
</style>

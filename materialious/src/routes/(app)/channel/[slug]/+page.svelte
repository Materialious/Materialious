<script lang="ts">
	import { getChannelContent, searchChannelContent } from '#lib/api/index';
	import type { ChannelContent, ChannelContentTypes, ChannelSortBy } from '#lib/api/model';
	import ChannelHeaderSkeleton from '#lib/components/skeleton/ChannelHeaderSkeleton.svelte';
	import GridSkeleton from '#lib/components/skeleton/GridSkeleton.svelte';
	import { proxyGoogleImage } from '#lib/images';
	import { cleanNumber } from '#lib/numbers';
	import { channelCacheStore } from '#lib/store';
	import { isAndroidTv } from '#lib/utils';
	import { _ } from '#lib/i18n/index';
	import InfiniteLoading, { type InfiniteEvent } from '#lib/components/InfiniteLoading.svelte';
	import ItemsList from '#lib/components/layout/ItemsList.svelte';
	import Author from '#lib/components/Author.svelte';
	import { page } from '$app/state';
	import { isYTBackend } from '#lib/backend';
	import Share from '#lib/components/Share.svelte';
	import { resolve } from '$app/paths';

	let tab: ChannelContentTypes = $state('videos');

	let sortBy: ChannelSortBy = $state('newest');
	const sortByOptions: ChannelSortBy[] = ['newest', 'oldest', 'popular'];

	let showSearch: boolean = $state(false);
	let channelSearch: string = $state('');
	let multipleActions = $state(false);

	let displayContent: ChannelContent | undefined = $state(undefined);

	let channelSearchDebounce: ReturnType<typeof setTimeout>;

	const slug = $derived(page.params.slug as string);

	$effect(() => {
		if ($channelCacheStore[slug]) {
			displayContent = $channelCacheStore[slug].displayContent.videos;
		}
	});

	async function searchChannel() {
		if (channelSearchDebounce) clearTimeout(channelSearchDebounce);

		if (channelSearch.trim() === '') {
			displayContent = $channelCacheStore[slug].displayContent.videos;
			return;
		}

		channelSearchDebounce = setTimeout(async () => {
			displayContent = {
				videos: await searchChannelContent(slug, channelSearch)
			};
		}, 200);
	}

	function closeChannelSearch() {
		if (channelSearchDebounce) clearTimeout(channelSearchDebounce);
		channelSearch = '';
		showSearch = false;
		displayContent = $channelCacheStore[slug].displayContent.videos;
	}

	async function loadMore(event: InfiniteEvent) {
		if (typeof displayContent === 'undefined') return;

		let completed: boolean;
		let newContent: ChannelContent;
		if (displayContent.getContinuation) {
			newContent = await displayContent.getContinuation();
			displayContent.getContinuation = newContent.getContinuation;

			completed = newContent.getContinuation === undefined;
		} else {
			if (typeof displayContent.continuation === 'undefined') {
				event.detail.complete();
				return;
			}

			newContent = await getChannelContent(slug, {
				type: tab,
				continuation: displayContent.continuation,
				sortBy: sortBy
			});

			completed = displayContent.continuation === newContent.continuation;
			displayContent.continuation = newContent.continuation;
		}

		if ('videos' in newContent && 'videos' in displayContent) {
			if (completed) {
				event.detail.complete();
			} else {
				event.detail.loaded();
			}

			displayContent.videos = [...displayContent.videos, ...newContent.videos];
		} else if ('playlists' in displayContent && 'playlists' in newContent) {
			if (completed) {
				event.detail.complete();
			} else {
				event.detail.loaded();
			}

			displayContent.playlists = [...displayContent.playlists, ...newContent.playlists];
		}
	}

	async function changeTab(newTab: 'videos' | 'playlists' | 'streams' | 'shorts') {
		tab = newTab;
		displayContent = undefined;
		displayContent = await getChannelContent(slug, { type: tab });
	}

	let bannerSrc = $derived(
		proxyGoogleImage($channelCacheStore[slug]?.channel?.authorBanners?.[0]?.url ?? '')
	);
	let failedBannerSrc = $state<string | null>(null);
	let showBanner = $derived(bannerSrc !== '' && bannerSrc !== failedBannerSrc);
</script>

{#if $channelCacheStore[slug]}
	<div class="padding">
		{#if showBanner}
			<img
				src={bannerSrc}
				width="100%"
				alt="Channel banner"
				onerror={() => (failedBannerSrc = bannerSrc)}
			/>
		{/if}
		<div class="description">
			<div>
				<Author
					channel={{
						...$channelCacheStore[slug].channel,
						subCountText: cleanNumber($channelCacheStore[slug].channel.subCount)
					}}
				/>
				<p style="width: 60vw;max-height: 150px;overflow: scroll;">
					<!-- eslint-disable-next-line svelte/no-at-html-tags -->
					{@html $channelCacheStore[slug].channel.description}
				</p>
			</div>
			{#if !isAndroidTv()}
				<Share
					iconOnly={false}
					shares={[
						{
							type: 'materialious',
							path: resolve('/(app)/channel/[slug]', {
								slug
							})
						},
						{
							type: 'youtube',
							path: `/channel/${slug}`
						},
						{
							type: 'invidious',
							path: `/channel/${slug}`
						},
						{
							type: 'invidious redirect',
							path: `/channel/${slug}`
						}
					]}
				/>
			{/if}
		</div>

		<div class="tabs left-align scroll">
			{#if $channelCacheStore[slug].channel.tabs.includes('videos')}
				<a class:active={tab === 'videos'} onclick={() => changeTab('videos')} href="#video">
					<i>movie</i>
					<span>{$_('videoTabs.videos')}</span>
				</a>
			{/if}
			{#if $channelCacheStore[slug].channel.tabs.includes('shorts')}
				<a class:active={tab === 'shorts'} onclick={() => changeTab('shorts')} href="#short">
					<i>smartphone</i>
					<span>{$_('videoTabs.shorts')}</span>
				</a>
			{/if}
			{#if $channelCacheStore[slug].channel.tabs.includes('streams')}
				<a class:active={tab === 'streams'} onclick={() => changeTab('streams')} href="#stream">
					<i>stream</i>
					<span>{$_('videoTabs.streams')}</span>
				</a>
			{/if}
			{#if $channelCacheStore[slug].channel.tabs.includes('playlists')}
				<a
					class:active={tab === 'playlists'}
					onclick={() => changeTab('playlists')}
					href="#playlist"
				>
					<i>playlist_add_check</i>
					<span>{$_('videoTabs.playlists')}</span>
				</a>
			{/if}
		</div>

		<div class="channel-toolbar">
			<nav class="group">
				{#each sortByOptions as sortingOption (sortingOption)}
					<button
						class="no-round"
						onclick={async () => {
							sortBy = sortingOption;

							displayContent = await getChannelContent(slug, {
								type: tab,
								sortBy: sortBy
							});
						}}
						class:active={sortBy === sortingOption}>{$_(sortingOption)}</button
					>
				{/each}
			</nav>
			<div class="channel-toolbar-actions">
				{#if !isYTBackend()}
					{#if showSearch}
						<div
							class="field prefix suffix small no-margin round channel-search surface-container-highest"
						>
							<i class="front" tabindex="-1">search</i><input
								bind:value={channelSearch}
								oninput={searchChannel}
								type="text"
								placeholder={$_('searchPlaceholder')}
							/>
							<i class="front" role="presentation" onclick={closeChannelSearch}>close</i>
						</div>
					{:else}
						<button
							class="surface-container-highest"
							aria-label="Search channel"
							onclick={() => (showSearch = true)}><i>search</i></button
						>
					{/if}
				{/if}
				{#if !isAndroidTv() && displayContent && ('videos' in displayContent ? displayContent.videos.length > 0 : 'playlists' in displayContent && displayContent.playlists.length > 0)}
					<button
						class="surface-container-highest"
						aria-label="Bulk actions"
						aria-pressed={multipleActions}
						onclick={() => (multipleActions = !multipleActions)}
					>
						<i>checklist</i><span class="m l">Bulk actions</span>
					</button>
				{/if}
			</div>
		</div>
	</div>
{:else}
	<ChannelHeaderSkeleton />
{/if}

{#if displayContent}
	{#if 'videos' in displayContent}
		<ItemsList items={displayContent.videos} bind:multipleActions showActionButton={false} />
	{:else}
		<ItemsList items={displayContent.playlists} bind:multipleActions showActionButton={false} />
	{/if}
	<InfiniteLoading on:infinite={loadMore} />
{:else}
	<GridSkeleton />
{/if}

<style>
	.channel-toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin: 0.5rem 0 1rem;
	}

	.channel-toolbar-actions {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-left: auto;
	}

	.channel-search {
		--_background: var(--surface-container-highest);
	}

	.channel-search input {
		flex: 1;
		min-width: 0;
		background-color: var(--surface-container-highest);
	}

	.channel-search > .front:last-child {
		cursor: pointer;
		user-select: none;
	}

	.description {
		display: flex;
		padding: 1em 0;
		justify-content: center;
	}

	@media screen and (max-width: 1350px) {
		.description {
			flex-direction: column;
			align-items: flex-start;
		}
	}

	.tabs {
		text-transform: capitalize;
	}
</style>

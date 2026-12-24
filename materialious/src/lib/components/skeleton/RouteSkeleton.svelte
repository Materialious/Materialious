<script lang="ts">
	import PageLoading from '#lib/components/PageLoading.svelte';
	import { isAndroidTv } from '#lib/utils';
	import { onMount } from 'svelte';
	import ChannelHeaderSkeleton from './ChannelHeaderSkeleton.svelte';
	import GridSkeleton from './GridSkeleton.svelte';
	import PlaylistSkeleton from './PlaylistSkeleton.svelte';
	import Skeleton from './Skeleton.svelte';
	import WatchSkeleton from './WatchSkeleton.svelte';

	interface Props {
		/** Route being navigated to. */
		routeId: string | null | undefined;
		showPlayer?: boolean;
	}

	let { routeId, showPlayer = false }: Props = $props();

	// Skeletons are tall enough to keep the previous page's scroll position.
	onMount(() => document.querySelector('main.root')?.scrollTo(0, 0));
</script>

{#snippet toolbar(widths: string[], start = false)}
	<div class="toolbar" class:start>
		{#each widths as width, index (index)}
			<Skeleton {width} height="2.5rem" />
		{/each}
	</div>
{/snippet}

{#if routeId === '/(app)/watch/[slug]' || routeId === '/(app)/watch' || routeId === '/(app)/shorts/[slug]'}
	<WatchSkeleton {showPlayer} />
{:else if routeId === '/(app)/channel/[slug]'}
	<ChannelHeaderSkeleton />
	<GridSkeleton />
{:else if routeId === '/(app)/playlist/[slug]' || routeId === '/(app)/playlist'}
	<PlaylistSkeleton />
{:else if routeId === '/(app)' || routeId === '/(app)/hashtag/[slug]'}
	{#if !isAndroidTv()}
		<div class="bulk-actions">{@render toolbar(['9rem'])}</div>
	{/if}
	<GridSkeleton />
{:else if routeId === '/(app)/subscriptions'}
	{@render toolbar(isAndroidTv() ? ['11rem'] : ['9rem', '11rem'])}
	<div class="space"></div>
	<GridSkeleton />
{:else if routeId === '/(app)/history'}
	{@render toolbar(['9rem', '11rem'])}
	<div class="space"></div>
	<GridSkeleton />
{:else if routeId === '/(app)/search/[searchQuery]'}
	{@render toolbar(['7rem'], true)}
	<div class="space"></div>
	<GridSkeleton />
{:else if routeId === '/(app)/playlists'}
	<div class="space"></div>
	<GridSkeleton avatar={false} />
{:else if routeId === '/(app)/subscriptions/manage'}
	<div class="padding" aria-busy="true">
		<Skeleton height="3rem" />
		{#each { length: 10 }, index (index)}
			<article>
				<div class="subscription">
					<Skeleton width="2.5rem" height="2.5rem" radius="50%" />
					<Skeleton width="10rem" height="1.25rem" />
					<div class="unsubscribe"><Skeleton width="7rem" height="2.5rem" /></div>
				</div>
			</article>
		{/each}
	</div>
{:else}
	<PageLoading />
{/if}

<style>
	.toolbar {
		display: flex;
		justify-content: flex-end;
		gap: 0.75rem;
	}

	.toolbar.start {
		justify-content: flex-start;
	}

	/* Same spacing as the bulk actions row in ItemsList. */
	.bulk-actions {
		margin: 0.5rem 0 1rem;
		padding: 1rem;
	}

	.subscription {
		display: flex;
		align-items: center;
		gap: 1rem;
	}

	.unsubscribe {
		margin-left: auto;
	}
</style>

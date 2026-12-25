<script lang="ts">
	import { moveBetweenCards, restoreLastItem } from '#lib/cardFocus';
	import { extractUniqueId, type FeedItems } from '#lib/feed';
	import { _ } from '#lib/i18n/index';
	import type { ThumbnailVideo } from '#lib/thumbnail';
	import { isAndroidTv } from '#lib/utils';
	import { onMount } from 'svelte';
	import { innerWidth } from 'svelte/reactivity/window';
	import SpotlightCard from './SpotlightCard.svelte';

	interface Props {
		items: FeedItems;
		name: string;
		moreHref?: string;
		/** Must start with `row:`, like the lists on this page. */
		idPrefix: string;
	}

	let { items, name, moreHref, idPrefix }: Props = $props();

	const tv = isAndroidTv();
	// TVs report a width close to a tablet's, but have the shape of a desktop.
	const stacked = $derived(!tv && (innerWidth.current ?? 0) <= 1000);
	const queueLength = $derived(stacked ? 10 : tv ? 3 : 4);
	const videos = $derived.by(() => {
		const all = items.filter((item) => 'videoId' in item) as ThumbnailVideo[];
		// A feed can repeat a video, but the list below needs unique keys.
		const unique = new Map(all.map((video) => [video.videoId, video]));
		return [...unique.values()].slice(0, queueLength + 1);
	});
	const [lead, ...queue] = $derived(videos);

	let element: HTMLElement | undefined = $state();

	onMount(() => void restoreLastItem(element, idPrefix));
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	bind:this={element}
	class={['spotlight', { tv, stacked, alone: queue.length === 0 }]}
	data-item-list
	onkeydown={(event) => moveBetweenCards(event, element)}
>
	{#if lead}
		{#key lead.videoId}
			<SpotlightCard video={lead} id={idPrefix + extractUniqueId(lead)} label={name} />
		{/key}
	{/if}
	{#if queue.length}
		<div class="queue" style:--count={queueLength}>
			{#each queue as video (video.videoId)}
				<SpotlightCard {video} id={idPrefix + extractUniqueId(video)} />
			{/each}
			{#if moreHref}
				<a class="item-select more surface-container-highest" href={moreHref}>
					<span>{$_('home.seeAll')}</span><i>chevron_right</i>
				</a>
			{/if}
		</div>
	{/if}
</div>

<style>
	.spotlight {
		display: grid;
		grid-template-columns: minmax(0, 2.2fr) minmax(16rem, 1fr);
		gap: 1.5rem;
		padding: 0 1rem;
	}

	.queue {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		min-width: 0;
		/* The big video alone sets the height. */
		container-type: size;
	}

	.more {
		display: flex;
		align-items: center;
		flex-shrink: 0;
		height: 2.5rem;
		margin-top: auto;
		border-radius: var(--border-radius);
	}

	.more:focus-visible {
		outline: 3px solid var(--primary) !important;
	}

	.alone {
		grid-template-columns: minmax(0, 1fr);
	}

	.stacked {
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
		padding: 0;
	}

	/* Swiped sideways, so the next section stays within reach. */
	.stacked .queue {
		flex-direction: row;
		container-type: normal;
		padding: 0.25rem 1rem;
		scroll-padding: 1rem;
		overflow-x: scroll;
		overscroll-behavior-x: contain;
		scroll-snap-type: x proximity;
		scrollbar-width: none;
	}

	.stacked .queue > :global(a) {
		flex: 0 0 clamp(9.5rem, 42%, 14rem);
		scroll-snap-align: start;
	}

	.stacked .queue > .more {
		flex-basis: 7rem;
		justify-content: center;
		height: auto;
		margin-top: 0;
	}
</style>

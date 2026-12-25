<script lang="ts">
	import { getDeArrow, getThumbnailDeArrow, pickDeArrow } from '#lib/api/dearrow';
	import { _ } from '#lib/i18n/index';
	import { getBestLandscapeThumbnail, imageHandleCors, largeThumbnail } from '#lib/images';
	import { letterCase } from '#lib/letterCasing';
	import { resolveWatchPath } from '#lib/paths';
	import { deArrowEnabledStore, feedLastItemId, playerState } from '#lib/store';
	import type { ThumbnailVideo } from '#lib/thumbnail';
	import { minutesLeft } from '#lib/watchProgress';
	import { onMount } from 'svelte';

	interface Props {
		video: ThumbnailVideo;
		id: string;
		/** The section's name, on the one large card. */
		label?: string;
	}

	let { video, id, label }: Props = $props();

	let title = $state(video.title);
	let image: string | undefined = $state();

	const watched = $derived('progress' in video && video.lengthSeconds > 0 ? video : undefined);
	const remaining = $derived.by(() => {
		if (!watched) return;
		const total = minutesLeft(watched);
		const minutes = String(total % 60);
		return total < 60
			? $_('home.minutesLeft', { minutes })
			: $_('home.hoursLeft', { hours: String(Math.floor(total / 60)), minutes });
	});

	/** YouTube answers with a tiny grey picture when a size does not exist. */
	async function load(source: string, minWidth = 0): Promise<string | undefined> {
		try {
			const src = await imageHandleCors(source);
			if (!src) return;
			const element = new Image();
			element.src = src;
			await element.decode();
			return element.naturalWidth >= minWidth ? src : undefined;
		} catch {
			return;
		}
	}

	onMount(() => {
		let active = true;
		let replaced = false;
		const show = (src: string | undefined) => {
			if (active && src && !replaced) image = src;
		};

		const source =
			'thumbnail' in video ? video.thumbnail : getBestLandscapeThumbnail(video.videoThumbnails);
		void load(source).then(async (src) => {
			show(src);
			// History only keeps a small thumbnail.
			const large = label && largeThumbnail(source, video.videoId);
			if (large) show(await load(large, 640));
		});

		if ($deArrowEnabledStore) {
			void getDeArrow(video.videoId, { priority: 'low' })
				.then(async (deArrow) => {
					const picked = pickDeArrow(deArrow);
					if (active && picked.title) title = picked.title;
					if (picked.timestamp === undefined) return;
					const src = await getThumbnailDeArrow(video.videoId, picked.timestamp, {
						priority: 'low'
					});
					show(src);
					replaced = true;
				})
				.catch(() => {});
		}

		return () => {
			active = false;
		};
	});

	function open() {
		feedLastItemId.set(id);
		playerState.set(undefined);
	}
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -->
<a
	{id}
	class={['item-select', label ? 'lead' : 'small-card']}
	href={resolveWatchPath(video.videoId)}
	data-sveltekit-preload-data="false"
	onclick={open}
>
	<div class="picture">
		{#if image}<img src={image} alt="" />{/if}
		{#if watched}
			<div class="bar">
				<div style:width="{Math.min(100, (watched.progress / watched.lengthSeconds) * 100)}%"></div>
			</div>
		{/if}
	</div>
	<div class="text">
		{#if label}<span class="label">{label}</span>{/if}
		<span class="title">{letterCase(title.trimEnd())}</span>
		<span class="meta">
			{#if label}{video.author}{#if remaining}&nbsp;· {remaining}{/if}{:else}{remaining ??
					video.author}{/if}
		</span>
		{#if label}
			<span class="button primary">
				<i>play_arrow</i><span>{watched ? $_('home.resume') : $_('player.controls.play')}</span>
			</span>
		{/if}
	</div>
</a>

<style>
	a {
		color: inherit;
		border-radius: var(--border-radius);
	}

	/* The app removes focus outlines with `!important`. */
	a:focus-visible {
		outline: 3px solid var(--primary) !important;
		outline-offset: 3px;
	}

	.picture {
		position: relative;
		overflow: hidden;
		aspect-ratio: 16 / 9;
		background: var(--secondary-container);
	}

	img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.bar {
		position: absolute;
		inset: auto 0 0;
		height: 0.25rem;
		background: #fff6;
	}

	.bar div {
		height: 100%;
		background: var(--primary);
	}

	.text {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		min-width: 0;
	}

	.title {
		display: -webkit-box;
		/* Rounded corners would cut into the first and last letters. */
		border-radius: 0 !important;
		overflow: hidden;
		overflow-wrap: anywhere;
		font-weight: 600;
		line-height: 1.3;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}

	.meta {
		color: var(--on-surface-variant);
		font-size: 0.8rem;
	}

	.lead {
		position: relative;
		display: block;
		overflow: hidden;
		isolation: isolate;
		width: 100%;
		aspect-ratio: 16 / 9;
		max-height: 60dvh;
	}

	.lead .picture {
		position: absolute;
		inset: 0;
		aspect-ratio: auto;
	}

	.lead .bar {
		z-index: 1;
		height: 0.3rem;
	}

	.lead .text {
		position: absolute;
		inset: auto 0 0;
		gap: 0.35rem;
		padding: 5rem 1.5rem 1.5rem;
		background: linear-gradient(transparent, #000d);
		color: #fff;
	}

	.lead .label {
		font-size: 0.85rem;
	}

	.lead .title {
		font-size: clamp(1.2rem, 2.4vw, 2rem);
		font-weight: 500;
	}

	.lead .meta {
		color: inherit;
		font-size: 0.9rem;
	}

	.lead .button {
		margin: 0.5rem 0 0;
	}

	/* Looks like the cards in a grid. */
	.small-card {
		display: grid;
		flex-shrink: 0;
		overflow: hidden;
		border: 1px solid var(--outline-variant);
		background: var(--surface-container-low);
		/* As large as fits beside the big video, whose height the list of these shares. */
		grid-template-columns:
			min(50cqw, (100cqh - 2.5rem - var(--count) * (0.75rem + 2px)) / var(--count) * 16 / 9)
			minmax(0, 1fr);
		align-items: center;
		gap: 0.75rem;
	}

	/* Side by side with nothing to spare on phones, so the row of small cards is stacked. */
	:global(.stacked) .small-card {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		justify-content: flex-start;
		gap: 0.4rem;
	}

	.small-card .text {
		padding-right: 0.5rem;
	}

	.small-card .title {
		font-size: 0.9rem;
		line-height: 1.25;
	}

	.small-card .meta {
		line-height: 1.3;
	}

	:global(.stacked) .small-card .text {
		padding: 0 0.5rem 0.5rem;
	}

	:global(.stacked) .lead .text {
		padding: 3rem 1rem 1rem;
	}

	:global(.tv) .lead .meta,
	:global(.tv) .lead .label {
		font-size: 1rem;
	}

	:global(.tv) .small-card .meta {
		font-size: 0.85rem;
	}
</style>

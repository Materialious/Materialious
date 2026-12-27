<script lang="ts">
	import { resolve } from '$app/paths';
	import type { VideoPlay } from '#lib/api/model';
	import Share from '#lib/components/Share.svelte';
	import type { Timestamp, Timestamps } from '#lib/description';
	import { _ } from '#lib/i18n/index';
	import { ImageCache } from '#lib/images';
	import {
		drawTimelineThumbnail,
		hasStoryboard,
		loadStoryboard,
		type TimelineThumbnail
	} from '#lib/player/thumbnails';
	import { onDestroy } from 'svelte';
	import type { Attachment } from 'svelte/attachments';

	let {
		video,
		chapters,
		currentTime,
		onSeek
	}: {
		video: VideoPlay;
		chapters: Timestamps;
		currentTime: number;
		onSeek: (time: number) => void;
	} = $props();

	let open = $state(false);
	let list: HTMLElement | undefined = $state();
	// Undefined while loading, empty when the video has no usable storyboard.
	let frames: TimelineThumbnail[] | undefined = $state.raw();

	const chapterEnd = (chapter: Timestamp) =>
		chapter.endTime === -1 ? video.lengthSeconds : chapter.endTime;

	// The last chapter stays current once the video has ended.
	const current = $derived(
		chapters.find(
			(chapter) =>
				currentTime >= chapter.time && (chapter.endTime === -1 || currentTime < chapter.endTime)
		)
	);
	const progress = $derived.by(() => {
		if (!current) return 0;
		const length = chapterEnd(current) - current.time;
		return length > 0 ? Math.min((currentTime - current.time) / length, 1) * 100 : 0;
	});
	const showFrames = $derived(frames ? frames.length > 0 : hasStoryboard(video));

	// Storyboards are only worth fetching once the list is opened.
	$effect(() => {
		if (!open || frames) return;

		let cancelled = false;
		loadStoryboard(video, video.lengthSeconds)
			.catch(() => [])
			.then((loaded) => {
				if (!cancelled) frames = loaded;
			});
		return () => (cancelled = true);
	});

	// Follow playback, unless the list is being used.
	$effect(() => {
		if (!open || !current || !list || list.matches(':hover, :focus-within')) return;

		const item = list.querySelector<HTMLElement>('[aria-current]')?.closest('li');
		if (!item) return;

		const top =
			item.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
		if (top < list.scrollTop || top + item.offsetHeight > list.scrollTop + list.clientHeight) {
			list.scrollTop = top - (list.clientHeight - item.offsetHeight) / 2;
		}
	});

	const frameCache = new ImageCache();
	onDestroy(() => frameCache.clear());

	const chapterFrame =
		(thumbnails: TimelineThumbnail[], time: number): Attachment<HTMLCanvasElement> =>
		(canvas) => {
			const context = canvas.getContext('2d');
			// A second in, past the cut from the previous chapter.
			if (context) drawTimelineThumbnail(context, frameCache, thumbnails, time + 1).catch(() => {});
		};

	function shareLinks(time: number) {
		const seconds = Math.round(time);
		const path = `/watch?v=${video.videoId}&t=${seconds}`;
		return [
			{
				type: 'materialious' as const,
				path: `${resolve('/(app)/watch/[slug]', { slug: video.videoId })}?time=${seconds}`
			},
			{ type: 'invidious' as const, path },
			{ type: 'invidious redirect' as const, path },
			{ type: 'youtube' as const, path }
		];
	}
</script>

<article class="border">
	<details bind:open>
		<summary id="chapter-section" class="none">
			<span class="bold">{$_('player.chapters')}</span>
			<span class="now-playing">{open ? '' : (current?.title ?? '')}</span>
			<i class="chevron" class:open aria-hidden="true">expand_more</i>
		</summary>

		<ul class="chapters" bind:this={list}>
			{#each chapters as chapter (chapter)}
				{@const isCurrent = chapter === current}
				<li class="chapter" class:current={isCurrent}>
					<button
						type="button"
						class="seek"
						aria-current={isCurrent ? 'true' : undefined}
						onclick={() => onSeek(chapter.time)}
					>
						{#if showFrames}
							<span class="frame">
								{#if frames?.length}
									<canvas
										width={frames[0].width}
										height={frames[0].height}
										{@attach chapterFrame(frames, chapter.time)}
									></canvas>
								{/if}
							</span>
						{/if}
						<span class="text">
							<span class="title" title={chapter.title}>{chapter.title}</span>
							<span class="time">{chapter.timePretty}</span>
						</span>
					</button>
					<Share
						shares={shareLinks(chapter.time)}
						classes="transparent circle"
						style="margin: 0;"
					/>
					{#if isCurrent}
						<span class="progress" style:width="{progress}%"></span>
					{/if}
				</li>
			{/each}
		</ul>
	</details>
</article>

<style>
	summary {
		display: flex;
		align-items: center;
		gap: 1rem;
	}

	.now-playing {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-align: end;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--on-surface-variant);
	}

	.chevron {
		flex: none;
		transition: rotate 0.2s;
	}

	.chevron.open {
		rotate: 180deg;
	}

	.chapters {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 20rem), 1fr));
		gap: 0.5rem;
		max-height: 24rem;
		margin: 1rem 0 0;
		padding: 0;
		overflow: hidden auto;
		list-style: none;
	}

	.chapter {
		position: relative;
		display: flex;
		align-items: center;
		gap: 0.25rem;
		min-width: 0;
		margin: 0;
		padding: 0.375rem;
		overflow: hidden;
		border-radius: var(--border-radius);
	}

	.chapter:hover {
		background-color: var(--surface-container-high);
	}

	.chapter.current {
		background-color: var(--surface-container-highest);
	}

	/* `all: unset` drops the global button theme, as in TvInfo. */
	.seek {
		all: unset;
		box-sizing: border-box;
		flex: 1;
		display: flex;
		align-items: center;
		gap: 0.75rem;
		min-width: 0;
		min-height: 3rem;
		border-radius: var(--border-radius);
		cursor: pointer;
	}

	.seek::before,
	.seek::after {
		display: none;
	}

	.seek:focus-visible {
		outline: 2px solid var(--primary);
		outline-offset: -2px;
	}

	.frame {
		flex: none;
		width: 7.5rem;
		aspect-ratio: 16 / 9;
		overflow: hidden;
		border-radius: var(--border-radius);
		background-color: var(--surface-container-highest);
	}

	canvas {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.text {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		min-width: 0;
		padding-inline-start: 0.25rem;
	}

	.title {
		display: -webkit-box;
		overflow: hidden;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		line-height: 1.3;
	}

	.time {
		font-size: 0.85rem;
		font-variant-numeric: tabular-nums;
		color: var(--on-surface-variant);
	}

	.current .title {
		font-weight: 600;
	}

	.current .time {
		color: var(--primary);
	}

	.progress {
		position: absolute;
		inset-block-end: 0;
		inset-inline-start: 0;
		height: 3px;
		background-color: var(--primary);
		pointer-events: none;
	}
</style>

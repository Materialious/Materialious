<!--
	Info panel of the TV player. The video stays full screen and one shelf at a time is open over
	its lower part: Up/Down changes shelf, Left/Right moves along it.
-->
<script lang="ts">
	import type { ReturnYTDislikes, VideoPlay } from '#lib/api/model';
	import Author from '#lib/components/Author.svelte';
	import ItemsList from '#lib/components/layout/ItemsList.svelte';
	import LikesDislikes from '#lib/components/watch/LikesDislikes.svelte';
	import type { ParsedDescription, Timestamp } from '#lib/description';
	import type { FeedItems } from '#lib/feed';
	import { isItemFiltered } from '#lib/filtering/index';
	import { _ } from '#lib/i18n/index';
	import { ImageCache } from '#lib/images';
	import { letterCase } from '#lib/letterCasing';
	import { cleanNumber } from '#lib/numbers';
	import { drawTimelineThumbnail, type TimelineThumbnail } from '#lib/player/thumbnails';
	import { keyCodeMap } from '#lib/utils';
	import { getNextFocus } from '@bbc/tv-lrud-spatial';
	import { onDestroy, tick } from 'svelte';
	import type { Attachment } from 'svelte/attachments';

	let {
		video,
		content,
		returnYTDislikes,
		playlistId,
		playlistVideos = [],
		currentTime,
		frames,
		onChapter
	}: {
		video: VideoPlay;
		content: ParsedDescription;
		returnYTDislikes?: Promise<ReturnYTDislikes> | null;
		playlistId?: string | null;
		playlistVideos?: FeedItems;
		currentTime: number;
		/** Storyboard frames, empty when the video has none. */
		frames: TimelineThumbnail[];
		onChapter: (chapter: Timestamp) => void;
	} = $props();

	type ShelfKey = 'chapters' | 'playlist' | 'recommended' | 'about';

	const FOCUSABLE = ':is(a[href], button, [tabindex="0"])';

	const hasVisible = (items: FeedItems) => items.some((item) => !isItemFiltered(item));
	const shelves: { key: ShelfKey; label: string }[] = $derived([
		...(content.timestamps.length
			? [{ key: 'chapters' as const, label: $_('player.chapters') }]
			: []),
		...(hasVisible(playlistVideos)
			? [{ key: 'playlist' as const, label: $_('playlistVideos') }]
			: []),
		...(hasVisible(video.recommendedVideos)
			? [{ key: 'recommended' as const, label: $_('recommendedVideos') }]
			: []),
		{ key: 'about' as const, label: $_('player.controls.videoInfo') }
	]);

	let root: HTMLElement | undefined = $state();
	let openIndex = $state(0);
	// Where each shelf was left, so coming back to it does not start over.
	const lastFocus: Partial<Record<ShelfKey, number>> = {};

	const chapterEnd = (chapter: Timestamp) =>
		chapter.endTime === -1 ? video.lengthSeconds : chapter.endTime;

	const openBody = () => root?.querySelector<HTMLElement>('.shelf-body');
	const openFocusables = () => [...(openBody()?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];

	function focusOn(element: HTMLElement | null | undefined) {
		element?.focus({ preventScroll: true });
		element?.scrollIntoView({ block: 'nearest', inline: 'center' });
	}

	/** Focuses what is playing in the open shelf, or its first entry. */
	export function focusEntry() {
		focusOn(openBody()?.querySelector<HTMLElement>('[aria-current]') ?? openFocusables()[0]);
	}

	async function openShelf(index: number) {
		lastFocus[shelves[openIndex].key] = openFocusables().indexOf(
			document.activeElement as HTMLElement
		);
		openIndex = index;
		await tick();

		const last = openFocusables()[lastFocus[shelves[index].key] ?? -1];
		if (last) focusOn(last);
		else focusEntry();
	}

	function onShelfKeyDown(event: KeyboardEvent & { currentTarget: HTMLElement }) {
		// Video rows move between their own cards.
		if (event.defaultPrevented || !event.key.startsWith('Arrow')) return;

		const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
		const { key } = shelves[openIndex];
		if (key === 'about' || (key === 'chapters' && !step)) {
			const next = getNextFocus(document.activeElement, keyCodeMap[event.key], event.currentTarget);
			if (next instanceof HTMLElement && next !== document.activeElement) {
				event.preventDefault();
				focusOn(next);
				return;
			}
		}

		// Up from the first shelf is left to the page, which closes the panel.
		const target = openIndex + step;
		if (target < 0) return;
		event.preventDefault();
		if (step && target < shelves.length) void openShelf(target);
	}

	/** The description is one focus stop: Up/Down scroll it until it runs out. */
	function onDescriptionKeyDown(event: KeyboardEvent & { currentTarget: HTMLElement }) {
		const down = event.key === 'ArrowDown';
		if (!down && event.key !== 'ArrowUp') return;

		const element = event.currentTarget;
		const canScroll = down
			? element.scrollHeight - element.clientHeight - element.scrollTop > 1
			: element.scrollTop > 0;
		if (!canScroll) return;

		event.preventDefault();
		element.scrollBy({ top: (down ? 0.6 : -0.6) * element.clientHeight });
	}

	const frameCache = new ImageCache();
	onDestroy(() => frameCache.clear());

	const chapterFrame =
		(time: number): Attachment<HTMLCanvasElement> =>
		(canvas) => {
			const context = canvas.getContext('2d');
			// A second in, past the cut from the previous chapter.
			if (context) drawTimelineThumbnail(context, frameCache, frames, time + 1).catch(() => {});
		};
</script>

<div class="tv-info" bind:this={root}>
	<div class="heading">
		<h2>{letterCase(video.title)}</h2>
		{#if !video.playbackUnavailable}
			<p>
				<span>{video.author}</span>
				<span>{cleanNumber(video.viewCount)} {$_('views')}</span>
				<span>{video.publishedText}</span>
			</p>
		{/if}
	</div>

	{#each shelves as shelf, index (shelf.key)}
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<section
			class="shelf"
			class:open={index === openIndex}
			aria-label={shelf.label}
			onkeydown={onShelfKeyDown}
		>
			<h3>{shelf.label}</h3>
			{#if index === openIndex}
				<div class="shelf-body">
					{#if shelf.key === 'chapters'}
						<div class="chapters">
							{#each content.timestamps as chapter (chapter)}
								{@const current = currentTime >= chapter.time && currentTime < chapterEnd(chapter)}
								<button
									class="chapter"
									class:no-frame={!frames.length}
									aria-current={current ? 'true' : undefined}
									onclick={() => onChapter(chapter)}
								>
									{#if frames.length}
										<canvas
											width={frames[0].width}
											height={frames[0].height}
											{@attach chapterFrame(chapter.time)}
										></canvas>
									{/if}
									<span class="time">{chapter.timePretty}</span>
									<span class="name">{chapter.title}</span>
								</button>
							{/each}
						</div>
					{:else if shelf.key === 'about'}
						<div class="about">
							<div class="channel">
								{#if !video.playbackUnavailable}<Author channel={video} />{/if}
								<div><LikesDislikes {video} {returnYTDislikes} /></div>
							</div>
							<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
							<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
							<div
								class="description"
								role="document"
								tabindex="0"
								onkeydown={onDescriptionKeyDown}
							>
								<div class="lrud-ignore">
									<!-- eslint-disable-next-line svelte/no-at-html-tags -->
									{@html content.description}
									<!-- Description comes directly from YT so is already sanitized -->
								</div>
							</div>
						</div>
					{:else if shelf.key === 'playlist'}
						<ItemsList
							classes=""
							row
							items={playlistVideos}
							playlistId={playlistId ?? ''}
							currentItemId={video.videoId}
							rememberLastItem={false}
						/>
					{:else}
						<ItemsList classes="" row items={video.recommendedVideos} rememberLastItem={false} />
					{/if}
				</div>
			{/if}
		</section>
	{/each}
</div>

<style>
	.tv-info {
		/* 1u = 1px on a 1920-wide screen, as in TvControls. */
		--u: calc(100vw / 1920);
		/* Always over video, so text and the focus highlight stay light in either theme. */
		--focus: #f1eff4;
		--on-focus: #1c1b1f;
		position: absolute;
		inset: auto 0 0;
		padding: calc(260 * var(--u)) 0 calc(44 * var(--u));
		background: linear-gradient(
			transparent,
			rgba(0, 0, 0, 0.78) calc(260 * var(--u)),
			rgba(0, 0, 0, 0.94)
		);
		color: white;
	}

	.heading {
		padding: 0 calc(58 * var(--u));
		margin-bottom: calc(26 * var(--u));
	}

	h2 {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		max-width: calc(1300 * var(--u));
		margin: 0;
		font-size: calc(46 * var(--u));
		font-weight: 700;
		line-height: 1.2;
	}

	.heading p {
		display: flex;
		gap: calc(32 * var(--u));
		margin: calc(8 * var(--u)) 0 0;
		font-size: calc(26 * var(--u));
		line-height: 1.3;
		opacity: 0.8;
	}

	h3 {
		display: block;
		margin: 0;
		padding: calc(8 * var(--u)) calc(58 * var(--u));
		font-size: calc(28 * var(--u));
		font-weight: 600;
		line-height: 1.3;
		opacity: 0.6;
	}

	.shelf {
		margin: 0;
	}

	.open h3 {
		font-size: calc(32 * var(--u));
		opacity: 1;
	}

	.chapters,
	.about {
		display: flex;
		align-items: flex-start;
		gap: calc(12 * var(--u));
		padding: calc(6 * var(--u)) calc(48 * var(--u)) calc(16 * var(--u));
	}

	.chapters {
		overflow-x: auto;
		scrollbar-width: none;
	}

	/* `all: unset` drops the global button theme, as in TvSettings. */
	.chapter {
		all: unset;
		box-sizing: border-box;
		flex: 0 0 calc(316 * var(--u));
		display: flex;
		flex-direction: column;
		min-width: 0;
		padding: calc(10 * var(--u));
		border-radius: var(--border-radius);
		line-height: 1.25;
		cursor: pointer;
	}

	.chapter::before,
	.chapter::after {
		display: none;
	}

	.chapter:focus,
	.description:focus {
		outline: none;
		background-color: var(--focus);
		color: var(--on-focus);
	}

	canvas {
		display: block;
		width: 100%;
		aspect-ratio: 16 / 9;
		margin-bottom: calc(12 * var(--u));
		object-fit: cover;
		background-color: rgba(255, 255, 255, 0.12);
	}

	.time {
		font-size: calc(24 * var(--u));
		font-variant-numeric: tabular-nums;
		opacity: 0.75;
	}

	.chapter[aria-current]:not(:focus) .time {
		color: var(--primary);
		opacity: 1;
	}

	.no-frame .time {
		font-size: calc(40 * var(--u));
		font-weight: 600;
		opacity: 1;
	}

	.name {
		display: -webkit-box;
		overflow: hidden;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		font-size: calc(28 * var(--u));
		font-weight: 600;
	}

	.channel {
		flex: 0 0 calc(720 * var(--u));
		display: flex;
		flex-direction: column;
		gap: calc(28 * var(--u));
		padding: calc(10 * var(--u));
	}

	/* As in TvControls: always on dark, so light mode needs the light primary tone. */
	:global(body.light) .chapter[aria-current]:not(:focus) .time {
		color: var(--inverse-primary);
	}

	:global(body.light) .channel :global(:focus) {
		outline-color: var(--inverse-primary);
	}

	.description {
		flex: 1;
		box-sizing: border-box;
		height: calc(300 * var(--u));
		overflow-y: auto;
		padding: calc(24 * var(--u)) calc(28 * var(--u));
		border-radius: var(--border-radius);
		background-color: rgba(255, 255, 255, 0.12);
		font-size: calc(28 * var(--u));
		line-height: 1.5;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}

	.description :global(a) {
		color: inherit;
	}

	/* The app's video cards, without their own surface so the video shows through. */
	.shelf-body :global(.item-row) {
		gap: calc(12 * var(--u));
		padding: calc(6 * var(--u)) calc(48 * var(--u)) calc(16 * var(--u));
		scroll-padding: calc(48 * var(--u));
	}

	.shelf-body :global(.row-item) {
		flex-basis: calc(376 * var(--u));
	}

	.shelf-body :global(.item-select) {
		padding: calc(10 * var(--u)) !important;
		border: none;
		outline: none;
		background-color: transparent;
		color: white;
	}

	.shelf-body :global(.item-select:focus-within) {
		transform: none;
		box-shadow: none;
		outline: none !important;
		background-color: var(--focus);
		color: var(--on-focus);
	}

	.shelf-body :global(.thumbnail-details) {
		padding: calc(12 * var(--u)) calc(6 * var(--u)) 0;
		line-height: 1.25;
	}

	.shelf-body :global(.video-title .bold) {
		font-size: calc(28 * var(--u));
	}

	.shelf-body :global(.author-details :is(a, p, span)) {
		font-size: calc(24 * var(--u));
	}

	.shelf-body :global([aria-current] #thumbnail-container) {
		box-shadow: 0 calc(8 * var(--u)) 0 var(--primary);
	}
</style>

<script lang="ts">
	import { resolve } from '$app/paths';
	import { resolveWatchPath } from '#lib/paths';
	import { getBestLandscapeThumbnail, getBestThumbnail, imageHandleCors } from '#lib/images';
	import { letterCase } from '#lib/letterCasing';
	import { cleanNumber, videoLength } from '#lib/numbers';
	import { onDestroy, onMount } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { get } from 'svelte/store';
	import { Avatar } from 'melt/builders';

	import {
		authTokenStore,
		backendInUseStore,
		deArrowEnabledStore,
		filterContentListStore,
		filterContentUrlAutoUpdateStore,
		addVideoToQueue,
		removeVideoFromQueue,
		playerState
	} from '#lib/store';
	import { relativeTimestamp } from '#lib/time';
	import { queueGetWatchHistory } from '#lib/api/historyPool';
	import { getDeArrow, getThumbnailDeArrow } from '#lib/api/dearrow';
	import AuthorAvatar from '../AuthorAvatar.svelte';
	import Share from '../Share.svelte';
	import PlaylistManager from '../PlaylistManager.svelte';
	import { deleteWatchHistoryItem, saveWatchHistory } from '#lib/api/index';
	import type { ThumbnailVideo } from '#lib/thumbnail';
	import { isAndroidTv, isMobile, truncate } from '#lib/utils';
	import { isYTBackend } from '#lib/backend';

	interface Props {
		video: ThumbnailVideo;
		playlistId?: string;
		sideways?: boolean;
		forceSideways?: boolean;
		queueAction?: 'add' | 'remove';
	}

	let {
		video = $bindable(),
		playlistId = '',
		sideways = $bindable(false),
		forceSideways = false,
		queueAction = 'add'
	}: Props = $props();

	function getRelativePublished() {
		if (!('published' in video)) return '';
		return video.published && video.published !== 0
			? relativeTimestamp(
					typeof video.published === 'string'
						? new Date(video.published).getTime()
						: video.published * 1000,
					false
				)
			: video.publishedText;
	}

	const watchPath = resolveWatchPath(video.videoId);
	const watchUrl = new URL(`${location.origin}${watchPath}`);

	if (playlistId !== '') {
		watchUrl.searchParams.set('playlist', playlistId);
	}

	let progress: string | undefined = $state();
	let historyRequest = 0;

	const highQualityThumbnailSrc =
		'thumbnail' in video ? video.thumbnail : getBestLandscapeThumbnail(video.videoThumbnails);
	const lowQualityThumbnailSrc =
		'thumbnail' in video
			? video.thumbnail
			: getBestThumbnail(video.videoThumbnails, 320, 240) || highQualityThumbnailSrc;
	let thumbnailSrc = $state(lowQualityThumbnailSrc);
	let deArrowThumbnailSelected = false;
	let useYtCrop = $derived($backendInUseStore === 'yt' && isYTBackend());

	if (get(deArrowEnabledStore)) {
		try {
			getDeArrow(video.videoId, { priority: 'low' }).then(async (deArrow) => {
				for (const title of deArrow.titles) {
					if (title.locked || title.votes > 0 || !title.original) {
						video = {
							...video,
							title: title.title.replace('>', '')
						};
						break;
					}
				}

				for (const thumbnail of deArrow.thumbnails) {
					if (
						thumbnail.timestamp !== null &&
						(thumbnail.locked || thumbnail.votes > 0 || !thumbnail.original)
					) {
						deArrowThumbnailSelected = true;
						thumbnailSrc = await getThumbnailDeArrow(video.videoId, thumbnail.timestamp, {
							priority: 'low'
						});
						break;
					}
				}
			});
		} catch {
			// Continue regardless of error
		}
	}

	let thumbnailHeight = $state(0);
	let thumbnailWidth = $state(0);
	let thumbnailInView = $state(false);
	let thumbnailDisplaySrc = $state('');
	let thumbnailImageElement: HTMLImageElement | undefined = $state();
	let thumbnailElement: HTMLElement | undefined = $state();

	const thumbnail = new Avatar({
		src: () => thumbnailDisplaySrc,
		onLoadingStatusChange: () => {
			if (thumbnailImageElement) {
				thumbnailHeight = thumbnailImageElement.naturalHeight;
				thumbnailWidth = thumbnailImageElement.naturalWidth;
				if (!deArrowThumbnailSelected && thumbnailSrc !== highQualityThumbnailSrc) {
					setTimeout(() => {
						if (!deArrowThumbnailSelected) thumbnailSrc = highQualityThumbnailSrc;
					}, 250);
				}
			}
		}
	});

	let startedSideways = sideways === true;
	function disableSideways() {
		if (!startedSideways) return;
		if (forceSideways) {
			sideways = true;
			return;
		}

		if (window.innerWidth <= 1800) {
			sideways = false;
		} else sideways = true;
	}

	let thumbnailActionsVisible = $state(false);

	let thumbnailObserver: IntersectionObserver;
	let visibilityObserver: IntersectionObserver;

	$effect(() => {
		const src = thumbnailSrc;
		if (!thumbnailInView) {
			thumbnailDisplaySrc = '';
			return;
		}

		let active = true;
		imageHandleCors(src)
			.then((displaySrc) => {
				if (active) thumbnailDisplaySrc = displaySrc;
			})
			.catch(() => {
				if (active) thumbnailDisplaySrc = '';
			});
		return () => {
			active = false;
		};
	});

	// The page scrolls inside a container (e.g. main.root) rather than the viewport, so the
	// observer must use that container as its root for rootMargin to have any effect.
	function getScrollParent(element: HTMLElement): HTMLElement | null {
		let parent = element.parentElement;
		while (parent) {
			const { overflowY } = getComputedStyle(parent);
			if (overflowY === 'auto' || overflowY === 'scroll') return parent;
			parent = parent.parentElement;
		}
		return null;
	}

	onMount(() => {
		// On small screens (single column) preload roughly 3 thumbnails ahead.
		const preloadAhead = isMobile() || window.matchMedia('(max-width: 600px)').matches;
		thumbnailObserver = new IntersectionObserver(
			([entry]) => {
				if (entry.isIntersecting) {
					thumbnailInView = true;
					thumbnailObserver.disconnect();
				}
			},
			{
				root: thumbnailElement ? getScrollParent(thumbnailElement) : null,
				rootMargin: preloadAhead
					? `${Math.ceil((thumbnailElement?.getBoundingClientRect().height || 300) * 3)}px 0px`
					: '0px'
			}
		);
		visibilityObserver = new IntersectionObserver(([entry]) => {
			if (!entry.isIntersecting) thumbnailActionsVisible = false;
		});

		// Check if sideways should be enabled or disabled.
		disableSideways();

		addEventListener('resize', disableSideways);

		if (thumbnailElement) {
			thumbnailObserver.observe(thumbnailElement);
			visibilityObserver.observe(thumbnailElement);
		}

		const unsubscribe = authTokenStore.subscribe(() => {
			const request = ++historyRequest;
			progress = undefined;
			queueGetWatchHistory(video.videoId).then((watchHistory) => {
				if (request === historyRequest) progress = watchHistory?.progress.toString();
			});
		});

		return () => {
			unsubscribe();
			historyRequest++;
		};
	});

	onDestroy(() => {
		removeEventListener('resize', disableSideways);
		thumbnailObserver.disconnect();
		visibilityObserver.disconnect();
	});

	function onVideoSelected() {
		if (queueAction === 'remove') removeVideoFromQueue(video.videoId);
		playerState.set(undefined);
	}
</script>

<div
	class:sideways-root={sideways}
	class:forced-sideways={forceSideways}
	class:use-flex-column={!sideways}
	class:tv-root={isAndroidTv()}
	bind:this={thumbnailElement}
	tabindex="0"
	role="button"
	onmouseleave={(event) => {
		const nextTarget = event.relatedTarget;
		const actionsMenu = event.currentTarget.querySelector('.root-menu');
		if (!(nextTarget instanceof Node) || !actionsMenu?.contains(nextTarget)) {
			thumbnailActionsVisible = false;
		}
	}}
>
	{#if thumbnailActionsVisible}
		<menu class="active root-menu" onmouseleave={() => (thumbnailActionsVisible = false)}>
			<li>
				<button
					class="transparent max"
					onclick={() => {
						if (queueAction === 'remove') removeVideoFromQueue(video.videoId);
						else {
							const thumbnail =
								'thumbnail' in video ? video.thumbnail : video.videoThumbnails[0]?.url;
							addVideoToQueue({
								videoId: video.videoId,
								title: video.title,
								author: video.author,
								thumbnail,
								viewCountText:
									'viewCountText' in video
										? video.viewCountText
										: 'viewCount' in video && video.viewCount !== undefined
											? cleanNumber(video.viewCount)
											: undefined
							});
						}
						thumbnailActionsVisible = false;
					}}
				>
					<i>{queueAction === 'remove' ? 'playlist_remove' : 'queue'}</i>
					<span>{queueAction === 'remove' ? $_('queue.remove') : $_('queue.add')}</span>
				</button>
			</li>
			<li>
				<Share
					shares={[
						{
							type: 'materialious',
							path: resolve('/(app)/watch/[slug]', { slug: video.videoId })
						},
						{
							type: 'invidious',
							path: `/watch?v=${video.videoId}`
						},
						{
							type: 'invidious redirect',
							path: `/watch?v=${video.videoId}`
						},
						{
							type: 'youtube',
							path: `/watch?v=${video.videoId}`
						}
					]}
					classes="transparent max"
					menuClasses="max no-wrap"
					iconOnly={false}
					onShare={() => (thumbnailActionsVisible = false)}
				/>
			</li>
			<li>
				<button
					onclick={async () => {
						historyRequest++;
						if (progress) {
							await deleteWatchHistoryItem(video.videoId);
							progress = undefined;
						} else {
							await saveWatchHistory(video, 1);
							progress = '0';
						}

						thumbnailActionsVisible = false;
					}}
					class="transparent max"
				>
					{#if progress}
						<i>visibility_off</i>
						<span>{$_('markAs.unwatched')}</span>
					{:else}
						<i>visibility</i>
						<span>{$_('markAs.watched')}</span>
					{/if}
				</button>
			</li>
			<li>
				<button class="transparent max">
					<i>disabled_visible</i>
					<span>
						{$_('layout.filter.addFilter')}
					</span>
					<menu class="max" data-ui="#hide-menu" id="hide-menu">
						{#if 'authorId' in video && video.authorId}
							{@const authorId = video.authorId}
							<li
								onclick={() => {
									filterContentListStore.update((filterList) => [
										...filterList,
										{
											type: 'video',
											conditions: [
												{
													field: 'authorId',
													operator: 'equals',
													values: [authorId],
													note: $_('layout.filter.channelFiltered', { authorName: video.author })
												}
											]
										}
									]);
									filterContentUrlAutoUpdateStore.set(false);
									thumbnailActionsVisible = false;
								}}
								role="presentation"
								data-ui="#hide-menu"
								class="row"
							>
								{$_('hideAuthor')}
							</li>
						{/if}
						<li
							onclick={() => {
								filterContentListStore.update((filterList) => [
									...filterList,
									{
										type: 'video',
										conditions: [
											{
												field: 'videoId',
												operator: 'equals',
												values: [video.videoId],
												note: $_('layout.filter.videoFiltered', {
													videoTitle: video.title,
													authorName: video.author
												})
											}
										]
									}
								]);
								filterContentUrlAutoUpdateStore.set(false);
								thumbnailActionsVisible = false;
							}}
							role="presentation"
							data-ui="#hide-menu"
							class="row"
						>
							{$_('hideVideo')}
						</li>
					</menu>
				</button>
			</li>
			<li>
				<PlaylistManager
					mode="toggle"
					videoId={video.videoId}
					inline={true}
					buttonIcon="playlist_add"
					buttonText={$_('player.addToPlaylist')}
					buttonClasses="transparent max"
					menuClasses="max no-wrap"
					onComplete={() => (thumbnailActionsVisible = false)}
				/>
			</li>
		</menu>
	{/if}
	<div id="thumbnail-container">
		<!-- eslint-disable svelte/no-navigation-without-resolve -->
		<a
			tabindex="-1"
			class="wave thumbnail"
			href={watchUrl.toString()}
			data-sveltekit-preload-data="false"
			onclick={onVideoSelected}
		>
			<div class="thumbnail-image" class:cover-thumbnail={!useYtCrop}>
				<div class:crop={thumbnailHeight > thumbnailWidth || useYtCrop} class:yt-crop={useYtCrop}>
					<img
						class="responsive"
						class:watched={progress}
						{...thumbnail.image}
						bind:this={thumbnailImageElement}
						decoding="async"
						alt=""
					/>
				</div>
				<div {...thumbnail.fallback} class="secondary-container responsive"></div>

				{#if isAndroidTv()}
					<div class="tv-play"><i>play_arrow</i></div>
				{/if}

				{#if !isAndroidTv() && !sideways}
					{#if progress}
						<button
							class="chip surface-container-highest"
							onclick={(e) => {
								e.stopPropagation();
								e.preventDefault();
								historyRequest++;
								(async () => {
									await deleteWatchHistoryItem(video.videoId);
									progress = undefined;
									thumbnailActionsVisible = false;
								})();
							}}
						>
							<i>check</i>
						</button>
					{:else}
						<button
							class="chip surface-container-highest"
							onclick={(e) => {
								e.stopPropagation();
								e.preventDefault();
								historyRequest++;
								(async () => {
									await saveWatchHistory(video, 1);
									progress = '0';
								})();
							}}
						>
							<i>visibility</i>
						</button>
					{/if}
					{#if 'promotedBy' in video && video.promotedBy === 'favourited'}
						<div
							class="chip primary"
							style="position: absolute; top: 8px; left: 8px; right: auto; z-index: 2;"
						>
							<i>star</i>
						</div>
					{/if}
				{/if}
			</div>
			{#if progress}
				<progress
					class="absolute right bottom"
					style="z-index: 1;"
					value={progress}
					max={video.lengthSeconds}
				></progress>
			{/if}
			{#if !('liveVideo' in video) || !video.liveVideo}
				{#if video.lengthSeconds !== 0}
					<div
						class="absolute right bottom small-margin black white-text small-text thumbnail-corner"
					>
						&nbsp;{videoLength(video.lengthSeconds)}&nbsp;
					</div>
				{/if}
			{:else if video.lengthSeconds !== 0}
				<div class="absolute right bottom small-margin red white-text small-text thumbnail-corner">
					{$_('thumbnail.live')}
				</div>
			{:else}
				<h3>{$_('thumbnail.live')}</h3>
			{/if}
		</a>
	</div>

	<div class="thumbnail-details video-title" style="flex: 1;">
		<div class="video-title use-flex-column">
			<a
				tabindex="-1"
				style="padding-left: 1px;"
				class="video-title"
				title={sideways ? video.title : undefined}
				data-sveltekit-preload-data="false"
				href={watchUrl.toString()}
				onclick={onVideoSelected}
			>
				<span class="bold" style="width: 100%;"
					>{sideways
						? truncate(letterCase(video.title.trimEnd()), 50)
						: letterCase(video.title.trimEnd())}</span
				>
			</a>

			{#if !sideways}
				<div class="small-space"></div>
			{/if}

			<nav class="align-end no-margin">
				{#if !sideways && !isAndroidTv()}
					<AuthorAvatar
						author={video.author}
						authorId={'authorId' in video ? (video.authorId ?? '') : ''}
					/>
				{/if}
				<div class="author-details" class:not-sideways={!sideways}>
					<nav style="justify-content: space-between;width: 100%;">
						<div>
							{#if 'authorId' in video && video.authorId}
								<a
									tabindex="-1"
									class:author={!sideways}
									href={resolve('/(app)/channel/[slug]', { slug: video.authorId })}
									data-sveltekit-preload-data="false"
									>{truncate(video.author, 20)}
								</a>
							{:else}
								<p>{truncate(video.author, 20)}</p>
							{/if}

							{#if !('publishedText' in video) && 'viewCountText' in video && video.viewCountText}
								<span>
									{video.viewCountText ?? cleanNumber(video.viewCount ?? 0)}
									{$_('views')}
								</span>
							{/if}

							{#if 'published' in video}
								{#if isAndroidTv()}
									<span>{video.viewCountText ?? cleanNumber(video.viewCount ?? 0)}</span>
									<span>{getRelativePublished()}</span>
								{:else}
									<span>
										{video.viewCountText ?? cleanNumber(video.viewCount ?? 0)}
										•
										{getRelativePublished()}
									</span>
								{/if}
							{/if}
						</div>
						{#if !sideways && !isAndroidTv()}
							<button
								onclick={() => (thumbnailActionsVisible = !thumbnailActionsVisible)}
								class="transparent circle"
							>
								<i>more_vert</i>
							</button>
						{/if}
					</nav>
				</div>
			</nav>
		</div>
		{#if sideways && !isAndroidTv()}
			<button
				onclick={() => (thumbnailActionsVisible = !thumbnailActionsVisible)}
				class="transparent circle sideways-actions"
			>
				<i>more_vert</i>
			</button>
		{/if}
	</div>
</div>

<style>
	.crop {
		position: relative;
		width: 100%;
		overflow: hidden;
	}

	.crop img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		clip-path: inset(10% 0 10% 0);
		display: block;
		transform: translateY(-15%);
		margin-bottom: -22%;
	}

	.crop.yt-crop img {
		clip-path: none;
		transform: scale(1.35);
		margin-bottom: 0;
	}

	.use-flex-column {
		height: 100%;
		display: flex;
		flex-direction: column;
	}

	.thumbnail {
		width: 100%;
		overflow: hidden;
		display: inline-block;
	}

	.thumbnail img {
		object-fit: contain;
	}

	.sideways-root {
		height: 112.5px;
		display: flex;
		align-items: stretch;
	}

	.sideways-root .thumbnail {
		width: 200px;
		flex-shrink: 0;
	}

	.sideways-root .thumbnail-details {
		position: relative;
		flex: 1;
		min-width: 0;
		overflow: hidden;
		padding-right: 3.5rem;
	}

	.sideways-actions {
		position: absolute;
		right: 0;
		bottom: 0;
	}

	.sideways-root .video-title {
		min-height: 0;
	}

	.sideways-root .align-end {
		flex: none;
		align-items: start;
	}

	.author-details span,
	.author-details p,
	.author-details a {
		display: block;
		white-space: normal;
		word-wrap: break-word;
		line-height: 1.2;
		font-size: 1em;
		margin: 0;
	}

	.author-details {
		flex: 1;
		min-width: 0;
	}

	.video-title {
		word-wrap: break-word;
		border-radius: 0px;
		width: 100%;
	}

	.thumbnail-details {
		display: flex;
		align-items: start;
		justify-content: start;
		padding: 0 1em 1em 1em;
		line-height: 1.5;
	}

	.thumbnail-image {
		position: relative;
		width: 100%;
		aspect-ratio: 16 / 9;
		overflow: hidden;
	}

	.cover-thumbnail img {
		object-fit: cover;
	}

	.thumbnail-image > div:not(.tv-play):not(.chip) {
		width: 100%;
		height: 100%;
	}

	.thumbnail-image > .secondary-container {
		position: absolute;
		inset: 0;
	}

	.thumbnail-image .chip {
		position: absolute;
		top: 8px;
		right: 8px;
	}

	.watched {
		filter: brightness(40%);
	}

	.align-end {
		flex: 1;
		align-items: end;
	}

	.root-menu {
		bottom: 2rem;
	}

	.root-menu > li:hover {
		background-color: transparent;
	}

	.root-menu > li > button {
		padding: 0 1rem;
	}

	.sideways-root,
	.thumbnail-details {
		container-type: inline-size;
	}

	.tv-root .bold {
		font-size: 1.25em;
	}

	.tv-root .author-details span,
	.tv-root .author-details p,
	.tv-root .author-details a {
		font-size: 1em;
	}

	.tv-play {
		position: absolute;
		inset: 0;
		display: none;
		align-items: center;
		justify-content: center;
		z-index: 3;
	}

	.tv-play i {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border-radius: 50%;
		padding: 0.9rem 1rem;
		background-color: var(--surface);
		color: var(--on-surface);
		font-size: 2rem;
		box-shadow: 0 0.25rem 1rem rgba(0, 0, 0, 0.35);
	}

	:global(.item-select:focus-within) .tv-root .tv-play {
		display: flex;
	}

	@media screen and (max-width: 1800px) {
		.sideways-root:not(.forced-sideways) {
			height: auto;
		}

		.sideways-root:not(.forced-sideways) .thumbnail {
			width: 100%;
			max-height: 100%;
		}

		.align-end {
			align-items: center;
		}

		.sideways-root:not(.forced-sideways) .thumbnail-details {
			display: none;
		}
	}
</style>

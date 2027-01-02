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
	import { getDeArrow, getThumbnailDeArrow, pickDeArrow } from '#lib/api/dearrow';
	import AuthorAvatar from '../AuthorAvatar.svelte';
	import Share from '../Share.svelte';
	import WatchProgressBar from '../WatchProgressBar.svelte';
	import PlaylistManager from '../PlaylistManager.svelte';
	import CategoryOptions from '../categories/CategoryOptions.svelte';
	import Popup from '../popup/Popup.svelte';
	import PopupItem from '../popup/PopupItem.svelte';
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
		showAvatar?: boolean;
	}

	let {
		video = $bindable(),
		playlistId = '',
		sideways = $bindable(false),
		forceSideways = false,
		queueAction = 'add',
		showAvatar = true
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

	let progress: number | undefined = $state();
	let hasProgress = $derived(progress !== undefined);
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
				const picked = pickDeArrow(deArrow);
				if (picked.title) video = { ...video, title: picked.title };
				if (picked.timestamp !== undefined) {
					deArrowThumbnailSelected = true;
					thumbnailSrc = await getThumbnailDeArrow(video.videoId, picked.timestamp, {
						priority: 'low'
					});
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

	let actionsPopup: Popup | undefined = $state();
	let actionsView: 'root' | 'share' | 'filter' | 'playlist' | 'category' = $state('root');
	let creatingCategory = $state(false);

	const actionsTitles = $derived({
		root: $_('thumbnail.actions'),
		share: $_('player.share.title'),
		filter: $_('layout.filter.addFilter'),
		playlist: $_('player.addToPlaylist'),
		category: $_('categories.title')
	});

	function openActions(event: MouseEvent & { currentTarget: HTMLButtonElement }) {
		actionsView = 'root';
		creatingCategory = false;
		actionsPopup?.show(event.currentTarget);
	}

	function backFromView() {
		if (creatingCategory) creatingCategory = false;
		else actionsView = 'root';
	}

	function closeActions() {
		actionsPopup?.close();
	}

	function onQueueAction() {
		closeActions();
		if (queueAction === 'remove') {
			removeVideoFromQueue(video.videoId);
			return;
		}

		addVideoToQueue({
			videoId: video.videoId,
			title: video.title,
			author: video.author,
			thumbnail: 'thumbnail' in video ? video.thumbnail : video.videoThumbnails[0]?.url,
			viewCountText:
				'viewCountText' in video
					? video.viewCountText
					: 'viewCount' in video && video.viewCount !== undefined
						? cleanNumber(video.viewCount)
						: undefined
		});
	}

	async function markWatched() {
		// Live videos have no length.
		const watched = Math.max(1, video.lengthSeconds || 0);
		await saveWatchHistory(video, watched);
		progress = watched;
	}

	async function toggleWatched() {
		historyRequest++;
		if (hasProgress) {
			await deleteWatchHistoryItem(video.videoId);
			progress = undefined;
		} else {
			await markWatched();
		}
		closeActions();
	}

	function addFilter(field: 'authorId' | 'videoId', value: string, note: string) {
		// First, as changing the filters re-renders the list this thumbnail is in.
		closeActions();
		filterContentListStore.update((filterList) => [
			...filterList,
			{ type: 'video', conditions: [{ field, operator: 'equals', values: [value], note }] }
		]);
		filterContentUrlAutoUpdateStore.set(false);
	}

	let thumbnailObserver: IntersectionObserver;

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

		// Check if sideways should be enabled or disabled.
		disableSideways();

		addEventListener('resize', disableSideways);

		if (thumbnailElement) {
			thumbnailObserver.observe(thumbnailElement);
		}

		const unsubscribe = authTokenStore.subscribe(() => {
			const request = ++historyRequest;
			progress = undefined;
			queueGetWatchHistory(video.videoId).then((watchHistory) => {
				if (request === historyRequest) progress = watchHistory?.progress;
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
>
	{#if !isAndroidTv()}
		<Popup
			bind:this={actionsPopup}
			title={actionsTitles[actionsView]}
			width="22rem"
			onBack={actionsView === 'root' ? undefined : backFromView}
		>
			{#if actionsView === 'root'}
				<PopupItem
					icon={queueAction === 'remove' ? 'playlist_remove' : 'queue'}
					onclick={onQueueAction}
				>
					{queueAction === 'remove' ? $_('queue.remove') : $_('queue.add')}
				</PopupItem>
			{/if}
			{#if actionsView === 'root' || actionsView === 'share'}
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
					inline={{
						showOptions: actionsView === 'share',
						onOpen: () => (actionsView = 'share')
					}}
					onShare={closeActions}
				/>
			{/if}
			{#if actionsView === 'root'}
				<PopupItem icon={hasProgress ? 'visibility_off' : 'visibility'} onclick={toggleWatched}>
					{hasProgress ? $_('markAs.unwatched') : $_('markAs.watched')}
				</PopupItem>
				<PopupItem icon="disabled_visible" opensView onclick={() => (actionsView = 'filter')}>
					{$_('layout.filter.addFilter')}
				</PopupItem>
			{:else if actionsView === 'filter'}
				{#if 'authorId' in video && video.authorId}
					{@const authorId = video.authorId}
					<PopupItem
						icon="person_off"
						onclick={() =>
							addFilter(
								'authorId',
								authorId,
								$_('layout.filter.channelFiltered', { authorName: video.author })
							)}
					>
						{$_('hideAuthor')}
					</PopupItem>
				{/if}
				<PopupItem
					icon="visibility_off"
					onclick={() =>
						addFilter(
							'videoId',
							video.videoId,
							$_('layout.filter.videoFiltered', {
								videoTitle: video.title,
								authorName: video.author
							})
						)}
				>
					{$_('hideVideo')}
				</PopupItem>
			{/if}
			{#if actionsView === 'root' || actionsView === 'playlist'}
				<PlaylistManager
					mode="toggle"
					videoId={video.videoId}
					buttonIcon="playlist_add"
					buttonText={$_('player.addToPlaylist')}
					inline={{
						showOptions: actionsView === 'playlist',
						onOpen: () => (actionsView = 'playlist')
					}}
					onComplete={closeActions}
				/>
			{/if}
			{#if window.indexedDB && 'authorId' in video && video.authorId}
				{#if actionsView === 'root'}
					<PopupItem icon="label" opensView onclick={() => (actionsView = 'category')}>
						{$_('categories.title')}
					</PopupItem>
				{:else if actionsView === 'category'}
					<CategoryOptions channelIds={[video.authorId]} bind:creating={creatingCategory} />
				{/if}
			{/if}
		</Popup>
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
					{#if hasProgress}
						<button
							class="chip surface-container-highest"
							aria-label={$_('markAs.unwatched')}
							onclick={(e) => {
								e.stopPropagation();
								e.preventDefault();
								historyRequest++;
								(async () => {
									await deleteWatchHistoryItem(video.videoId);
									progress = undefined;
								})();
							}}
						>
							<i>check</i>
						</button>
					{:else}
						<button
							class="chip surface-container-highest"
							aria-label={$_('markAs.watched')}
							onclick={(e) => {
								e.stopPropagation();
								e.preventDefault();
								historyRequest++;
								(async () => {
									await markWatched();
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
			{#if progress !== undefined}
				<WatchProgressBar progress={progress} lengthSeconds={video.lengthSeconds} />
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
				{#if showAvatar && !sideways && !isAndroidTv()}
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
								type="button"
								onclick={openActions}
								aria-label={$_('thumbnail.actions')}
								aria-haspopup="dialog"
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
				type="button"
				onclick={openActions}
				aria-label={$_('thumbnail.actions')}
				aria-haspopup="dialog"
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
		opacity: 0;
		transition: opacity 0.15s ease;
	}

	.thumbnail-image:hover .chip,
	.thumbnail-image .chip:focus-visible {
		opacity: 1;
	}

	.align-end {
		flex: 1;
		align-items: end;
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

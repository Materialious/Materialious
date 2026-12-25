<script lang="ts">
	import { resolve } from '$app/paths';
	import { amSubscribed, deleteUnsubscribe, postSubscribe } from '#lib/api/index';
	import type { Image } from '#lib/api/model';
	import { getBestThumbnail, imageHandleCors, proxyGoogleImage } from '#lib/images';
	import { isAndroidTv, truncate } from '#lib/utils';
	import { _ } from '#lib/i18n/index';
	import { localDb } from '#lib/dexie';
	import { onMount } from 'svelte';
	import { Avatar } from 'melt/builders';
	import { mergeAttrs } from 'melt';
	import CategoryPicker from '#lib/components/categories/CategoryPicker.svelte';
	import { addToast } from '#lib/components/Toast.svelte';
	import { subscriptionProviderLabel } from '#lib/subscriptionAccounts';
	import type { SubscriptionProvider } from '#lib/accountProviders';

	let {
		channel,
		hideSubscribe = false
	}: {
		channel: { authorId: string; subCountText: string; authorThumbnails: Image[]; author: string };
		hideSubscribe?: boolean;
	} = $props();

	let favoritedChannel = $state(false);
	let subscribed = $state(false);
	let categoryPicker: CategoryPicker | undefined = $state();

	const favoriteChannelItem = localDb.favouriteChannels.filter((item) => {
		return item.channelId === channel.authorId;
	});

	onMount(async () => {
		amSubscribed(channel.authorId).then((subbed) => (subscribed = subbed));

		favoritedChannel = (await favoriteChannelItem.count()) > 0;
	});

	function reportFailedAccounts(providers: SubscriptionProvider[]) {
		for (const provider of providers) {
			const account = subscriptionProviderLabel(provider, $_);
			addToast({
				data: { text: $_('subscriptionAccounts.updateFailed', { account }), icon: 'error' }
			});
		}
	}

	async function toggleSubscribed() {
		if (subscribed) {
			deleteUnsubscribe(channel.authorId).then(reportFailedAccounts, () => {
				subscribed = true;
				addToast({ data: { text: $_('unsubscribeFailed'), icon: 'error' } });
			});
		} else {
			postSubscribe(channel.authorId, channel.author).then(reportFailedAccounts, () => {
				subscribed = false;
				addToast({ data: { text: $_('subscribeFailed'), icon: 'error' } });
			});
		}

		subscribed = !subscribed;
	}

	async function toggleFavourited() {
		if (favoritedChannel) {
			await favoriteChannelItem.delete();
			favoritedChannel = false;
		} else {
			await localDb.favouriteChannels.add({ channelId: channel.authorId, created: new Date() });
			favoritedChannel = true;
		}
	}

	let avatarSrc = $state('');
	const avatar = new Avatar({ src: () => avatarSrc });

	$effect(() => {
		const src = proxyGoogleImage(getBestThumbnail(channel.authorThumbnails));
		let active = true;
		avatarSrc = '';
		imageHandleCors(src)
			.then((url) => {
				if (active) avatarSrc = url;
			})
			.catch(() => {
				if (active) avatarSrc = '';
			});
		return () => {
			active = false;
		};
	});
</script>

<nav class="author">
	<a class="author-link" href={resolve('/(app)/channel/[slug]', { slug: channel.authorId })}>
		<nav class="author-link-inner" style="gap: 0.5em;">
			<img class="circle" {...avatar.image} alt="Channel profile" />
			<button
				class="circle small secondary-container"
				{...mergeAttrs(avatar.fallback, {
					style: 'text-transform: uppercase;border-radius: 2.5rem !important;'
				})}>{channel.author[0]}</button
			>
			<div class="author-text">
				<p style="margin: 0;" class="bold">
					{isAndroidTv() ? channel.author : truncate(channel.author, 14)}
				</p>
				<p style="margin: 0;">{channel.subCountText}</p>
			</div>
		</nav>
	</a>
	{#if !hideSubscribe}
		<nav class="group split">
			<button
				onclick={toggleSubscribed}
				class:primary={!subscribed}
				class:surface-container-highest={subscribed}
			>
				{#if !subscribed}
					{$_('subscribe')}
				{:else}
					{$_('unsubscribe')}
				{/if}
			</button>
			{#if window.indexedDB && subscribed}
				<button
					class="circle surface-container-highest"
					aria-label={$_('categories.title')}
					aria-haspopup="dialog"
					onclick={(event) => categoryPicker?.show([channel.authorId], event.currentTarget)}
				>
					<i>label</i>
					<div class="tooltip">{$_('categories.title')}</div>
				</button>
				<button
					class:primary={!favoritedChannel}
					class:surface-container-highest={favoritedChannel}
					onclick={toggleFavourited}
					class="circle"
				>
					<i>star</i>
					<div class="tooltip">
						{favoritedChannel ? $_('unfavouriteChannel') : $_('favouriteChannel')}
					</div>
				</button>
			{/if}
		</nav>
	{/if}
</nav>

{#if !hideSubscribe}
	<CategoryPicker bind:this={categoryPicker} />
{/if}

<style>
	/* BeerCSS gives nav children `flex: none`, so on narrow screens the row
	   overflows and pushes the subscribe/favourite buttons off-screen. Let the
	   channel name and subscriber count shrink (with an ellipsis) instead. */
	.author {
		min-width: 0;
		max-width: 100%;
	}

	.author-link,
	.author-link-inner,
	.author-text {
		flex: 0 1 auto;
		min-width: 0;
	}

	.author-text > p {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>

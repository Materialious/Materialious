<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import {
		engineCooldownYTStore,
		engineCullYTStore,
		engineFallbacksStore,
		engineMaxConcurrentChannelsStore,
		backendInUseStore,
		invidiousAuthStore,
		invidiousInstanceStore,
		localFeedSourceStore,
		rawMasterKeyStore,
		subscriptionTargetStore
	} from '#lib/store';
	import type { FeedSource } from '#lib/accountProviders';
	import { getSubscriptionProvider } from '#lib/backend';
	import { refetchLocalFeed } from '#lib/subscriptionAccounts';
	import Select from '../Select.svelte';
	import { useEngineFallback, type EngineFallback } from '#lib/api/misc';
	import { isAndroidTv } from '#lib/platform';
	import { get } from 'svelte/store';

	const engineFallbacks: EngineFallback[] = [
		'Channel',
		'ChannelContent',
		'Comments',
		'ResolveUrl',
		'Search',
		'SearchSuggestions',
		'Video',
		'Playlist'
	];
	const availableFallbacks = engineFallbacks.filter(
		(fallback) => fallback !== 'Comments' || !isAndroidTv()
	);

	// `getSubscriptionProvider` reads stores without tracking them, so name what it depends on.
	const showFeed = $derived.by(() => {
		void [
			$backendInUseStore,
			$rawMasterKeyStore,
			$invidiousAuthStore,
			$invidiousInstanceStore,
			$subscriptionTargetStore
		];
		return getSubscriptionProvider() !== 'invidious';
	});

	async function changeFeedSource(source: string) {
		localFeedSourceStore.set(source as FeedSource);
		await refetchLocalFeed();
	}

	function enableFallback(event: Event) {
		if (!event.target) return;

		const fallback = (event.target as HTMLInputElement).value as EngineFallback;

		let enabledFallbacks = get(engineFallbacksStore);

		if (useEngineFallback(fallback)) {
			enabledFallbacks = enabledFallbacks.filter((item) => {
				return item !== fallback;
			});
		} else {
			enabledFallbacks.push(fallback);
		}

		engineFallbacksStore.set(enabledFallbacks);
	}
</script>

<article class="error-container">
	<p>{$_('layout.backendEngine.warning')}</p>
</article>

{#if showFeed}
	<h3>{$_('subscriptionAccounts.feed')}</h3>
	{#if $backendInUseStore !== 'yt'}
		<Select
			label={$_('subscriptionAccounts.feedSource')}
			defaultValue={$localFeedSourceStore}
			options={[
				{ label: $_('subscriptionAccounts.feedInstance'), value: 'invidious' },
				{ label: $_('subscriptionAccounts.feedYouTube'), value: 'youtube' }
			]}
			onChange={changeFeedSource}
		/>
		<p>{$_('subscriptionAccounts.feedInfo')}</p>
	{/if}
	<div class="field label prefix surface-container-highest">
		<i>view_stream</i>
		<input
			oninput={(event: Event) => {
				engineCullYTStore.set(Number((event.target as HTMLInputElement).value));
			}}
			value={$engineCullYTStore}
			name="cull"
			type="number"
		/>
		<label for="cull">{$_('layout.backendEngine.cull')}</label>
	</div>
	<div class="field label prefix surface-container-highest">
		<i>schedule</i>
		<input
			oninput={(event: Event) => {
				engineCooldownYTStore.set(Number((event.target as HTMLInputElement).value));
			}}
			value={$engineCooldownYTStore}
			name="cooldown"
			type="number"
		/>
		<label for="cooldown">{$_('layout.backendEngine.cooldown')}</label>
	</div>
	<div class="field label prefix surface-container-highest">
		<i>pending</i>
		<input
			oninput={(event: Event) => {
				engineMaxConcurrentChannelsStore.set(Number((event.target as HTMLInputElement).value));
			}}
			value={Math.min(4, $engineMaxConcurrentChannelsStore)}
			name="concurrent"
			type="number"
			min="1"
			max="4"
		/>
		<label for="concurrent">{$_('layout.backendEngine.concurrent')}</label>
	</div>
{/if}

{#if $backendInUseStore !== 'yt'}
	<h3>{$_('layout.backendEngine.fallbacks')}</h3>
	{#each availableFallbacks as fallback (fallback)}
		<nav class="no-padding">
			<div class="max">
				<p>{fallback}</p>
			</div>
			<label class="switch" tabindex="0">
				<input
					checked={useEngineFallback(fallback)}
					value={fallback}
					onclick={enableFallback}
					type="checkbox"
					role="switch"
				/>
				<span></span>
			</label>
		</nav>
	{/each}
{/if}

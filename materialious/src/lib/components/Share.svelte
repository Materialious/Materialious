<script lang="ts">
	import Popup from '#lib/components/popup/Popup.svelte';
	import PopupItem from '#lib/components/popup/PopupItem.svelte';
	import { shareURL } from '#lib/download';
	import { _ } from '#lib/i18n/index';
	import { videoLength } from '#lib/numbers';
	import { invidiousInstanceStore } from '#lib/store';
	import { Capacitor } from '@capacitor/core';
	import { sentenceCase } from '#lib/letterCasing';

	type ShareLink = {
		type: 'invidious' | 'youtube' | 'materialious' | 'invidious redirect';
		path: string;
	};

	let {
		shares,
		getTimestamp,
		iconOnly = true,
		classes = 'surface-container-highest',
		inline,
		onShare = undefined,
		style = ''
	}: {
		shares: ShareLink[];
		getTimestamp?: () => number;
		iconOnly?: boolean;
		classes?: string;
		/** Renders as rows of the caller's popup, instead of a button with its own. */
		inline?: { showOptions: boolean; onOpen: () => void };
		onShare?: (value: string) => void;
		style?: string;
	} = $props();

	const shareBase = {
		invidious: $invidiousInstanceStore,
		youtube: 'https://www.youtube.com',
		materialious: !Capacitor.isNativePlatform() ? location.origin : undefined,
		'invidious redirect': 'https://redirect.invidious.io'
	};

	let popup: Popup | undefined = $state();
	let includeTimestamp = $state(false);
	let timestampSeconds = $state<number>();

	function openShare(anchor?: HTMLButtonElement) {
		const currentTime = getTimestamp?.();
		timestampSeconds =
			currentTime !== undefined && Number.isFinite(currentTime) && currentTime >= 0
				? Math.round(currentTime)
				: undefined;
		if (inline) inline.onOpen();
		else popup?.show(anchor);
	}

	async function onShareValue(share: ShareLink) {
		const url = new URL(`${shareBase[share.type]}${share.path}`);

		if (includeTimestamp && timestampSeconds !== undefined) {
			url.searchParams.set(share.type === 'materialious' ? 'time' : 't', String(timestampSeconds));
		}

		popup?.close();
		await shareURL(url.toString());

		// Last, as callers may unmount this component in response.
		onShare?.(url.toString());
	}
</script>

{#snippet options()}
	{#if timestampSeconds !== undefined}
		<label class="timestamp-row surface-container-high">
			<i aria-hidden="true">schedule</i>
			<span class="timestamp-label">
				{$_('player.share.includeTimestamp')}
				<bdi class="timestamp-value" dir="ltr">{videoLength(timestampSeconds)}</bdi>
			</span>
			<span class="switch">
				<input type="checkbox" role="switch" bind:checked={includeTimestamp} />
				<span aria-hidden="true"></span>
			</span>
		</label>
		<hr class="small" />
	{/if}

	{#each shares as share (share)}
		{#if shareBase[share.type]}
			<PopupItem icon="link" onclick={() => onShareValue(share)}>
				{$_('player.share.copyXLink', {
					linkType: sentenceCase(share.type)
				})}
			</PopupItem>
		{/if}
	{/each}
{/snippet}

{#if inline}
	{#if inline.showOptions}
		{@render options()}
	{:else}
		<PopupItem icon="share" opensView onclick={() => openShare()}>
			{$_('player.share.title')}
		</PopupItem>
	{/if}
{:else}
	<button
		type="button"
		class={classes}
		{style}
		aria-label={iconOnly ? $_('player.share.title') : undefined}
		aria-haspopup="dialog"
		onclick={(event) => openShare(event.currentTarget)}
	>
		<i aria-hidden="true">share</i>
		{#if !iconOnly}
			<span>{$_('player.share.title')}</span>
		{:else}
			<div class="tooltip">
				{$_('player.share.title')}
			</div>
		{/if}
	</button>

	<Popup bind:this={popup} title={$_('player.share.title')} width="22rem">
		{@render options()}
	</Popup>
{/if}

<style>
	.timestamp-row {
		display: flex;
		align-items: center;
		gap: 0.625rem;
		min-block-size: 3rem;
		padding: 0.5rem 0.75rem;
		border-radius: var(--border-radius);
		cursor: pointer;
	}

	.timestamp-row:has(input:focus-visible) {
		outline: 0.125rem solid var(--primary);
		outline-offset: -0.125rem;
	}

	.timestamp-row i,
	.timestamp-row .switch {
		flex: none;
	}

	.timestamp-label {
		flex: 1;
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	.timestamp-value {
		display: inline-block;
		margin-inline-start: 0.25rem;
		padding: 0.125rem 0.375rem;
		border-radius: 0.25rem;
		background-color: var(--surface-container-highest);
		font-variant-numeric: tabular-nums;
		font-weight: 600;
	}

	.timestamp-row:has(input:checked) .timestamp-value {
		background-color: var(--secondary-container);
		color: var(--on-secondary-container);
	}
</style>

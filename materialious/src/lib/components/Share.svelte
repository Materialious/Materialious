<script lang="ts">
	import Popup from '#lib/components/popup/Popup.svelte';
	import PopupItem from '#lib/components/popup/PopupItem.svelte';
	import { shareURL } from '#lib/download';
	import { _ } from '#lib/i18n/index';
	import { invidiousInstanceStore } from '#lib/store';
	import { Capacitor } from '@capacitor/core';
	import { sentenceCase } from '#lib/letterCasing';

	type ShareLink = {
		type: 'invidious' | 'youtube' | 'materialious' | 'invidious redirect';
		path: string;
		param?: {
			key: string;
			value: () => string | number;
		};
	};

	let {
		shares,
		includePromptText = undefined,
		iconOnly = true,
		classes = 'surface-container-highest',
		inline,
		onShare = undefined,
		style = ''
	}: {
		shares: ShareLink[];
		includePromptText?: string;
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

	let shareButtonElement: HTMLButtonElement | undefined = $state();
	let popup: Popup | undefined = $state();
	let includePrompt = $state(false);

	async function onShareValue(share: ShareLink) {
		const url = new URL(`${shareBase[share.type]}${share.path}`);

		if (share.param && includePrompt)
			url.searchParams.append(share.param.key, share.param.value().toString());

		popup?.close();
		await shareURL(url.toString());

		// Last, as callers may unmount this component in response.
		onShare?.(url.toString());
	}
</script>

{#snippet options()}
	{#if includePromptText}
		<label class="switch-row">
			<span class="max">{includePromptText}</span>
			<span class="switch">
				<input type="checkbox" bind:checked={includePrompt} />
				<span></span>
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
		<PopupItem icon="share" opensView onclick={inline.onOpen}>
			{$_('player.share.title')}
		</PopupItem>
	{/if}
{:else}
	<button
		bind:this={shareButtonElement}
		class={classes}
		{style}
		aria-haspopup="dialog"
		onclick={() => popup?.show(shareButtonElement)}
	>
		<i>share</i>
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
	.switch-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.25rem 0.75rem;
		cursor: pointer;
	}
</style>

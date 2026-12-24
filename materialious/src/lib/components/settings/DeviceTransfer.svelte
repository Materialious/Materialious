<script lang="ts">
	import { resolve } from '$app/paths';
	import { onDestroy, onMount } from 'svelte';
	import { fromAction } from 'svelte/attachments';
	import { qr } from '@svelte-put/qr/svg';
	import { Capacitor } from '@capacitor/core';
	import { _ } from '#lib/i18n/index';
	import {
		formatTransferCode,
		generateTransferCode,
		parseTransferInput,
		transferLink
	} from '#lib/deviceTransfer/code';
	import { scanTransferCode } from '#lib/deviceTransfer/scan';
	import { scannedTransferCode } from '#lib/deviceTransfer/scannedCode';
	import { isAndroidTv, isMobile } from '#lib/utils';
	import { addToast } from '#lib/components/Toast.svelte';
	import {
		startTransfer,
		transferTtlMs,
		type TransferSession,
		type TransferState
	} from '#lib/deviceTransfer/session';

	const canScan = isMobile() && !isAndroidTv();
	const isWeb = Capacitor.getPlatform() === 'web';

	let transfer = $state<TransferState>();
	let session: TransferSession | undefined;
	// Set when this device shows the code, rather than entering one.
	let shownCode = $state<string>();
	let linkTarget = $state<'app' | 'browser'>(isWeb ? 'browser' : 'app');
	let input = $state('');
	let scanning = $state(false);
	let inputInvalid = $state(false);
	let expiresAt = $state(0);
	let now = $state(Date.now());

	const link = $derived(
		shownCode ? transferLink(linkTarget, shownCode, `${location.origin}${resolve('/(app)')}`) : ''
	);
	const remaining = $derived(Math.max(0, Math.ceil((expiresAt - now) / 1000)));
	const remainingText = $derived(
		`${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`
	);

	function start(code: string) {
		session?.cancel();
		session = startTransfer(code, (state) => (transfer = state));
	}

	function showCode() {
		shownCode = generateTransferCode();
		now = Date.now();
		expiresAt = now + transferTtlMs;
		start(shownCode);
	}

	async function scan() {
		scanning = true;
		try {
			const result = await scanTransferCode();
			if (result === 'cancelled') return;
			if (result === 'notFound') {
				addToast({ data: { text: $_('deviceTransfer.scanNotFound'), icon: 'error' } });
				return;
			}
			shownCode = undefined;
			start(result.code);
		} catch (error) {
			console.error('Unable to scan the QR code', error);
			addToast({ data: { text: $_('deviceTransfer.scanFailed'), icon: 'error' } });
		} finally {
			scanning = false;
		}
	}

	function connect(event: SubmitEvent) {
		event.preventDefault();
		const code = parseTransferInput(input);
		inputInvalid = !code;
		if (!code) return;
		shownCode = undefined;
		start(code);
	}

	function reset() {
		session?.cancel();
		session = undefined;
		transfer = undefined;
		shownCode = undefined;
		input = '';
	}

	onMount(() => {
		const clock = setInterval(() => (now = Date.now()), 1000);
		const unsubscribe = scannedTransferCode.subscribe((code) => {
			if (!code) return;
			scannedTransferCode.set(null);
			shownCode = undefined;
			start(code);
		});
		return () => {
			clearInterval(clock);
			unsubscribe();
		};
	});
	onDestroy(() => session?.cancel());
</script>

{#snippet deviceCounts(
	name: string,
	counts: { history: number; subscriptions: number; playlists: number }
)}
	<li>
		<div class="max">
			<h6 class="small">{name}</h6>
			<div>{$_('deviceTransfer.counts', { ...counts })}</div>
		</div>
	</li>
{/snippet}

<h5 class="no-margin">{$_('deviceTransfer.title')}</h5>
<div class="space"></div>

<div aria-live="polite">
	{#if !transfer}
		<div class="actions">
			<button onclick={showCode}>
				<i>qr_code_2</i>
				<span>{$_('deviceTransfer.showCode')}</span>
			</button>
			{#if canScan}
				<button class="surface-container-highest" disabled={scanning} onclick={scan}>
					<i>photo_camera</i>
					<span>{$_('deviceTransfer.scanCode')}</span>
				</button>
			{/if}
		</div>

		<div class="space"></div>
		<div class="divider"></div>
		<div class="space"></div>

		<form class="code-form" onsubmit={connect}>
			<div class="field label prefix surface-container-highest" class:invalid={inputInvalid}>
				<i>password</i>
				<input
					id="transfer-code"
					type="text"
					bind:value={input}
					oninput={() => (inputInvalid = false)}
					autocomplete="off"
					autocapitalize="characters"
					spellcheck="false"
					placeholder=" "
					required
				/>
				<label for="transfer-code">{$_('deviceTransfer.enterCode')}</label>
			</div>
			<button type="submit">{$_('deviceTransfer.connect')}</button>
		</form>
		{#if inputInvalid}
			<p role="alert" class="error-text">{$_('deviceTransfer.invalidCode')}</p>
		{/if}
	{:else if transfer.phase === 'connecting'}
		{#if shownCode}
			{#if isWeb}
				<nav class="group split" role="group" aria-label={$_('deviceTransfer.openIn')}>
					{#each ['browser', 'app'] as const as target (target)}
						<button
							class:primary={linkTarget === target}
							class:surface-container-highest={linkTarget !== target}
							aria-pressed={linkTarget === target}
							onclick={() => (linkTarget = target)}
						>
							{$_(`deviceTransfer.${target}`)}
						</button>
					{/each}
				</nav>
				<div class="space"></div>
			{/if}
			<!-- Dark on white in every theme, as some cameras can't read inverted codes. -->
			<svg
				{@attach fromAction(qr, () => ({
					data: link,
					margin: 4,
					moduleFill: '#000',
					anchorOuterFill: '#000',
					anchorInnerFill: '#000'
				}))}
				class="qr"
				width="240"
				height="240"
				role="img"
				aria-label={$_('deviceTransfer.qrLabel')}
			/>
			<p>{$_('deviceTransfer.scan')}</p>
			<h6 class="code">{formatTransferCode(shownCode)}</h6>
			<p aria-live="off">{$_('deviceTransfer.expires', { time: remainingText })}</p>
		{:else}
			<nav>
				<progress class="circle small"></progress>
				<span>{$_('deviceTransfer.connecting')}</span>
			</nav>
			<div class="space"></div>
		{/if}
		<button class="surface-container-highest" onclick={reset}>{$_('cancel')}</button>
	{:else if transfer.phase === 'confirm'}
		<h6>{$_('deviceTransfer.connected', { device: transfer.other.label })}</h6>
		<ul class="list border">
			{@render deviceCounts($_('deviceTransfer.thisDevice'), transfer.own.counts)}
			{@render deviceCounts($_('deviceTransfer.otherDevice'), transfer.other.counts)}
		</ul>
		<p>{$_('deviceTransfer.confirm')}</p>
		{#if !transfer.own.historyEnabled || !transfer.other.historyEnabled}
			<p><i>info</i> {$_('deviceTransfer.historySkipped')}</p>
		{/if}
		{#if transfer.accepted}
			<nav>
				<progress class="circle small"></progress>
				<span>{$_('deviceTransfer.waiting')}</span>
			</nav>
			<div class="space"></div>
		{/if}
		<nav>
			<button class="surface-container-highest" onclick={reset}>{$_('cancel')}</button>
			{#if !transfer.accepted}
				<button onclick={() => session?.confirm()}>{$_('deviceTransfer.merge')}</button>
			{/if}
		</nav>
	{:else if transfer.phase === 'transferring'}
		<nav>
			<progress class="circle small"></progress>
			<span>{$_('deviceTransfer.transferring')}</span>
		</nav>
	{:else if transfer.phase === 'done'}
		<p><i>check_circle</i> {$_('deviceTransfer.done')}</p>
		<button class="surface-container-highest" onclick={reset}>{$_('deviceTransfer.finish')}</button>
	{:else}
		<p role="alert" class="error-text">{$_(`deviceTransfer.errors.${transfer.reason}`)}</p>
		<button onclick={reset}>{$_('deviceTransfer.tryAgain')}</button>
	{/if}
</div>

<style>
	.qr {
		max-width: 100%;
		height: auto;
		background: #fff;
		border-radius: 0.5rem;
	}

	.code {
		font-family: monospace;
		user-select: all;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.actions button {
		margin: 0;
	}

	.code-form {
		display: flex;
		align-items: stretch;
		gap: 0.5rem;
	}

	.code-form .field {
		flex: 1;
		min-width: 0;
		margin: 0;
	}

	.code-form button {
		flex: none;
		block-size: auto;
		margin: 0;
	}
</style>

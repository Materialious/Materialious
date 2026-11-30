<script lang="ts">
	import { getPublicEnv } from '#lib/env';
	import { updateChecksDisabled, updateState } from '#lib/stores/update';
	import { isDesktopUpdateBuild, loadUpdater } from '#lib/updater';
	import { onMount, tick } from 'svelte';
	import { getNextFocus } from '@bbc/tv-lrud-spatial';
	import { keyCodeMap } from '#lib/utils';

	let { promptMode = false }: { promptMode?: boolean } = $props();
	let dialog: HTMLDialogElement | undefined = $state();
	const desktop = isDesktopUpdateBuild();
	const updater = loadUpdater();

	onMount(() => {
		void updater.then((loaded) => loaded?.watchUpdates?.());
	});

	$effect(() => {
		if (!dialog) return;
		if ($updateState.prompt && !dialog.open) dialog.showModal();
		else if (!$updateState.prompt && dialog.open) dialog.close();
	});

	$effect(() => {
		const status = $updateState.status;
		if (!dialog || !$updateState.prompt) return;
		void tick().then(() => {
			if (!dialog?.open || !$updateState.prompt || $updateState.status !== status) return;
			if (status === 'available') {
				dialog.querySelector<HTMLButtonElement>('[data-update-install]')?.focus();
				return;
			}
			if (dialog.contains(document.activeElement) && document.activeElement !== dialog) return;
			dialog.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
		});
	});

	function dismiss() {
		updateState.update((state) => ({ ...state, prompt: false }));
		void updater.then((loaded) => loaded?.dismissUpdatePrompt?.());
	}

	function navigate(event: KeyboardEvent) {
		if (!dialog?.open || !$updateState.prompt) return;
		const keyCode = keyCodeMap[event.key];
		if (![37, 38, 39, 40].includes(keyCode)) return;

		event.preventDefault();
		event.stopPropagation();
		const active = document.activeElement;
		const current = active !== dialog && dialog.contains(active) ? active : null;
		getNextFocus(current, keyCode, dialog)?.focus();
	}

	async function check() {
		await (await updater)?.checkForUpdate($updateState.prompt);
	}

	async function install() {
		await (await updater)?.installUpdate();
	}

	async function toggleChecksDisabled() {
		const disabled = !$updateChecksDisabled;
		const loaded = await updater;
		// Desktop saves the choice in the main process, which then updates the store.
		if (loaded?.setUpdateChecksDisabled) await loaded.setUpdateChecksDisabled(disabled);
		else updateChecksDisabled.set(disabled);
	}

	async function toggleAutomatic() {
		await (await updater)?.setAutomaticUpdates?.(!$updateState.automatic);
	}

	const installed = getPublicEnv('APP_VERSION');

	const view = $derived.by(() => {
		const { status, version, progress, message, automatic } = $updateState;
		const installedText = `Version ${installed} installed`;
		switch (status) {
			case 'checking':
				return { icon: 'sync', title: 'Checking for updates…', detail: installedText };
			case 'current':
				return { icon: 'check_circle', title: 'Materialious is up to date', detail: installedText };
			case 'available':
				return {
					icon: 'new_releases',
					title: `Version ${version} is available`,
					detail: installedText
				};
			case 'downloading':
				return {
					icon: 'downloading',
					title: `Downloading version ${version}`,
					detail: `${Math.round(progress ?? 0)}% downloaded`
				};
			case 'ready':
				return {
					icon: 'download_done',
					title: `Version ${version} is ready to install`,
					detail: automatic
						? 'It installs when Materialious closes.'
						: 'Restart Materialious to finish updating.'
				};
			case 'installing':
				return {
					icon: 'restart_alt',
					title: desktop ? 'Restarting to install the update…' : 'Opening the Android installer…',
					detail: `Installing version ${version}`
				};
			case 'error':
				return {
					icon: 'error',
					title: 'Update failed',
					detail: message ?? 'Something went wrong.'
				};
			default:
				return {
					icon: 'system_update',
					title: 'Updates',
					detail: `${installedText}. Check GitHub for a newer release.`
				};
		}
	});
</script>

<svelte:window onkeydowncapture={navigate} />

{#snippet status()}
	<div class="row top-align">
		<i class={['large', $updateState.status === 'error' ? 'error-text' : 'primary-text']}
			>{view.icon}</i
		>
		<div class="max">
			<h6 class="small">{view.title}</h6>
			<p class="supporting no-margin" role={$updateState.status === 'error' ? 'alert' : 'status'}>
				{view.detail}
			</p>
		</div>
	</div>
	{#if $updateState.status === 'checking'}
		<progress class="max" aria-label="Checking for updates"></progress>
	{:else if $updateState.status === 'downloading'}
		<progress
			class="max"
			value={$updateState.progress ?? 0}
			max="100"
			aria-label="Downloading update"
		></progress>
	{/if}
{/snippet}

{#snippet primaryAction()}
	{#if $updateState.status === 'available' || $updateState.status === 'ready'}
		<button type="button" data-update-install onclick={install}>
			<i>{desktop ? 'restart_alt' : 'download'}</i>
			<span>{desktop ? 'Update and restart' : 'Download and install'}</span>
		</button>
	{:else if ['idle', 'current', 'error'].includes($updateState.status)}
		<button type="button" class="border" onclick={check}>
			<i>refresh</i>
			<span>Check for updates</span>
		</button>
	{/if}
{/snippet}

{#if promptMode}
	<dialog
		bind:this={dialog}
		aria-label="Materialious update"
		oncancel={(event) => {
			if ($updateState.status === 'installing') event.preventDefault();
			else dismiss();
		}}
	>
		{@render status()}
		<nav class="right-align">
			<button
				type="button"
				class="transparent"
				disabled={$updateState.status === 'installing'}
				onclick={dismiss}>Later</button
			>
			{@render primaryAction()}
		</nav>
	</dialog>
{:else}
	<article class="round surface-container-low no-elevate">
		{@render status()}
		<nav class="right-align">
			{@render primaryAction()}
		</nav>
	</article>

	<div class="space"></div>

	<ul class="list border round surface-container-low">
		<li>
			<i>update</i>
			<div class="max wrap">
				<div>Check for updates automatically</div>
				<div class="small-text supporting">
					Check for updates when Materialious starts{desktop ? ' and in the background' : ''}.
				</div>
			</div>
			<label class="switch" tabindex="0">
				<input
					type="checkbox"
					role="switch"
					aria-label="Check for updates automatically"
					checked={!$updateChecksDisabled}
					onclick={(event) => {
						// The saved choice updates the store, which then updates the switch.
						event.preventDefault();
						void toggleChecksDisabled();
					}}
				/>
				<span></span>
			</label>
		</li>
		{#if desktop}
			<li>
				<i>autorenew</i>
				<div class="max wrap">
					<div>Install updates automatically</div>
					<div class="small-text supporting">
						Download new versions in the background and install them when Materialious closes.
					</div>
				</div>
				<label class="switch" tabindex="0">
					<input
						type="checkbox"
						role="switch"
						aria-label="Install updates automatically"
						checked={$updateState.automatic ?? false}
						disabled={$updateState.status === 'installing'}
						onclick={(event) => {
							// The main process saves the choice, then the store updates the switch.
							event.preventDefault();
							void toggleAutomatic();
						}}
					/>
					<span></span>
				</label>
			</li>
		{/if}
	</ul>
{/if}

<style>
	.supporting {
		color: var(--on-surface-variant);
	}

	/* The rows aren't clickable; only their switches are. */
	.list > li {
		cursor: default;
	}

	progress {
		margin-block-start: 1rem;
	}

	dialog {
		max-inline-size: 32rem;
	}
</style>

<script lang="ts">
	import { tick } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { keybindStore, defaultKeybinds, type Keybinds } from '#lib/store';
	import {
		comboFromEvent,
		comboLabels,
		conflictingActions,
		heldModifiers
	} from '#lib/keybindCombo';

	type Action = keyof Keybinds;

	const groups: { label: string; actions: Action[] }[] = [
		{
			label: 'groupPlayer',
			actions: [
				'togglePlay',
				'seekBack',
				'seekForward',
				'volumeUp',
				'volumeDown',
				'toggleFullscreen',
				'toggleSubtitles',
				'speedDown',
				'speedUp',
				'frameBack',
				'frameForward',
				'skipSponsor',
				'closePlayer'
			]
		},
		{
			label: 'groupNavigation',
			actions: ['search', 'pageBack', 'pageForward', 'tab1', 'tab2', 'tab3', 'tab4']
		}
	];

	let recording: Action | undefined = $state();
	let held: string[] = $state([]);
	let conflict: { action: Action; combo: string; other: Action } | undefined = $state();
	let confirmingReset = $state(false);
	// The key that finished a recording, ignored until released so it doesn't trigger anything.
	let recordedCode: string | undefined;

	const hasChanges = $derived(
		(Object.keys(defaultKeybinds) as Action[]).some(
			(action) => $keybindStore[action] !== defaultKeybinds[action]
		)
	);

	const actionLabel = (action: Action) => $_(`layout.binds.${action}`);
	const comboText = (combo: string) => comboLabels(combo).join(' + ');

	function startRecording(action: Action, button: HTMLElement) {
		if (recording === action) {
			stopRecording();
			return;
		}

		conflict = undefined;
		confirmingReset = false;
		held = [];
		recording = action;
		// Safari doesn't focus clicked buttons, and losing focus is what cancels recording.
		button.focus();
	}

	function stopRecording() {
		recording = undefined;
		held = [];
	}

	function assign(action: Action, combo: string) {
		if (combo === $keybindStore[action]) return;

		const [other] = conflictingActions($keybindStore, action, combo);
		if (other) {
			conflict = { action, combo, other };
			return;
		}

		keybindStore.set({ ...$keybindStore, [action]: combo });
	}

	function swapConflict() {
		if (!conflict) return;
		const { action, combo, other } = conflict;
		keybindStore.set({
			...$keybindStore,
			[action]: combo,
			[other]: $keybindStore[action]
		});
		closeConflict();
	}

	async function closeConflict() {
		const action = conflict?.action;
		conflict = undefined;
		if (action) await focusBind(action);
	}

	async function focusBind(action: Action) {
		await tick();
		document.getElementById(`bind-${action}`)?.focus();
	}

	async function resetOne(action: Action) {
		conflict = undefined;
		assign(action, defaultKeybinds[action]);
		// The reset button is gone once the default is restored.
		if (!conflict) await focusBind(action);
	}

	function resetAll() {
		conflict = undefined;
		confirmingReset = false;
		keybindStore.set({ ...defaultKeybinds });
	}

	function scrollIntoView(node: HTMLElement) {
		node.scrollIntoView({ block: 'nearest' });
	}

	function onKeyDown(event: KeyboardEvent) {
		const isHeldFromRecording = event.repeat && event.code === recordedCode;
		if (!recording && !isHeldFromRecording) return;

		event.preventDefault();
		event.stopPropagation();
		if (!recording || event.repeat) return;

		held = heldModifiers(event);
		const combo = comboFromEvent(event);
		if (!combo) return;

		const action = recording;
		recordedCode = event.code;
		stopRecording();
		assign(action, combo);
	}

	function onKeyUp(event: KeyboardEvent) {
		if (recording) held = heldModifiers(event);

		if (event.code === recordedCode) {
			// Stops Space from clicking the focused button again on release.
			event.preventDefault();
			event.stopPropagation();
			recordedCode = undefined;
		}
	}
</script>

<svelte:window onkeydowncapture={onKeyDown} onkeyupcapture={onKeyUp} />

{#snippet keycaps(labels: string[])}
	{#each labels as label, index (index)}
		<kbd>{label}</kbd>
	{/each}
{/snippet}

<p class="secondary-text">{$_('layout.binds.hint')}</p>

{#each groups as group (group.label)}
	<h6 class="group">{$_(`layout.binds.${group.label}`)}</h6>

	{#each group.actions as action (action)}
		{@const combo = $keybindStore[action]}
		{@const isRecording = recording === action}
		{@const duplicates = conflictingActions($keybindStore, action, combo)}
		<div class="bind">
			<div class="bind-label">
				<span>{actionLabel(action)}</span>
				{#if duplicates.length > 0 && conflict?.action !== action}
					<small class="error-text">
						{$_('layout.binds.duplicate', { action: duplicates.map(actionLabel).join(', ') })}
					</small>
				{/if}
			</div>

			{#if combo !== defaultKeybinds[action] && !isRecording}
				{@const resetLabel = $_('layout.binds.resetOne', {
					keys: comboText(defaultKeybinds[action])
				})}
				<button
					class="circle transparent small no-margin"
					title={resetLabel}
					aria-label="{actionLabel(action)}: {resetLabel}"
					onclick={() => resetOne(action)}
				>
					<i>undo</i>
				</button>
			{/if}

			<button
				id="bind-{action}"
				class="bind-keys no-margin"
				class:recording={isRecording}
				aria-label="{$_('layout.binds.change', { action: actionLabel(action) })}: {isRecording
					? $_('layout.binds.pressKeys')
					: comboText(combo) || $_('layout.binds.notSet')}"
				onclick={(event) => startRecording(action, event.currentTarget)}
				onblur={() => {
					if (recording === action) stopRecording();
				}}
			>
				{#if isRecording && held.length > 0}
					{@render keycaps([...comboLabels(held.join('+')), '…'])}
				{:else if isRecording}
					<span>{$_('layout.binds.pressKeys')}</span>
				{:else if combo}
					{@render keycaps(comboLabels(combo))}
				{:else}
					<span>{$_('layout.binds.notSet')}</span>
				{/if}
			</button>
		</div>

		{#if conflict?.action === action}
			<div class="prompt error-container" role="alert" {@attach scrollIntoView}>
				<span>
					{$_('layout.binds.conflict', {
						keys: comboText(conflict.combo),
						action: actionLabel(conflict.other)
					})}
				</span>
				<div class="prompt-actions">
					<button class="transparent small no-margin" onclick={closeConflict}>
						{$_('layout.binds.cancel')}
					</button>
					<button class="error small no-margin" onclick={swapConflict}>
						<i>swap_vert</i>
						<span>{$_('layout.binds.swap')}</span>
					</button>
				</div>
			</div>
		{/if}
	{/each}
{/each}

<div class="space"></div>

{#if confirmingReset}
	<div class="prompt surface-container-highest" role="alert" {@attach scrollIntoView}>
		<span>{$_('layout.binds.confirmReset')}</span>
		<div class="prompt-actions">
			<button class="transparent small no-margin" onclick={() => (confirmingReset = false)}>
				{$_('layout.binds.cancel')}
			</button>
			<button class="small no-margin" onclick={resetAll}>
				<i>restart_alt</i>
				<span>{$_('layout.binds.reset')}</span>
			</button>
		</div>
	</div>
{:else}
	<button
		class="secondary responsive no-margin"
		disabled={!hasChanges}
		onclick={() => (confirmingReset = true)}
	>
		<i>restart_alt</i>
		<span>{$_('layout.binds.reset')}</span>
	</button>
{/if}

<style>
	.group {
		margin: 1.25rem 0 0.25rem;
	}

	.bind {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 3rem;
	}

	.bind-label {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}

	.bind-keys {
		gap: 0.25rem;
		min-width: 8.5rem;
		height: 2.5rem;
		padding: 0 0.5rem;
		border: 1px solid transparent;
		background-color: var(--surface-container-highest);
		color: var(--on-surface);
	}

	.bind-keys.recording {
		border-color: var(--primary);
		color: var(--primary);
	}

	kbd {
		min-width: 1.5rem;
		padding: 0.15rem 0.4rem;
		border: 1px solid var(--outline-variant);
		border-bottom-width: 2px;
		border-radius: 0.25rem;
		background-color: var(--surface);
		color: var(--on-surface);
		font: inherit;
		font-size: 0.8rem;
		line-height: 1.2;
		text-align: center;
	}

	.prompt {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		margin: 0.25rem 0 0.5rem;
		padding: 0.75rem;
		border-radius: var(--border-radius);
	}

	.prompt > span {
		flex: 1 1 12rem;
	}

	.prompt-actions {
		display: flex;
		gap: 0.5rem;
		margin-left: auto;
	}
</style>

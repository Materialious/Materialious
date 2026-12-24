<script lang="ts">
	import { onMount } from 'svelte';
	import { getSearchSuggestions } from '#lib/api/index';
	import { _ } from '#lib/i18n/index';
	import { combosFor, comboFromEvent } from '#lib/keybindCombo';
	import { bindAction } from '#lib/keybinds';
	import { goToSearch } from '#lib/search';
	import {
		interfaceSearchHistoryEnabled,
		interfaceSearchSuggestionsStore,
		keybindStore,
		searchHistoryStore,
		searchQueryStore
	} from '#lib/store';

	let {
		autoFocus = false,
		onCancel
	}: {
		autoFocus?: boolean;
		/** Shows a back button, for search bars that can be dismissed. */
		onCancel?: () => void;
	} = $props();

	const listId = $props.id();

	let form: HTMLFormElement;
	let input: HTMLInputElement;
	let isOpen = $state(false);
	let selectedIndex = $state(-1);
	let suggestions: string[] = $state.raw([]);

	const options = $derived.by(() => {
		if ($interfaceSearchSuggestionsStore && suggestions.length > 0) return suggestions;
		return $interfaceSearchHistoryEnabled ? $searchHistoryStore : [];
	});
	const showPanel = $derived(isOpen && options.length > 0);

	let debounceTimer: ReturnType<typeof setTimeout>;
	let suggestionRequest = 0;

	function cancelSuggestions() {
		clearTimeout(debounceTimer);
		suggestionRequest++;
	}

	function updateSuggestions() {
		cancelSuggestions();
		selectedIndex = -1;

		const value = $searchQueryStore.trim();
		if (!$interfaceSearchSuggestionsStore || !value) {
			suggestions = [];
			return;
		}

		const request = suggestionRequest;
		debounceTimer = setTimeout(async () => {
			let results: string[] = [];
			try {
				results = (await getSearchSuggestions(value)).suggestions;
			} catch (error) {
				console.error('Failed to load search suggestions', error);
			}
			if (request !== suggestionRequest) return;
			suggestions = results;
			selectedIndex = -1;
		}, 250);
	}

	function open() {
		if (isOpen) return;
		isOpen = true;
		updateSuggestions();
	}

	function close() {
		cancelSuggestions();
		isOpen = false;
		selectedIndex = -1;
		// Otherwise keyboard shortcuts stay disabled, as they are while typing.
		input.blur();
	}

	function submit(value: string) {
		searchQueryStore.set(value);
		close();
		goToSearch(value);
	}

	function clear() {
		searchQueryStore.set('');
		updateSuggestions();
		input.focus();
	}

	function moveSelection(direction: 1 | -1) {
		// -1 is the text field itself.
		selectedIndex = Math.min(Math.max(selectedIndex + direction, -1), options.length - 1);
		document
			.getElementById(`${listId}-${selectedIndex}`)
			?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.isComposing) return;

		const combo = comboFromEvent(event);
		if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
			event.preventDefault();
			open();
			moveSelection(event.key === 'ArrowUp' ? -1 : 1);
		} else if (
			event.key === 'Escape' ||
			// Shortcuts are ignored in text fields, so the toggle is handled here.
			(combo?.includes('+') && combosFor('search', $keybindStore.search).includes(combo))
		) {
			event.preventDefault();
			close();
		}
	}

	function onfocusout(event: FocusEvent) {
		// Switching window or tab also blurs the field, but it is focused again on return.
		if (!document.hasFocus() || form.contains(event.relatedTarget as Node | null)) return;
		if (isOpen) close();
	}

	onMount(() => {
		if (autoFocus) input.focus();

		const unbind = bindAction('search', () => {
			input.focus();
			return false;
		});
		return () => {
			unbind();
			cancelSuggestions();
		};
	});

	// Android's back button closes the suggestions rather than leaving the page.
	$effect(() => {
		if (!showPanel) return;

		const handleBack = (event: Event) => {
			event.preventDefault();
			close();
		};
		window.addEventListener('materialious:back', handleBack);
		return () => window.removeEventListener('materialious:back', handleBack);
	});
</script>

<form
	bind:this={form}
	role="search"
	onsubmit={(event) => {
		event.preventDefault();
		submit(options[selectedIndex] ?? $searchQueryStore);
	}}
	{onfocusout}
>
	<div class="search-field surface-container-highest">
		{#if onCancel}
			<button
				type="button"
				class="transparent circle"
				aria-label={$_('player.controls.back')}
				onclick={() => {
					close();
					onCancel();
				}}
			>
				<i>arrow_back</i>
			</button>
		{:else}
			<i class="search-icon" aria-hidden="true">search</i>
		{/if}
		<input
			bind:this={input}
			bind:value={$searchQueryStore}
			type="text"
			role="combobox"
			enterkeyhint="search"
			autocomplete="off"
			autocapitalize="none"
			spellcheck="false"
			placeholder={$_('searchPlaceholder')}
			aria-label={$_('searchPlaceholder')}
			aria-autocomplete="list"
			aria-expanded={showPanel}
			aria-controls={listId}
			aria-activedescendant={showPanel && selectedIndex !== -1
				? `${listId}-${selectedIndex}`
				: undefined}
			onfocus={open}
			onclick={open}
			oninput={() => {
				isOpen = true;
				updateSuggestions();
			}}
			{onkeydown}
		/>
		{#if $searchQueryStore}
			<button
				type="button"
				class="transparent circle"
				aria-label={$_('player.pauseTimerClear')}
				onclick={clear}
			>
				<i>close</i>
			</button>
		{/if}
	</div>

	{#if showPanel}
		<!-- Pressing a row must not take focus from the field, as that closes the panel. -->
		<div
			id={listId}
			class="search-panel surface-container"
			role="listbox"
			tabindex="-1"
			aria-label={$_('searchPlaceholder')}
			onmousedown={(event) => event.preventDefault()}
		>
			{#each options as option, index (index)}
				<button
					type="button"
					id={`${listId}-${index}`}
					class={[
						'option responsive',
						index === selectedIndex ? 'primary' : 'surface-container-highest'
					]}
					role="option"
					aria-selected={index === selectedIndex}
					tabindex="-1"
					onclick={() => submit(option)}
				>
					<span>{option}</span>
				</button>
			{/each}
		</div>
	{/if}
</form>

<style>
	form {
		position: relative;
		/* Leaves room for the navigation and toolbar buttons on narrower windows. */
		inline-size: clamp(10rem, 100vw - 32rem, 31.25rem);
		margin: 0;
		text-align: start;
	}

	.search-field {
		display: flex;
		align-items: center;
		block-size: 3rem;
		border-radius: var(--border-radius);
	}

	.search-field:focus-within {
		/* Not an outline: BeerCSS makes the buttons inside inherit it. */
		box-shadow: inset 0 0 0 0.125rem var(--primary);
	}

	.search-field button {
		flex: none;
		margin: 0 0.25rem;
	}

	.search-icon {
		flex: none;
		margin-inline: 0.75rem;
	}

	input {
		flex: 1;
		min-inline-size: 0;
		block-size: 100%;
		padding: 0;
		border: none;
		outline: none;
		background: none;
		color: inherit;
		caret-color: var(--primary);
		font-family: inherit;
		/* Anything smaller makes iOS zoom in on focus. */
		font-size: 1rem;
		text-overflow: ellipsis;
	}

	.search-panel {
		position: absolute;
		inset-block-start: calc(100% + 0.5rem);
		inset-inline-end: 0;
		z-index: 100;
		box-sizing: border-box;
		inline-size: 100%;
		min-inline-size: 20rem;
		/* Half the screen stays clear of on-screen keyboards. */
		max-block-size: min(50dvh, 30rem);
		padding: 0.75rem;
		overflow: hidden auto;
		overscroll-behavior: contain;
		border-radius: var(--border-radius);
		box-shadow: var(--elevate2);
	}

	/* Not an outline, as in global.css: BeerCSS makes the options inside inherit it. */
	:global(.amoled) .search-panel {
		border: 1px solid var(--outline-variant);
	}

	/* Matches PopupItem. */
	.option {
		display: flex;
		box-sizing: border-box;
		block-size: auto;
		min-block-size: 3rem;
		margin: 0;
		padding: 0.5rem 0.75rem;
		justify-content: flex-start;
		text-align: start;
		font-weight: normal;
	}

	.option + .option {
		margin-block-start: 0.25rem;
	}

	.option span {
		flex: 1;
		min-inline-size: 0;
		white-space: normal;
		overflow-wrap: anywhere;
	}

	/* The panel outgrows the field here, so extend it away from the side navigation. */
	@media only screen and (max-width: 850px) {
		.search-panel {
			inset-inline: 0 auto;
		}
	}

	@media only screen and (max-width: 600px) {
		form {
			inline-size: 100%;
		}

		.search-panel {
			min-inline-size: 0;
			padding: 0.5rem;
		}
	}
</style>

<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		icon,
		value,
		selected = false,
		loading = false,
		disabled = false,
		opensView = false,
		onclick,
		children
	}: {
		icon?: string;
		/** Current value, shown at the end of the row. */
		value?: string;
		selected?: boolean;
		loading?: boolean;
		disabled?: boolean;
		/** The row leads to a nested view. */
		opensView?: boolean;
		onclick: () => void;
		children: Snippet;
	} = $props();
</script>

<button
	type="button"
	class={['responsive', selected ? 'primary' : 'surface-container-highest']}
	aria-pressed={selected || undefined}
	{disabled}
	{onclick}
>
	{#if loading}
		<progress class="circle small"></progress>
	{:else if icon}
		<i>{icon}</i>
	{/if}
	<span class="label">{@render children()}</span>
	{#if value}<span class="value">{value}</span>{/if}
	{#if opensView}
		<i>chevron_right</i>
	{:else if selected}
		<i>check</i>
	{/if}
</button>

<style>
	button {
		/* Not inline: thumbnail menus force `white-space: nowrap` on everything inside them. */
		display: flex;
		box-sizing: border-box;
		block-size: auto;
		min-block-size: 3rem;
		margin: 0;
		padding: 0.5rem 0.75rem;
		gap: 0.75rem;
		justify-content: flex-start;
		text-align: start;
		font-weight: normal;
	}

	/* Rows are always listed one after another. */
	button + :global(button),
	:global(button) + button {
		margin-block-start: 0.25rem;
	}

	i,
	progress {
		flex: none;
	}

	progress {
		inline-size: 1.5rem;
		block-size: 1.5rem;
		color: inherit;
	}

	.label {
		flex: 1 1 auto;
		min-inline-size: 0;
		white-space: normal;
		overflow-wrap: anywhere;
	}

	.value {
		flex: 0 1 auto;
		max-inline-size: 55%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		opacity: 0.75;
	}
</style>

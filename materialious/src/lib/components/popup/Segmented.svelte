<script lang="ts" generics="T">
	let {
		label,
		options,
		value = $bindable()
	}: {
		label: string;
		options: readonly { value: T; label: string; icon?: string }[];
		value: T;
	} = $props();
</script>

<nav class="no-wrap no-margin" aria-label={label}>
	{#each options as option (option.value)}
		<button
			type="button"
			class={['max', value === option.value ? 'primary' : 'surface-container-highest']}
			aria-pressed={value === option.value}
			onclick={() => (value = option.value)}
		>
			{#if option.icon}<i class="small">{option.icon}</i>{/if}
			<span>{option.label}</span>
		</button>
	{/each}
</nav>

<style>
	nav {
		inline-size: 100%;
		gap: 0.25rem;
	}

	button {
		min-inline-size: 0;
		margin: 0;
		padding-inline: 0.5rem;
	}

	span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>

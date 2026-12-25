<script lang="ts">
	import { allCategories, uncategorised } from '#lib/categories';
	import { categoriesStore } from '#lib/categoryStore';
	import { _ } from '#lib/i18n/index';

	let { selected, onselect }: { selected: string; onselect: (id: string) => void } = $props();

	let options = $derived([
		{ id: allCategories, name: $_('categories.all') },
		...$categoriesStore,
		{ id: uncategorised, name: $_('categories.uncategorised') }
	]);
</script>

<nav class="category-tabs no-wrap" aria-label={$_('categories.title')}>
	{#each options as option (option.id)}
		<button
			type="button"
			class={['small', selected === option.id ? 'primary' : 'surface-container-highest']}
			aria-pressed={selected === option.id}
			onclick={() => onselect(option.id)}
		>
			{option.name}
		</button>
	{/each}
</nav>

<style>
	.category-tabs {
		gap: 0.5rem;
		/* Leaves room for the focus outline, which scrolling would otherwise clip. */
		padding: 0.25rem;
		overflow-x: auto;
		scrollbar-width: thin;
	}

	button {
		flex: none;
		margin: 0;
	}
</style>

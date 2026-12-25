<script lang="ts">
	import CategoryNameForm from '#lib/components/categories/CategoryNameForm.svelte';
	import PopupItem from '#lib/components/popup/PopupItem.svelte';
	import { categoriesStore, createCategory, setInCategory } from '#lib/categoryStore';
	import type { ChannelCategory } from '#lib/dexie';
	import { _ } from '#lib/i18n/index';

	let {
		channelIds,
		creating = $bindable(false)
	}: {
		channelIds: string[];
		/** Naming a new category, a nested view the surrounding popup can go back from. */
		creating?: boolean;
	} = $props();

	let failed = $state(false);

	function includesAll(category: ChannelCategory): boolean {
		return channelIds.every((channelId) => category.channelIds.includes(channelId));
	}

	async function toggle(category: ChannelCategory) {
		failed = false;
		try {
			await setInCategory(category.id, channelIds, !includesAll(category));
		} catch (error) {
			console.error('Failed to update category', error);
			failed = true;
		}
	}

	async function create(name: string) {
		await createCategory(name, channelIds);
		creating = false;
	}
</script>

{#if creating}
	<CategoryNameForm submitLabel={$_('create')} onsave={create} />
{:else}
	{#if failed}<p role="alert" class="error-text">{$_('categories.updateFailed')}</p>{/if}
	{#each $categoriesStore as category (category.id)}
		<PopupItem icon="label" selected={includesAll(category)} onclick={() => toggle(category)}>
			{category.name}
		</PopupItem>
	{/each}
	<PopupItem icon="add" opensView onclick={() => (creating = true)}>
		{$_('categories.new')}
	</PopupItem>
{/if}

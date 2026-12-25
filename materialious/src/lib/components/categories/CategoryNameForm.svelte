<script lang="ts">
	import { checkCategoryName, maxCategoryNameLength } from '#lib/categories';
	import { categoriesStore } from '#lib/categoryStore';
	import { _ } from '#lib/i18n/index';

	let {
		categoryId,
		initialName = '',
		submitLabel,
		onsave
	}: {
		/** The category being renamed, which may keep its own name. */
		categoryId?: string;
		initialName?: string;
		submitLabel: string;
		onsave: (name: string) => Promise<unknown>;
	} = $props();

	const inputId = $props.id();

	let name = $derived(initialName);
	let saving = $state(false);
	let failed = $state(false);
	let problem = $derived(checkCategoryName(name, $categoriesStore, categoryId));

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (saving || problem) return;
		saving = true;
		failed = false;
		try {
			await onsave(name);
			name = initialName;
		} catch (error) {
			console.error('Failed to save category', error);
			failed = true;
		} finally {
			saving = false;
		}
	}
</script>

<form onsubmit={save}>
	<div class="field label border">
		<input
			id={inputId}
			type="text"
			autocomplete="off"
			placeholder=" "
			maxlength={maxCategoryNameLength}
			bind:value={name}
		/>
		<label for={inputId}>{$_('categories.name')}</label>
	</div>
	{#if !saving && (problem === 'taken' || failed)}
		<p role="alert" class="error-text">
			{failed ? $_('categories.updateFailed') : $_('categories.nameTaken')}
		</p>
	{/if}
	<nav class="right-align">
		<button type="submit" disabled={saving || problem !== null}>{submitLabel}</button>
	</nav>
</form>

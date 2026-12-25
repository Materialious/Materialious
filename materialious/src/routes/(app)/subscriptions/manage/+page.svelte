<script lang="ts">
	import { resolve } from '$app/paths';
	import { deleteUnsubscribe } from '#lib/api/index';
	import Fuse from 'fuse.js';
	import { _ } from '#lib/i18n/index';
	import NoResults from '#lib/components/NoResults.svelte';
	import AuthorAvatar from '#lib/components/AuthorAvatar.svelte';
	import { filterByCategory, resolveSelectedCategory, allCategories } from '#lib/categories';
	import { categoriesStore, deleteCategory, renameCategory } from '#lib/categoryStore';
	import CategoryNameForm from '#lib/components/categories/CategoryNameForm.svelte';
	import CategoryPicker from '#lib/components/categories/CategoryPicker.svelte';
	import CategoryTabs from '#lib/components/categories/CategoryTabs.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Popup from '#lib/components/popup/Popup.svelte';
	import { moveTvFocus } from '#lib/tvFocus';
	import { SvelteSet } from 'svelte/reactivity';
	import { addToast } from '#lib/components/Toast.svelte';
	import { subscriptionProviderLabel } from '#lib/subscriptionAccounts';
	import type { SubscriptionProvider } from '#lib/accountProviders';

	let { data } = $props();
	let pageElement: HTMLElement | undefined = $state();

	let subscriptions = $state(structuredClone(data.subscriptions));

	let search: string = $state('');
	let multipleActions = $state(false);
	const selectedIds = new SvelteSet<string>();
	let chosenCategory = $state(allCategories);
	let categoryId = $derived(resolveSelectedCategory($categoriesStore, chosenCategory));
	let category = $derived($categoriesStore.find(({ id }) => id === categoryId));
	let shownSubscriptions = $derived(filterByCategory(subscriptions, $categoriesStore, categoryId));
	let categoryPicker: CategoryPicker | undefined = $state();
	let categoryPopup: Popup | undefined = $state();
	let categoryAction: 'rename' | 'delete' = $state('rename');

	// Only what is on screen, so bulk actions never touch a hidden channel.
	let selectedSubscriptions = $derived(
		shownSubscriptions.filter((sub) => selectedIds.has(sub.authorId))
	);

	const fuse = new Fuse(data.subscriptions, {
		keys: ['author']
	});

	function selectCategory(id: string) {
		chosenCategory = id;
		clearSelection();
	}

	function openCategoryPopup(action: typeof categoryAction, event: MouseEvent) {
		categoryAction = action;
		categoryPopup?.show(event.currentTarget as HTMLElement);
	}

	async function saveCategoryName(name: string) {
		if (category) await renameCategory(category.id, name);
		categoryPopup?.close();
	}

	async function removeCategory() {
		if (!category) return;
		try {
			await deleteCategory(category.id);
			categoryPopup?.close();
		} catch {
			addToast({ data: { text: $_('categories.updateFailed'), icon: 'error' } });
		}
	}

	function searchSubs() {
		if (search === '') {
			subscriptions = structuredClone(data.subscriptions);
		} else {
			subscriptions = fuse.search(search).map((item) => item.item);
		}
	}

	function reportFailedAccounts(providers: Iterable<SubscriptionProvider>) {
		for (const provider of new Set(providers)) {
			const account = subscriptionProviderLabel(provider, $_);
			addToast({
				data: { text: $_('subscriptionAccounts.updateFailed', { account }), icon: 'error' }
			});
		}
	}

	async function unsubscribe(authorId: string) {
		try {
			reportFailedAccounts(await deleteUnsubscribe(authorId));
			subscriptions = subscriptions.filter((item) => {
				return item.authorId !== authorId;
			});
		} catch {
			addToast({ data: { text: $_('unsubscribeFailed'), icon: 'error' } });
		}
	}

	function toggleSelection(authorId: string) {
		if (selectedIds.has(authorId)) selectedIds.delete(authorId);
		else selectedIds.add(authorId);
	}

	function clearSelection() {
		selectedIds.clear();
	}

	function handleCardClick(event: MouseEvent, authorId: string) {
		if (!multipleActions || (event.target as HTMLElement).closest('a, button')) return;
		toggleSelection(authorId);
	}

	function handleCardKeydown(event: KeyboardEvent, authorId: string) {
		if (!multipleActions || (event.key !== 'Enter' && event.key !== ' ')) return;
		if ((event.target as HTMLElement).closest('a, button')) return;
		event.preventDefault();
		toggleSelection(authorId);
	}

	function finishSelection() {
		multipleActions = false;
		clearSelection();
	}

	async function unsubscribeSelected() {
		const results = await Promise.allSettled(
			selectedSubscriptions.map((sub) => deleteUnsubscribe(sub.authorId))
		);
		reportFailedAccounts(
			results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
		);
		if (results.some((result) => result.status === 'rejected')) {
			addToast({ data: { text: $_('unsubscribeFailed'), icon: 'error' } });
		}
		const removedIds = new Set(
			results.flatMap((result, index) =>
				result.status === 'fulfilled' ? [selectedSubscriptions[index].authorId] : []
			)
		);
		subscriptions = subscriptions.filter((sub) => !removedIds.has(sub.authorId));
		finishSelection();
	}
</script>

{#if subscriptions.length > 0}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="padding"
		bind:this={pageElement}
		onkeydown={(event) => pageElement && moveTvFocus(event, pageElement, true)}
	>
		<div class="search-actions">
			<div class="field prefix fill no-margin search round">
				<i class="front">search</i><input
					bind:value={search}
					oninput={searchSubs}
					type="text"
					placeholder={$_('searchPlaceholder')}
				/>
			</div>
			<button
				class="surface-container-highest round"
				aria-label="Bulk actions"
				aria-pressed={multipleActions}
				onclick={() => {
					multipleActions = !multipleActions;
					clearSelection();
				}}
			>
				<i>checklist</i><span class="m l">Bulk actions</span>
			</button>
		</div>
		{#if $categoriesStore.length > 0}
			<div class="categories">
				<div class="category-list">
					<CategoryTabs selected={categoryId} onselect={selectCategory} />
				</div>
				{#if category}
					<nav class="category-actions">
						<button
							class="small surface-container-highest"
							aria-haspopup="dialog"
							onclick={(event) => openCategoryPopup('rename', event)}
						>
							<i>edit</i><span>{$_('categories.rename')}</span>
						</button>
						<button
							class="small surface-container-highest"
							aria-haspopup="dialog"
							onclick={(event) => openCategoryPopup('delete', event)}
						>
							<i>delete</i><span>{$_('delete')}</span>
						</button>
					</nav>
				{/if}
			</div>
		{/if}
		{#if multipleActions}
			<div class="bulk-actions surface-container" role="toolbar" aria-label="Bulk actions">
				<div class="bulk-header">
					<div class="bulk-title">
						<strong>Bulk actions</strong><span>{selectedSubscriptions.length} selected</span>
					</div>
					<button
						class="surface-container-highest"
						onclick={() => {
							const allSelected = shownSubscriptions.every((sub) => selectedIds.has(sub.authorId));
							clearSelection();
							if (!allSelected) {
								for (const sub of shownSubscriptions) selectedIds.add(sub.authorId);
							}
						}}
					>
						{shownSubscriptions.every((sub) => selectedIds.has(sub.authorId))
							? 'Deselect all'
							: 'Select all'}
					</button>
				</div>
				{#if selectedSubscriptions.length > 0}
					<div class="bulk-controls">
						{#if window.indexedDB}
							<button
								class="surface-container-highest"
								aria-haspopup="dialog"
								onclick={(event) =>
									categoryPicker?.show(
										selectedSubscriptions.map((sub) => sub.authorId),
										event.currentTarget
									)}
							>
								<i>label</i>
								{$_('categories.title')}
							</button>
						{/if}
						<button class="surface-container-highest" onclick={unsubscribeSelected}>
							<i>person_remove</i>
							Unsubscribe selected
						</button>
					</div>
				{/if}
			</div>
		{/if}
		{#each shownSubscriptions as sub (sub.authorId)}
			<article
				class:selected={multipleActions && selectedIds.has(sub.authorId)}
				class:selectable={multipleActions}
				role={multipleActions ? 'button' : undefined}
				aria-pressed={multipleActions ? selectedIds.has(sub.authorId) : undefined}
				tabindex={multipleActions ? 0 : undefined}
				onclick={(event) => handleCardClick(event, sub.authorId)}
				onkeydown={(event) => handleCardKeydown(event, sub.authorId)}
			>
				<nav>
					<AuthorAvatar author={sub.author} authorId={sub.authorId} />

					<a href={resolve('/(app)/channel/[slug]', { slug: sub.authorId })}
						><h6>
							{sub.author}
						</h6></a
					>
					<div class="max"></div>
					{#if !multipleActions}
						<div class="channel-actions">
							{#if window.indexedDB}
								<button
									class="circle surface-container-highest"
									aria-label={`${$_('categories.title')}: ${sub.author}`}
									aria-haspopup="dialog"
									onclick={(event) => categoryPicker?.show([sub.authorId], event.currentTarget)}
								>
									<i>label</i>
									<div class="tooltip">{$_('categories.title')}</div>
								</button>
							{/if}
							<button
								onclick={async () => unsubscribe(sub.authorId)}
								class="surface-container-highest">Unsubscribe</button
							>
						</div>
					{/if}
				</nav>
			</article>
		{:else}
			<EmptyState
				icon="label"
				title={$_('categories.noChannels')}
				description={$_('categories.noChannelsDescription')}
			/>
		{/each}
	</div>
{:else}
	<NoResults />
{/if}

<CategoryPicker bind:this={categoryPicker} />

<Popup
	bind:this={categoryPopup}
	title={$_(categoryAction === 'rename' ? 'categories.rename' : 'delete')}
	width="20rem"
>
	{#if categoryAction === 'delete'}
		<p>{$_('categories.deleteConfirm', { name: category?.name })}</p>
		<nav class="right-align">
			<button onclick={removeCategory}>{$_('delete')}</button>
		</nav>
	{:else}
		<CategoryNameForm
			categoryId={category?.id}
			initialName={category?.name}
			submitLabel={$_('categories.rename')}
			onsave={saveCategoryName}
		/>
	{/if}
</Popup>

<style>
	.channel-actions {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.channel-actions > button {
		margin: 0;
	}
	.categories {
		margin-block: 0.75rem;
	}
	.category-actions {
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-block-start: 0.5rem;
		padding-inline: 0.25rem;
	}
	.category-actions > button {
		margin: 0;
	}
	@media screen and (min-width: 1001px) {
		.categories {
			display: flex;
			align-items: center;
			gap: 1rem;
		}
		.category-list {
			flex: 0 1 auto;
			min-width: 0;
		}
		.category-actions {
			flex: none;
			/* BeerCSS adds a top margin to navs that follow something. */
			margin: 0 0 0 auto !important;
		}
	}
	.search-actions {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}
	.search-actions .search {
		flex: 1;
		min-width: 0;
		--_background: var(--surface-container-highest);
	}
	.search-actions > button {
		flex: 0 0 auto;
		margin: 0;
	}
	.bulk-actions {
		margin: 0.5rem 0 1rem;
		padding: 1rem;
		border-radius: 1rem;
	}
	.bulk-header,
	.bulk-title,
	.bulk-controls {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
	}
	.bulk-header {
		justify-content: space-between;
	}
	.bulk-title span {
		font-size: 0.9em;
		opacity: 0.75;
	}
	.bulk-controls {
		margin-top: 0.75rem;
	}
	article.selected {
		border: 2px solid var(--primary);
	}
	article.selectable {
		cursor: pointer;
	}
	@media screen and (max-width: 590px) {
		.search-actions {
			gap: 0.5rem;
		}
		.search-actions > button span {
			display: none;
		}
		article nav {
			flex-direction: column;
		}
	}
</style>

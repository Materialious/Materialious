<script lang="ts">
	import { isPopularAvailable } from '#lib/backend';
	import {
		getHomeSections,
		homeSectionLayouts,
		MAX_GRID_ROWS,
		moveHomeSection,
		type HomeSection,
		type HomeSectionId
	} from '#lib/homeSections';
	import { _ } from '#lib/i18n/index';
	import {
		homeSectionsStore,
		playerSavePlaybackPositionStore,
		watchHistoryEnabledStore
	} from '#lib/store';

	const popularAvailable = isPopularAvailable();
	const sections = $derived(getHomeSections($homeSectionsStore));
	const listed = $derived(
		sections.filter((section) => popularAvailable || section.id !== 'popular')
	);
	const historyMissing = $derived(!$watchHistoryEnabledStore || !$playerSavePlaybackPositionStore);

	// The list can be open in Settings and on home, so ids have to differ.
	const uid = $props.id();

	function setMaxRows(id: HomeSectionId, input: HTMLInputElement) {
		const rows = Math.round(input.valueAsNumber);
		// Empty means automatic.
		const maxRows = Number.isNaN(rows) ? undefined : Math.min(MAX_GRID_ROWS, Math.max(1, rows));
		input.value = maxRows === undefined ? '' : String(maxRows);
		update(id, { maxRows });
	}

	const layoutIcons = { spotlight: 'featured_video', row: 'view_carousel', grid: 'grid_view' };

	function update(id: HomeSectionId, change: Partial<HomeSection>) {
		homeSectionsStore.set(
			sections.map((section) => (section.id === id ? { ...section, ...change } : section))
		);
	}

	function move(id: HomeSectionId, direction: -1 | 1) {
		homeSectionsStore.set(moveHomeSection(sections, id, direction, popularAvailable));
	}
</script>

<ul class="sections">
	{#each listed as section, index (section.id)}
		{@const name = $_(`home.${section.id}`)}
		<li class="surface-container-low">
			<div class="heading">
				<div class="name">{name}</div>
				<!-- Not disabled at the ends, which would drop focus from the button being pressed. -->
				<button
					type="button"
					class="circle transparent"
					aria-label={$_('home.moveUp', { section: name })}
					aria-disabled={index === 0}
					onclick={() => move(section.id, -1)}
				>
					<i>keyboard_arrow_up</i>
				</button>
				<button
					type="button"
					class="circle transparent"
					aria-label={$_('home.moveDown', { section: name })}
					aria-disabled={index === listed.length - 1}
					onclick={() => move(section.id, 1)}
				>
					<i>keyboard_arrow_down</i>
				</button>
				<label class="switch">
					<input
						type="checkbox"
						role="switch"
						aria-label={$_('home.show', { section: name })}
						checked={section.enabled}
						onchange={() => update(section.id, { enabled: !section.enabled })}
					/>
					<span></span>
				</label>
			</div>
			{#if section.id === 'continueWatching' && historyMissing}
				<small>{$_('home.needsHistory')}</small>
			{/if}
			{#if section.enabled}
				<div class="layouts" role="group" aria-label={$_('home.layout', { section: name })}>
					{#each homeSectionLayouts as layout (layout)}
						<button
							type="button"
							class="small"
							class:surface-container-highest={section.layout !== layout}
							aria-pressed={section.layout === layout}
							onclick={() => update(section.id, { layout })}
						>
							<i>{layoutIcons[layout]}</i><span>{$_(`home.${layout}`)}</span>
						</button>
					{/each}
				</div>
				{#if section.layout === 'grid'}
					<div class="field label surface-container-highest">
						<input
							id="{uid}-{section.id}-rows"
							type="number"
							min="1"
							max={MAX_GRID_ROWS}
							step="1"
							inputmode="numeric"
							placeholder={$_('home.maxRowsAuto')}
							value={section.maxRows ?? ''}
							onchange={(event) => setMaxRows(section.id, event.currentTarget)}
						/>
						<label class="active" for="{uid}-{section.id}-rows">{$_('home.maxRows')}</label>
					</div>
				{/if}
			{/if}
		</li>
	{/each}
</ul>

<style>
	.sections {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		list-style: none;
		margin: 0;
		padding: 0;
	}

	li {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: 0.5rem;
		padding: 0.5rem 1rem;
		border-radius: var(--border-radius);
	}

	.heading {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.name {
		flex: 1;
		min-width: 0;
	}

	.layouts {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		padding-bottom: 0.25rem;
	}

	button {
		flex-shrink: 0;
		margin: 0;
	}

	button[aria-disabled='true'] {
		opacity: 0.4;
	}
</style>

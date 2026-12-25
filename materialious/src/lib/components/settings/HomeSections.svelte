<script lang="ts">
	import { isPopularAvailable } from '#lib/backend';
	import { getHomeSections, moveHomeSection, type HomeSectionId } from '#lib/homeSections';
	import { _ } from '#lib/i18n/index';
	import {
		homeSectionsStore,
		playerSavePlaybackPositionStore,
		watchHistoryEnabledStore
	} from '#lib/store';

	const popularAvailable = isPopularAvailable();
	const sections = $derived(getHomeSections($homeSectionsStore, popularAvailable));
	const listed = $derived(
		sections.filter((section) => popularAvailable || section.id !== 'popular')
	);
	const historyMissing = $derived(!$watchHistoryEnabledStore || !$playerSavePlaybackPositionStore);

	function toggle(id: HomeSectionId) {
		homeSectionsStore.set(
			sections.map((section) =>
				section.id === id ? { ...section, enabled: !section.enabled } : section
			)
		);
	}

	function move(id: HomeSectionId, direction: -1 | 1) {
		homeSectionsStore.set(moveHomeSection(sections, id, direction, popularAvailable));
	}
</script>

<p>{$_('home.sectionsDescription')}</p>

<ul class="sections">
	{#each listed as section, index (section.id)}
		{@const name = $_(`home.${section.id}`)}
		<li>
			<div class="name">
				<div>{name}</div>
				{#if section.id === 'continueWatching' && historyMissing}
					<small>{$_('home.needsHistory')}</small>
				{/if}
			</div>
			<!-- Not disabled at the ends, which would drop focus from the button being pressed. -->
			<button
				type="button"
				class="circle transparent"
				aria-label={$_('home.moveUp', { section: name })}
				aria-disabled={index === 0}
				onclick={() => move(section.id, -1)}
			>
				<i>arrow_upward</i>
			</button>
			<button
				type="button"
				class="circle transparent"
				aria-label={$_('home.moveDown', { section: name })}
				aria-disabled={index === listed.length - 1}
				onclick={() => move(section.id, 1)}
			>
				<i>arrow_downward</i>
			</button>
			<label class="switch">
				<input
					type="checkbox"
					role="switch"
					aria-label={$_('home.show', { section: name })}
					checked={section.enabled}
					onchange={() => toggle(section.id)}
				/>
				<span></span>
			</label>
		</li>
	{/each}
</ul>

<style>
	.sections {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	li {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.25rem 0;
	}

	.name {
		flex: 1;
		min-width: 0;
	}

	button {
		flex-shrink: 0;
		margin: 0;
	}

	button[aria-disabled='true'] {
		opacity: 0.4;
	}
</style>

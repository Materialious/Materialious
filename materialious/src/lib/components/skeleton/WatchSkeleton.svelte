<script lang="ts">
	import { playerIsInWindowFullscreen, playerTheatreModeIsActive } from '#lib/store';
	import AuthorSkeleton from './AuthorSkeleton.svelte';
	import RecommendedSkeleton from './RecommendedSkeleton.svelte';
	import Skeleton from './Skeleton.svelte';

	// The layout renders the player above the watch page, so only stand in for
	// it while the layout isn't showing one yet.
	let { showPlayer = false }: { showPlayer?: boolean } = $props();

	const wide = $derived($playerTheatreModeIsActive || $playerIsInWindowFullscreen);
</script>

<div class="grid no-padding" aria-busy="true">
	<div class={['s12', 'm12', wide ? 'l12' : 'l9']}>
		{#if showPlayer}
			<div class="player"></div>
		{/if}

		<Skeleton width="65%" height="2rem" />

		<div class="meta">
			<AuthorSkeleton />
			<div class="actions">
				<Skeleton width="8rem" height="2.5rem" />
				{#each { length: 5 }, index (index)}
					<Skeleton width="3rem" height="2.5rem" />
				{/each}
			</div>
		</div>

		<article class="border"><Skeleton width="14rem" height="1.5rem" /></article>
		<article class="border"><Skeleton width="9rem" height="1.5rem" /></article>
	</div>
	{#if !wide}
		<div class="s12 m12 l3 recommended" class:beside-player={!showPlayer}>
			<RecommendedSkeleton />
		</div>
	{/if}
</div>

<style>
	.player {
		aspect-ratio: 16 / 9;
		width: 100%;
		max-width: calc(80vh * 16 / 9);
		max-height: 80vh;
		margin: 0 auto 10px;
		background-color: black;
	}

	.meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1rem;
		margin-block: 0.5rem;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		padding-block: 0.3em;
	}

	.beside-player {
		margin-top: calc(var(--video-player-height) * -1);
	}

	@media only screen and (max-width: 993px) {
		.beside-player {
			margin-top: 0;
		}
	}
</style>

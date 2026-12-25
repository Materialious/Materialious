<script lang="ts">
	import Skeleton from '#lib/components/skeleton/Skeleton.svelte';

	/** About as tall as the section, so the ones below stay in place. */
	let { spotlight = false }: { spotlight?: boolean } = $props();
</script>

<div class="placeholder" aria-busy="true">
	{#if spotlight}
		<div class="lead"><Skeleton height="100%" /></div>
	{:else}
		{#each { length: 6 }, index (index)}
			<article class="no-padding border">
				<Skeleton aspectRatio="16 / 9" radius="0" />
				<div class="details">
					<Skeleton width="85%" />
					<Skeleton width="50%" height="0.8em" />
				</div>
			</article>
		{/each}
	{/if}
</div>

<style>
	.placeholder {
		display: flex;
		gap: 1rem;
		padding: 0.75rem 1rem;
		overflow: hidden;
	}

	.lead {
		width: 100%;
		height: min(38vw, 60dvh);
		min-height: 13rem;
	}

	article {
		flex: 0 0 clamp(15rem, 19%, 20rem);
		height: 15rem;
		/* BeerCSS adds a top margin to cards that follow another. */
		margin: 0 !important;
		overflow: hidden;
	}

	.details {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		padding: 0.75rem 1rem;
	}
</style>

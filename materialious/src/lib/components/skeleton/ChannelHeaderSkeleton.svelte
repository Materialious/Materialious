<script lang="ts">
	import AuthorSkeleton from './AuthorSkeleton.svelte';
	import Skeleton from './Skeleton.svelte';
</script>

<div class="padding" aria-busy="true">
	<Skeleton aspectRatio="6 / 1" />
	<div class="description">
		<AuthorSkeleton />
		<Skeleton width="60vw" />
		<Skeleton width="45vw" />
	</div>
	<div class="row-skeleton">
		{#each { length: 4 }, index (index)}
			<Skeleton width="6rem" height="2.5rem" />
		{/each}
	</div>
	<div class="row-skeleton">
		<Skeleton width="16rem" height="2.5rem" />
	</div>
</div>

<style>
	.description {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		padding: 1em 0;
	}

	.row-skeleton {
		display: flex;
		gap: 1rem;
		margin: 0.5rem 0 1rem;
	}
</style>

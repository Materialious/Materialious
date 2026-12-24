<script lang="ts">
	import GridSkeleton from './GridSkeleton.svelte';
	import Skeleton from './Skeleton.svelte';
</script>

<article class="border padding" aria-busy="true">
	<div class="header">
		<div class="buttons">
			<Skeleton width="3.5rem" height="3.5rem" />
			<Skeleton width="3.5rem" height="3.5rem" />
		</div>
		<Skeleton width="50%" height="2.5rem" />
		<Skeleton width="12rem" />
		<div class="divider"></div>
		<Skeleton width="80%" />
		<Skeleton width="60%" />
	</div>
</article>

<div class="space"></div>

<GridSkeleton />

<style>
	.header {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.buttons {
		display: flex;
		gap: 1rem;
	}
</style>

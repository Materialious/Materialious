<script lang="ts">
	import Skeleton from './Skeleton.svelte';
</script>

<div class="author">
	<Skeleton width="2.5rem" height="2.5rem" radius="50%" />
	<div class="lines">
		<Skeleton width="8rem" />
		<Skeleton width="5rem" height="0.8em" />
	</div>
	<Skeleton width="6rem" height="2.5rem" />
</div>

<style>
	.author {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}

	.lines {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}
</style>

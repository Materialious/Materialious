<script lang="ts">
	import Skeleton from './Skeleton.svelte';

	let { count = 8 }: { count?: number } = $props();
</script>

{#each { length: count }, index (index)}
	<article class="no-padding border recommended-item" aria-busy="true">
		<div class="thumbnail">
			<Skeleton aspectRatio="16 / 9" radius="0" />
		</div>
		<div class="details">
			<Skeleton width="90%" />
			<Skeleton width="60%" />
			<Skeleton width="40%" height="0.8em" />
		</div>
	</article>
{/each}

<style>
	/* Mirrors the sideways VideoThumbnail, which drops its text on narrower screens. */
	.recommended-item {
		display: flex;
		overflow: hidden;
	}

	.thumbnail {
		width: 200px;
		flex-shrink: 0;
	}

	.details {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.5rem;
		min-width: 0;
		padding: 0.5em 1em;
	}

	@media screen and (max-width: 1800px) {
		.thumbnail {
			width: 100%;
		}

		.details {
			display: none;
		}
	}
</style>

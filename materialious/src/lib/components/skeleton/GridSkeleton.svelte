<script lang="ts">
	import ContentColumn from '#lib/components/layout/ContentColumn.svelte';
	import { isAndroidTv, isMobile } from '#lib/utils';
	import Skeleton from './Skeleton.svelte';

	interface Props {
		count?: number;
		avatar?: boolean;
	}

	let { count = isAndroidTv() ? 9 : 18, avatar = true }: Props = $props();
</script>

<div class:item-container={!isMobile() || isAndroidTv()} aria-busy="true">
	<div class="grid">
		{#each { length: count }, index (index)}
			<ContentColumn>
				<article class="no-padding border" style="height: 100%;">
					<Skeleton aspectRatio="16 / 9" radius="0" />
					<div class="details">
						<Skeleton width="85%" />
						<div class="author">
							{#if avatar && !isAndroidTv()}
								<Skeleton width="2.5rem" height="2.5rem" radius="50%" />
							{/if}
							<div class="lines">
								<Skeleton width="50%" height="0.8em" />
								<Skeleton width="70%" height="0.8em" />
							</div>
						</div>
					</div>
				</article>
			</ContentColumn>
		{/each}
	</div>
</div>

<style>
	.item-container {
		padding: 0 1em;
	}

	.details {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		padding: 0.5em 1em 1em;
	}

	.author {
		display: flex;
		align-items: center;
		gap: 1rem;
		min-height: 2.5rem;
	}

	.lines {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.4rem;
	}
</style>

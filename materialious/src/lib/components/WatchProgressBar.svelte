<script lang="ts">
	import { watchProgressPercent } from '#lib/watchProgress';

	interface Props {
		progress: number;
		lengthSeconds: number;
		class?: string;
	}

	let { progress, lengthSeconds, class: className = '' }: Props = $props();

	const percent = $derived(watchProgressPercent({ progress, lengthSeconds }));
</script>

{#if percent !== undefined}
	<div class={['watch-progress', className]} aria-hidden="true">
		<div style:width="{percent}%"></div>
	</div>
{/if}

<style>
	.watch-progress {
		position: absolute;
		inset: auto 0 0;
		z-index: 1;
		height: 0.25rem;
		overflow: hidden;
		background: #fff6;
		pointer-events: none;
	}

	.watch-progress > div {
		height: 100%;
		background: var(--primary);
	}
</style>

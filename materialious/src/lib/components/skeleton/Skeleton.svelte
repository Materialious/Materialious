<script lang="ts">
	import { isAndroidTv } from '#lib/utils';

	interface Props {
		width?: string;
		height?: string;
		radius?: string;
		aspectRatio?: string;
	}

	let {
		width = '100%',
		height = '1em',
		radius = 'var(--border-radius)',
		aspectRatio
	}: Props = $props();
</script>

<span
	class="skeleton"
	class:pulse={!isAndroidTv()}
	aria-hidden="true"
	style:width
	style:height={aspectRatio ? 'auto' : height}
	style:border-radius={radius}
	style:aspect-ratio={aspectRatio}
></span>

<style>
	.skeleton {
		display: block;
		max-width: 100%;
		background-color: var(--surface-container-highest);
	}

	/* Dozens of animated blocks are too heavy for TV hardware, so they stay still there. */
	.pulse {
		animation: pulse 1.6s ease-in-out infinite;
	}

	@keyframes pulse {
		50% {
			opacity: 0.45;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.pulse {
			animation: none;
		}
	}
</style>

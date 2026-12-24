<script lang="ts">
	import { _ } from '#lib/i18n/index';
</script>

<article class="border unavailable" role="status">
	<div class="stack" aria-hidden="true">
		<div class="card back"></div>
		<div class="card middle"></div>
		<div class="card front"><i class="extra">videocam_off</i></div>
	</div>
	<p class="bold no-margin">{$_('recommendedUnavailable.title')}</p>
	<p class="no-margin hint">{$_('recommendedUnavailable.hint')}</p>
</article>

<style>
	.unavailable {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
		padding: 2rem 1rem;
		text-align: center;
	}

	/* A fanned pile of blank thumbnails. */
	.stack {
		position: relative;
		width: min(11rem, 70%);
		aspect-ratio: 16 / 9;
		margin-bottom: 1.25rem;
	}

	.card {
		position: absolute;
		inset: 0;
		border-radius: var(--border-radius);
		background-color: var(--secondary-container);
	}

	.back {
		opacity: 0.35;
		transform: rotate(-9deg);
	}

	.middle {
		opacity: 0.6;
		transform: rotate(6deg);
	}

	.front {
		display: flex;
		align-items: center;
		justify-content: center;
		color: var(--on-secondary-container);
	}

	.hint {
		font-size: 0.9em;
		opacity: 0.75;
	}
</style>

<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import type { ThemeColors } from '#lib/theme/index';
	import { hasAmoledSurfaces } from '#lib/theme/amoled';

	interface Props {
		colors: ThemeColors;
		borderRadius: number;
	}

	let { colors, borderRadius }: Props = $props();

	let style = $derived(
		[...Object.entries(colors), ['--border-radius', `${borderRadius}rem`]]
			.map(([key, value]) => `${key}:${value}`)
			.join(';')
	);

	const recommended = [
		{ length: '12:04', image: 'linear-gradient(150deg, #f2a65a, #a8456b 55%, #3b2a5c)' },
		{ length: '3:48', image: 'linear-gradient(150deg, #8fd3c1, #2f7f93 55%, #17324d)' }
	];
</script>

<!-- An example of the watch page. Colors set here only reach the example, so the theme on screen
     stays as it is. Class names are prefixed as BeerCSS styles common ones such as `page`. -->
<div class={['example', { outlined: hasAmoledSurfaces(colors) }]} {style} aria-hidden="true">
	<div class="example-bar">
		<i>menu</i>
		<span class="example-search"><i>search</i>{$_('layout.theme.preview.search')}</span>
		<i>notifications</i>
	</div>

	<div class="example-watch">
		<div class="example-player">
			<i class="example-scene">landscape</i>
			<div class="example-controls">
				<div class="example-timeline"><span></span></div>
				<div class="example-control-row">
					<span class="example-control"><i>pause</i></span>
					<span class="example-control"><i>volume_up</i></span>
					<span class="example-control example-time">4:12 / 9:36</span>
					<span class="example-control"><i>settings</i></span>
					<span class="example-control"><i>fullscreen</i></span>
				</div>
			</div>
		</div>

		<strong class="example-title">{$_('layout.theme.preview.video')}</strong>

		<div class="example-channel">
			<span class="example-avatar"><i>person</i></span>
			<span class="example-names">
				<span>{$_('layout.theme.preview.channel')}</span>
				<small>{$_('layout.theme.preview.subscribers')}</small>
			</span>
		</div>
		<div class="example-buttons">
			<span class="example-button accent">{$_('layout.theme.preview.subscribe')}</span>
			<span class="example-button"><i>thumb_up</i>8K</span>
			<span class="example-button"><i>share</i></span>
		</div>
	</div>

	<div class="example-recommended">
		{#each recommended as { length, image } (length)}
			<div class="example-card">
				<div class="example-thumbnail" style:background={image}>
					<span class="example-length">{length}</span>
				</div>
				<div class="example-details">
					<strong>{$_('layout.theme.preview.video')}</strong>
					<span>{$_('layout.theme.preview.channel')}</span>
					<small>{$_('layout.theme.preview.views')}</small>
				</div>
			</div>
		{/each}
	</div>
</div>

<style>
	.example {
		display: grid;
		overflow: hidden;
		grid-template-columns: 1.9fr 1fr;
		gap: 0.75rem;
		padding: 0.75rem;
		border: 1px solid var(--outline-variant);
		border-radius: var(--border-radius);
		background-color: var(--surface);
		color: var(--on-surface);
		font-size: 0.8rem;
		line-height: 1.35;
		user-select: none;
	}

	.example i {
		color: inherit;
		font-size: 1.1rem;
	}

	.example small {
		color: var(--on-surface-variant);
		font-size: 0.7rem;
	}

	.example-bar {
		display: flex;
		grid-column: 1 / -1;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		margin: -0.75rem -0.75rem 0;
		padding: 0.5rem 0.75rem;
		background-color: var(--surface-container);
	}

	.example-search {
		display: flex;
		flex: 0 1 60%;
		align-items: center;
		gap: 0.4rem;
		padding: 0.3rem 0.6rem;
		border-radius: var(--border-radius);
		background-color: var(--surface-container-highest);
		color: var(--on-surface-variant);
	}

	.example-watch {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		min-width: 0;
	}

	.example-player {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		overflow: hidden;
		aspect-ratio: 16 / 9;
		border-radius: var(--border-radius);
		background: linear-gradient(160deg, #4b7ba6, #1c2c40 60%, #0d1218);
		color: #fff;
	}

	.example .example-scene {
		margin-bottom: 2.5rem;
		--_size: 3.5rem;
		font-size: 3.5rem;
		opacity: 0.35;
	}

	.example-controls {
		position: absolute;
		right: 0.5rem;
		bottom: 0.5rem;
		left: 0.5rem;
	}

	.example-timeline {
		overflow: hidden;
		height: 0.6rem;
		margin-bottom: 0.4rem;
		border-radius: 0.25rem;
		background-color: var(--secondary-container);
	}

	.example-timeline span {
		display: block;
		width: 44%;
		height: 100%;
		background-color: var(--primary);
	}

	.example-control-row {
		display: flex;
		gap: 0.3rem;
	}

	.example-control,
	.example-button {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.3rem;
		border-radius: var(--border-radius);
		background-color: var(--surface-container-highest);
		color: var(--on-surface);
		white-space: nowrap;
	}

	.example-control {
		min-width: 1.75rem;
		height: 1.75rem;
	}

	.example-time {
		margin-inline-end: auto;
		padding: 0 0.5rem;
		font-size: 0.7rem;
	}

	.example-title {
		font-size: 1rem;
	}

	.example-channel {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.example-avatar {
		display: flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: 2rem;
		height: 2rem;
		border-radius: 50%;
		background-color: var(--tertiary-container);
		color: var(--on-tertiary-container);
	}

	.example-names {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.example-buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}

	.example-button {
		height: 2rem;
		padding: 0 0.75rem;
		font-weight: 500;
	}

	.example-button.accent {
		background-color: var(--primary);
		color: var(--on-primary);
	}

	.outlined :is(.example-search, .example-control, .example-button:not(.accent)) {
		box-shadow: inset 0 0 0 1px var(--outline-variant);
	}

	.example-recommended {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		min-width: 0;
	}

	.example-card {
		overflow: hidden;
		border: 1px solid var(--outline-variant);
		border-radius: var(--border-radius);
		background-color: var(--surface-container-low);
	}

	.example-thumbnail {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		aspect-ratio: 16 / 9;
	}

	.example-length {
		position: absolute;
		right: 0.3rem;
		bottom: 0.3rem;
		padding: 0 0.3rem;
		border-radius: 0.2rem;
		background-color: #000;
		color: #fff;
		font-size: 0.65rem;
	}

	.example-details {
		display: flex;
		flex-direction: column;
		padding: 0.4rem 0.6rem 0.5rem;
	}

	.example-details > * {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>

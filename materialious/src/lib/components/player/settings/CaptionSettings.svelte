<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import Popup from '#lib/components/popup/Popup.svelte';
	import PopupItem from '#lib/components/popup/PopupItem.svelte';
	import Segmented from '#lib/components/popup/Segmented.svelte';
	import { Slider } from 'melt/builders';
	import type { VideoPlay } from '#lib/api/model';
	import {
		selectTextTrack,
		setTextTrackVisibility,
		loadingCaptionTrack
	} from '../ClosedCaptions.svelte';
	import {
		subtitleSettings,
		defaultSubtitleSettings,
		activeCaptionTrack,
		type SubtitleSettings
	} from '#lib/store';

	let { video }: { video: VideoPlay } = $props();
	let trackPopup: Popup | undefined = $state();
	let customizePopup: Popup | undefined = $state();
	let ccButton: HTMLButtonElement | undefined = $state();

	function selectTrack(url: string | null) {
		if (url === null) setTextTrackVisibility(false);
		else selectTextTrack(url);
		trackPopup?.close();
	}

	const sizeOptions = [
		{ value: 1, label: 'XS' },
		{ value: 2, label: 'S' },
		{ value: 3, label: 'M' },
		{ value: 4, label: 'L' },
		{ value: 5, label: 'XL' },
		{ value: 6, label: 'XXL' }
	] as const;

	const fontOptions = [
		{ value: 'var(--font)', label: 'Default' },
		{ value: 'Arial, sans-serif', label: 'Arial' },
		{ value: 'Verdana, sans-serif', label: 'Verdana' },
		{ value: 'Georgia, serif', label: 'Georgia' },
		{ value: 'monospace', label: 'Monospace' }
	];

	const alignmentOptions = [
		{ value: 'start', label: 'Left', icon: 'format_align_left' },
		{ value: 'center', label: 'Center', icon: 'format_align_center' },
		{ value: 'end', label: 'Right', icon: 'format_align_right' }
	] as const;

	const textShadowOptions = [
		{ value: 'none', label: 'None' },
		{ value: defaultSubtitleSettings.textShadow, label: 'Light' },
		{ value: '2px 2px 4px rgba(0,0,0,0.9)', label: 'Heavy' }
	] as const;

	const colorPresets = ['#ffffff', '#ffeb3b', '#00e5ff', '#76ff03', '#ff4081', '#ff9100'] as const;

	const backgroundPresets = [
		'rgba(0, 0, 0, 0.8)',
		'rgba(0, 0, 0, 0)',
		'rgba(30, 30, 30, 0.85)',
		'rgba(0, 0, 80, 0.8)',
		'rgba(0, 100, 0, 0.7)'
	] as const;

	function parseRgbColor(color: string, opacity: number): string {
		if (color.startsWith('#')) {
			// Convert hex -> rgba so opacity applies
			const clean = color.replace('#', '');
			const r = parseInt(clean.slice(0, 2), 16);
			const g = parseInt(clean.slice(2, 4), 16);
			const b = parseInt(clean.slice(4, 6), 16);
			return `rgba(${r}, ${g}, ${b}, ${opacity})`;
		}
		const match = color.match(/[\d.]+/g);
		if (!match || match.length < 3) return color;
		return `rgba(${match[0]}, ${match[1]}, ${match[2]}, ${opacity})`;
	}

	let fontSize = $state($subtitleSettings.fontSize);
	let fontFamily = $state(
		$subtitleSettings.fontFamily && $subtitleSettings.fontFamily !== 'inherit'
			? $subtitleSettings.fontFamily
			: 'var(--font)'
	);
	let color = $state($subtitleSettings.color);
	let backgroundColor = $state($subtitleSettings.backgroundColor);
	let backgroundColorBase = $state('#000000');
	let backgroundOpacity = $state($subtitleSettings.backgroundOpacity ?? 0.8);
	let textShadow = $state($subtitleSettings.textShadow);
	let alignment = $state<SubtitleSettings['alignment']>($subtitleSettings.alignment ?? 'center');
	let offset = $state($subtitleSettings.offset ?? 0);

	const opacitySlider = new Slider({
		min: 0,
		max: 1,
		step: 0.05,
		value: () => backgroundOpacity,
		onValueChange: (value) => {
			backgroundOpacity = value;
			applyBackground();
		}
	});

	// Extract the RGB base hex from a persisted rgba/hex background color.
	function rgbBaseOf(bg: string): string {
		if (bg.startsWith('#')) return bg;
		const match = bg.match(/[\d.]+/g);
		if (!match || match.length < 3) return '#000000';
		const toHex = (n: number) => Math.round(n).toString(16).padStart(2, '0');
		return `#${toHex(Number(match[0]))}${toHex(Number(match[1]))}${toHex(Number(match[2]))}`;
	}

	function applyBackground() {
		backgroundColor = parseRgbColor(backgroundColorBase, backgroundOpacity);
	}

	function selectBackgroundBase(base: string) {
		backgroundColorBase = rgbBaseOf(base);
		const alpha = base.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/);
		backgroundOpacity = alpha ? Number(alpha[1]) : 1;
		applyBackground();
	}

	$effect(() => {
		subtitleSettings.update((s) => ({
			...s,
			fontSize,
			fontFamily,
			color,
			backgroundColor,
			textShadow,
			alignment,
			offset,
			backgroundOpacity
		}));
	});

	function openCustomize() {
		trackPopup?.close();
		fontSize = $subtitleSettings.fontSize;
		fontFamily =
			$subtitleSettings.fontFamily && $subtitleSettings.fontFamily !== 'inherit'
				? $subtitleSettings.fontFamily
				: 'var(--font)';
		color = $subtitleSettings.color;
		backgroundColor = $subtitleSettings.backgroundColor;
		backgroundColorBase = rgbBaseOf($subtitleSettings.backgroundColor);
		backgroundOpacity = $subtitleSettings.backgroundOpacity ?? 0.8;
		textShadow = $subtitleSettings.textShadow;
		alignment = $subtitleSettings.alignment ?? 'center';
		offset = $subtitleSettings.offset ?? 0;
		customizePopup?.show();
	}

	function resetSettings() {
		fontSize = defaultSubtitleSettings.fontSize;
		fontFamily = defaultSubtitleSettings.fontFamily ?? 'var(--font)';
		color = defaultSubtitleSettings.color;
		backgroundColorBase = rgbBaseOf(defaultSubtitleSettings.backgroundColor);
		backgroundOpacity = defaultSubtitleSettings.backgroundOpacity;
		textShadow = defaultSubtitleSettings.textShadow;
		alignment = defaultSubtitleSettings.alignment ?? 'center';
		offset = defaultSubtitleSettings.offset;
		applyBackground();
	}
</script>

{#if video.captions.length > 0 && !video.liveNow}
	<button
		bind:this={ccButton}
		class="surface-container-highest"
		aria-label={$_('player.controls.subtitles')}
		aria-busy={$loadingCaptionTrack !== null}
		aria-haspopup="dialog"
		onclick={() => trackPopup?.show(ccButton)}
	>
		{#if $loadingCaptionTrack}
			<progress class="circle small cc-loading" aria-label={$_('player.controls.loadingCaptions')}
			></progress>
		{:else}
			<i>closed_caption</i>
		{/if}
	</button>

	<Popup bind:this={trackPopup} title={$_('player.controls.subtitles')} width="22rem">
		<PopupItem icon="tune" opensView onclick={openCustomize}>{$_('layout.customize')}</PopupItem>
		<hr class="small" />
		<PopupItem
			icon="closed_caption_off"
			selected={$activeCaptionTrack === null}
			onclick={() => selectTrack(null)}
		>
			{$_('player.controls.off')}
		</PopupItem>
		{#each video.captions as track (track)}
			<PopupItem
				icon="subtitles"
				loading={$loadingCaptionTrack === track.url}
				selected={$activeCaptionTrack === track.url}
				onclick={() => selectTrack(track.url)}
			>
				{track.label}
			</PopupItem>
		{/each}
	</Popup>
{/if}

<Popup bind:this={customizePopup} title={$_('layout.customize')} width="32rem">
	<div class="preview" style:text-align={alignment}>
		<span
			style:color
			style:background={backgroundColor}
			style:font-size="{14 + fontSize * 2}px"
			style:font-family={fontFamily}
			style:text-shadow={textShadow}
		>
			Hello, welcome to Materialious
		</span>
	</div>

	<div class="settings">
		<div class="wide">
			<span class="setting-label">{$_('player.controls.fontSize')}</span>
			<Segmented
				label={$_('player.controls.fontSize')}
				options={sizeOptions}
				bind:value={fontSize}
			/>
		</div>

		<div>
			<label class="setting-label" for="caption-font">{$_('player.controls.fontFamily')}</label>
			<div class="field suffix small border no-margin">
				<select id="caption-font" bind:value={fontFamily}>
					{#each fontOptions as font (font.value)}
						<option value={font.value}>{font.label}</option>
					{/each}
				</select>
				<i>arrow_drop_down</i>
			</div>
		</div>

		<div>
			<span class="setting-label">{$_('player.controls.textShadow')}</span>
			<Segmented
				label={$_('player.controls.textShadow')}
				options={textShadowOptions}
				bind:value={textShadow}
			/>
		</div>

		<div class="wide">
			<span class="setting-label">{$_('player.controls.alignment')}</span>
			<Segmented
				label={$_('player.controls.alignment')}
				options={alignmentOptions}
				bind:value={alignment}
			/>
		</div>

		<div>
			<span class="setting-label">{$_('player.controls.textColor')}</span>
			<div class="swatches">
				{#each colorPresets as presetColor (presetColor)}
					<button
						type="button"
						class={['swatch', { selected: color === presetColor }]}
						style:background={presetColor}
						onclick={() => (color = presetColor)}
						title={presetColor}
						aria-label="Text color {presetColor}"
						aria-pressed={color === presetColor}
					></button>
				{/each}
				<button type="button" class="swatch surface-container-highest">
					<i class="tiny">palette</i>
					<input type="color" aria-label={$_('player.controls.textColor')} bind:value={color} />
				</button>
			</div>
		</div>

		<div>
			<span class="setting-label">{$_('player.controls.bgColor')}</span>
			<div class="swatches">
				{#each backgroundPresets as presetBg (presetBg)}
					<button
						type="button"
						class={['swatch', { selected: presetBg === backgroundColor }]}
						style:--swatch={presetBg}
						onclick={() => selectBackgroundBase(presetBg)}
						title={presetBg}
						aria-label="Background color {presetBg}"
						aria-pressed={presetBg === backgroundColor}
					></button>
				{/each}
				<button type="button" class="swatch surface-container-highest">
					<i class="tiny">palette</i>
					<input
						type="color"
						aria-label={$_('player.controls.bgColor')}
						bind:value={backgroundColorBase}
						oninput={(event) => {
							backgroundColorBase = event.currentTarget.value;
							applyBackground();
						}}
					/>
				</button>
			</div>
		</div>

		<div>
			<span class="setting-label">
				{$_('player.controls.opacity')}
				<span class="setting-value">{Math.round(backgroundOpacity * 100)}%</span>
			</span>
			<div
				class="opacity-slider"
				{...opacitySlider.root}
				aria-label={$_('player.controls.opacity')}
			>
				<div class="opacity-track">
					<div class="opacity-fill"></div>
					<div class="opacity-thumb" {...opacitySlider.thumb}></div>
				</div>
			</div>
		</div>

		<div>
			<span class="setting-label">{$_('player.controls.subtitleOffset')}</span>
			<nav class="no-wrap no-margin">
				<button
					type="button"
					class="circle surface-container-highest no-margin"
					aria-label="Decrease subtitle delay"
					onclick={() => (offset -= 0.5)}
				>
					<i>remove</i>
				</button>
				<button
					type="button"
					class="transparent max no-margin offset-value"
					title={$_('player.controls.reset')}
					onclick={() => (offset = 0)}>{offset.toFixed(1)}s</button
				>
				<button
					type="button"
					class="circle surface-container-highest no-margin"
					aria-label="Increase subtitle delay"
					onclick={() => (offset += 0.5)}
				>
					<i>add</i>
				</button>
			</nav>
		</div>
	</div>

	{#snippet footer()}
		<button type="button" class="responsive border no-margin" onclick={resetSettings}>
			<i>refresh</i>
			<span>{$_('player.controls.reset')}</span>
		</button>
	{/snippet}
</Popup>

<style>
	.preview {
		position: sticky;
		inset-block-start: 0;
		z-index: 2;
		display: grid;
		align-items: center;
		min-block-size: 5rem;
		margin-block-end: 1rem;
		padding: 0.5rem;
		border-radius: var(--border-radius);
		background: #555;
	}

	.preview span {
		justify-self: stretch;
		inline-size: fit-content;
		max-inline-size: 100%;
		padding: 0.25rem 0.75rem;
		border-radius: 0.25rem;
		line-height: 1.3;
	}

	.preview[style*='center'] span {
		justify-self: center;
	}

	.preview[style*='end'] span {
		justify-self: end;
	}

	.settings {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 1rem;
	}

	.wide {
		grid-column: 1 / -1;
	}

	@media (max-width: 30rem) {
		.settings {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	.setting-label {
		display: flex;
		justify-content: space-between;
		margin-block-end: 0.375rem;
		font-size: 0.875rem;
		font-weight: 500;
	}

	.setting-value {
		opacity: 0.75;
	}

	.swatches {
		display: grid;
		grid-template-columns: repeat(7, 1.75rem);
		justify-content: space-between;
	}

	.swatch {
		flex: none;
		inline-size: 1.75rem;
		block-size: 1.75rem;
		box-sizing: border-box;
		margin: 0;
		padding: 0;
		border: 0.125rem solid var(--outline-variant);
		cursor: pointer;
	}

	/* Checkerboard behind translucent colours, so "transparent" is recognisable. */
	button.swatch[style*='--swatch'] {
		background:
			linear-gradient(var(--swatch), var(--swatch)),
			repeating-conic-gradient(#bbb 0% 25%, #fff 0% 50%) 0 0 / 0.75rem 0.75rem;
	}

	.swatch.selected {
		outline: 0.125rem solid var(--primary);
		outline-offset: 0.125rem;
	}

	.opacity-slider {
		display: flex;
		align-items: center;
		block-size: 2.5rem;
		cursor: pointer;
	}

	.opacity-track {
		position: relative;
		inline-size: 100%;
		block-size: 1rem;
		border-radius: var(--border-radius);
		background: var(--surface-container-highest);
	}

	.opacity-fill {
		position: absolute;
		inset: 0 var(--percentage-inv) 0 0;
		border-radius: inherit;
		background: var(--primary);
	}

	.opacity-thumb {
		position: absolute;
		left: var(--percentage);
		top: 50%;
		inline-size: 0.25rem;
		block-size: 2.25rem;
		border-radius: 0.25rem;
		background: var(--primary);
		transform: translate(-50%, -50%);
	}

	button > progress.cc-loading {
		color: var(--on-surface);
	}

	.cc-loading {
		width: 1.25rem;
		height: 1.25rem;
		flex: none;
	}

	.offset-value {
		color: var(--on-surface);
		font-variant-numeric: tabular-nums;
	}
</style>

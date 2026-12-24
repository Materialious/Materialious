<script lang="ts">
	import { hexToHue, hueToHex } from '#lib/theme/hue';

	interface Props {
		/** Current color. */
		hex: string;
		label: string;
		onInput: (hex: string) => void;
	}

	let { hex, label, onInput }: Props = $props();

	// Kept while dragging, as the parent may only pass the color back after a delay.
	let hue = $derived(hexToHue(hex));

	const swatches = [0, 30, 50, 130, 175, 210, 260, 320];

	function pick(newHue: number) {
		hue = newHue;
		onInput(hueToHex(newHue));
	}
</script>

<div class="hue">
	<input
		type="range"
		min="0"
		max="359"
		step="1"
		value={hue}
		aria-label={label}
		style:--thumb-color={hueToHex(hue)}
		oninput={(event) => pick(event.currentTarget.valueAsNumber)}
	/>
	<div class="swatches">
		{#each swatches as swatch (swatch)}
			<button
				type="button"
				class="swatch"
				style:background-color={hueToHex(swatch)}
				aria-label="{label} {hueToHex(swatch)}"
				onclick={() => pick(swatch)}
			></button>
		{/each}
	</div>
</div>

<style>
	.hue {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	input {
		appearance: none;
		display: block;
		width: 100%;
		height: 3rem;
		margin: 0;
		padding: 0;
		border: none;
		background: transparent;
		cursor: pointer;
		/* Dragging sideways moves the slider, while swiping up or down still scrolls the page. */
		touch-action: pan-y;
	}

	input::-webkit-slider-runnable-track {
		height: 2rem;
		border-radius: var(--border-radius);
		background: linear-gradient(
			to right,
			hsl(0 80% 60%),
			hsl(60 80% 60%),
			hsl(120 80% 60%),
			hsl(180 80% 60%),
			hsl(240 80% 60%),
			hsl(300 80% 60%),
			hsl(359 80% 60%)
		);
	}

	input::-moz-range-track {
		height: 2rem;
		border-radius: var(--border-radius);
		background: linear-gradient(
			to right,
			hsl(0 80% 60%),
			hsl(60 80% 60%),
			hsl(120 80% 60%),
			hsl(180 80% 60%),
			hsl(240 80% 60%),
			hsl(300 80% 60%),
			hsl(359 80% 60%)
		);
	}

	input::-webkit-slider-thumb {
		appearance: none;
		box-sizing: border-box;
		width: 1.75rem;
		height: 3rem;
		margin-top: -0.5rem;
		border: 4px solid #fff;
		border-radius: var(--border-radius);
		background: var(--thumb-color);
		box-shadow: 0 0 0 1px rgb(0 0 0 / 50%);
		cursor: grab;
	}

	input::-moz-range-thumb {
		box-sizing: border-box;
		width: 1.75rem;
		height: 3rem;
		border: 4px solid #fff;
		border-radius: var(--border-radius);
		background: var(--thumb-color);
		box-shadow: 0 0 0 1px rgb(0 0 0 / 50%);
		cursor: grab;
	}

	input:active::-webkit-slider-thumb {
		cursor: grabbing;
	}

	input:focus-visible,
	.swatch:focus-visible {
		outline: 2px solid var(--primary);
		outline-offset: 2px;
	}

	.swatches {
		display: flex;
		gap: 0.5rem;
	}

	.swatch {
		flex: 1;
		min-width: 0;
		height: 2.25rem;
		margin: 0;
		padding: 0;
	}
</style>

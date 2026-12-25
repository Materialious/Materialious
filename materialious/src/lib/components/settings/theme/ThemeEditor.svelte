<script lang="ts">
	import { untrack } from 'svelte';
	import ColorPicker from 'svelte-awesome-color-picker';
	import { _ } from '#lib/i18n/index';
	import { titleCase } from '#lib/letterCasing';
	import { generateTheme, type ThemeColors, type ThemeKey } from '#lib/theme/index';
	import { amoledColors, hasAmoledSurfaces } from '#lib/theme/amoled';
	import { SUPPORTED_THEME_KEYS } from '#lib/shared/theme';
	import {
		changeMainColor,
		findUnreadable,
		mainColors,
		themeModes,
		type ColorGroup,
		type CustomTheme,
		type ThemeMode
	} from '#lib/theme/variants';
	import BorderRadiusPicker from './BorderRadiusPicker.svelte';
	import HueSlider from './HueSlider.svelte';
	import ThemePreview from './ThemePreview.svelte';

	type Variants = Record<ThemeMode, ThemeColors>;

	interface Props {
		/** Theme to start from. It isn't changed until saving. */
		theme: Omit<CustomTheme, 'id' | 'variants'> & { variants: Variants };
		isNew: boolean;
		initialMode: ThemeMode;
		onSave: (theme: Omit<CustomTheme, 'id'>) => void;
		onCancel: () => void;
	}

	let { theme, isNew, initialMode, onSave, onCancel }: Props = $props();

	let name = $state(untrack(() => theme.label));
	let borderRadius = $state(untrack(() => theme.borderRadius));
	let mode = $state(untrack(() => initialMode));

	let base = $state.raw(untrack(() => theme.variants));
	let changes: Variants = $state.raw({ light: {}, dark: {} });
	let variants: Variants = $derived({
		light: { ...base.light, ...changes.light },
		dark: { ...base.dark, ...changes.dark }
	});
	let colors = $derived(variants[mode]);

	let startingColor = $state(
		untrack(() => theme.variants[initialMode]['--primary']?.trim() ?? '#8936ff')
	);

	const isAmoled = untrack(() => hasAmoledSurfaces(theme.variants.dark));

	let previewHeight = $state(0);

	let unreadable = $derived(findUnreadable(colors));
	let hasChanges = $derived(themeModes.some((key) => Object.keys(changes[key]).length > 0));

	function colorName(key: string): string {
		return titleCase(key.replaceAll('--', '').replaceAll('-', ' '));
	}

	async function changeStartingColor(color: string) {
		startingColor = color;
		const generated = await generateTheme(color);
		// The slider may have moved on while the colors were generated.
		if (startingColor !== color) return;

		base = isAmoled
			? { light: generated.light, dark: { ...generated.dark, ...amoledColors } }
			: generated;
	}

	function change(newColors: ThemeColors) {
		changes = { ...changes, [mode]: { ...changes[mode], ...newColors } };
	}

	/** The picker also reports the color it was given, which isn't a change. */
	function isSameColor(key: ThemeKey, hex: string): boolean {
		return colors[key]?.trim().toLowerCase() === hex.toLowerCase();
	}

	function pickMainColor(group: ColorGroup, hex: string | null) {
		if (hex && !isSameColor(group.keys[0], hex)) change(changeMainColor(group, hex, colors));
	}

	function pickColor(key: ThemeKey, hex: string | null) {
		if (hex && !isSameColor(key, hex)) change({ [key]: hex });
	}

	/** The list the editor replaces may have been scrolled down. */
	function showFromTop(form: HTMLFormElement) {
		form.scrollIntoView({ block: 'start' });
	}

	function save(event: SubmitEvent) {
		event.preventDefault();
		onSave({
			label: name.trim() || $_('layout.theme.defaultName'),
			variants,
			borderRadius
		});
	}
</script>

{#snippet picker(key: ThemeKey, label: string, onPick: (hex: string | null) => void)}
	{@const hex = colors[key]?.trim() ?? '#000000'}
	<div class="color-picker" style:--hex={JSON.stringify(hex)}>
		<ColorPicker
			{hex}
			{label}
			isAlpha={false}
			position="fixed"
			textInputModes={['hex']}
			sliderDirection="horizontal"
			onInput={(color) => onPick(color.hex)}
		/>
	</div>
{/snippet}

<form class="editor theme-editor" onsubmit={save} {@attach showFromTop}>
	<div class="heading">
		<div>
			<h5>{$_(isNew ? 'layout.theme.createTheme' : 'layout.theme.editTheme')}</h5>
			<p class="hint">{$_('layout.theme.saveDescription')}</p>
		</div>
		<div class="field label surface-container-highest no-margin">
			<input id="theme-name" type="text" placeholder=" " maxlength="60" bind:value={name} />
			<label for="theme-name">{$_('layout.theme.themeName')}</label>
		</div>
	</div>

	<div class="side">
		<div
			class="preview surface-container"
			bind:offsetHeight={previewHeight}
			style:--preview-height="{previewHeight}px"
		>
			<nav class="modes no-margin" aria-label={$_('layout.theme.editingMode')}>
				<strong class="max">{$_('layout.theme.previewTitle')}</strong>
				{#each themeModes as option (option)}
					<button
						type="button"
						class={[
							'small',
							'no-margin',
							mode === option ? 'primary' : 'surface-container-highest'
						]}
						aria-pressed={mode === option}
						onclick={() => (mode = option)}
					>
						<i>{option === 'dark' ? 'dark_mode' : 'light_mode'}</i>
						<span>{$_(`layout.theme.${option}Mode`)}</span>
					</button>
				{/each}
			</nav>
			<ThemePreview {colors} {borderRadius} />
			{#if unreadable.length > 0}
				<p class="warning" role="status">
					<i class="small">warning</i>
					<span>
						{$_('layout.theme.hardToRead', {
							colors: unreadable
								.map(({ text, background }) =>
									$_('layout.theme.colorOn', {
										text: colorName(text),
										background: colorName(background)
									})
								)
								.join(', ')
						})}
					</span>
				</p>
			{/if}
		</div>

		<section>
			<h6>{$_('layout.theme.borderRadius.borderRadius')}</h6>
			<BorderRadiusPicker value={borderRadius} onChange={(radius) => (borderRadius = radius)} />
		</section>
	</div>

	<div class="controls">
		<section>
			<h6>{$_('layout.theme.startingColor')}</h6>
			<HueSlider
				hex={startingColor}
				label={$_('layout.theme.startingColor')}
				onInput={changeStartingColor}
			/>
		</section>

		<section>
			<h6>
				{$_('layout.theme.mainColors')}
				<span class="mode-name">
					<i class="small">{mode === 'dark' ? 'dark_mode' : 'light_mode'}</i>
					{$_(`layout.theme.${mode}Mode`)}
				</span>
			</h6>
			<div class="colors">
				{#each mainColors as group (group.id)}
					{@render picker(group.keys[0], $_(`layout.theme.colors.${group.id}`), (hex) =>
						pickMainColor(group, hex)
					)}
				{/each}
			</div>
		</section>

		<details>
			<summary class="surface-container-highest">
				<i>tune</i>
				<span class="summary-text">
					<strong>{$_('layout.theme.advanced')}</strong>
					<span>{$_('layout.theme.advancedDescription')}</span>
				</span>
				<i class="chevron">expand_more</i>
			</summary>
			<div class="colors">
				{#each SUPPORTED_THEME_KEYS as key (key)}
					{@render picker(key as ThemeKey, colorName(key), (hex) =>
						pickColor(key as ThemeKey, hex)
					)}
				{/each}
			</div>
		</details>
	</div>

	<nav class="footer surface-container no-margin">
		<button type="submit" class="no-margin">
			<i>check</i>
			<span>{$_('layout.theme.saveTheme')}</span>
		</button>
		<button type="button" class="surface-container-highest no-margin" onclick={onCancel}>
			{$_('cancel')}
		</button>
		{#if hasChanges}
			<button
				type="button"
				class="transparent no-margin"
				onclick={() => (changes = { light: {}, dark: {} })}
			>
				<i>undo</i>
				<span>{$_('layout.theme.undoColors')}</span>
			</button>
		{/if}
	</nav>
</form>

<style>
	.editor {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1.5rem;
		margin: 0 !important;
		scroll-margin-top: 1rem;
	}

	/* The gaps set the spacing, so BeerCSS's own margin would add to it. */
	section {
		margin: 0 !important;
	}

	h5,
	h6 {
		margin: 0;
	}

	h6 {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 0.75rem;
		font-size: 1.1rem;
		line-height: 1.5;
	}

	.hint,
	.mode-name,
	.summary-text > span {
		color: var(--on-surface-variant);
		font-size: 0.875rem;
	}

	.hint {
		margin: 0;
	}

	.mode-name {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		font-weight: normal;
	}

	.heading {
		display: grid;
		gap: 1rem;
		align-items: center;
	}

	/* The preview has to be a direct part of the form to stay pinned while its colors scroll past. */
	.side {
		display: contents;
	}

	.controls {
		display: flex;
		flex-direction: column;
		gap: 1.5rem;
	}

	.preview {
		position: sticky;
		z-index: 2;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		padding-bottom: 0.5rem;
	}

	/* Beside the controls where there is room. Otherwise its lower part stays in view while the
	   colors below it are changed. */
	@media (min-width: 1200px) {
		/* Other tabs only hide the editor, so it has to be in the open tab to widen the dialog. */
		:global(dialog#dialog-settings:has([role='tabpanel']:not([hidden]) .theme-editor)) {
			width: min(1300px, 95vw);
			max-width: none;
		}

		.editor,
		.heading {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
			column-gap: 1.5rem;
		}

		.heading,
		.footer {
			grid-column: 1 / -1;
		}

		.side {
			position: sticky;
			top: 0;
			z-index: 2;
			display: flex;
			flex-direction: column;
			grid-column: 2;
			gap: 1rem;
			align-self: start;
		}

		.controls {
			grid-row: 2;
			grid-column: 1;
		}

		.preview {
			position: static;
			padding-bottom: 0;
		}
	}

	@media (max-width: 1199px) and (min-height: 600px) {
		.preview {
			top: calc(11rem - var(--preview-height));
		}
	}

	@media (max-width: 1199px) and (max-height: 599px) {
		.preview {
			position: static;
		}
	}

	.modes {
		gap: 0.5rem;
	}

	.warning {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin: 0;
		color: var(--error);
		font-size: 0.875rem;
	}

	.colors {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(15rem, 100%), 1fr));
		gap: 0.5rem;
	}

	.color-picker {
		--cp-bg-color: transparent;
		--cp-border-color: transparent;
		--cp-text-color: var(--on-surface);
		--cp-input-color: var(--surface-container-highest);
		--cp-button-hover-color: var(--surface-variant);
		--focus-color: var(--primary);
		--picker-width: min(18rem, 70vw);
		--picker-height: 10rem;
		--slider-width: 1.75rem;
		--input-size: 2rem;
		/* Room for the pinned preview and buttons when moving between colors with the keyboard. */
		scroll-margin-block: 12rem 6rem;
	}

	/* BeerCSS has its own `horizontal` class, which the picker also uses for its slider. */
	.color-picker > :global(.color-picker) {
		display: flex;
		flex-direction: column !important;
		align-items: stretch !important;
		gap: 0 !important;
		inline-size: 100% !important;
	}

	.color-picker :global(label) {
		box-sizing: border-box;
		width: 100%;
		height: auto;
		min-height: 3rem;
		margin: 0;
		padding: 0.5rem 0.75rem 0.5rem 0.5rem;
		border-radius: var(--border-radius);
		background-color: var(--surface-container-highest);
		line-height: 1.3;
	}

	.color-picker :global(label:hover),
	summary:hover {
		box-shadow: inset 0 0 0 1px var(--outline);
	}

	.color-picker :global(label .container) {
		flex: none;
		height: var(--input-size);
	}

	.color-picker :global(label)::after {
		content: var(--hex);
		margin-inline-start: auto;
		color: var(--on-surface-variant);
		font-size: 0.75rem;
	}

	.color-picker :global(.wrapper) {
		width: var(--picker-width);
	}

	/* Keeps colors that match the settings background visible. */
	.color-picker :global(.color) {
		box-shadow: inset 0 0 0 1px var(--outline);
	}

	/* Only says "hex", as that is the one format shown. */
	.color-picker :global(.button-like) {
		display: none;
	}

	.color-picker:has(:global(.wrapper.is-open)) {
		grid-column: 1 / -1;
	}

	summary {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.75rem;
		border-radius: var(--border-radius);
		cursor: pointer;
	}

	.summary-text {
		display: flex;
		flex: 1;
		flex-direction: column;
		line-height: 1.4;
	}

	.chevron {
		transition: transform 150ms;
	}

	details[open] .chevron {
		transform: rotate(180deg);
	}

	details .colors {
		margin-top: 0.75rem;
	}

	.footer {
		position: sticky;
		/* Covers the padding below, where the colors scrolling past would show. */
		bottom: -1rem;
		z-index: 3;
		flex-wrap: wrap;
		gap: 0.5rem;
		padding-block: 0.75rem;
	}
</style>

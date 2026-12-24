<script lang="ts">
	import {
		amoledActiveStore,
		getDynamicTheme,
		getGeneratedDarkTheme,
		setAmoledTheme,
		setThemeColor,
		type ThemeColors,
		type ThemeKey
	} from '#lib/theme/index';
	import { amoledColors } from '#lib/theme/amoled';
	import ui from 'beercss';
	import type { RgbaColor, HsvaColor, Colord } from 'colord';
	import { _ } from '#lib/i18n/index';
	import { get } from 'svelte/store';
	import ColorPicker from 'svelte-awesome-color-picker';
	import {
		customThemesStore,
		darkModeStore,
		interfaceAdvancedThemingStore,
		interfaceAmoledTheme,
		interfaceBorderRadiusStore,
		themeColorStore
	} from '../../store';
	import { isAndroidTv } from '#lib/utils';
	import { onMount, tick } from 'svelte';
	import { titleCase } from '#lib/letterCasing';
	import {
		isPresetApplied,
		presets,
		type CustomPreset,
		type Preset
	} from '#lib/theme/presets/index';
	import { parseThemeFile, serializeThemeFile } from '#lib/theme/themeFile';
	import { downloadStringAsFile } from '#lib/download';
	import { addToast } from '../Toast.svelte';

	let colorPickerOpen = $state(false);
	let colorPickerDebounce: ReturnType<typeof setTimeout>;

	let currentThemeColors: ThemeColors | undefined = $state();
	let selectedPresetId: Preset['id'] | undefined = $state();
	let nameDialogOpen = $state<'save' | 'export' | null>(null);
	let themeName = $state('');
	let generatedDarkColors: ThemeColors = $state({});

	// AMOLED keeps the accent of the chosen theme color, so its colors aren't fixed like other presets.
	let amoledPreset: Preset = $derived({
		id: 'amoled',
		family: 'AMOLED',
		label: 'AMOLED',
		dark: true,
		colors: { ...generatedDarkColors, ...amoledColors }
	});
	let allPresets = $derived([amoledPreset, ...$customThemesStore, ...presets]);

	// Worked out from the saved colors, so the active preset is still known after a reload.
	let activePresetId = $derived.by(() => {
		const matching = [...$customThemesStore, ...presets].filter(
			(preset) =>
				preset.dark === !!$darkModeStore && isPresetApplied(preset, $interfaceAdvancedThemingStore)
		);
		// Custom themes can share colors, so prefer the one that was clicked.
		const match = matching.find((preset) => preset.id === selectedPresetId) ?? matching[0];
		return match?.id ?? ($amoledActiveStore ? amoledPreset.id : undefined);
	});

	onMount(async () => {
		currentThemeColors = await getDynamicTheme();
		generatedDarkColors = await getGeneratedDarkTheme();
	});

	async function setThemeColors() {
		await tick();

		currentThemeColors = await getDynamicTheme();
		interfaceAdvancedThemingStore.set(currentThemeColors);
	}

	async function colorOnInput(
		color: {
			hsv: HsvaColor | null;
			rgb: RgbaColor | null;
			hex: string | null;
			color: Colord | null;
		},
		propetyKey: ThemeKey
	) {
		if (colorPickerDebounce) clearTimeout(colorPickerDebounce);

		colorPickerDebounce = setTimeout(async () => {
			if (!color.hex) return;
			setThemeColor(propetyKey, color.hex);
			await setThemeColors();
		}, 100);
	}

	async function themeColorOnInput(color: {
		hsv: HsvaColor | null;
		rgb: RgbaColor | null;
		hex: string | null;
		color: Colord | null;
	}) {
		if (!color.hex) return;
		if (colorPickerDebounce) clearTimeout(colorPickerDebounce);

		colorPickerDebounce = setTimeout(async () => {
			interfaceAdvancedThemingStore.set({});

			themeColorStore.set(color.hex);
			await tick();

			setAmoledTheme();
			currentThemeColors = await getDynamicTheme();
			generatedDarkColors = await getGeneratedDarkTheme();
		}, 100);
	}

	async function toggleDarkMode() {
		const isDark = get(darkModeStore);

		interfaceAdvancedThemingStore.set({});

		if (isDark) {
			ui('mode', 'light');
			darkModeStore.set(false);
		} else {
			ui('mode', 'dark');
			darkModeStore.set(true);
		}

		currentThemeColors = await getDynamicTheme();
	}

	/** Drops any preset, going back to the BeerCSS theme generated from the theme color. */
	async function useBaseTheme(amoled = false) {
		selectedPresetId = undefined;
		interfaceAdvancedThemingStore.set({});
		interfaceAmoledTheme.set(amoled);
		if (amoled) darkModeStore.set(true);

		// The accent isn't generated while a preset is in use.
		const themeColor = get(themeColorStore);
		if (themeColor) await ui('theme', themeColor);
		setAmoledTheme();

		currentThemeColors = await getDynamicTheme();
		generatedDarkColors = await getGeneratedDarkTheme();
	}

	async function applyPreset(preset: Preset | CustomPreset) {
		if (preset.id === amoledPreset.id) {
			await useBaseTheme(true);
			return;
		}

		selectedPresetId = preset.id;

		ui('mode', preset.dark ? 'dark' : 'light');
		darkModeStore.set(preset.dark);
		interfaceAdvancedThemingStore.set(preset.colors);
		interfaceAmoledTheme.set(false);

		if ('borderRadius' in preset) {
			interfaceBorderRadiusStore.set(preset.borderRadius);
		}

		await setThemeColors();
	}

	async function togglePreset(preset: Preset | CustomPreset) {
		if (preset.id === activePresetId) {
			await useBaseTheme();
		} else {
			await applyPreset(preset);
		}
	}

	function getCurrentThemeColors(): ThemeColors {
		const stored = get(interfaceAdvancedThemingStore);
		if (Object.keys(stored).length > 0) return stored;
		return currentThemeColors ?? {};
	}

	async function saveCustomPreset(name: string) {
		const preset: CustomPreset = {
			id: crypto.randomUUID(),
			family: 'Custom',
			label: name,
			dark: get(darkModeStore) ?? false,
			colors: getCurrentThemeColors(),
			borderRadius: get(interfaceBorderRadiusStore)
		};

		customThemesStore.set([preset, ...get(customThemesStore)]);
		selectedPresetId = preset.id;

		addToast({
			data: {
				text: $_('layout.theme.themeSaved')
			}
		});
	}

	function exportTheme(name: string) {
		downloadStringAsFile(
			serializeThemeFile(
				name,
				getCurrentThemeColors(),
				get(darkModeStore) ?? false,
				get(interfaceBorderRadiusStore)
			),
			`materialious-theme-${name.replaceAll(' ', '-').toLowerCase()}.json`
		);

		addToast({
			data: {
				text: $_('layout.theme.themeExported')
			}
		});
	}

	function onExportClick() {
		const activeCustom = get(customThemesStore).find((preset) => preset.id === activePresetId);
		if (activeCustom) {
			exportTheme(activeCustom.label);
			return;
		}

		themeName = '';
		nameDialogOpen = 'export';
	}

	async function confirmName() {
		const name = themeName.trim() || 'My Theme';

		if (nameDialogOpen === 'save') {
			await saveCustomPreset(name);
		} else if (nameDialogOpen === 'export') {
			exportTheme(name);
		}

		nameDialogOpen = null;
	}

	async function importThemeFromFile(file: File) {
		const parsed = parseThemeFile(await file.text());

		if (!parsed) {
			addToast({
				data: {
					text: $_('layout.theme.themeImportFailed')
				}
			});
			return;
		}

		const preset: CustomPreset = {
			id: crypto.randomUUID(),
			family: 'Custom',
			...parsed
		};

		customThemesStore.set([preset, ...get(customThemesStore)]);

		await applyPreset(preset);

		addToast({
			data: {
				text: $_('layout.theme.themeImported')
			}
		});
	}

	function deleteCustomPreset(preset: CustomPreset) {
		customThemesStore.set(get(customThemesStore).filter((p) => p.id !== preset.id));
	}
</script>

<button onclick={toggleDarkMode} class="no-margin surface-container-highest">
	{#if !$darkModeStore}
		<i>dark_mode</i>
		<span>{$_('layout.theme.darkMode')}</span>
	{:else}
		<i>light_mode</i>
		<span>{$_('layout.theme.lightMode')}</span>
	{/if}
</button>
<button class="surface-container-highest" onclick={() => (colorPickerOpen = !colorPickerOpen)}>
	<i>palette</i>
	<span>{$_('layout.theme.color')}</span>
</button>

{#if colorPickerOpen}
	<div class="space"></div>

	<div class="color-picker global-color-picker">
		<ColorPicker
			isTextInput={false}
			isDialog={false}
			onInput={themeColorOnInput}
			position="responsive"
			isAlpha={false}
			hex={get(themeColorStore)}
			sliderDirection="horizontal"
		/>
	</div>
{/if}

<div class="space"></div>

<!-- Presets aren't shown on Android TV, so AMOLED gets its own switch there. -->
{#if isAndroidTv() && $darkModeStore}
	<div class="field no-margin">
		<nav class="no-padding">
			<div class="max">
				<div>{$_('layout.theme.AmoledTheme')}</div>
			</div>
			<label class="switch" tabindex="0">
				<input
					type="checkbox"
					checked={$amoledActiveStore}
					onchange={(event) => useBaseTheme(event.currentTarget.checked)}
					role="switch"
				/>
				<span></span>
			</label>
		</nav>
	</div>
{/if}

<h5>{$_('layout.theme.borderRadius.borderRadius')}</h5>
<div class="grid">
	<div class="s6 m3 l3">
		<button
			onclick={() => {
				interfaceBorderRadiusStore.set(0);
			}}
			class="surface-container-highest"
			style="border-radius: 0 !important;width: 100%;box-sizing:border-box;"
			class:primary-border={$interfaceBorderRadiusStore == 0}
		>
			<p>{$_('layout.theme.borderRadius.none')}</p>
		</button>
	</div>
	<div class="s6 m3 l3">
		<button
			onclick={() => {
				interfaceBorderRadiusStore.set(0.25);
			}}
			class="surface-container-highest"
			style="border-radius: 0.25rem !important;width: 100%;box-sizing:border-box;"
			class:primary-border={$interfaceBorderRadiusStore == 0.25}
		>
			<p>{$_('layout.theme.borderRadius.slight')}</p>
		</button>
	</div>
	<div class="s6 m3 l3">
		<button
			onclick={() => {
				interfaceBorderRadiusStore.set(0.5);
			}}
			class="surface-container-highest"
			style="border-radius: 0.5rem !important;width: 100%;box-sizing:border-box;"
			class:primary-border={$interfaceBorderRadiusStore == 0.5}
		>
			<p>{$_('layout.theme.borderRadius.modern')}</p>
		</button>
	</div>
	<div class="s6 m3 l3">
		<button
			onclick={() => {
				interfaceBorderRadiusStore.set(1);
			}}
			class="surface-container-highest"
			style="border-radius: 1rem !important;width: 100%;box-sizing:border-box;"
			class:primary-border={$interfaceBorderRadiusStore == 1}
		>
			<p>{$_('layout.theme.borderRadius.rounded')}</p>
		</button>
	</div>
</div>

{#if !isAndroidTv()}
	<div class="space"></div>
	<div class="presets-header">
		<h5 class="theme-header">{$_('layout.theme.presets')}</h5>
		<nav class="no-space no-margin">
			<button
				class="circle surface-container-highest"
				onclick={() => {
					themeName = '';
					nameDialogOpen = 'save';
				}}
			>
				<i>bookmark_add</i>
				<div class="tooltip bottom">{$_('layout.theme.saveAsPreset')}</div>
			</button>
			<button class="circle surface-container-highest" onclick={onExportClick}>
				<i>file_export</i>
				<div class="tooltip bottom">{$_('layout.theme.exportTheme')}</div>
			</button>
			<button
				class="circle surface-container-highest"
				onclick={() => document.getElementById('theme-import-input')?.click()}
			>
				<i>attach_file</i>
				<div class="tooltip bottom">{$_('layout.theme.importTheme')}</div>
			</button>
			<input
				id="theme-import-input"
				hidden
				accept=".json"
				type="file"
				onchange={async (event: Event) => {
					const files = (event.target as HTMLInputElement).files;
					if (files?.length === 0 || !files) return;

					await importThemeFromFile(files[0]);
					(event.target as HTMLInputElement).value = '';
				}}
			/>
		</nav>
	</div>

	{#if nameDialogOpen}
		<div class="space"></div>
		<div class="field no-margin">
			<input
				placeholder={$_('layout.theme.themeName')}
				bind:value={themeName}
				onkeydown={(event) => {
					if (event.key === 'Enter') confirmName();
				}}
			/>
		</div>
		<div class="space"></div>
		<button class="no-margin surface-container-highest" onclick={confirmName}>
			<i>check</i>
			<span>
				{nameDialogOpen === 'save'
					? $_('layout.theme.saveAsPreset')
					: $_('layout.theme.exportTheme')}
			</span>
		</button>
		<div class="space"></div>
	{/if}

	<div class="grid presets-grid">
		{#each allPresets as preset (preset.id)}
			<div class="s6 m3 l3">
				<div class="preset-card">
					<button
						onclick={() => togglePreset(preset)}
						aria-pressed={activePresetId === preset.id}
						class="surface-container-highest preset-button"
						class:primary-border={activePresetId === preset.id}
						style="width: 100%;box-sizing:border-box;"
					>
						<div
							class="preset-preview"
							style="background-color: {preset.colors['--surface-container-lowest'] ?? '#000'};"
						>
							<span class="preset-dot" style="background: {preset.colors['--primary'] ?? '#000'};"
							></span>
							<span class="preset-dot" style="background: {preset.colors['--secondary'] ?? '#000'};"
							></span>
							<span
								class="preset-dot"
								style="background: {preset.colors['--on-surface'] ?? '#fff'};"
							></span>
						</div>
						<p>{preset.label}</p>
					</button>
					{#if preset.family === 'Custom'}
						<button
							class="preset-delete"
							title={$_('layout.theme.deletePreset')}
							onclick={() => deleteCustomPreset(preset as CustomPreset)}
						>
							<i>close</i>
						</button>
					{/if}
				</div>
			</div>
		{/each}
	</div>
	<div class="space"></div>

	<h5 class="theme-header">{$_('layout.theme.advanced')}</h5>
	<div class="space"></div>

	{#if currentThemeColors}
		{#each Object.entries(currentThemeColors) as [themeVar, themeColor] (themeVar)}
			<div class="color-picker">
				<ColorPicker
					hex={themeColor.toString()}
					label={titleCase(themeVar.replaceAll('--', '').replaceAll('-', ' '))}
					position="responsive"
					textInputModes={['hex']}
					sliderDirection="vertical"
					onInput={async (color) => await colorOnInput(color, themeVar as ThemeKey)}
				/>
			</div>
		{/each}
	{/if}
{/if}

<style>
	.theme-header {
		margin: 0 0 0.5rem;
	}

	.presets-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.presets-header .theme-header {
		display: flex;
		align-items: center;
		margin: 0;
	}

	.presets-header nav {
		margin: 0;
		padding: 0;
		gap: 0.25rem;
	}

	.presets-grid {
		max-height: 10rem;
		overflow-y: auto;
		margin-right: -0.5rem;
		padding-right: 0.5rem;
	}

	.preset-button {
		block-size: 100% !important;
		flex-direction: column;
		align-items: stretch;
		justify-content: flex-start;
		gap: 0.5rem;
		padding: 0.5rem;
		border-radius: var(--border-radius) !important;
		overflow: hidden;
	}

	.preset-card {
		position: relative;
		height: 100%;
	}

	.preset-delete {
		position: absolute;
		top: 0.25rem;
		right: 0.25rem;
		width: 1.75rem;
		height: 1.75rem;
		padding: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: 50%;
		background-color: var(--surface-container-highest);
		color: var(--on-surface-variant);
	}

	.preset-button p {
		margin: 0;
		text-align: center;
	}

	.preset-preview {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		border-radius: var(--border-radius);
		padding: 0 0.5rem;
		height: 2rem;
	}

	.preset-dot {
		width: 1rem;
		height: 1rem;
		border-radius: 50%;
		display: inline-block;
	}

	.color-picker {
		--cp-bg-color: var(--surface-container);
		--cp-border-color: transparent;
		--cp-text-color: var(--on-surface);
		--cp-input-color: var(--surface);
		--cp-button-hover-color: var(--surface-variant);
		--slider-width: 30px;
		--picker-width: 350px;
		width: 100%;
		--input-size: 40px;
	}

	.global-color-picker {
		--slider-width: 50px;
		--picker-width: 500px;
	}

	@media screen and (max-width: 640px) {
		.global-color-picker {
			--picker-width: 95vw;
		}
	}
</style>

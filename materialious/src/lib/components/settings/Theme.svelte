<script lang="ts">
	import { onDestroy } from 'svelte';
	import { get } from 'svelte/store';
	import { _ } from '#lib/i18n/index';
	import {
		activeColorsStore,
		amoledActiveStore,
		completeVariants,
		getBaseTheme,
		isDarkStore,
		type ThemeColors
	} from '#lib/theme/index';
	import { amoledColors } from '#lib/theme/amoled';
	import { isPresetApplied, themes } from '#lib/theme/presets/index';
	import { parseThemeFile, serializeThemeFile } from '#lib/theme/themeFile';
	import {
		hasVariants,
		isThemeApplied,
		readCustomTheme,
		toMode,
		type CustomTheme,
		type Theme,
		type ThemeMode
	} from '#lib/theme/variants';
	import {
		customThemesStore,
		darkModeStore,
		interfaceAdvancedThemingStore,
		interfaceAmoledTheme,
		interfaceBorderRadiusStore,
		themeColorStore
	} from '#lib/store';
	import { isAndroidTv } from '#lib/utils';
	import { downloadStringAsFile } from '#lib/download';
	import { addToast } from '../Toast.svelte';
	import BorderRadiusPicker from './theme/BorderRadiusPicker.svelte';
	import HueSlider from './theme/HueSlider.svelte';
	import ThemeCard from './theme/ThemeCard.svelte';
	import ThemeEditor from './theme/ThemeEditor.svelte';

	type Editing = {
		/** Saved theme being edited, or nothing for a new one. */
		id?: string;
		theme: Omit<CustomTheme, 'id' | 'variants'> & { variants: Record<ThemeMode, ThemeColors> };
	};

	let colorDebounce: ReturnType<typeof setTimeout>;
	let importInput: HTMLInputElement | undefined = $state();
	let editing: Editing | undefined = $state.raw();
	let selectedId: string | undefined = $state();
	let base: Record<ThemeMode, ThemeColors> = $state.raw({ light: {}, dark: {} });

	onDestroy(
		themeColorStore.subscribe(async (color) => {
			const generated = await getBaseTheme(color);
			if (get(themeColorStore) === color) base = generated;
		})
	);

	let mode = $derived(toMode($isDarkStore));
	let customThemes = $derived($customThemesStore.map(readCustomTheme));

	// These two follow the chosen theme color, so nothing is saved for them.
	let defaultTheme: Theme = $derived({
		id: 'default',
		label: $_('layout.theme.default'),
		variants: base
	});
	let amoledTheme: Theme = $derived({
		id: 'amoled',
		label: 'AMOLED',
		variants: { light: base.light, dark: { ...base.dark, ...amoledColors } }
	});
	let builtInThemes = $derived([defaultTheme, amoledTheme, ...themes]);

	/** Older versions saved the generated colors when the settings were opened. */
	let usesBaseTheme = $derived(
		Object.keys($activeColorsStore).length === 0 ||
			[defaultTheme, amoledTheme].some((theme) =>
				isPresetApplied({ colors: theme.variants[mode] ?? {} }, $activeColorsStore)
			)
	);

	// Worked out from the saved colors, so the active theme is still known after a reload.
	let activeId = $derived.by(() => {
		const matching = [...customThemes, ...themes].filter((theme) =>
			isThemeApplied(theme, $interfaceAdvancedThemingStore, mode)
		);
		// Custom themes can share colors, so prefer the one that was clicked.
		const match = matching.find((theme) => theme.id === selectedId) ?? matching[0];
		if (match) return match.id;
		if (!usesBaseTheme) return undefined;
		return $interfaceAmoledTheme || $amoledActiveStore ? amoledTheme.id : defaultTheme.id;
	});

	const modeOptions = [
		{ value: null, icon: 'brightness_auto', label: 'automaticMode' },
		{ value: false, icon: 'light_mode', label: 'lightMode' },
		{ value: true, icon: 'dark_mode', label: 'darkMode' }
	];
	let modeIndex = $derived(modeOptions.findIndex(({ value }) => value === $darkModeStore));

	async function nextMode() {
		const next = modeOptions[(modeIndex + 1) % modeOptions.length].value;
		const saved = get(interfaceAdvancedThemingStore);

		// Colors saved by older versions are for one mode only.
		if (!hasVariants(saved) && Object.keys(saved).length > 0) {
			const active = [...customThemes, ...themes].find((theme) => theme.id === activeId);
			if (active) {
				interfaceAdvancedThemingStore.set(await completeVariants(active.variants));
			} else if (usesBaseTheme) {
				interfaceAdvancedThemingStore.set({});
			} else if (saved['--surface']) {
				interfaceAdvancedThemingStore.set(await completeVariants({ [mode]: saved }));
			}
		}

		darkModeStore.set(next);
	}

	function changeThemeColor(color: string) {
		clearTimeout(colorDebounce);
		colorDebounce = setTimeout(() => {
			themeColorStore.set(color);
			interfaceAdvancedThemingStore.set({});
		}, 100);
	}

	/** Goes back to the colors generated from the theme color. */
	function useBaseTheme(amoled = false) {
		selectedId = undefined;
		interfaceAmoledTheme.set(amoled);
		interfaceAdvancedThemingStore.set({});
	}

	async function applyTheme(theme: Theme | CustomTheme) {
		if (theme.id === defaultTheme.id || theme.id === amoledTheme.id) {
			useBaseTheme(theme.id === amoledTheme.id);
			return;
		}

		const variants = await completeVariants(theme.variants);
		selectedId = theme.id;
		interfaceAmoledTheme.set(false);
		interfaceAdvancedThemingStore.set(variants);
		if ('borderRadius' in theme) interfaceBorderRadiusStore.set(theme.borderRadius);
	}

	async function toggleTheme(theme: Theme | CustomTheme) {
		if (theme.id === activeId) useBaseTheme();
		else await applyTheme(theme);
	}

	async function customize(theme: Theme) {
		editing = {
			theme: {
				label: '',
				variants: await completeVariants(theme.variants),
				borderRadius: get(interfaceBorderRadiusStore)
			}
		};
	}

	async function editCustomTheme(theme: CustomTheme) {
		editing = {
			id: theme.id,
			theme: { ...theme, variants: await completeVariants(theme.variants) }
		};
	}

	/** Starts from what's on screen. */
	async function createTheme() {
		const saved = get(interfaceAdvancedThemingStore);
		const active = [...customThemes, ...builtInThemes].find((theme) => theme.id === activeId);
		const current =
			active?.variants ?? (hasVariants(saved) ? saved : { [mode]: { ...base[mode], ...saved } });

		await customize({ id: '', label: '', variants: current });
	}

	async function saveTheme(theme: Omit<CustomTheme, 'id'>) {
		const saved: CustomTheme = { ...theme, id: editing?.id ?? crypto.randomUUID() };

		customThemesStore.set(
			editing?.id
				? customThemes.map((existing) => (existing.id === saved.id ? saved : existing))
				: [saved, ...customThemes]
		);
		editing = undefined;

		await applyTheme(saved);
		addToast({ data: { text: $_('layout.theme.themeSaved') } });
	}

	async function exportTheme(theme: CustomTheme) {
		const exported = await downloadStringAsFile(
			serializeThemeFile(theme),
			`materialious-theme-${theme.label.replaceAll(' ', '-').toLowerCase()}.json`
		);
		if (exported) addToast({ data: { text: $_('layout.theme.themeExported') } });
	}

	async function importTheme(file: File) {
		const parsed = parseThemeFile(await file.text());
		if (!parsed) {
			addToast({ data: { text: $_('layout.theme.themeImportFailed') } });
			return;
		}

		const theme: CustomTheme = { id: crypto.randomUUID(), ...parsed };
		customThemesStore.set([theme, ...customThemes]);
		await applyTheme(theme);
		addToast({ data: { text: $_('layout.theme.themeImported') } });
	}

	function deleteTheme(theme: CustomTheme) {
		const wasActive = theme.id === activeId;
		customThemesStore.set(customThemes.filter((existing) => existing.id !== theme.id));
		if (wasActive) useBaseTheme();
	}
</script>

{#if editing}
	<ThemeEditor
		theme={editing.theme}
		isNew={!editing.id}
		initialMode={mode}
		onSave={saveTheme}
		onCancel={() => (editing = undefined)}
	/>
{:else}
	<div class="theme-settings">
		<section>
			<button onclick={nextMode} class="no-margin surface-container-highest">
				<i>{modeOptions[modeIndex].icon}</i>
				<span>{$_(`layout.theme.${modeOptions[modeIndex].label}`)}</span>
			</button>
		</section>

		<section>
			<h5>{$_('layout.theme.color')}</h5>
			<HueSlider
				hex={$themeColorStore ?? base[mode]['--primary'] ?? '#8936ff'}
				label={$_('layout.theme.hue')}
				onInput={changeThemeColor}
			/>
		</section>

		<!-- Presets aren't shown on Android TV, so AMOLED gets its own switch there. -->
		{#if isAndroidTv() && $isDarkStore}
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

		<section>
			<h5>{$_('layout.theme.borderRadius.borderRadius')}</h5>
			<BorderRadiusPicker
				value={$interfaceBorderRadiusStore}
				onChange={(radius) => interfaceBorderRadiusStore.set(radius)}
			/>
		</section>

		{#if !isAndroidTv()}
			<section>
				<h5>{$_('layout.theme.yourThemes')}</h5>
				<nav class="wrap no-margin">
					<button class="no-margin" onclick={createTheme}>
						<i>add</i>
						<span>{$_('layout.theme.createTheme')}</span>
					</button>
					<button class="no-margin surface-container-highest" onclick={() => importInput?.click()}>
						<i>upload_file</i>
						<span>{$_('layout.theme.importTheme')}</span>
					</button>
					<input
						bind:this={importInput}
						hidden
						accept=".json"
						type="file"
						onchange={async (event) => {
							const input = event.currentTarget;
							const file = input.files?.[0];
							if (!file) return;

							await importTheme(file);
							input.value = '';
						}}
					/>
				</nav>

				{#if activeId === undefined}
					<div class="unsaved">
						<span>{$_('layout.theme.unsavedColors')}</span>
						<button class="small no-margin surface-container-highest" onclick={createTheme}>
							<i>bookmark_add</i>
							<span>{$_('layout.theme.saveAsPreset')}</span>
						</button>
					</div>
				{/if}

				{#if customThemes.length > 0}
					<div class="cards">
						{#each customThemes as theme (theme.id)}
							<ThemeCard
								{theme}
								active={activeId === theme.id}
								onSelect={() => toggleTheme(theme)}
								onEdit={() => editCustomTheme(theme)}
								onExport={() => exportTheme(theme)}
								onDelete={() => deleteTheme(theme)}
							/>
						{/each}
					</div>
				{/if}
			</section>

			<section>
				<h5>{$_('layout.theme.presets')}</h5>
				<div class="cards">
					{#each builtInThemes as theme (theme.id)}
						<ThemeCard
							{theme}
							active={activeId === theme.id}
							onSelect={() => toggleTheme(theme)}
							onEdit={() => customize(theme)}
						/>
					{/each}
				</div>
			</section>
		{/if}
	</div>
{/if}

<style>
	.theme-settings {
		display: flex;
		flex-direction: column;
		gap: 1.75rem;
	}

	/* The gap above sets the spacing, so BeerCSS's own margin would add to it. */
	section {
		margin: 0 !important;
	}

	h5 {
		margin: 0 0 0.75rem;
	}

	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
		gap: 0.75rem;
		margin-top: 0.75rem;
	}

	.unsaved {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		margin-top: 0.75rem;
	}
</style>

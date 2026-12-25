<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { mergeAttrs } from 'melt';
	import { Combobox } from 'melt/builders';
	import { isAndroidTv } from '#lib/utils';
	import { untrack } from 'svelte';

	type ComboOption = { label: string; value: any };

	let {
		options,
		label = undefined,
		defaultValue = undefined,
		onChange = undefined
	}: {
		options: ComboOption[];
		label?: string;
		defaultValue?: string | null;
		onChange?: (value: string) => void;
	} = $props();

	const LIST_MAX_HEIGHT = 200;
	const LIST_GAP = 8;

	let syncingDefault = false;
	const combobox = new Combobox<string>({
		floatingConfig: () => ({
			// The list shrinks to the space left by the on-screen keyboard. Pick its side using the
			// height it wants, or a shrunken list would count as fitting and stay on the tighter side.
			flip: {
				get padding() {
					const list = document.getElementById(combobox.ids.content);
					if (!list) return LIST_GAP;
					const wantedHeight = Math.min(LIST_MAX_HEIGHT, list.scrollHeight);
					const padding = Math.max(0, wantedHeight - list.offsetHeight) + LIST_GAP;
					return { top: padding, bottom: padding };
				}
			}
		}),
		onValueChange: (value) => {
			if (!syncingDefault && value) onChange?.(value);
		}
	});

	let lastDefaultValue: string | null | undefined;

	$effect(() => {
		const currentDefaultValue = defaultValue;
		if (!currentDefaultValue || currentDefaultValue === lastDefaultValue) return;

		lastDefaultValue = currentDefaultValue;
		untrack(() => {
			syncingDefault = true;
			try {
				combobox.select(currentDefaultValue);
			} finally {
				syncingDefault = false;
			}
		});
	});

	let valueToLabel: Record<string, string> = {};

	setValuesToLabel();

	function setValuesToLabel() {
		for (const option of options) {
			valueToLabel[option.value] = option.label;
		}
	}

	$effect(() => {
		setValuesToLabel();
	});

	const filtered = $derived.by(() => {
		if (!combobox.touched) return options;
		return options.filter((o) =>
			o.label.toLowerCase().includes(combobox.inputValue.trim().toLowerCase())
		);
	});

	function handleNativeSelect(event: Event) {
		const value = (event.target as HTMLSelectElement).value;
		onChange?.(value);
	}
</script>

{#if isAndroidTv()}
	<div class="field suffix surface-container-highest" class:label={typeof label === 'string'}>
		<select tabindex="0" onchange={handleNativeSelect}>
			{#each options as option (option.value)}
				<option value={option.value} selected={option.value === defaultValue}>
					{option.label}
				</option>
			{/each}
		</select>
		{#if label}
			<label for={combobox.label.for}>{label}</label>
		{/if}
		<i>keyboard_arrow_down</i>
	</div>
{:else}
	<div class="field suffix surface-container-highest" class:label={typeof label === 'string'}>
		<input
			{...mergeAttrs(combobox.input, {
				value: valueToLabel[combobox.input.value]
			})}
		/>
		{#if label}
			<label {...combobox.label}>{label}</label>
		{/if}
		<i>keyboard_arrow_down</i>

		<div {...combobox.content} style:--list-max-height="{LIST_MAX_HEIGHT}px">
			{#each filtered as option (option)}
				<div {...combobox.getOption(option.value)}>
					{option.label}
					{#if combobox.isSelected(option.value)}
						<i>check</i>
					{/if}
				</div>
			{:else}
				<span>{$_('noResult')}</span>
			{/each}
		</div>
	</div>
{/if}

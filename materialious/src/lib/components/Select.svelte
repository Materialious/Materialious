<script lang="ts">
	import { mergeAttrs } from 'melt';
	import { Select } from 'melt/builders';
	import { isAndroidTv } from '#lib/utils';
	import { tick } from 'svelte';
	import { on } from 'svelte/events';

	type SelectOption = { label: string; value: string };

	let {
		options,
		label = undefined,
		defaultValue = undefined,
		onChange = undefined
	}: {
		options: SelectOption[];
		label?: string;
		defaultValue?: string | null;
		onChange?: (value: string) => void;
	} = $props();

	let value = $derived(defaultValue ?? undefined);

	const select = new Select<string>({
		value: () => value,
		onValueChange: (newValue) => {
			if (newValue === undefined) return;
			value = newValue;
			onChange?.(newValue);
		},
		onOpenChange: async (open) => {
			if (!open) return;
			await tick();
			document
				.getElementById(select.ids.content)
				?.querySelector('[aria-selected="true"]')
				?.scrollIntoView({ block: 'nearest' });
		}
	});

	const selectedLabel = $derived(options.find((option) => option.value === value)?.label ?? '');
	const highlightedIndex = $derived(
		options.findIndex((option) => option.value === select.highlighted)
	);

	// Melt derives option IDs from the value, which collides between selects sharing values.
	const optionId = (index: number) => `${select.ids.content}-${index}`;

	// Escape should close only the list, but BeerCSS listens on the dialog itself. Svelte's
	// delegated onkeydown runs after that, so this has to be attached directly.
	function closeOnEscape(node: HTMLElement) {
		return on(node, 'keydown', (event) => {
			if (event.key !== 'Escape' || !select.open) return;
			event.preventDefault();
			event.stopPropagation();
			select.open = false;
		});
	}

	function handleNativeSelect(event: Event) {
		onChange?.((event.target as HTMLSelectElement).value);
	}
</script>

<div class="field suffix surface-container-highest" class:label={typeof label === 'string'}>
	{#if isAndroidTv()}
		<select id={select.ids.trigger} tabindex="0" onchange={handleNativeSelect}>
			{#each options as option (option.value)}
				<option value={option.value} selected={option.value === defaultValue}>
					{option.label}
				</option>
			{/each}
		</select>
		{#if label}
			<label for={select.ids.trigger}>{label}</label>
		{/if}
		<i>keyboard_arrow_down</i>
	{:else}
		<!-- An input rather than a button, so it picks up BeerCSS field styling. -->
		<input
			{...mergeAttrs(select.trigger, { type: 'button', value: selectedLabel })}
			aria-label={label ? `${label}: ${selectedLabel}` : undefined}
		/>
		{#if label}
			<label {...select.label} class:active={selectedLabel !== ''}>{label}</label>
		{/if}
		<i>keyboard_arrow_down</i>

		<div
			{...mergeAttrs(select.content, {
				'aria-activedescendant': highlightedIndex === -1 ? undefined : optionId(highlightedIndex)
			})}
			{@attach closeOnEscape}
		>
			{#each options as option, index (option.value)}
				<div {...select.getOption(option.value, option.label)} id={optionId(index)}>
					{option.label}
					{#if select.isSelected(option.value)}
						<i>check</i>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	input {
		cursor: pointer;
		min-inline-size: 13rem;
	}
</style>

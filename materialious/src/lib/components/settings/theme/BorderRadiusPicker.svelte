<script lang="ts">
	import { _ } from '#lib/i18n/index';

	interface Props {
		value: number;
		onChange: (radius: number) => void;
	}

	let { value, onChange }: Props = $props();

	const options = [
		{ radius: 0, label: 'none' },
		{ radius: 0.25, label: 'slight' },
		{ radius: 0.5, label: 'modern' },
		{ radius: 1, label: 'rounded' }
	];
</script>

<div class="grid no-margin">
	{#each options as { radius, label } (radius)}
		<div class="s6 m3 l3">
			<button
				type="button"
				onclick={() => onChange(radius)}
				class={['surface-container-highest', { 'primary-border': value === radius }]}
				aria-pressed={value === radius}
				style="border-radius: {radius}rem !important;"
			>
				<p>{$_(`layout.theme.borderRadius.${label}`)}</p>
			</button>
		</div>
	{/each}
</div>

<style>
	button {
		width: 100%;
		box-sizing: border-box;
	}
</style>

<script lang="ts">
	import { _ } from '#lib/i18n/index';

	let {
		active = $bindable(),
		round = false,
		onchange
	}: { active: boolean; round?: boolean; onchange?: () => void } = $props();
</script>

<button
	type="button"
	class={['surface-container-highest bulk-toggle', { round }]}
	aria-pressed={active}
	onclick={() => {
		active = !active;
		onchange?.();
	}}
>
	<i>checklist</i>
	<span class="wide">Bulk actions</span>
	<span class="narrow">{$_('select')}</span>
</button>

<style>
	button {
		flex: none;
	}

	.narrow {
		display: none;
	}

	/* Matches the breakpoint the rest of the app uses for its mobile layout. */
	@media screen and (max-width: 1000px) {
		.wide {
			display: none;
		}

		.narrow {
			display: inline;
		}
	}
</style>

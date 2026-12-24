<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { themeModes, type Theme } from '#lib/theme/variants';

	interface Props {
		theme: Theme;
		active: boolean;
		onSelect: () => void;
		onEdit: () => void;
		/** Only for the user's own themes. */
		onExport?: () => void;
		onDelete?: () => void;
	}

	let { theme, active, onSelect, onEdit, onExport, onDelete }: Props = $props();

	let confirmingDelete = $state(false);
</script>

<div class={['card', 'surface-container-highest', { 'primary-border': active }]}>
	<button type="button" class="select" onclick={onSelect} aria-pressed={active}>
		<span class="modes">
			{#each themeModes as mode (mode)}
				{@const colors = theme.variants[mode]}
				{#if colors}
					<span class="mode" style:background-color={colors['--surface']}>
						<span class="line" style:background-color={colors['--on-surface']}></span>
						<span class="panel" style:background-color={colors['--surface-container-highest']}>
							<span class="dot" style:background-color={colors['--primary']}></span>
							<span class="dot" style:background-color={colors['--secondary']}></span>
							<span class="dot" style:background-color={colors['--tertiary']}></span>
						</span>
					</span>
				{/if}
			{/each}
		</span>
		<span class="name">
			{#if active}<i class="small">check_circle</i>{/if}
			<span>{theme.label}</span>
		</span>
	</button>

	{#if confirmingDelete}
		<div class="confirm">
			<span>{$_('layout.theme.confirmDelete')}</span>
			<div class="actions">
				<button type="button" class="small error" onclick={onDelete}>{$_('delete')}</button>
				<button type="button" class="small transparent" onclick={() => (confirmingDelete = false)}>
					{$_('cancel')}
				</button>
			</div>
		</div>
	{:else}
		<div class="actions">
			<button type="button" class="small transparent edit" onclick={onEdit}>
				<i>{onDelete ? 'edit' : 'tune'}</i>
				<span>{$_(onDelete ? 'layout.theme.editTheme' : 'layout.theme.customize')}</span>
			</button>
			{#if onExport}
				<button
					type="button"
					class="small circle transparent"
					title={$_('layout.theme.exportTheme')}
					aria-label="{$_('layout.theme.exportTheme')}: {theme.label}"
					onclick={onExport}
				>
					<i>download</i>
				</button>
			{/if}
			{#if onDelete}
				<button
					type="button"
					class="small circle transparent"
					title={$_('layout.theme.deletePreset')}
					aria-label="{$_('layout.theme.deletePreset')}: {theme.label}"
					onclick={() => (confirmingDelete = true)}
				>
					<i>delete</i>
				</button>
			{/if}
		</div>
	{/if}
</div>

<style>
	.card {
		box-sizing: border-box;
		overflow: hidden;
		border: 2px solid transparent;
		border-radius: var(--border-radius);
	}

	.card.primary-border {
		border-color: var(--primary);
	}

	.select {
		display: block;
		box-sizing: border-box;
		width: 100%;
		height: auto;
		margin: 0;
		padding: 0.5rem 0.5rem 0;
		background: transparent;
		color: var(--on-surface);
		text-align: start;
	}

	.modes {
		display: flex;
		overflow: hidden;
		border-radius: var(--border-radius);
	}

	.mode {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.4rem;
		padding: 0.5rem;
	}

	.line {
		width: 60%;
		height: 0.25rem;
		border-radius: 1rem;
	}

	.panel {
		display: flex;
		gap: 0.25rem;
		padding: 0.35rem;
		border-radius: var(--border-radius);
	}

	.dot {
		width: 0.75rem;
		height: 0.75rem;
		border-radius: 50%;
	}

	.name {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.5rem 0.25rem 0;
		font-weight: 500;
	}

	.name span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.name i {
		color: var(--primary);
	}

	.actions {
		display: flex;
		align-items: center;
		padding: 0.25rem;
	}

	.actions button {
		margin: 0;
	}

	.edit {
		margin-inline-end: auto !important;
		padding: 0 0.5rem;
	}

	.confirm {
		padding: 0.5rem 0.5rem 0;
	}

	.confirm .actions {
		gap: 0.25rem;
	}
</style>

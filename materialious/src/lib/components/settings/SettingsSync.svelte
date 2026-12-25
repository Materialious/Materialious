<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { exportSettingsToAccount, importSettingsFromAccount } from '#lib/externalSettings/index';
	import { disableSettingsSyncStore } from '#lib/store';

	let settingsTransferMessage = $state('');
	let settingsTransferError = $state(false);

	async function transferSettings(action: 'import' | 'export') {
		settingsTransferMessage = '';
		settingsTransferError = false;
		try {
			if (action === 'import') await importSettingsFromAccount();
			else await exportSettingsToAccount();
			settingsTransferMessage = $_(
				action === 'import'
					? 'layout.settingsImportedFromAccount'
					: 'layout.settingsExportedToAccount'
			);
		} catch (error) {
			settingsTransferError = true;
			settingsTransferMessage = error instanceof Error ? error.message : String(error);
		}
	}
</script>

<div class="field no-margin">
	<nav class="no-padding">
		<div class="max">
			<h6>{$_('layout.syncSettings')}</h6>
			<div class="small-text">{$_('layout.syncSettingsDescription')}</div>
		</div>
		<label class="switch">
			<input
				type="checkbox"
				role="switch"
				aria-label={$_('layout.syncSettings')}
				bind:checked={
					() => !$disableSettingsSyncStore, (enabled) => ($disableSettingsSyncStore = !enabled)
				}
			/>
			<span></span>
		</label>
	</nav>
</div>

<div class="space"></div>
<button class="surface-container-highest" onclick={() => transferSettings('export')}>
	<i>file_export</i>
	<span>{$_('layout.exportSettingsToAccount')}</span>
</button>

<div class="space"></div>
<button class="surface-container-highest" onclick={() => transferSettings('import')}>
	<i>file_download</i>
	<span>{$_('layout.importSettingsFromAccount')}</span>
</button>
{#if settingsTransferMessage}
	<p class:error-text={settingsTransferError} role="status">{settingsTransferMessage}</p>
{/if}

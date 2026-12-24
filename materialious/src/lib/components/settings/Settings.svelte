<script lang="ts">
	import { onDestroy } from 'svelte';
	import ui from 'beercss';
	import LogoutButton from './LogoutButton.svelte';
	import { scannedTransferCode } from '#lib/deviceTransfer/scannedCode';
	import { isMaterialiousAccountActive } from '#lib/backend';
	import { isOwnBackend } from '#lib/shared/index';
	import { addToast } from '#lib/components/Toast.svelte';
	import { _ } from '#lib/i18n/index';
	import { invidiousAuthStore, materialiousBackendStore, rawMasterKeyStore } from '#lib/store';
	import { isMobile, keyCodeMap } from '#lib/utils';
	import { getNextFocus } from '@bbc/tv-lrud-spatial';
	import {
		getSettingsTabs,
		getTabLabel,
		updateAccountTabs,
		type SettingsTab,
		type SettingsTabCategories
	} from './tabs';

	let activeTab: SettingsTabCategories = $state('interface');

	let triggerListElement: HTMLElement | undefined = $state();
	let mobileTriggerListElement: HTMLElement | undefined = $state();

	function handleTriggerKeyDown(event: KeyboardEvent, scope: HTMLElement | undefined) {
		const keyCode = keyCodeMap[event.key];
		if (!keyCode) return;

		const currentFocus = (event.target as HTMLElement).closest(
			'[id^="tab-trigger-"]'
		) as HTMLElement;
		const nextFocus = getNextFocus(currentFocus, keyCode, scope);

		if (nextFocus && nextFocus.id) {
			event.preventDefault();
			const tabId = nextFocus.id.replace('tab-trigger-', '') as SettingsTabCategories;
			activeTab = tabId;
			nextFocus.focus();
		}
	}

	let dialog: HTMLDialogElement | undefined = $state();

	let openForTransfer = $state(false);

	// Subscribed before the transfer tab mounts and takes the code.
	onDestroy(
		scannedTransferCode.subscribe((code) => {
			if (!code) return;
			if (isMaterialiousAccountActive()) {
				scannedTransferCode.set(null);
				addToast({ data: { text: $_('deviceTransfer.accountActive') } });
			} else if (isOwnBackend()?.requireAuth) {
				scannedTransferCode.set(null);
			} else {
				activeTab = 'transfer';
				openForTransfer = true;
			}
		})
	);

	$effect(() => {
		if (!openForTransfer || !dialog) return;
		openForTransfer = false;
		if (!dialog.open) void ui('#dialog-settings');
	});

	const isActive = (id: string) => activeTab === id;

	let mobileCategoriesButton: HTMLElement | undefined = $state();

	let tabs: SettingsTab[] = $state(updateAccountTabs(getSettingsTabs()));

	rawMasterKeyStore.subscribe(() => {
		tabs = updateAccountTabs(tabs);
	});

	materialiousBackendStore.subscribe(() => {
		tabs = updateAccountTabs(tabs);
	});

	invidiousAuthStore.subscribe(() => {
		tabs = updateAccountTabs(tabs);
	});
</script>

<dialog bind:this={dialog} id="dialog-settings" class="surface-container">
	<nav class="settings-header">
		<h4 class="max">{$_('layout.settings')}</h4>
		<button class="circle transparent" data-ui="#dialog-settings" aria-label={$_('cancel')}>
			<i>close</i>
		</button>
	</nav>

	<div class="settings-body">
		<nav class="wrap s">
			{#if tabs}
				{@const currentTab = tabs.find((tab) => tab.id === activeTab)}

				{#if currentTab}
					<button
						bind:this={mobileCategoriesButton}
						class="large surface-container-highest max"
						data-ui="#tab-menu"
					>
						<i>{currentTab.icon}</i>
						<span>{getTabLabel(currentTab, $_)}</span>
						<menu
							style="width: 100%;"
							data-ui="#tab-menu"
							id="tab-menu"
							bind:this={mobileTriggerListElement}
							onkeydown={(e) => handleTriggerKeyDown(e, mobileTriggerListElement)}
							role="tablist"
							aria-orientation="vertical"
						>
							{#each tabs as tab (tab)}
								<li
									id="tab-trigger-{tab.id}"
									role="tab"
									aria-selected={isActive(tab.id)}
									tabindex="0"
									onclick={() => {
										activeTab = tab.id;
										mobileCategoriesButton?.click();
									}}
								>
									<i>{tab.icon}</i>
									<span>{getTabLabel(tab, $_)}</span>
								</li>
							{/each}
						</menu>
					</button>
				{/if}
			{/if}
		</nav>
		<div class="s">
			<div class="space"></div>
			<div class="divider"></div>
		</div>

		<div class="grid">
			<div class="settings-sidebar s12 m4 l4 m l">
				<div class="padding">
					<div
						class="categories"
						bind:this={triggerListElement}
						onkeydown={(e) => handleTriggerKeyDown(e, triggerListElement)}
						role="tablist"
						aria-orientation="vertical"
					>
						{#each tabs as tab (tab)}
							<button
								id="tab-trigger-{tab.id}"
								class:active={isActive(tab.id)}
								class:surface-container-lowest={isActive(tab.id)}
								class:surface-container-highest={!isActive(tab.id)}
								role="tab"
								aria-selected={isActive(tab.id)}
								tabindex="0"
								onclick={() => (activeTab = tab.id)}
							>
								<i>{tab.icon}</i>
								<span>{getTabLabel(tab, $_)}</span>
							</button>
							<div class="space"></div>
						{/each}
					</div>
					{#if !isMobile()}
						<LogoutButton fullWidth closeSettings />
					{/if}
				</div>
			</div>
			<div class="s12 m8 l8">
				<div class="settings padding">
					{#each tabs as tab (tab)}
						<div role="tabpanel" aria-labelledby="tab-trigger-{tab.id}" hidden={!isActive(tab.id)}>
							<tab.component />
						</div>
					{/each}
				</div>
			</div>
		</div>
	</div>
</dialog>

<style>
	#dialog-settings {
		width: 800px;
		height: 80vh;
		max-height: 80vh;
		display: flex;
		flex-direction: column;
	}

	.settings-header {
		margin-bottom: 1em;
		padding: 1rem 1rem 0;
	}

	.settings-body {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
	}

	.settings-sidebar {
		height: 100%;
		overflow-y: auto;
	}

	.settings {
		height: 100%;
		min-height: 0;
		box-sizing: border-box;
		overflow-y: auto;
		padding-right: 10px;
	}

	.grid {
		flex: 1;
		margin-top: 0 !important;
		min-height: 0;
		height: 0 !important;
	}

	.grid > div {
		min-height: 0;
	}

	.grid .m,
	.grid .l {
		border-right: solid 1px var(--secondary);
		border-radius: 0;
	}

	dialog {
		padding: 0;
	}

	.categories button {
		width: 100%;
		box-sizing: border-box !important;
	}

	@media screen and (max-width: 800px) {
		#dialog-settings {
			top: 0;
			box-sizing: border-box;
			width: 100vw;
			height: 100vh;
			height: 100dvh;
			max-height: 100dvh;
			min-height: 100dvh;
			margin: 0;
			border-radius: 0 !important;
		}

		.settings-header {
			padding: 0;
		}

		.settings {
			height: 100%;
		}

		#tab-menu {
			height: fit-content !important;
			max-height: fit-content !important;
		}
	}
</style>

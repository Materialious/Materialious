<script lang="ts">
	import { resolve } from '$app/paths';
	import ui from 'beercss';
	import { bookmarkletSaveToUrl } from '#lib/externalSettings/index';
	import { letterCase, titleCases, type TitleCase } from '#lib/letterCasing';
	import { Capacitor } from '@capacitor/core';
	import { iso31661 } from 'iso-3166';
	import { isContentRegion } from '#lib/regions';
	import { _ } from '#lib/i18n/index';
	import { isUnrestrictedPlatform, remoteMaterialiousSupported } from '#lib/backend';
	import { timeout, isMobile } from '#lib/utils';
	import { shareURL } from '#lib/download';
	import { getPages, type Pages } from '#lib/navPages';
	import {
		setInvidiousInstance,
		invidiousLogout,
		setMaterialiousBackend,
		removeMaterialiousBackend
	} from '#lib/auth';
	import {
		invidiousAuthStore,
		backendInUseStore,
		materialiousBackendStore,
		invidiousInstanceStore,
		interfaceAndroidUseNativeShare,
		interfaceAutoExpandChapters,
		interfaceAutoExpandComments,
		interfaceAutoExpandDesc,
		interfaceWatchOnYouTubeButton,
		interfaceHideShorts,
		interfaceDefaultPage,
		interfaceDisableAutoUpdate,
		interfaceCustomTitleBar,
		interfaceForceCase,
		interfaceRegionStore,
		interfaceSearchHistoryEnabled,
		interfaceSearchSuggestionsStore,
		searchHistoryStore,
		watchHistoryEnabledStore,
		interfacePreserveTranslation,
		interfaceMobileBackButtonStore
	} from '../../store';
	import { isOwnBackend } from '#lib/shared/index';
	import ComboBox from '../ComboBox.svelte';
	import AllowInsecureRequests from '../AllowInsecureRequests.svelte';
	import LogoutButton from './LogoutButton.svelte';

	let invidiousInstance = $derived($invidiousInstanceStore ?? '');

	let invalidInstance = $state(false);

	function closeSettings() {
		if (document.querySelector<HTMLDialogElement>('#dialog-settings')?.open) {
			ui('#dialog-settings');
		}
	}

	let materialiousBackend = $derived($materialiousBackendStore ?? '');

	let invalidMaterialiousBackend = $state(false);

	async function setMaterialiousInstance(event: Event) {
		event.preventDefault();
		if (!remoteMaterialiousSupported()) return;
		invalidMaterialiousBackend = !(await setMaterialiousBackend(materialiousBackend));

		if (invalidMaterialiousBackend) return;

		await timeout(100);
		location.reload();
	}

	async function removeMaterialiousInstance() {
		if (!remoteMaterialiousSupported()) return;
		await removeMaterialiousBackend();

		await timeout(100);
		location.reload();
	}

	async function setInstance(event: Event) {
		event.preventDefault();
		invalidInstance = !(await setInvidiousInstance(invidiousInstance));

		if (invalidInstance) return;

		await timeout(100);
		location.reload();
	}

	async function setBackend(backend: string) {
		backendInUseStore.set(backend as 'ivg' | 'yt');
		await timeout(100);
		location.reload();
	}

	if (Capacitor.getPlatform() === 'electron') {
		interfaceDisableAutoUpdate.subscribe((isDisabled) => {
			window.electronAPI.doUpdateCheck(isDisabled);
		});
	}

	function toggleCustomTitleBar() {
		const enabled = !$interfaceCustomTitleBar;
		interfaceCustomTitleBar.set(enabled);
		// The window is recreated so the OS frame can change.
		void window.electronAPI?.setCustomTitleBar(enabled).catch(() => {});
	}

	let pages: Pages = $state([]);
	invidiousAuthStore.subscribe(() => {
		pages = getPages();
	});
</script>

{#if isUnrestrictedPlatform()}
	<ComboBox
		label={$_('backend')}
		defaultValue={$backendInUseStore}
		onChange={setBackend}
		options={[
			{ label: 'Invidious', value: 'ivg' },
			{ label: 'YouTube (Experimental)', value: 'yt' }
		]}
	/>

	{#if $backendInUseStore === 'ivg'}
		<form onsubmit={setInstance}>
			<nav>
				<div
					class="field prefix label surface-container-highest max"
					class:invalid={invalidInstance}
				>
					<i>link</i>
					<input
						tabindex="0"
						bind:value={invidiousInstance}
						name="invidious-instance"
						type="text"
					/>
					<label tabindex="-1" for="invidious-instance">{$_('invidiousInstance')}</label>
					{#if invalidInstance}
						<span class="error">{$_('invalidInstance')}</span>
					{/if}
				</div>
				<button class="circle">
					<i>done</i>
				</button>
			</nav>
		</form>
		<nav class="wrap">
			<LogoutButton class={isMobile() ? '' : 's'} />
			{#if (isOwnBackend()?.internalAuth || $materialiousBackendStore) && $invidiousInstanceStore}
				{#if !$invidiousAuthStore}
					<a
						class="button surface-container-highest"
						href={resolve('/(app)/login/invidious')}
						onclick={closeSettings}
					>
						<i>link</i>
						<span>{$_('linkInvidious')}</span>
					</a>
				{:else}
					<button
						class="surface-container-highest"
						onclick={async () => {
							closeSettings();
							await invidiousLogout();
						}}
					>
						<i>link_off</i>
						<span>{$_('unlinkInvidious')}</span>
					</button>
				{/if}
			{/if}
		</nav>
		<div class="space"></div>
	{:else}
		<LogoutButton class={isMobile() ? '' : 's'} />
		<div class="space"></div>
	{/if}

	<AllowInsecureRequests show={invalidInstance || invalidMaterialiousBackend} />
{:else}
	<LogoutButton class={isMobile() ? '' : 's'} />
{/if}

{#if remoteMaterialiousSupported()}
	<div class="settings">
		<form onsubmit={setMaterialiousInstance}>
			<nav>
				<div
					class="field prefix label suffix surface-container-highest max"
					class:invalid={invalidMaterialiousBackend}
					style="min-width: 0"
				>
					<i>link</i>
					<input
						tabindex="0"
						bind:value={materialiousBackend}
						name="materialious-backend"
						type="text"
					/>
					<label tabindex="-1" for="materialious-backend">{$_('materialiousBackendUrl')}</label>
					{#if invalidMaterialiousBackend}
						<span class="error">{$_('invalidInstance')}</span>
					{/if}
					{#if materialiousBackend}
						<i
							class="front"
							role="presentation"
							title={$_('removeMaterialiousBackend')}
							onclick={removeMaterialiousInstance}>close</i
						>
					{/if}
				</div>
				<button class="circle" style="flex-shrink: 0">
					<i>done</i>
				</button>
			</nav>
		</form>
	</div>
{/if}

<div class="field no-margin">
	<nav class="no-padding">
		<div class="max">
			<div>{$_('layout.searchHistory')}</div>
		</div>
		<label class="switch" tabindex="0">
			<input
				type="checkbox"
				bind:checked={$interfaceSearchHistoryEnabled}
				onclick={() => {
					interfaceSearchHistoryEnabled.set(!$interfaceSearchHistoryEnabled);
					searchHistoryStore.set([]);
				}}
				role="switch"
			/>
			<span></span>
		</label>
	</nav>
</div>

<div class="field no-margin">
	<nav class="no-padding">
		<div class="max">
			<div>{$_('layout.historyEnabled')}</div>
		</div>
		<label class="switch" tabindex="0">
			<input
				type="checkbox"
				bind:checked={$watchHistoryEnabledStore}
				onclick={() => watchHistoryEnabledStore.set(!$watchHistoryEnabledStore)}
				role="switch"
			/>
			<span></span>
		</label>
	</nav>
</div>

<div class="field no-margin">
	<nav class="no-padding">
		<div class="max">
			<div>{$_('layout.searchSuggestions')}</div>
		</div>
		<label class="switch" tabindex="0">
			<input
				type="checkbox"
				bind:checked={$interfaceSearchSuggestionsStore}
				onclick={() => interfaceSearchSuggestionsStore.set(!$interfaceSearchSuggestionsStore)}
				role="switch"
			/>
			<span></span>
		</label>
	</nav>
</div>

<div class="field no-margin">
	<nav class="no-padding">
		<div class="max">
			<div>{$_('layout.expandDescription')}</div>
		</div>
		<label class="switch" tabindex="0">
			<input
				type="checkbox"
				bind:checked={$interfaceAutoExpandDesc}
				onclick={() => interfaceAutoExpandDesc.set(!$interfaceAutoExpandDesc)}
				role="switch"
			/>
			<span></span>
		</label>
	</nav>
</div>

<div class="field no-margin">
	<nav class="no-padding">
		<div class="max">
			<div>{$_('layout.expandChapters')}</div>
		</div>
		<label class="switch" tabindex="0">
			<input
				type="checkbox"
				bind:checked={$interfaceAutoExpandChapters}
				onclick={() => interfaceAutoExpandChapters.set(!$interfaceAutoExpandChapters)}
				role="switch"
			/>
			<span></span>
		</label>
	</nav>
</div>

<div class="field no-margin">
	<nav class="no-padding">
		<div class="max">
			<div>{$_('layout.expandComments')}</div>
		</div>
		<label class="switch" tabindex="0">
			<input
				type="checkbox"
				bind:checked={$interfaceAutoExpandComments}
				onclick={() => interfaceAutoExpandComments.set(!$interfaceAutoExpandComments)}
				role="switch"
			/>
			<span></span>
		</label>
	</nav>
</div>

<div class="field no-margin">
	<nav class="no-padding">
		<div class="max">
			<div>{$_('layout.watchOnYouTubeButton')}</div>
		</div>
		<label class="switch" tabindex="0">
			<input
				type="checkbox"
				bind:checked={$interfaceWatchOnYouTubeButton}
				onclick={() => interfaceWatchOnYouTubeButton.set(!$interfaceWatchOnYouTubeButton)}
				role="switch"
			/>
			<span></span>
		</label>
	</nav>
</div>

{#if $backendInUseStore !== 'yt'}
	<div class="field no-margin">
		<nav class="no-padding">
			<div class="max">
				<div>{$_('layout.hideShorts')}</div>
			</div>
			<label class="switch" tabindex="0">
				<input
					type="checkbox"
					bind:checked={$interfaceHideShorts}
					onclick={() => interfaceHideShorts.set(!$interfaceHideShorts)}
					role="switch"
				/>
				<span></span>
			</label>
		</nav>
	</div>
{/if}

<div class="field no-margin">
	<nav class="no-padding">
		<div class="max">
			<div>{$_('layout.preserveTranslation')}</div>
		</div>
		<label class="switch" tabindex="0">
			<input
				type="checkbox"
				bind:checked={$interfacePreserveTranslation}
				onclick={() => interfacePreserveTranslation.set(!$interfacePreserveTranslation)}
				role="switch"
			/>
			<span></span>
		</label>
	</nav>
</div>

{#if isMobile()}
	<div class="field no-margin">
		<nav class="no-padding">
			<div class="max">
				<div>{$_('layout.showMobileBackButton')}</div>
			</div>
			<label class="switch" tabindex="0">
				<input
					type="checkbox"
					bind:checked={$interfaceMobileBackButtonStore}
					onclick={() => interfaceMobileBackButtonStore.set(!$interfaceMobileBackButtonStore)}
					role="switch"
				/>
				<span></span>
			</label>
		</nav>
	</div>
{/if}

{#if Capacitor.getPlatform() == 'android'}
	<div class="field no-margin">
		<nav class="no-padding">
			<div class="max">
				<div>{$_('layout.androidNativeShare')}</div>
			</div>
			<label class="switch" tabindex="0">
				<input
					type="checkbox"
					bind:checked={$interfaceAndroidUseNativeShare}
					onclick={() => interfaceAndroidUseNativeShare.set(!$interfaceAndroidUseNativeShare)}
					role="switch"
				/>
				<span></span>
			</label>
		</nav>
	</div>
{/if}

{#if Capacitor.getPlatform() == 'electron'}
	<div class="field no-margin">
		<nav class="no-padding">
			<div class="max">
				<div>{$_('layout.disableAutoUpdate')}</div>
			</div>
			<label class="switch" tabindex="0">
				<input
					type="checkbox"
					bind:checked={$interfaceDisableAutoUpdate}
					onclick={() => interfaceDisableAutoUpdate.set(!$interfaceDisableAutoUpdate)}
					role="switch"
				/>
				<span></span>
			</label>
		</nav>
	</div>
	{#if window.electronAPI?.customTitleBarSupported}
		<div class="field no-margin">
			<nav class="no-padding">
				<div class="max">
					<div>{$_('layout.customTitleBar')}</div>
				</div>
				<label class="switch" tabindex="0">
					<input
						type="checkbox"
						bind:checked={$interfaceCustomTitleBar}
						onclick={toggleCustomTitleBar}
						role="switch"
					/>
					<span></span>
				</label>
			</nav>
		</div>
	{/if}
{/if}

<ComboBox
	label={$_('region')}
	defaultValue={$interfaceRegionStore}
	options={iso31661
		.filter((region) => isContentRegion(region.alpha2))
		.map((region) => {
			return {
				label: region.name,
				value: region.alpha2
			};
		})}
	onChange={(value) => interfaceRegionStore.set(value)}
/>

<ComboBox
	label={$_('letterCase')}
	defaultValue={$interfaceForceCase}
	options={[
		...titleCases.map((caseType) => {
			return {
				label: letterCase(`${caseType}`, caseType),
				value: caseType as string
			};
		})
	]}
	onChange={(value) => interfaceForceCase.set(value as TitleCase)}
/>

<ComboBox
	label={$_('defaultPage')}
	defaultValue={$interfaceDefaultPage}
	options={pages.map((page) => {
		return {
			label: page.name,
			value: page.href
		};
	})}
	onChange={(value) => interfaceDefaultPage.set(value)}
/>

{#if !Capacitor.isNativePlatform()}
	<div class="space"></div>
	<div class="settings">
		<h6>{$_('layout.bookmarklet')}</h6>
		<div class="space"></div>
		<button
			class="no-margin surface-container-highest"
			onclick={async () => {
				await shareURL(bookmarkletSaveToUrl());
			}}
		>
			<i>content_copy</i>
			<span>{$_('copyUrl')}</span>
		</button>
	</div>
{/if}

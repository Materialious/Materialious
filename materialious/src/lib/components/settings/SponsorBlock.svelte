<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { get } from 'svelte/store';
	import { ensureNoTrailingSlash, isAndroidTv } from '#lib/utils';
	import {
		sponsorBlockCategoriesStore,
		sponsorBlockDisplayToastStore,
		sponsorBlockSegmentSubmissionsEnabledStore,
		sponsorBlockStore,
		sponsorBlockTimelineStore,
		sponsorBlockUrlStore
	} from '../../store';
	import ComboBox from '../ComboBox.svelte';
	import {
		getSponsorBlockUsername,
		setSponsorBlockUsername,
		sponsorBlockCategories
	} from '#lib/sponsorblock';

	const supportsSegmentSubmissions = !isAndroidTv();

	let sponsorBlockInstance = $state(get(sponsorBlockUrlStore));
	let sponsorBlockUsername = $state('');
	let usernameLoading = $state(false);
	let usernameSubmitting = $state(false);
	let usernameError = $state<string | undefined>();
	let loadedIdentityKey = $state<string | null | undefined>();

	function onSponsorSet(category: string, givenValue: string) {
		const value = givenValue as 'automatic' | 'manual' | 'timeline' | 'disabled';

		const categories = get(sponsorBlockCategoriesStore);

		if (value !== 'disabled') {
			categories[category] = value;
		} else {
			delete categories[category];
		}

		sponsorBlockCategoriesStore.set(categories);
	}

	async function loadSponsorBlockUsername(): Promise<void> {
		usernameLoading = true;
		usernameError = undefined;

		try {
			sponsorBlockUsername = await getSponsorBlockUsername();
		} catch (error) {
			usernameError =
				error instanceof Error ? error.message : $_('layout.sponsors.failedToRetrieveUsername');

			console.error($_('layout.sponsors.failedToRetrieveUsername'), error);
		} finally {
			usernameLoading = false;
		}
	}

	async function submitSponsorBlockUsername(): Promise<void> {
		if (usernameSubmitting) return;

		const username = sponsorBlockUsername.trim();

		if (!username) return;

		usernameSubmitting = true;
		usernameError = undefined;

		try {
			sponsorBlockUsername = await setSponsorBlockUsername(username);
		} catch (error) {
			usernameError =
				error instanceof Error ? error.message : $_('layout.sponsors.failedToSetUsername');

			console.error($_('layout.sponsors.failedToSetUsername'), error);
		} finally {
			usernameSubmitting = false;
		}
	}

	$effect(() => {
		if (!supportsSegmentSubmissions) return;

		if (!$sponsorBlockSegmentSubmissionsEnabledStore) {
			loadedIdentityKey = undefined;
			return;
		}

		const identityKey = $sponsorBlockUrlStore;

		if (loadedIdentityKey === identityKey) return;

		loadedIdentityKey = identityKey;

		void loadSponsorBlockUsername();
	});
</script>

<form
	onsubmit={(event: Event) => {
		event.preventDefault();
		sponsorBlockUrlStore.set(ensureNoTrailingSlash(sponsorBlockInstance));
	}}
>
	<nav>
		<div class="field prefix label surface-container-highest max">
			<i>link</i>
			<input
				tabindex="0"
				bind:value={sponsorBlockInstance}
				name="sponsorblock-instance"
				type="text"
			/>
			<label tabindex="-1" for="sponsorblock-instance">{$_('layout.instanceUrl')}</label>
		</div>
		<button class="circle">
			<i>done</i>
		</button>
	</nav>
</form>

<nav class="no-padding">
	<div class="max">
		<p>{$_('enabled')}</p>
	</div>
	<label class="switch">
		<input
			bind:checked={$sponsorBlockStore}
			onclick={() => sponsorBlockStore.set(!$sponsorBlockStore)}
			type="checkbox"
			role="switch"
		/>
		<span></span>
	</label>
</nav>

<nav class="no-padding">
	<div class="max">
		<p>{$_('layout.sponsors.disableToast')}</p>
	</div>
	<label class="switch">
		<input
			bind:checked={$sponsorBlockDisplayToastStore}
			onclick={() => sponsorBlockDisplayToastStore.set(!$sponsorBlockDisplayToastStore)}
			type="checkbox"
			role="switch"
		/>
		<span></span>
	</label>
</nav>

<nav class="no-padding">
	<div class="max">
		<p>{$_('layout.sponsors.disableTimeline')}</p>
	</div>
	<label class="switch">
		<input bind:checked={$sponsorBlockTimelineStore} type="checkbox" role="switch" />
		<span></span>
	</label>
</nav>

{#if supportsSegmentSubmissions}
	<nav class="no-padding">
		<div class="max">
			<p>{$_('layout.sponsors.enableSegmentSubmissions')}</p>
		</div>
		<label class="switch">
			<input
				bind:checked={$sponsorBlockSegmentSubmissionsEnabledStore}
				type="checkbox"
				role="switch"
			/>
			<span></span>
		</label>
	</nav>
{/if}

{#if supportsSegmentSubmissions && $sponsorBlockSegmentSubmissionsEnabledStore}
	<form
		onsubmit={(event: SubmitEvent) => {
			event.preventDefault();
			void submitSponsorBlockUsername();
		}}
	>
		<nav>
			<div class="field label surface-container-highest max">
				<input
					bind:value={sponsorBlockUsername}
					id="sponsorblock-username"
					name="sponsorblock-username"
					type="text"
					placeholder={$_('layout.sponsors.sponsorBlockUsername')}
					autocomplete="off"
					autocapitalize="off"
					autocorrect="off"
					spellcheck="false"
					disabled={usernameLoading || usernameSubmitting}
				/>
				<label for="sponsorblock-username">
					{$_('layout.sponsors.sponsorBlockUsername')}
				</label>
			</div>

			<button
				class="circle"
				type="submit"
				disabled={usernameLoading || usernameSubmitting || !sponsorBlockUsername.trim()}
				aria-label={$_('layout.sponsors.setSponsorBlockUsername')}
			>
				{#if usernameLoading || usernameSubmitting}
					<progress class="circle small"></progress>
				{:else}
					<i>done</i>
				{/if}
			</button>
		</nav>

		{#if usernameError}
			<p class="error">{usernameError}</p>
		{/if}
	</form>
{/if}

<hr style="margin: 1em 0;" />

<p class="bold">{$_('layout.sponsors.Catagories')}</p>

{#each sponsorBlockCategories as sponsor (sponsor)}
	{@const currentCategoryTrigger = $sponsorBlockCategoriesStore[sponsor.category]}

	<div class="field middle-align">
		<nav class="no-padding combobox">
			<div class="max">
				<p>{$_(sponsor.labelKey)}</p>
			</div>
			<ComboBox
				options={[
					{ label: $_('disabled'), value: 'disabled' },
					{ label: $_('layout.sponsors.automatic'), value: 'automatic' },
					{ label: $_('layout.sponsors.manual'), value: 'manual' },
					{ label: $_('layout.sponsors.timeline'), value: 'timeline' }
				]}
				defaultValue={currentCategoryTrigger ?? 'disabled'}
				onChange={(value) => onSponsorSet(sponsor.category, value)}
			/>
		</nav>
	</div>
{/each}

<style>
	@media screen and (max-width: 640px) {
		nav.combobox {
			flex-direction: column;
			align-items: start;
		}
	}
</style>

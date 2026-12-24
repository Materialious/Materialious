<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { subscriptionTargets, type SubscriptionTarget } from '#lib/accountProviders';
	import { isInvidiousAccountActive, isMaterialiousAccountActive, isYTBackend } from '#lib/backend';
	import {
		backendInUseStore,
		invidiousAuthStore,
		invidiousHistoryEnabledStore,
		invidiousInstanceStore,
		rawMasterKeyStore,
		subscriptionTargetStore,
		watchHistoryEnabledStore
	} from '#lib/store';
	import {
		copySubscriptions,
		findMissingSubscriptions,
		reloadSubscriptionFeed,
		subscriptionProviderLabel,
		type SubscriptionCopy
	} from '#lib/subscriptionAccounts';
	import Select from '../Select.svelte';
	import { addToast, toaster } from '../Toast.svelte';

	const COPY_TOAST = 'copy-subscriptions';

	// The helpers read stores without tracking them, so name what they depend on.
	const logins = $derived.by(() => {
		void [$rawMasterKeyStore, $invidiousAuthStore, $invidiousInstanceStore, $backendInUseStore];
		return {
			materialious: isMaterialiousAccountActive(),
			invidious: isInvidiousAccountActive(),
			youtubeEngine: isYTBackend()
		};
	});
	const showSubscriptions = $derived(
		!logins.youtubeEngine && (logins.materialious || logins.invidious)
	);
	const canCopy = $derived(showSubscriptions && logins.materialious && logins.invidious);

	const targetOptions = $derived(
		subscriptionTargets
			.filter((target) => {
				if (target === 'materialious' || target === 'invidious') {
					return logins[target] || target === $subscriptionTargetStore;
				}
				return true;
			})
			.map((target) => ({
				value: target,
				label:
					target === 'all'
						? $_('subscriptionAccounts.all')
						: $_('subscriptionAccounts.only', { account: subscriptionProviderLabel(target, $_) })
			}))
	);

	let copyDialog = $state<HTMLDialogElement>();
	let missing = $state<SubscriptionCopy>();
	let busy = $state(false);

	async function changeTarget(target: string) {
		subscriptionTargetStore.set(target as SubscriptionTarget);
		await reloadSubscriptionFeed();
	}

	async function checkMissing() {
		if (busy) return;
		busy = true;
		try {
			missing = await findMissingSubscriptions();
			if (missing.materialious.length + missing.invidious.length === 0) {
				addToast({ data: { text: $_('subscriptionAccounts.copyMatched'), icon: 'done' } });
				return;
			}
			copyDialog?.showModal();
		} catch (error) {
			console.error('Failed to compare subscriptions', error);
			addToast({ data: { text: $_('subscriptionAccounts.copyFailed'), icon: 'error' } });
		} finally {
			busy = false;
		}
	}

	async function copyMissing() {
		if (busy || !missing) return;
		busy = true;
		copyDialog?.close();
		addToast({
			id: COPY_TOAST,
			data: { text: $_('subscriptionAccounts.copying'), icon: 'hourglass_top' },
			closeDelay: 0
		});
		try {
			const { added, failed } = await copySubscriptions(missing);
			addToast({
				data: failed
					? { text: $_('subscriptionAccounts.copyIncomplete', { added, failed }), icon: 'error' }
					: { text: $_('subscriptionAccounts.copyFinished', { added }), icon: 'done' }
			});
		} finally {
			toaster.removeToast(COPY_TOAST);
			missing = undefined;
			busy = false;
		}
	}
</script>

{#if showSubscriptions || logins.invidious}
	<h5 class="no-margin">{$_('subscriptionAccounts.title')}</h5>
	<div class="space"></div>

	{#if showSubscriptions}
		<Select
			label={$_('subscriptionAccounts.saveTo')}
			defaultValue={$subscriptionTargetStore}
			options={targetOptions}
			onChange={changeTarget}
		/>
		<p>{$_('subscriptionAccounts.changeInfo')}</p>
	{/if}

	{#if logins.invidious}
		<div class="field no-margin">
			<nav class="no-padding">
				<div class="max">
					<div>{$_('subscriptionAccounts.sendHistory')}</div>
				</div>
				<label class="switch" tabindex="0">
					<input
						type="checkbox"
						bind:checked={$invidiousHistoryEnabledStore}
						disabled={!$watchHistoryEnabledStore}
						role="switch"
					/>
					<span></span>
				</label>
			</nav>
		</div>
	{/if}

	{#if canCopy}
		<div class="space"></div>
		<button class="no-margin surface-container-highest" onclick={checkMissing} disabled={busy}>
			<i>sync_alt</i>
			<span>{$_('subscriptionAccounts.copyMissing')}</span>
		</button>
	{/if}
	{#if logins.materialious}
		<div class="space"></div>
		<div class="divider"></div>
		<div class="space"></div>
	{/if}
{/if}

<dialog bind:this={copyDialog} class="padding" aria-labelledby="copy-subscriptions-title">
	<h6 id="copy-subscriptions-title">{$_('subscriptionAccounts.copyMissing')}</h6>
	<p>
		{$_('subscriptionAccounts.copyConfirm', {
			toMaterialious: missing?.materialious.length ?? 0,
			toInvidious: missing?.invidious.length ?? 0
		})}
	</p>
	<nav class="right-align">
		<button class="transparent" onclick={() => copyDialog?.close()}>{$_('cancel')}</button>
		<button onclick={copyMissing} disabled={busy}>{$_('subscriptionAccounts.copy')}</button>
	</nav>
</dialog>

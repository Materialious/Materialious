<script lang="ts">
	import { isMaterialiousAccountActive } from '#lib/backend';
	import { rawMasterKeyStore } from '#lib/store';
	import SettingsSync from './SettingsSync.svelte';
	import SubscriptionAccounts from './SubscriptionAccounts.svelte';
</script>

<SubscriptionAccounts />

{#if $rawMasterKeyStore && isMaterialiousAccountActive()}
	<SettingsSync />
{/if}

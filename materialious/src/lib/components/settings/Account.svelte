<script lang="ts">
	import { isMaterialiousAccountActive } from '#lib/backend';
	import { rawMasterKeyStore } from '#lib/store';
	import InternalAccount from './InternalAccount.svelte';
	import SubscriptionAccounts from './SubscriptionAccounts.svelte';
</script>

<SubscriptionAccounts />

{#if $rawMasterKeyStore && isMaterialiousAccountActive()}
	<InternalAccount />
{/if}

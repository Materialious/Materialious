<script lang="ts">
	import { isMaterialiousAccountActive } from '#lib/backend';
	import { rawMasterKeyStore } from '#lib/store';
	import InternalAccount from './InternalAccount.svelte';
</script>

{#if $rawMasterKeyStore && isMaterialiousAccountActive()}
	<InternalAccount />
{/if}

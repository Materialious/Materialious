<script lang="ts">
	import { Capacitor } from '@capacitor/core';
	import { _ } from '#lib/i18n/index';
	import { interfaceAllowInsecureRequests } from '#lib/stores';

	// Syncing the setting to the native layer lives in #lib/nativeProxyAuth so it applies at startup.
	let { show = false }: { show?: boolean } = $props();

	function toggle() {
		interfaceAllowInsecureRequests.set(!$interfaceAllowInsecureRequests);
	}
</script>

{#if Capacitor.isNativePlatform() && (show || $interfaceAllowInsecureRequests)}
	<div class="field no-margin">
		<nav class="no-padding">
			<div class="max"><div>{$_('layout.allowInsecureRequests')}</div></div>
			<label class="switch">
				<input
					type="checkbox"
					checked={$interfaceAllowInsecureRequests}
					onclick={toggle}
					role="switch"
				/>
				<span></span>
			</label>
		</nav>
	</div>
{/if}

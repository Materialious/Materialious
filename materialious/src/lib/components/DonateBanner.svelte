<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { donateBannerDismissedYearStore, donateBannerNeverShowStore } from '#lib/store';

	const SPONSOR_URL = 'https://github.com/sponsors/WardPearce/';

	const now = new Date();
	const year = now.getFullYear();
	// Shown from 15 to 31 December (getMonth is zero-based).
	const inDonationWindow = now.getMonth() === 11 && now.getDate() >= 15;

	const visible = $derived(
		inDonationWindow && !$donateBannerNeverShowStore && $donateBannerDismissedYearStore !== year
	);
</script>

{#if visible}
	<article
		class="surface-container-low small-margin small-padding row top-align"
		role="region"
		aria-label={$_('donate')}
	>
		<div class="max center-align left-padding">
			<p class="no-margin">
				{$_('donateBanner.message')}
			</p>
			<nav class="center-align wrap small-space top-margin">
				<a class="button small" href={SPONSOR_URL} target="_blank" referrerpolicy="no-referrer">
					<span>{$_('donate')}</span>
				</a>
				<button class="small border" onclick={() => donateBannerNeverShowStore.set(true)}>
					<span>{$_('donateBanner.neverShow')}</span>
				</button>
			</nav>
		</div>
		<button
			class="circle transparent small no-margin"
			aria-label={$_('donateBanner.dismiss')}
			title={$_('donateBanner.dismiss')}
			onclick={() => donateBannerDismissedYearStore.set(year)}
		>
			<i>close</i>
		</button>
	</article>
{/if}

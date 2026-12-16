<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { donateBannerDismissedYearStore } from '#lib/store';
	import { isAndroidTv } from '#lib/utils';

	const SPONSOR_URL = 'https://github.com/sponsors/WardPearce/';

	// Yearly activity from github.com/Materialious/Materialious, hardcoded rather than
	// fetched so users' IPs aren't sent to GitHub. PRs exclude bots (Dependabot, Renovate, Weblate).
	// Update each December; stats are only shown when `year` matches the current year.
	const STATS = { year: 2026, prs: 251, issues: 331, releases: 135 };

	const now = new Date();
	const year = now.getFullYear();
	// Shown from 15 to 31 December (getMonth is zero-based).
	const inDonationWindow = now.getMonth() === 11 && now.getDate() >= 15;

	// Not shown on Android TV: no easy way to act on a sponsor link from a TV.
	const visible = $derived(
		!isAndroidTv() && inDonationWindow && $donateBannerDismissedYearStore !== year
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
			{#if STATS.year === year}
				<div
					class="stats row center-align wrap small-space top-margin small-margin"
					role="group"
					aria-label={$_('donateBanner.statsLabel', { year: STATS.year })}
				>
					<span class="chip round surface-container-highest">
						<strong>{STATS.prs}</strong>
						<small>{$_('donateBanner.prsMerged')}</small>
					</span>
					<span class="chip round surface-container-highest">
						<strong>{STATS.issues}</strong>
						<small>{$_('donateBanner.issuesClosed')}</small>
					</span>
					<span class="chip round surface-container-highest">
						<strong>{STATS.releases}</strong>
						<small>{$_('donateBanner.releases')}</small>
					</span>
				</div>
			{/if}
			<nav class="center-align wrap small-space top-margin small-margin">
				<a class="button small" href={SPONSOR_URL} target="_blank" referrerpolicy="no-referrer">
					<span>{$_('donate')}</span>
				</a>
				<button class="small border" onclick={() => donateBannerDismissedYearStore.set(year)}>
					<span>{$_('donateBanner.maybeNextYear')}</span>
				</button>
			</nav>
		</div>
		<button
			class="circle transparent small no-margin m l"
			aria-label={$_('donateBanner.dismiss')}
			title={$_('donateBanner.dismiss')}
			onclick={() => donateBannerDismissedYearStore.set(year)}
		>
			<i>close</i>
		</button>
	</article>
{/if}

<style>
	.stats > .chip {
		gap: 0.25rem;
		cursor: default;
	}

	.stats small {
		font-size: inherit;
		opacity: 0.75;
	}
</style>

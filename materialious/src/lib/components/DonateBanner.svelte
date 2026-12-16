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
		<div class="content max center-align left-padding">
			<p>{$_('donateBanner.message')}</p>
			{#if STATS.year === year}
				<div class="stats-group" role="group" aria-labelledby="donate-stats-label">
					<div class="stats">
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
					<p id="donate-stats-label" class="stats-caption small-text">
						{$_('donateBanner.statsLabel')}
					</p>
				</div>
			{/if}
			<nav class="center-align wrap small-space">
				<a
					class="button small"
					href={SPONSOR_URL}
					target="_blank"
					referrerpolicy="no-referrer"
					onclick={() => donateBannerDismissedYearStore.set(year)}
				>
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
	/* Spacing is set here with flex gaps; BeerCSS's automatic sibling margins are zeroed. */
	.content {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
	}

	.content > *,
	.stats-group > * {
		margin: 0 !important;
	}

	.stats-group {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.125rem;
	}

	.stats {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0.375rem;
	}

	.stats > .chip {
		--_size: 1.5rem;
		--_padding: 0.625rem;
		gap: 0.25rem;
		font-size: 0.75rem;
		cursor: default;
	}

	.stats small {
		font-size: inherit;
		opacity: 0.75;
	}

	.stats-caption {
		opacity: 0.6;
	}
</style>

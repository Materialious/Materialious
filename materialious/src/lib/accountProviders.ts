export type SubscriptionProvider = 'invidious' | 'materialious' | 'local';

/** Where the user wants subscriptions saved. `all` means every logged-in account. */
export const subscriptionTargets = ['all', 'invidious', 'materialious', 'local'] as const;
export type SubscriptionTarget = (typeof subscriptionTargets)[number];

/** Where videos come from when the feed is built on this device. */
export const feedSources = ['invidious', 'youtube'] as const;
export type FeedSource = (typeof feedSources)[number];

export type SubscriptionAccounts = {
	/** Lists, subscribed state and the feed come from here. */
	main: SubscriptionProvider;
	/** Also updated when subscribing or unsubscribing. */
	mirrors: SubscriptionProvider[];
};

/** Where subscriptions are kept, given the engine in use, the active logins and the setting. */
export function resolveSubscriptionAccounts(state: {
	youtubeEngine: boolean;
	materialious: boolean;
	invidious: boolean;
	target: SubscriptionTarget;
}): SubscriptionAccounts {
	if (state.youtubeEngine) {
		return { main: state.materialious ? 'materialious' : 'local', mirrors: [] };
	}

	const accounts: SubscriptionProvider[] = [];
	if (state.invidious) accounts.push('invidious');
	if (state.materialious) accounts.push('materialious');

	const { target } = state;
	if (target === 'local' || (target !== 'all' && accounts.includes(target))) {
		return { main: target, mirrors: [] };
	}

	const [main = 'local', ...mirrors] = accounts;
	return { main, mirrors };
}

export function resolveFeedSource(state: {
	youtubeEngine: boolean;
	canReachYouTube: boolean;
	source: FeedSource;
}): FeedSource {
	if (state.youtubeEngine) return 'youtube';
	return state.canReachYouTube ? state.source : 'invidious';
}

/** Logins saved before instances were recorded have none, and are assumed to match. */
export function isLoginForInstance(
	login: { instance?: string } | null,
	instance: string | undefined
): boolean {
	if (!login) return false;
	return !login.instance || login.instance === instance?.replace(/\/$/, '');
}

/** Channels in `from` that `to` doesn't have. */
export function missingSubscriptions<T extends { authorId: string }>(
	from: T[],
	to: { authorId: string }[]
): T[] {
	const seen = new Set(to.map((sub) => sub.authorId));
	return from.filter((sub) => {
		if (!sub.authorId || seen.has(sub.authorId)) return false;
		seen.add(sub.authorId);
		return true;
	});
}

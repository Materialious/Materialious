export type SubscriptionProvider = 'invidious' | 'materialious' | 'local';

/** Where subscriptions are kept, given the engine in use and the active logins. */
export function resolveSubscriptionProvider(state: {
	youtubeEngine: boolean;
	materialious: boolean;
	invidious: boolean;
}): SubscriptionProvider {
	if (!state.youtubeEngine && state.invidious) return 'invidious';
	return state.materialious ? 'materialious' : 'local';
}

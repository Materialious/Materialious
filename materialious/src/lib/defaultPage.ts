/**
 * The page to open for a saved `defaultPage` setting. Saved values can be outdated or
 * hand-written, so anything that is not a current page falls back to home, the first page.
 */
export function findDefaultPage(saved: string | null | undefined, pageHrefs: string[]): string {
	const home = pageHrefs[0] ?? '/';
	if (!saved) return home;

	const href = (saved.startsWith('/') ? saved : `/${saved}`).replace(/(.)\/$/, '$1');
	return pageHrefs.includes(href) ? href : home;
}

export function isLoginPath(pathname: string): boolean {
	return ['/login/internal', '/login/invidious', '/login/invidious/callback'].some((path) =>
		pathname.endsWith(path)
	);
}

export function isSetupPath(pathname: string): boolean {
	return pathname.endsWith('/setup');
}

/**
 * Tracks whether the app is still being opened. Only then does home lead to the default page;
 * afterwards home has to stay reachable.
 */
export function createLaunchTracker() {
	let pending: boolean | undefined;

	return {
		/** Only the first call counts. `navigationType` is how the browser loaded the document. */
		start(atHome: boolean, navigationType: string | undefined) {
			const revisitingHome =
				atHome && (navigationType === 'reload' || navigationType === 'back_forward');
			pending ??= !revisitingHome;
		},
		isPending(): boolean {
			return pending === true;
		},
		/** Setup and login only interrupt opening the app, so they do not finish it. */
		pageShown(pathname: string) {
			if (!isLoginPath(pathname) && !isSetupPath(pathname)) pending = false;
		}
	};
}

export const appLaunch = createLaunchTracker();

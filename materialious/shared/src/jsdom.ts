import { JSDOM } from 'jsdom';
import { USER_AGENT } from 'bgutils-js/utils';

import { mintPoTokenInDom } from './browserRuntime.js';

export { assertBrowserRuntime, installBrowserGlobals } from './browserRuntime.js';

/**
 * User agent presented to BotGuard. It matches the user agent used to fetch
 * the YouTube page/challenge and the one Materialious gives InnerTube.
 */
export const JSDOM_USER_AGENT = USER_AGENT;

const YOUTUBE_URL = 'https://www.youtube.com/';

function createDom(): JSDOM {
	return new JSDOM(
		'<!DOCTYPE html><html lang="en"><head><title>YouTube</title></head><body></body></html>',
		{
			url: YOUTUBE_URL,
			referrer: YOUTUBE_URL,
			// jsdom 30 reads the user agent from `resources`. The document has
			// no subresources, so this does not cause any extra requests.
			resources: { userAgent: JSDOM_USER_AGENT }
		}
	);
}

/** Mints a WebPO token in JSDOM (web server and Electron main process). */
export function mintPoTokenInJSDOM(
	requestKey: string,
	contentBinding: string,
	forceRefresh = false,
	fetchFn: typeof fetch = fetch
): Promise<string> {
	return mintPoTokenInDom({
		createDom,
		userAgent: JSDOM_USER_AGENT,
		runtime: 'jsdom',
		requestKey,
		contentBinding,
		forceRefresh,
		fetchFn
	});
}

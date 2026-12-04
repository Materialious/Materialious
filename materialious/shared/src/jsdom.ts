import { JSDOM } from 'jsdom';
import { USER_AGENT } from 'bgutils-js/utils';

import {
	fetchInnerTubeChallenge,
	mintPoToken,
	PoTokenError,
	withBotGuardLock,
	type PoTokenMintDiagnostics
} from './poToken.js';

/**
 * User agent presented to BotGuard. It matches the user agent used to fetch
 * the YouTube page/challenge and the one Materialious gives InnerTube.
 */
export const JSDOM_USER_AGENT = USER_AGENT;

const YOUTUBE_URL = 'https://www.youtube.com/';

// Browser globals the interpreter reads from `globalThis`.
const BROWSER_GLOBALS = ['window', 'document', 'location', 'origin', 'navigator', 'yt'] as const;

export interface JSDOMMintDiagnostics extends PoTokenMintDiagnostics {
	runtime: 'jsdom';
	userAgent: string;
	challengeMs?: number;
	interpreterCached?: boolean;
}

export function mintPoTokenInJSDOM(
	requestKey: string,
	contentBinding: string,
	forceRefresh = false,
	fetchFn: typeof fetch = fetch
): Promise<string> {
	// The interpreter runs against process-wide browser globals (including the
	// per-challenge `yt.config_`), so the whole mint holds the BotGuard lock.
	return withBotGuardLock(() =>
		runMintPoTokenInJSDOM(requestKey, contentBinding, forceRefresh, fetchFn)
	);
}

/**
 * Points the process-wide browser globals at `dom` and returns a function
 * that restores whatever was there before.
 *
 * `navigator` must always be replaced: Node.js 21+ (and Electron's main
 * process) define their own `navigator` whose user agent is "Node.js/<ver>".
 * BotGuard fingerprints that, and YouTube then leaves the token pending
 * (stream protection status 2) and rejects it (status 3) about a minute into
 * SABR playback.
 */
export function installBrowserGlobals(dom: JSDOM): () => void {
	const saved = new Map<string, PropertyDescriptor | undefined>();
	for (const name of BROWSER_GLOBALS) {
		saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
	}

	const values: Record<(typeof BROWSER_GLOBALS)[number], unknown> = {
		window: dom.window,
		document: dom.window.document,
		location: dom.window.location,
		origin: dom.window.origin,
		navigator: dom.window.navigator,
		yt: dom.window.yt
	};

	for (const name of BROWSER_GLOBALS) {
		Object.defineProperty(globalThis, name, {
			value: values[name],
			configurable: true,
			enumerable: true,
			writable: true
		});
	}

	return () => {
		for (const [name, descriptor] of saved) {
			if (descriptor) Object.defineProperty(globalThis, name, descriptor);
			else Reflect.deleteProperty(globalThis, name);
		}
	};
}

/** Throws if the globals BotGuard will read are not the given JSDOM's. */
export function assertBrowserRuntime(dom: JSDOM, userAgent: string): void {
	const g = globalThis as unknown as Record<string, unknown>;
	const problems: string[] = [];
	if (g.window !== dom.window) problems.push('window');
	if (g.document !== dom.window.document) problems.push('document');
	if (g.navigator !== dom.window.navigator) problems.push('navigator');
	if ((g.navigator as Navigator | undefined)?.userAgent !== userAgent) problems.push('userAgent');
	if (problems.length) {
		throw new PoTokenError('runtime', `Browser globals are inconsistent: ${problems.join(', ')}`);
	}
}

async function runMintPoTokenInJSDOM(
	requestKey: string,
	contentBinding: string,
	forceRefresh: boolean,
	fetchFn: typeof fetch
): Promise<string> {
	const startedAt = Date.now();
	const diagnostics: JSDOMMintDiagnostics = {
		runtime: 'jsdom',
		contentBinding,
		userAgent: JSDOM_USER_AGENT
	};

	// A fresh DOM per mint so no state from a previous VM leaks into this one.
	const dom = new JSDOM(
		'<!DOCTYPE html><html lang="en"><head><title>YouTube</title></head><body></body></html>',
		{
			url: YOUTUBE_URL,
			referrer: YOUTUBE_URL,
			// jsdom 30 reads the user agent from `resources`. The document has
			// no subresources, so this does not cause any extra requests.
			resources: { userAgent: JSDOM_USER_AGENT }
		}
	);

	let restoreGlobals: (() => void) | undefined;
	try {
		// The challenge is fetched fresh for every mint; only the static
		// interpreter script may come from cache.
		const { ytConfig, challengeResponse, interpreterJavascript, interpreterCached } =
			await fetchInnerTubeChallenge(forceRefresh, fetchFn);
		diagnostics.challengeMs = Date.now() - startedAt;
		diagnostics.interpreterCached = interpreterCached;

		dom.window.yt = { config_: JSON.parse(ytConfig) };
		restoreGlobals = installBrowserGlobals(dom);
		assertBrowserRuntime(dom, JSDOM_USER_AGENT);

		try {
			// Evaluate the interpreter in this DOM even when its source is cached,
			// so the VM entry point always belongs to the current environment.
			new Function(interpreterJavascript)();
		} catch (error) {
			throw new PoTokenError('interpreter', 'Interpreter failed to evaluate', { cause: error });
		}

		const token = await mintPoToken(
			requestKey,
			contentBinding,
			challengeResponse,
			fetchFn,
			diagnostics
		);
		diagnostics.totalMs = Date.now() - startedAt;
		console.info('[PoToken] Minted', JSON.stringify(diagnostics));
		return token;
	} catch (error) {
		if (!diagnostics.failedStage) {
			diagnostics.failedStage = error instanceof PoTokenError ? error.stage : 'challenge';
		}
		diagnostics.totalMs = Date.now() - startedAt;
		console.warn(
			'[PoToken] Mint failed',
			JSON.stringify(diagnostics),
			error instanceof Error ? error.message : error
		);
		throw error;
	} finally {
		// mintPoToken has already shut its VM down; nothing in this DOM is
		// needed any more. Restore the process globals so the server/Electron
		// main process is not left with a closed DOM's window/navigator.
		dom.window.close();
		restoreGlobals?.();
	}
}

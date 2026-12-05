// BotGuard runtime built on a JSDOM-like document. Deliberately does not import
// jsdom: the web server and Electron use jsdom 30, while Android's on-device
// Node.js 18 runtime uses jsdom 26 and loads this compiled file directly.

import {
	fetchInnerTubeChallenge,
	mintPoToken,
	PoTokenError,
	withBotGuardLock,
	type PoTokenMintDiagnostics
} from './poToken.js';

/** The parts of a JSDOM instance the runtime needs. */
export interface BrowserDom {
	window: {
		document: unknown;
		location: unknown;
		origin: string;
		navigator: { userAgent: string };
		yt?: unknown;
		close(): void;
	};
}

export interface BrowserMintDiagnostics extends PoTokenMintDiagnostics {
	runtime: string;
	userAgent: string;
	challengeMs?: number;
	interpreterCached?: boolean;
}

export interface BrowserMintOptions {
	/** Creates a fresh document at https://www.youtube.com/ presenting `userAgent`. */
	createDom: () => BrowserDom;
	userAgent: string;
	/** Name used in diagnostics, e.g. "jsdom" or "android-node". */
	runtime: string;
	requestKey: string;
	contentBinding: string;
	forceRefresh?: boolean;
	fetchFn?: typeof fetch;
}

// Browser globals the interpreter reads from `globalThis`.
const BROWSER_GLOBALS = ['window', 'document', 'location', 'origin', 'navigator', 'yt'] as const;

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
export function installBrowserGlobals(dom: BrowserDom): () => void {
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

/** Throws if the globals BotGuard will read are not the given document's. */
export function assertBrowserRuntime(dom: BrowserDom, userAgent: string): void {
	const g = globalThis as unknown as Record<string, unknown>;
	const problems: string[] = [];
	if (g.window !== dom.window) problems.push('window');
	if (g.document !== dom.window.document) problems.push('document');
	if (g.navigator !== dom.window.navigator) problems.push('navigator');
	if ((g.navigator as { userAgent?: string } | undefined)?.userAgent !== userAgent)
		problems.push('userAgent');
	if (problems.length) {
		throw new PoTokenError('runtime', `Browser globals are inconsistent: ${problems.join(', ')}`);
	}
}

/**
 * Mints a WebPO token in a fresh document. The interpreter runs against
 * process-wide browser globals (including the per-challenge `yt.config_`),
 * so the whole mint holds the BotGuard lock.
 */
export function mintPoTokenInDom(options: BrowserMintOptions): Promise<string> {
	return withBotGuardLock(() => runMint(options));
}

async function runMint({
	createDom,
	userAgent,
	runtime,
	requestKey,
	contentBinding,
	forceRefresh = false,
	fetchFn = fetch
}: BrowserMintOptions): Promise<string> {
	const startedAt = Date.now();
	const diagnostics: BrowserMintDiagnostics = { runtime, contentBinding, userAgent };

	// A fresh DOM per mint so no state from a previous VM leaks into this one.
	const dom = createDom();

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
		assertBrowserRuntime(dom, userAgent);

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
		// needed any more. Restore the process globals so the host process is
		// not left with a closed DOM's window/navigator.
		dom.window.close();
		restoreGlobals?.();
	}
}

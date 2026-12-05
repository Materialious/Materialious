import { BotGuardClient } from 'bgutils-js/botguard';
import { WebPoMinter } from 'bgutils-js/webpo';
import { buildURL, getHeaders, parseLooseJSON, USER_AGENT } from 'bgutils-js/utils';
import type { WebPoSignalOutput } from 'bgutils-js/shared-types';
import type { IRawResponse } from 'youtubei.js';

export interface InnerTubeChallenge {
	ytConfig: string;
	challengeResponse: IRawResponse;
	interpreterJavascript: string;
	/** Whether the static interpreter script came from the cache. */
	interpreterCached: boolean;
}

const REQUEST_TIMEOUT_MS = 15_000;

/** Stages of a mint, used to report exactly where attestation failed. */
export type PoTokenStage =
	| 'challenge'
	| 'interpreter'
	| 'runtime'
	| 'vm-init'
	| 'snapshot'
	| 'generate-it'
	| 'integrity-token'
	| 'minter'
	| 'mint';

export class PoTokenError extends Error {
	constructor(
		readonly stage: PoTokenStage,
		message: string,
		options?: { cause?: unknown }
	) {
		super(`[${stage}] ${message}`, options);
		this.name = 'PoTokenError';
	}
}

// BotGuard reads page state from globals (notably `yt.config_`, which must be
// the ytcfg from the same page fetch as the challenge) while its VM runs. A
// token produced with another page's ytcfg mints without error, but YouTube
// leaves it pending (stream protection status 2) and rejects it (status 3)
// about a minute into SABR playback. Concurrent mints in one JS realm would
// overwrite each other's globals, so every mint path holds this lock from
// installing its globals until its VM has been shut down.
let botGuardQueue: Promise<void> = Promise.resolve();

export function withBotGuardLock<T>(run: () => Promise<T>): Promise<T> {
	const result = botGuardQueue.then(run);
	// A failed mint must not block the ones queued after it.
	botGuardQueue = result.then(
		() => undefined,
		() => undefined
	);
	return result;
}

// The interpreter script is static for a given URL (its hash is part of it),
// so it is safe to reuse. Keep the cache small; the URL changes rarely.
const MAX_CACHED_INTERPRETERS = 4;
const interpreterCache = new Map<string, string>();

async function fetchInterpreter(
	url: string,
	forceRefresh: boolean,
	fetchFn: typeof fetch
): Promise<{ interpreterJavascript: string; cached: boolean }> {
	const cached = forceRefresh ? undefined : interpreterCache.get(url);
	if (cached) return { interpreterJavascript: cached, cached: true };

	const bgScriptResponse = await fetchFn(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
	if (!bgScriptResponse.ok) {
		throw new PoTokenError(
			'interpreter',
			`Unable to fetch interpreter (HTTP ${bgScriptResponse.status})`
		);
	}

	const interpreterJavascript = await bgScriptResponse.text();
	if (!interpreterJavascript) {
		throw new PoTokenError('interpreter', 'Could not load VM');
	}

	interpreterCache.delete(url);
	interpreterCache.set(url, interpreterJavascript);
	while (interpreterCache.size > MAX_CACHED_INTERPRETERS) {
		interpreterCache.delete(interpreterCache.keys().next().value!);
	}

	return { interpreterJavascript, cached: false };
}

/**
 * Fetches a fresh BotGuard challenge. A challenge program is meant to be run
 * once; tokens minted from a reused one tend to be left "pending" (stream
 * protection status 2) and then rejected (status 3) about a minute into SABR
 * playback, so challenges are never cached.
 */
export async function fetchInnerTubeChallenge(
	forceRefresh = false,
	fetchFn: typeof fetch = fetch
): Promise<InnerTubeChallenge> {
	const pageResponse = await fetchFn('https://www.youtube.com', {
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		headers: {
			accept: '*/*',
			'accept-language': 'en-US,en;q=0.7',
			'user-agent': USER_AGENT
		}
	});

	if (!pageResponse.ok) {
		throw new PoTokenError(
			'challenge',
			`Unable to fetch YouTube page (HTTP ${pageResponse.status})`
		);
	}

	const pageHtml = await pageResponse.text();

	const ytConfig = pageHtml.match(/ytcfg\.set\(({.+?})\);/s)?.[1];
	if (!ytConfig) {
		throw new PoTokenError('challenge', 'Could not find ytcfg in page HTML');
	}

	const initialAttestationData = pageHtml.match(/window\.ytAtN\(\s*({[\s\S]*?})\s*\)/);
	if (!initialAttestationData) {
		throw new PoTokenError('challenge', 'Could not find challenge in page HTML');
	}

	const initialAttestationDataJson = parseLooseJSON(initialAttestationData[1]);
	const challengeResponse = initialAttestationDataJson.R as IRawResponse;

	if (!challengeResponse.bgChallenge) {
		throw new PoTokenError('challenge', 'Could not get BotGuard challenge');
	}

	const interpreterUrl =
		challengeResponse.bgChallenge.interpreterUrl
			.privateDoNotAccessOrElseTrustedResourceUrlWrappedValue;

	const { interpreterJavascript, cached: interpreterCached } = await fetchInterpreter(
		new URL(interpreterUrl ? interpreterUrl : '', 'https://www.youtube.com').href,
		forceRefresh,
		fetchFn
	);

	return { ytConfig, challengeResponse, interpreterJavascript, interpreterCached };
}

/**
 * Non-secret facts about a mint. Never put tokens, challenge programs,
 * integrity tokens, cookies or streaming URLs in here.
 */
export interface PoTokenMintDiagnostics {
	contentBinding: string;
	vmInitMs?: number;
	snapshotMs?: number;
	generateItStatus?: number;
	integrityTokenTtlSecs?: number;
	mintRefreshThresholdSecs?: number;
	mintMs?: number;
	totalMs?: number;
	failedStage?: PoTokenStage;
}

async function stage<T>(name: PoTokenStage, run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if (error instanceof PoTokenError) throw error;
		throw new PoTokenError(name, error instanceof Error ? error.message : String(error), {
			cause: error
		});
	}
}

/**
 * Runs a fresh challenge through a new BotGuard VM instance and mints a WebPO
 * token bound to `contentBinding` (the video ID for WEB playback tokens).
 *
 * The interpreter (`globalObject[globalName]`) must already be loaded in an
 * environment that looks like the browser the token will be used from.
 */
export async function mintPoToken(
	requestKey: string,
	contentBinding: string,
	challengeResponse: IRawResponse,
	fetchFn: typeof fetch = fetch,
	diagnostics: PoTokenMintDiagnostics = { contentBinding }
): Promise<string> {
	const startedAt = Date.now();
	diagnostics.contentBinding = contentBinding;

	const bgChallenge = challengeResponse.bgChallenge;
	if (!bgChallenge) {
		diagnostics.failedStage = 'challenge';
		throw new PoTokenError('challenge', 'Could not get BotGuard challenge');
	}

	let botGuardClient: BotGuardClient | undefined;
	try {
		// Every challenge gets its own VM instance: a client that has been shut
		// down is unusable, so clients are never kept across mints.
		const vmStartedAt = Date.now();
		botGuardClient = await stage('vm-init', () =>
			BotGuardClient.create({
				program: bgChallenge.program,
				globalName: bgChallenge.globalName,
				globalObject: globalThis
			})
		);
		diagnostics.vmInitMs = Date.now() - vmStartedAt;

		const webPoSignalOutput: WebPoSignalOutput = [];
		const snapshotStartedAt = Date.now();
		const botguardResponse = await stage('snapshot', async () => {
			const response = await botGuardClient!.snapshot({ webPoSignalOutput });
			if (!response) throw new Error('BotGuard returned an empty snapshot');
			return response;
		});
		diagnostics.snapshotMs = Date.now() - snapshotStartedAt;

		const integrityTokenJson = await stage('generate-it', async () => {
			const integrityTokenResponse = await fetchFn(buildURL('GenerateIT', true), {
				method: 'POST',
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
				headers: getHeaders(),
				body: JSON.stringify([requestKey, botguardResponse])
			});
			diagnostics.generateItStatus = integrityTokenResponse.status;

			if (!integrityTokenResponse.ok) {
				throw new Error(`GenerateIT failed with HTTP ${integrityTokenResponse.status}`);
			}

			return (await integrityTokenResponse.json()) as [string, number, number, string];
		});

		const [integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken] =
			Array.isArray(integrityTokenJson) ? integrityTokenJson : [];
		diagnostics.integrityTokenTtlSecs = estimatedTtlSecs;
		diagnostics.mintRefreshThresholdSecs = mintRefreshThreshold;

		if (!integrityToken) {
			throw new PoTokenError('integrity-token', 'GenerateIT returned no integrity token');
		}

		const webPoMinter = await stage('minter', () =>
			WebPoMinter.create(
				{ integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken },
				webPoSignalOutput
			)
		);

		const mintStartedAt = Date.now();
		const token = await stage('mint', () => webPoMinter.mintAsWebsafeString(contentBinding));
		diagnostics.mintMs = Date.now() - mintStartedAt;

		if (!token) {
			throw new PoTokenError('mint', 'WebPO minter returned an empty token');
		}

		return token;
	} catch (error) {
		diagnostics.failedStage = error instanceof PoTokenError ? error.stage : 'mint';
		throw error;
	} finally {
		diagnostics.totalMs = Date.now() - startedAt;
		// Shut this VM instance down so its listeners/timers do not outlive the
		// mint. The loaded interpreter stays usable for creating new instances.
		try {
			await botGuardClient?.shutdown();
		} catch {
			// Cleanup must not mask the original generation error.
		}
	}
}

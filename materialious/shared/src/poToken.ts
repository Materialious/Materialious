import { BotGuardClient } from 'bgutils-js/botguard';
import { WebPoMinter } from 'bgutils-js/webpo';
import { buildURL, getHeaders, parseLooseJSON, USER_AGENT } from 'bgutils-js/utils';
import type { WebPoSignalOutput } from 'bgutils-js/shared-types';
import type { IRawResponse } from 'youtubei.js';

export interface InnerTubeChallenge {
	ytConfig: string;
	challengeResponse: IRawResponse;
	interpreterJavascript: string;
}

const REQUEST_TIMEOUT_MS = 15_000;

// The interpreter script is static for a given URL (its hash is part of it),
// so it is safe to reuse. Keep the cache small; the URL changes rarely.
const MAX_CACHED_INTERPRETERS = 4;
const interpreterCache = new Map<string, string>();

async function fetchInterpreter(
	url: string,
	forceRefresh: boolean,
	fetchFn: typeof fetch
): Promise<string> {
	const cached = forceRefresh ? undefined : interpreterCache.get(url);
	if (cached) return cached;

	const bgScriptResponse = await fetchFn(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
	if (!bgScriptResponse.ok) {
		throw new Error('Unable to fetch interpreter');
	}

	const interpreterJavascript = await bgScriptResponse.text();
	if (!interpreterJavascript) {
		throw new Error('Could not load VM');
	}

	interpreterCache.delete(url);
	interpreterCache.set(url, interpreterJavascript);
	while (interpreterCache.size > MAX_CACHED_INTERPRETERS) {
		interpreterCache.delete(interpreterCache.keys().next().value!);
	}

	return interpreterJavascript;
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
		throw new Error('Unable to fetch YouTube page');
	}

	const pageHtml = await pageResponse.text();

	const ytConfig = pageHtml.match(/ytcfg\.set\(({.+?})\);/s)?.[1];
	if (!ytConfig) {
		throw new Error('Could not find ytcfg in page HTML');
	}

	const initialAttestationData = pageHtml.match(/window\.ytAtN\(\s*({[\s\S]*?})\s*\)/);
	if (!initialAttestationData) {
		throw new Error('Could not find challenge in page HTML');
	}

	const initialAttestationDataJson = parseLooseJSON(initialAttestationData[1]);
	const challengeResponse = initialAttestationDataJson.R as IRawResponse;

	if (!challengeResponse.bgChallenge) {
		throw new Error('Could not get BotGuard challenge');
	}

	const interpreterUrl =
		challengeResponse.bgChallenge.interpreterUrl
			.privateDoNotAccessOrElseTrustedResourceUrlWrappedValue;

	const interpreterJavascript = await fetchInterpreter(
		new URL(interpreterUrl ? interpreterUrl : '', 'https://www.youtube.com').href,
		forceRefresh,
		fetchFn
	);

	return { ytConfig, challengeResponse, interpreterJavascript };
}

export async function mintPoToken(
	requestKey: string,
	visitorData: string,
	challengeResponse: IRawResponse,
	fetchFn: typeof fetch = fetch
): Promise<string> {
	if (!challengeResponse.bgChallenge) {
		throw new Error('Could not get BotGuard challenge');
	}

	const botGuardClient = await BotGuardClient.create({
		program: challengeResponse.bgChallenge.program,
		globalName: challengeResponse.bgChallenge.globalName,
		globalObject: globalThis
	});

	try {
		const webPoSignalOutput: WebPoSignalOutput = [];
		const botguardResponse = await botGuardClient.snapshot({ webPoSignalOutput });

		const integrityTokenResponse = await fetchFn(buildURL('GenerateIT', true), {
			method: 'POST',
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			headers: getHeaders(),
			body: JSON.stringify([requestKey, botguardResponse])
		});

		if (!integrityTokenResponse.ok) {
			throw new Error(`GenerateIT failed with HTTP ${integrityTokenResponse.status}`);
		}

		const integrityTokenJson = (await integrityTokenResponse.json()) as [
			string,
			number,
			number,
			string
		];

		const [integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken] =
			integrityTokenJson;

		if (!integrityToken) {
			throw new Error('Could not get integrity token');
		}

		const webPoMinter = await WebPoMinter.create(
			{ integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken },
			webPoSignalOutput
		);

		return await webPoMinter.mintAsWebsafeString(decodeURIComponent(visitorData));
	} finally {
		// This VM is created per token, so its listeners/timers must not outlive
		// the mint or interfere with the next browser environment in the queue.
		try {
			await botGuardClient.shutdown();
		} catch {
			// Cleanup must not mask the original generation error.
		}
	}
}

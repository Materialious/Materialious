import {
	fetchInnerTubeChallenge,
	mintPoToken,
	withBotGuardLock,
	type PoTokenMintDiagnostics
} from '@materialious/shared';

export function androidPoTokenMinter(
	requestKey: string,
	contentBinding: string,
	forceRefresh = false
): Promise<string> {
	// Mints can be requested concurrently (stall recovery alongside a SABR
	// refresh, switching videos, adding to a playlist during playback). They
	// all share this WebView's `window.yt`; another mint replacing it while a
	// VM is running yields a token YouTube rejects about a minute into playback.
	return withBotGuardLock(() => mintExclusive(requestKey, contentBinding, forceRefresh));
}

async function mintExclusive(
	requestKey: string,
	contentBinding: string,
	forceRefresh: boolean
): Promise<string> {
	const startedAt = Date.now();
	const diagnostics: PoTokenMintDiagnostics & {
		runtime: 'android-webview';
		userAgent: string;
		challengeMs?: number;
		interpreterCached?: boolean;
		interpreterEvaluated?: boolean;
	} = {
		runtime: 'android-webview',
		contentBinding,
		userAgent: navigator.userAgent
	};

	try {
		// A fresh challenge for every mint; only the interpreter may be cached.
		const { ytConfig, challengeResponse, interpreterJavascript, interpreterCached } =
			await fetchInnerTubeChallenge(forceRefresh);
		diagnostics.challengeMs = Date.now() - startedAt;
		diagnostics.interpreterCached = interpreterCached;

		window.yt = { config_: JSON.parse(ytConfig) };

		// The WebView is a real browser, so the interpreter only needs loading
		// once per version. Its entry point creates a new VM instance for each
		// challenge, and shutting one instance down does not affect the next.
		const interpreterHash = challengeResponse.bgChallenge?.interpreterHash;
		const globalName = challengeResponse.bgChallenge?.globalName;
		const interpreterLoaded =
			!!interpreterHash &&
			!!document.getElementById(interpreterHash) &&
			!!globalName &&
			!!(window as unknown as Record<string, unknown>)[globalName];

		diagnostics.interpreterEvaluated = !interpreterLoaded;
		if (!interpreterLoaded) {
			if (interpreterHash) document.getElementById(interpreterHash)?.remove();
			const script = document.createElement('script');
			script.type = 'text/javascript';
			if (interpreterHash) script.id = interpreterHash;
			script.textContent = interpreterJavascript;
			document.head.appendChild(script);
		}

		const token = await mintPoToken(
			requestKey,
			contentBinding,
			challengeResponse,
			fetch,
			diagnostics
		);
		diagnostics.totalMs = Date.now() - startedAt;
		console.info('[PoToken] Minted', JSON.stringify(diagnostics));
		return token;
	} catch (error) {
		diagnostics.totalMs = Date.now() - startedAt;
		console.warn(
			'[PoToken] Mint failed',
			JSON.stringify(diagnostics),
			error instanceof Error ? error.message : error
		);
		throw error;
	}
}

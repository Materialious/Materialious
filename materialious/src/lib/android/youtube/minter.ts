import { corsProxyUrl, originalFetch } from '#lib/fetchProxy';
import { getNativeProxyToken, TOKEN_HEADER } from '#lib/nativeProxyAuth';

/**
 * Mints a WebPO token in the app's on-device Node.js runtime
 * (static/nodejsAndroid/poTokenServer.js).
 *
 * BotGuard must not run in this WebView: tokens minted here are rejected by
 * YouTube (stream protection status 2, then 3 about a minute into playback),
 * while the same code in a clean JSDOM environment is accepted.
 */
export async function androidPoTokenMinter(
	requestKey: string,
	contentBinding: string,
	forceRefresh = false
): Promise<string> {
	// Waits for the Node.js runtime and its session handshake.
	const sessionToken = await getNativeProxyToken();

	const resp = await originalFetch(`${corsProxyUrl}po-token`, {
		method: 'POST',
		signal: AbortSignal.timeout(60_000),
		headers: { 'Content-Type': 'application/json', [TOKEN_HEADER]: sessionToken },
		body: JSON.stringify({ requestKey, contextData: contentBinding, forceRefresh })
	});

	if (!resp.ok) {
		let message = `PoToken request failed with HTTP ${resp.status}`;
		try {
			message = (await resp.json()).message ?? message;
		} catch {
			// Keep the status-based message.
		}
		throw new Error(message);
	}

	const token = await resp.text();
	if (!token) throw new Error('On-device runtime returned an empty playback token');
	return token;
}

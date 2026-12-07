// Mints WebPO tokens for the Android app in this Node.js runtime instead of the
// WebView. Tokens minted inside the app's WebView are rejected by YouTube
// (stream protection status 2, then 3 about a minute into playback), while a
// clean JSDOM environment is accepted. Uses the same compiled runtime as the
// web server and Electron (copied into ./potoken by scripts/syncAndroidPoToken.mjs).
//
// jsdom is pinned to 29.x: jsdom 30 needs Node >=24.15, but
// @capawesome/capacitor-nodejs 0.3.x embeds Node 24.5.

const { fetch, Headers } = require('undici');

const MAX_REQUEST_BYTES = 16 * 1024;
const REQUEST_TIMEOUT_MS = 15000;
const YOUTUBE_URL = 'https://www.youtube.com/';
const BLANK_PAGE =
	'<!DOCTYPE html><html lang="en"><head><title>YouTube</title></head><body></body></html>';

/**
 * undici's fetch over the proxy's dispatcher, so YouTube's large response
 * headers fit and the proxy's TLS setting applies.
 */
function createUndiciFetch({ getDispatcher, userAgent }) {
	return function undiciFetch(input, init = {}) {
		const headers = new Headers(init.headers);
		if (!headers.has('user-agent')) headers.set('user-agent', userAgent);
		const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
		return fetch(input, {
			...init,
			headers,
			dispatcher: getDispatcher(),
			signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout
		});
	};
}

function readJsonBody(req) {
	return new Promise((resolve, reject) => {
		const chunks = [];
		let size = 0;
		req.on('data', (chunk) => {
			size += chunk.length;
			if (size > MAX_REQUEST_BYTES) {
				reject(Object.assign(new Error('Request too large'), { statusCode: 413 }));
				req.destroy();
				return;
			}
			chunks.push(chunk);
		});
		req.on('error', reject);
		req.on('end', () => {
			try {
				resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
			} catch {
				reject(Object.assign(new Error('Invalid JSON'), { statusCode: 400 }));
			}
		});
	});
}

/** Validates a mint request; mirrors the web backend's /api/poToken/ schema. */
function parseMintRequest(body) {
	if (!body || typeof body !== 'object') return null;
	const { requestKey, contextData, forceRefresh } = body;
	if (typeof requestKey !== 'string' || !requestKey) return null;
	if (typeof contextData !== 'string' || !contextData || contextData.length > 256) return null;
	if (forceRefresh !== undefined && typeof forceRefresh !== 'boolean') return null;
	return { requestKey, contextData, forceRefresh: forceRefresh === true };
}

let runtimePromise;
function loadRuntime() {
	// Loaded on first use so the proxy starts without paying for jsdom.
	runtimePromise ??= Promise.all([
		import('./potoken/browserRuntime.js'),
		import('bgutils-js/utils')
	]).then(([runtime, utils]) => {
		const { JSDOM } = require('jsdom');
		const userAgent = utils.USER_AGENT;
		return {
			mintPoTokenInDom: runtime.mintPoTokenInDom,
			userAgent,
			// jsdom reads the user agent from `resources`. The document has no
			// subresources or scripts, so nothing is fetched by jsdom.
			createDom: () =>
				new JSDOM(BLANK_PAGE, {
					url: YOUTUBE_URL,
					referrer: YOUTUBE_URL,
					resources: { userAgent }
				})
		};
	});
	runtimePromise.catch(() => {
		runtimePromise = undefined;
	});
	return runtimePromise;
}

/**
 * Creates the POST /po-token handler. The caller must already have checked
 * the Materialious session token.
 */
function createPoTokenHandler({ fetchFn, loadRuntimeFn = loadRuntime }) {
	return async function handlePoTokenRequest(req, res) {
		const reply = (status, contentType, body) => {
			if (res.headersSent) return;
			res.writeHead(status, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
			res.end(body);
		};
		let request;
		try {
			request = parseMintRequest(await readJsonBody(req));
		} catch (err) {
			return reply(
				err.statusCode || 400,
				'application/json',
				JSON.stringify({ message: err.message })
			);
		}
		if (!request) {
			return reply(400, 'application/json', JSON.stringify({ message: 'Invalid request' }));
		}

		try {
			const runtime = await loadRuntimeFn();
			const token = await runtime.mintPoTokenInDom({
				createDom: runtime.createDom,
				userAgent: runtime.userAgent,
				runtime: 'android-node',
				requestKey: request.requestKey,
				contentBinding: request.contextData,
				forceRefresh: request.forceRefresh,
				fetchFn
			});
			if (!token) throw new Error('Minted an empty playback token');
			reply(200, 'text/plain', token);
		} catch (err) {
			// Details (stage, timings) are logged by the runtime; never log the token.
			reply(
				500,
				'application/json',
				JSON.stringify({ message: `Failed to generate PO token: ${err && err.message}` })
			);
		}
	};
}

module.exports = { createUndiciFetch, createPoTokenHandler, parseMintRequest };

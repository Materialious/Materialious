// Mints WebPO tokens for the Android app in this Node.js runtime instead of the
// WebView. Tokens minted inside the app's WebView are rejected by YouTube
// (stream protection status 2, then 3 about a minute into playback), while a
// clean JSDOM environment is accepted. Uses the same compiled runtime as the
// web server and Electron (copied into ./potoken by scripts/syncAndroidPoToken.mjs).

const http = require('http');
const https = require('https');

const MAX_REQUEST_BYTES = 16 * 1024;
const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 15000;
const YOUTUBE_URL = 'https://www.youtube.com/';
const BLANK_PAGE =
	'<!DOCTYPE html><html lang="en"><head><title>YouTube</title></head><body></body></html>';

/**
 * A minimal fetch over Node's https module, so YouTube's large response
 * headers fit (Node 18's fetch is limited to 16 KB) and the proxy's TLS
 * setting applies.
 */
function createHttpsFetch({ agent, maxHeaderSize, getRejectUnauthorized, userAgent }) {
	return function httpsFetch(input, init = {}, redirectCount = 0) {
		const url = new URL(typeof input === 'string' ? input : input.href || input.url);
		const method = (init.method || 'GET').toUpperCase();
		const headers = { 'user-agent': userAgent, ...normaliseHeaders(init.headers) };
		const body = init.body === undefined || init.body === null ? null : Buffer.from(init.body);
		if (body) headers['content-length'] = String(body.length);

		return new Promise((resolve, reject) => {
			const client = url.protocol === 'https:' ? https : http;
			const req = client.request(
				url,
				{
					method,
					headers,
					agent: url.protocol === 'https:' ? agent : undefined,
					maxHeaderSize,
					rejectUnauthorized: getRejectUnauthorized()
				},
				(res) => {
					const status = res.statusCode || 0;
					if (status >= 300 && status < 400 && res.headers.location && method === 'GET') {
						res.resume();
						if (redirectCount >= MAX_REDIRECTS) return reject(new Error('Too many redirects'));
						const next = new URL(res.headers.location, url).href;
						return resolve(httpsFetch(next, init, redirectCount + 1));
					}
					const chunks = [];
					res.on('data', (chunk) => chunks.push(chunk));
					res.on('error', reject);
					res.on('end', () => {
						const responseHeaders = new Headers();
						for (const [key, value] of Object.entries(res.headers)) {
							if (Array.isArray(value)) value.forEach((v) => responseHeaders.append(key, v));
							else if (value !== undefined) responseHeaders.set(key, value);
						}
						// Response forbids a body for these statuses.
						const noBody = status === 204 || status === 304;
						resolve(
							new Response(noBody ? null : Buffer.concat(chunks), {
								status,
								headers: responseHeaders
							})
						);
					});
				}
			);
			req.setTimeout(REQUEST_TIMEOUT_MS, () => req.destroy(new Error('Request timed out')));
			req.on('error', reject);
			if (init.signal) {
				if (init.signal.aborted) req.destroy(new Error('Aborted'));
				else
					init.signal.addEventListener('abort', () => req.destroy(new Error('Aborted')), {
						once: true
					});
			}
			if (body) req.write(body);
			req.end();
		});
	};
}

function normaliseHeaders(headers) {
	const out = {};
	if (!headers) return out;
	const entries =
		typeof headers.forEach === 'function' && !Array.isArray(headers)
			? (() => {
					const list = [];
					headers.forEach((value, key) => list.push([key, value]));
					return list;
				})()
			: Array.isArray(headers)
				? headers
				: Object.entries(headers);
	for (const [key, value] of entries) out[String(key).toLowerCase()] = String(value);
	return out;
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
		const { JSDOM, ResourceLoader } = require('jsdom');
		const userAgent = utils.USER_AGENT;
		return {
			mintPoTokenInDom: runtime.mintPoTokenInDom,
			userAgent,
			// jsdom 26 takes the user agent from a ResourceLoader. The document
			// has no subresources or scripts, so nothing is fetched by jsdom.
			createDom: () =>
				new JSDOM(BLANK_PAGE, {
					url: YOUTUBE_URL,
					referrer: YOUTUBE_URL,
					resources: new ResourceLoader({ userAgent })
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

module.exports = { createHttpsFetch, createPoTokenHandler, parseMintRequest };

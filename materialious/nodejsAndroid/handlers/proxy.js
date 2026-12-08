// CORS proxy for the app: `/<url>` forwards the request to <url>, so the
// WebView can reach YouTube and Invidious without browser CORS limits. The
// caller must already have checked the Materialious session token.

const { pipeline } = require('stream/promises');
const { request } = require('undici');
const { USER_AGENT, sendCorsResponse } = require('../httpUtils');

const MAX_REDIRECTS = 10;
const MAX_BUFFERED_RESPONSE_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30000;

// Hop-by-hop headers belong to a single connection; undici rejects most of them.
const HOP_BY_HOP_HEADERS = [
	'connection',
	'keep-alive',
	'proxy-connection',
	'transfer-encoding',
	'upgrade',
	'expect',
	'te',
	'trailer',
	'host'
];
const STRIPPED_REQUEST_HEADERS = [
	...HOP_BY_HOP_HEADERS,
	'x-materialious-session',
	'__redirect',
	'__custom_return',
	'__sid_auth',
	'referer',
	'x-forwarded-for',
	'x-requested-with',
	'sec-ch-ua-mobile',
	'sec-ch-ua',
	'sec-ch-ua-platform'
];
const CREDENTIAL_HEADERS = ['authorization', 'cookie', 'proxy-authorization'];

function buildUpstreamHeaders(clientHeaders, returnResponseAsJson) {
	const headers = { ...clientHeaders };
	if (clientHeaders.__sid_auth) {
		headers.cookie = clientHeaders.__sid_auth;
		delete headers.authorization;
	}
	for (const key of STRIPPED_REQUEST_HEADERS) delete headers[key];
	headers['user-agent'] = USER_AGENT;
	if (returnResponseAsJson) headers['accept-encoding'] = 'identity';
	return headers;
}

function withoutHopByHop(headers) {
	const out = { ...headers };
	for (const key of HOP_BY_HOP_HEADERS) delete out[key];
	return out;
}

async function readLimited(body, limit) {
	const chunks = [];
	let size = 0;
	for await (const chunk of body) {
		size += chunk.length;
		if (size > limit) {
			body.destroy();
			throw new Error('Login response exceeds size limit');
		}
		chunks.push(chunk);
	}
	return Buffer.concat(chunks);
}

/** Parses the target from `/<url>`; a missing scheme means http. */
function parseTargetUrl(reqUrl) {
	let targetUrl = reqUrl.slice(1);
	if (!targetUrl.startsWith('http')) {
		targetUrl = 'http://' + targetUrl;
	}
	return new URL(targetUrl);
}

async function proxyRequest(clientReq, clientRes, targetUrl, getDispatcher) {
	const redirectAllowed = clientReq.headers.__redirect !== 'manual';
	const returnHeadersAsJson = clientReq.headers.__custom_return === 'json-headers';
	const returnResponseAsJson = clientReq.headers.__custom_return === 'json-response';
	// Media range requests can idle for long stretches while the player buffers.
	const timeout = clientReq.headers.range ? 0 : REQUEST_TIMEOUT_MS;

	const abort = new AbortController();
	clientRes.on('close', () => {
		if (!clientRes.writableEnded) abort.abort();
	});

	const headers = buildUpstreamHeaders(clientReq.headers, returnResponseAsJson);
	let method = clientReq.method;
	// The client body is streamed through once and can never be replayed.
	let body = method === 'GET' || method === 'HEAD' ? null : clientReq;
	let url = targetUrl;

	try {
		for (let redirectCount = 0; ; redirectCount++) {
			headers.origin = url.origin;
			const upstream = await request(url, {
				method,
				headers,
				body,
				dispatcher: getDispatcher(),
				signal: abort.signal,
				headersTimeout: timeout,
				bodyTimeout: timeout
			});
			const status = upstream.statusCode;
			const location = upstream.headers.location;

			if (redirectAllowed && status >= 300 && status < 400 && location) {
				await upstream.body.dump();
				if (redirectCount >= MAX_REDIRECTS) {
					clientRes.writeHead(508, { 'Content-Type': 'text/plain' });
					return clientRes.end('Too many redirects');
				}
				const rewriteToGet =
					(status === 303 && method !== 'HEAD') ||
					((status === 301 || status === 302) && method === 'POST');
				if (body !== null && !rewriteToGet) {
					clientRes.writeHead(502, { 'Content-Type': 'text/plain' });
					return clientRes.end('Cannot replay streamed request body across redirect');
				}
				const nextUrl = new URL(location, url);
				if (nextUrl.origin !== url.origin) {
					for (const key of CREDENTIAL_HEADERS) delete headers[key];
				}
				if (rewriteToGet) {
					method = 'GET';
					body = null;
					delete headers['content-length'];
					delete headers['content-type'];
				}
				url = nextUrl;
				continue;
			}

			if (returnResponseAsJson) {
				const responseBody = await readLimited(upstream.body, MAX_BUFFERED_RESPONSE_BYTES);
				const setCookie = upstream.headers['set-cookie'];
				const payload = JSON.stringify({
					status,
					cookies: setCookie ? [].concat(setCookie) : [],
					body: responseBody.toString('utf8')
				});
				if (clientRes.destroyed) return;
				clientRes.writeHead(200, {
					'Content-Type': 'application/json',
					'Cache-Control': 'no-store'
				});
				return clientRes.end(payload);
			}

			if (returnHeadersAsJson) {
				await upstream.body.dump();
				const payload = JSON.stringify(upstream.headers);
				sendCorsResponse(clientRes, 200, {
					'Content-Type': 'application/json',
					'Content-Length': Buffer.byteLength(payload)
				});
				return clientRes.end(payload);
			}

			sendCorsResponse(clientRes, status, withoutHopByHop(upstream.headers));
			return await pipeline(upstream.body, clientRes);
		}
	} catch (err) {
		if (abort.signal.aborted) return; // The client went away.
		console.error('Proxy request error:', err.message);
		if (clientRes.headersSent) return clientRes.destroy(err);
		clientRes.writeHead(500, { 'Content-Type': 'text/plain' });
		clientRes.end(`Proxy error: ${err.message}`);
	}
}

/** Creates the `/<url>` proxy handler. */
function createProxyHandler({ getDispatcher }) {
	return async function handleProxyRequest(req, res) {
		if (!req.url || req.url === '/') {
			res.writeHead(400, { 'Content-Type': 'text/plain' });
			return res.end('No URL provided.');
		}

		let targetUrl;
		try {
			targetUrl = parseTargetUrl(req.url);
		} catch (err) {
			res.writeHead(400, { 'Content-Type': 'text/plain' });
			return res.end(`Invalid URL: ${err.message}`);
		}

		await proxyRequest(req, res, targetUrl, getDispatcher);
	};
}

module.exports = { createProxyHandler, parseTargetUrl };

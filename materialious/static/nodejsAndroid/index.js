const http = require('http');
const crypto = require('crypto');
const os = require('os');
const path = require('path');
const { pipeline } = require('stream/promises');
const { Agent, request } = require('undici');
const { createUndiciFetch, createPoTokenHandler } = require('./poTokenServer');
const { createDownloadHandler } = require('./downloadServer');

const PORT = 3000;
const MAX_REDIRECTS = 10;
const MAX_BUFFERED_RESPONSE_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30000;
// Upstream (e.g. YouTube's connection-allowlist-report-only) can exceed Node's 16 KB default.
const MAX_RESPONSE_HEADER_BYTES = 128 * 1024;
// Native launch configuration may opt in for development; never changed by HTTP requests.
const envAllowsInsecureTls = process.env.MATERIALIOUS_ALLOW_INSECURE_TLS === 'true';
let rejectUnauthorized = !envAllowsInsecureTls;
let proxySessionToken = null;
// Writable app storage for downloads; the temp fallback is only used outside the app.
let dataDir = path.join(os.tmpdir(), 'materialious-android');

const createAgent = (verifyTls) =>
	new Agent({
		connections: 12,
		maxHeaderSize: MAX_RESPONSE_HEADER_BYTES,
		connect: { rejectUnauthorized: verifyTls }
	});
const secureAgent = createAgent(true);
let insecureAgent = null;
/** The undici dispatcher honouring the current TLS verification setting. */
function getDispatcher() {
	if (rejectUnauthorized) return secureAgent;
	insecureAgent ??= createAgent(false);
	return insecureAgent;
}

// TLS exceptions arrive through the Capacitor native bridge, never over HTTP.
try {
	const { app, channel } = require('bridge');
	dataDir = app.datadir();
	channel.on('set-insecure-tls', (isAllowed) => {
		rejectUnauthorized = !(isAllowed === true || envAllowsInsecureTls);
	});
	channel.on('set-proxy-session', (token, requestId, allowInsecureTls) => {
		if (typeof token !== 'string' || token.length < 40) return;
		proxySessionToken = token;
		// Applied before acknowledging so no proxied request can race the persisted TLS setting.
		if (typeof allowInsecureTls === 'boolean') {
			rejectUnauthorized = !(allowInsecureTls || envAllowsInsecureTls);
		}
		channel.post('proxy-session-ready', requestId);
	});
} catch (err) {
	console.warn('Capacitor bridge unavailable; TLS verification remains enabled.');
}

const CORS_HEADERS = [
	'Origin',
	'X-Requested-With',
	'Content-Type',
	'Accept',
	'Authorization',
	'X-Materialious-Session',
	'x-goog-visitor-id',
	'x-goog-api-key',
	'x-origin',
	'x-youtube-client-version',
	'x-youtube-client-name',
	'x-goog-api-format-version',
	'x-goog-authuser',
	'x-user-agent',
	'Accept-Language',
	'X-Goog-FieldMask',
	'Range',
	'Referer',
	'Cookie',
	'Content-Disposition',
	'__redirect',
	'__custom_return',
	'__sid_auth'
].join(', ');

const CORS_ORIGIN = 'https://www.youtube.com';
const USER_AGENT =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36(KHTML, like Gecko)';

function setCorsHeaders(res) {
	res.setHeader('Access-Control-Allow-Origin', CORS_ORIGIN);
	res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
	res.setHeader('Access-Control-Allow-Headers', CORS_HEADERS);
	res.setHeader('Access-Control-Max-Age', '86400');
	res.setHeader('Access-Control-Allow-Credentials', 'true');
}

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

function sendCorsResponse(clientRes, status, headers) {
	clientRes.writeHead(status, {
		...headers,
		'Access-Control-Allow-Origin': CORS_ORIGIN,
		'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
		'Access-Control-Allow-Headers': CORS_HEADERS,
		'Access-Control-Allow-Credentials': 'true'
	});
}

async function proxyRequest(clientReq, clientRes, targetUrl) {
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

// Android mints PoTokens here, not in the WebView (see poTokenServer.js).
const handlePoTokenRequest = createPoTokenHandler({
	fetchFn: createUndiciFetch({ getDispatcher, userAgent: USER_AGENT })
});

// Videos are downloaded and merged here, never through a Materialious backend.
const handleDownloadRequest = createDownloadHandler({ dataDir });

const server = http.createServer((req, res) => {
	setCorsHeaders(res);

	if (req.method === 'OPTIONS') {
		res.writeHead(204);
		return res.end();
	}
	if (req.method === 'GET' && req.url === '/check-nodejs') {
		res.writeHead(200);
		return res.end();
	}

	const suppliedToken = req.headers['x-materialious-session'];
	const suppliedTokenBuffer =
		typeof suppliedToken === 'string' ? Buffer.from(suppliedToken) : Buffer.alloc(0);
	const expectedTokenBuffer = proxySessionToken ? Buffer.from(proxySessionToken) : Buffer.alloc(0);
	if (
		!proxySessionToken ||
		suppliedTokenBuffer.length !== expectedTokenBuffer.length ||
		!crypto.timingSafeEqual(suppliedTokenBuffer, expectedTokenBuffer)
	) {
		res.writeHead(401, { 'Content-Type': 'text/plain' });
		return res.end('Unauthorized Materialious session');
	}

	if (req.method === 'POST' && req.url === '/po-token') {
		return void handlePoTokenRequest(req, res);
	}
	if (req.url === '/download' || req.url.startsWith('/download/')) {
		return void handleDownloadRequest(req, res);
	}

	if (!req.url || req.url === '/') {
		res.writeHead(400, { 'Content-Type': 'text/plain' });
		return res.end('No URL provided.');
	}

	let targetUrl = req.url.slice(1);

	if (!targetUrl.startsWith('http')) {
		targetUrl = 'http://' + targetUrl;
	}

	let parsedTarget;
	try {
		parsedTarget = new URL(targetUrl);
	} catch (err) {
		res.writeHead(400, { 'Content-Type': 'text/plain' });
		return res.end(`Invalid URL: ${err.message}`);
	}

	void proxyRequest(req, res, parsedTarget);
});

server.listen(PORT, '127.0.0.1', () => {
	console.log(`Proxy server running at http://127.0.0.1:${PORT}`);
});

function shutdown() {
	void secureAgent.destroy();
	void insecureAgent?.destroy();
	server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

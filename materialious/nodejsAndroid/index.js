// HTTP server for the Android app's on-device Node.js runtime. Checks the
// Materialious session token and routes requests to the handlers.

const http = require('http');
const crypto = require('crypto');
const os = require('os');
const path = require('path');
const { createDispatchers } = require('./dispatcher');
const { setCorsHeaders, USER_AGENT } = require('./httpUtils');
const { createProxyHandler } = require('./handlers/proxy');
const { createUndiciFetch, createPoTokenHandler } = require('./handlers/poToken');
const { createDownloadHandler } = require('./handlers/download');

const PORT = 3000;
// Native launch configuration may opt in for development; never changed by HTTP requests.
const envAllowsInsecureTls = process.env.MATERIALIOUS_ALLOW_INSECURE_TLS === 'true';
const dispatchers = createDispatchers({ envAllowsInsecureTls });
let proxySessionToken = null;
// Writable app storage for downloads; the temp fallback is only used outside the app.
let dataDir = path.join(os.tmpdir(), 'materialious-android');

// TLS exceptions arrive through the Capacitor native bridge, never over HTTP.
try {
	const { app, channel } = require('bridge');
	dataDir = app.datadir();
	channel.on('set-insecure-tls', (isAllowed) => {
		dispatchers.setAllowInsecureTls(isAllowed);
	});
	channel.on('set-proxy-session', (token, requestId, allowInsecureTls) => {
		if (typeof token !== 'string' || token.length < 40) return;
		proxySessionToken = token;
		// Applied before acknowledging so no proxied request can race the persisted TLS setting.
		if (typeof allowInsecureTls === 'boolean') {
			dispatchers.setAllowInsecureTls(allowInsecureTls);
		}
		channel.post('proxy-session-ready', requestId);
	});
} catch (err) {
	console.warn('Capacitor bridge unavailable; TLS verification remains enabled.');
}

function hasValidSession(req) {
	if (!proxySessionToken) return false;
	const supplied = req.headers['x-materialious-session'];
	const suppliedBuffer = typeof supplied === 'string' ? Buffer.from(supplied) : Buffer.alloc(0);
	const expectedBuffer = Buffer.from(proxySessionToken);
	return (
		suppliedBuffer.length === expectedBuffer.length &&
		crypto.timingSafeEqual(suppliedBuffer, expectedBuffer)
	);
}

const handleProxyRequest = createProxyHandler({ getDispatcher: dispatchers.getDispatcher });

// Android mints PoTokens here, not in the WebView (see handlers/poToken.js).
const handlePoTokenRequest = createPoTokenHandler({
	fetchFn: createUndiciFetch({ getDispatcher: dispatchers.getDispatcher, userAgent: USER_AGENT })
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

	if (!hasValidSession(req)) {
		res.writeHead(401, { 'Content-Type': 'text/plain' });
		return res.end('Unauthorized Materialious session');
	}

	if (req.method === 'POST' && req.url === '/po-token') {
		return void handlePoTokenRequest(req, res);
	}
	if (req.url === '/download' || req.url.startsWith('/download/')) {
		return void handleDownloadRequest(req, res);
	}
	void handleProxyRequest(req, res);
});

server.listen(PORT, '127.0.0.1', () => {
	console.log(`Proxy server running at http://127.0.0.1:${PORT}`);
});

function shutdown() {
	dispatchers.destroy();
	server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

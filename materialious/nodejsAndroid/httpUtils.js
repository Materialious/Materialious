// Request helpers shared by the on-device endpoints.

const MAX_REQUEST_BYTES = 16 * 1024;

const USER_AGENT =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36(KHTML, like Gecko)';

const CORS_ORIGIN = 'https://www.youtube.com';
const CORS_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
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

/** Sets the CORS headers for the app's origin on every response. */
function setCorsHeaders(res) {
	res.setHeader('Access-Control-Allow-Origin', CORS_ORIGIN);
	res.setHeader('Access-Control-Allow-Methods', CORS_METHODS);
	res.setHeader('Access-Control-Allow-Headers', CORS_HEADERS);
	res.setHeader('Access-Control-Max-Age', '86400');
	res.setHeader('Access-Control-Allow-Credentials', 'true');
}

/** writeHead that keeps the CORS headers when upstream headers replace them. */
function sendCorsResponse(res, status, headers) {
	res.writeHead(status, {
		...headers,
		'Access-Control-Allow-Origin': CORS_ORIGIN,
		'Access-Control-Allow-Methods': CORS_METHODS,
		'Access-Control-Allow-Headers': CORS_HEADERS,
		'Access-Control-Allow-Credentials': 'true'
	});
}

/** Reads a small JSON request body; errors carry the HTTP status to reply with. */
function readJsonBody(req, maxBytes = MAX_REQUEST_BYTES) {
	return new Promise((resolve, reject) => {
		const chunks = [];
		let size = 0;
		req.on('data', (chunk) => {
			size += chunk.length;
			if (size > maxBytes) {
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

module.exports = { USER_AGENT, readJsonBody, sendCorsResponse, setCorsHeaders };

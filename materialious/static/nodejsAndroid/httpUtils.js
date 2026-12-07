// Request helpers shared by the on-device endpoints.

const MAX_REQUEST_BYTES = 16 * 1024;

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

module.exports = { readJsonBody };

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mintPoTokenInJSDOM } from '../dist/jsdom.js';

const pageHtml = `
	<script>ytcfg.set({"INNERTUBE_CONTEXT":{}});</script>
	<script>window.ytAtN({"R":{"bgChallenge":{"interpreterUrl":{
		"privateDoNotAccessOrElseTrustedResourceUrlWrappedValue":"//www.google.com/js/th/test.js"
	}}}});</script>
`;

test('JSDOM minting uses the supplied fetch transport', async (t) => {
	const originalFetch = globalThis.fetch;
	t.after(() => {
		globalThis.fetch = originalFetch;
	});

	globalThis.fetch = async () => {
		throw new TypeError('fetch failed');
	};

	const requests = [];
	const transport = async (input) => {
		const url = typeof input === 'string' ? input : input.url;
		requests.push(url);
		if (url === 'https://www.youtube.com') return new Response(pageHtml);
		if (url === 'https://www.google.com/js/th/test.js') return new Response('');
		throw new Error(`Unexpected request: ${url}`);
	};

	// An empty interpreter stops the mint before any VM code is executed. Reaching
	// this error proves both network requests used the supplied transport.
	await assert.rejects(mintPoTokenInJSDOM('request-key', 'video-id', true, transport), {
		message: 'Could not load VM'
	});
	assert.deepEqual(requests, ['https://www.youtube.com', 'https://www.google.com/js/th/test.js']);
});

// Tests the Android on-device PoToken endpoint (static/nodejsAndroid) with its
// real runtime: the shared BotGuard code copied by scripts/syncAndroidPoToken.mjs
// and jsdom 29. BotGuard and YouTube are replaced by the shared test fake.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, test } from 'node:test';

import {
	createTransport,
	decodeToken,
	fakeState,
	resetFake
} from '../shared/test/fake-botguard.mjs';

const androidDir = new URL('../static/nodejsAndroid/', import.meta.url);
const ready =
	existsSync(new URL('node_modules/jsdom', androidDir)) &&
	existsSync(new URL('potoken/browserRuntime.js', androidDir));
const skip = ready
	? false
	: 'run `npm run build:shared` and `npm ci` in static/nodejsAndroid first';

const require = createRequire(androidDir);
const { createPoTokenHandler, parseMintRequest } = ready ? require('./poTokenServer.js') : {};

let pathCounter = 0;
const uniquePath = () => `/js/th/android-${++pathCounter}.js`;

let originalConsole;
beforeEach(() => {
	resetFake();
	originalConsole = { info: console.info, warn: console.warn };
	console.info = () => {};
	console.warn = () => {};
});
afterEach(() => {
	Object.assign(console, originalConsole);
	resetFake();
});

async function withServer(fetchFn, run) {
	const handler = createPoTokenHandler({ fetchFn });
	const server = http.createServer((req, res) => handler(req, res));
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const url = `http://127.0.0.1:${server.address().port}/po-token`;
	try {
		return await run((body) =>
			fetch(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) })
		);
	} finally {
		server.close();
	}
}

test('parseMintRequest accepts the web backend schema and rejects bad input', { skip }, () => {
	assert.deepEqual(parseMintRequest({ requestKey: 'k', contextData: 'vid' }), {
		requestKey: 'k',
		contextData: 'vid',
		forceRefresh: false
	});
	assert.equal(parseMintRequest({ requestKey: 'k', contextData: '' }), null);
	assert.equal(parseMintRequest({ requestKey: 'k', visitorData: 'vid' }), null);
	assert.equal(parseMintRequest({ requestKey: 'k', contextData: 'v', forceRefresh: 'yes' }), null);
});

test('mints a token bound to the video ID in a clean JSDOM runtime', { skip }, async () => {
	const { transport } = createTransport({ interpreterPath: uniquePath() });
	const nodeNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
	await withServer(transport, async (post) => {
		const res = await post({ requestKey: 'O43z0dpjhgX20SCx4KAo', contextData: 'videoA' });
		assert.equal(res.status, 200);
		assert.equal(decodeToken(await res.text()), 'program-1|videoA');
	});
	const [instance] = fakeState().instances;
	// BotGuard saw jsdom's browser navigator with the configured user agent,
	// never the host's own navigator.
	assert.match(instance.env.userAgent, /^Mozilla\/5\.0 \(Macintosh/);
	assert.equal(instance.env.navigatorIsWindows, true);
	assert.equal(instance.env.href, 'https://www.youtube.com/');
	assert.equal(instance.configMatches, true);
	assert.deepEqual(Object.getOwnPropertyDescriptor(globalThis, 'navigator'), nodeNavigator);
});

test(
	'concurrent requests are serialised and keep their own ytcfg and binding',
	{ skip },
	async () => {
		const { transport } = createTransport({ interpreterPath: uniquePath() });
		await withServer(transport, async (post) => {
			const videos = ['videoA', 'videoB', 'videoC'];
			const tokens = await Promise.all(
				videos.map(async (v) => (await post({ requestKey: 'k', contextData: v })).text())
			);
			assert.deepEqual(
				tokens.map((t) => decodeToken(t).split('|')[1]),
				videos
			);
		});
		assert.equal(fakeState().maxActive, 1);
		assert.ok(fakeState().instances.every((i) => i.configMatches && i.shutdown));
	}
);

test('invalid requests are rejected with 400', { skip }, async () => {
	const { transport, calls } = createTransport({ interpreterPath: uniquePath() });
	await withServer(transport, async (post) => {
		assert.equal((await post('not json')).status, 400);
		assert.equal((await post({ requestKey: 'k' })).status, 400);
	});
	assert.equal(calls.page, 0);
});

test('a failed mint returns 500 with a message, never an empty token', { skip }, async () => {
	const { transport } = createTransport({ interpreterPath: uniquePath(), generateItStatus: 403 });
	await withServer(transport, async (post) => {
		const res = await post({ requestKey: 'k', contextData: 'videoA' });
		assert.equal(res.status, 500);
		assert.match((await res.json()).message, /GenerateIT failed with HTTP 403/);
	});
});

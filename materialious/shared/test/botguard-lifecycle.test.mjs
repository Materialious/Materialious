import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { USER_AGENT } from 'bgutils-js/utils';

import {
	assertBrowserRuntime,
	installBrowserGlobals,
	JSDOM_USER_AGENT,
	mintPoTokenInJSDOM
} from '../dist/jsdom.js';
import { fetchInnerTubeChallenge, mintPoToken, withBotGuardLock } from '../dist/poToken.js';
import {
	createTransport,
	decodeToken,
	fakeState,
	FAKE_INTERPRETER,
	resetFake
} from './fake-botguard.mjs';

const REQUEST_KEY = 'O43z0dpjhgX20SCx4KAo';
let pathCounter = 0;
// A distinct interpreter URL per test keeps the module-level cache isolated.
const uniquePath = () => `/js/th/fake-${++pathCounter}.js`;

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

test('Node.js exposes its own navigator, which BotGuard must never see', () => {
	// Precondition for the regression below: on Node 21+ `navigator` exists and
	// identifies as Node.js. The old code only installed the JSDOM navigator
	// when none existed, so it never did.
	assert.ok(Reflect.has(globalThis, 'navigator'));
	assert.match(globalThis.navigator.userAgent, /^Node\.js\//);
});

test('BotGuard runs against the JSDOM navigator and user agent, not Node.js', async () => {
	const { transport } = createTransport({ interpreterPath: uniquePath() });
	await mintPoTokenInJSDOM(REQUEST_KEY, 'videoA', true, transport);

	const [instance] = fakeState().instances;
	assert.equal(JSDOM_USER_AGENT, USER_AGENT);
	assert.equal(instance.env.userAgent, USER_AGENT);
	assert.equal(instance.env.windowUserAgent, USER_AGENT);
	assert.equal(instance.env.navigatorIsWindows, true);
	assert.equal(instance.env.href, 'https://www.youtube.com/');
	assert.equal(instance.env.origin, 'https://www.youtube.com');
	assert.equal(instance.env.hasDocument, true);
	assert.equal(instance.env.hasYtConfig, true);
});

test('process globals are restored after a mint, including Node navigator', async () => {
	const nodeNavigator = globalThis.navigator;
	const { transport } = createTransport({ interpreterPath: uniquePath() });
	await mintPoTokenInJSDOM(REQUEST_KEY, 'videoA', true, transport);

	assert.equal(globalThis.navigator, nodeNavigator);
	assert.equal(Reflect.has(globalThis, 'window'), false);
	assert.equal(Reflect.has(globalThis, 'document'), false);
	assert.equal(Reflect.has(globalThis, 'yt'), false);
});

test('globals are restored and the error surfaces when GenerateIT fails', async () => {
	const nodeNavigator = globalThis.navigator;
	const { transport } = createTransport({ interpreterPath: uniquePath(), generateItStatus: 500 });

	await assert.rejects(mintPoTokenInJSDOM(REQUEST_KEY, 'videoA', true, transport), {
		name: 'PoTokenError',
		stage: 'generate-it',
		message: /HTTP 500/
	});
	assert.equal(globalThis.navigator, nodeNavigator);
	assert.equal(fakeState().instances[0].shutdown, true);
});

test('every mint fetches a fresh challenge while reusing the cached interpreter', async () => {
	const { transport, calls } = createTransport({ interpreterPath: uniquePath() });

	const first = await mintPoTokenInJSDOM(REQUEST_KEY, 'videoA', false, transport);
	const second = await mintPoTokenInJSDOM(REQUEST_KEY, 'videoA', false, transport);

	assert.equal(calls.page, 2, 'challenge fetched for each mint');
	assert.equal(calls.interpreter, 1, 'interpreter script served from cache');
	assert.equal(decodeToken(first), 'program-1|videoA');
	assert.equal(decodeToken(second), 'program-2|videoA', 'second mint used the new challenge');
});

test('forceRefresh refetches the interpreter as well as the challenge', async () => {
	const { transport, calls } = createTransport({ interpreterPath: uniquePath() });
	await mintPoTokenInJSDOM(REQUEST_KEY, 'videoA', false, transport);
	await mintPoTokenInJSDOM(REQUEST_KEY, 'videoA', true, transport);
	assert.equal(calls.page, 2);
	assert.equal(calls.interpreter, 2);
});

test('fetchInnerTubeChallenge reports cache use and never reuses a challenge', async () => {
	const { transport } = createTransport({ interpreterPath: uniquePath() });
	const a = await fetchInnerTubeChallenge(false, transport);
	const b = await fetchInnerTubeChallenge(false, transport);
	assert.equal(a.interpreterCached, false);
	assert.equal(b.interpreterCached, true);
	assert.notEqual(a.challengeResponse.bgChallenge.program, b.challengeResponse.bgChallenge.program);
});

test('each mint uses a new VM instance that is shut down afterwards', async () => {
	const { transport } = createTransport({ interpreterPath: uniquePath() });
	await mintPoTokenInJSDOM(REQUEST_KEY, 'videoA', false, transport);
	await mintPoTokenInJSDOM(REQUEST_KEY, 'videoB', false, transport);

	const { instances, evaluations } = fakeState();
	assert.equal(instances.length, 2);
	assert.deepEqual(
		instances.map((i) => [i.program, i.shutdown]),
		[
			['program-1', true],
			['program-2', true]
		]
	);
	// The cached interpreter source is still evaluated in each fresh DOM.
	assert.equal(evaluations, 2);
});

test('an interpreter loaded once can mint again after a VM was shut down (Android path)', async () => {
	const dom = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>', {
		url: 'https://www.youtube.com/',
		resources: { userAgent: USER_AGENT }
	});
	dom.window.yt = { config_: {} };
	const restore = installBrowserGlobals(dom);
	try {
		new Function(FAKE_INTERPRETER)();
		const { transport } = createTransport({ interpreterPath: uniquePath() });
		const c1 = await fetchInnerTubeChallenge(false, transport);
		const c2 = await fetchInnerTubeChallenge(false, transport);

		const t1 = await mintPoToken(REQUEST_KEY, 'videoA', c1.challengeResponse, transport);
		const t2 = await mintPoToken(REQUEST_KEY, 'videoB', c2.challengeResponse, transport);

		assert.equal(decodeToken(t1), 'program-1|videoA');
		assert.equal(decodeToken(t2), 'program-2|videoB');
		assert.equal(fakeState().evaluations, 1);
		assert.ok(fakeState().instances.every((i) => i.shutdown));
	} finally {
		dom.window.close();
		restore();
	}
});

test('simultaneous mints are serialised and each keeps its own content binding', async () => {
	const { transport, calls } = createTransport({ interpreterPath: uniquePath() });
	const videos = ['videoA', 'videoB', 'videoC'];
	const tokens = await Promise.all(
		videos.map((v) => mintPoTokenInJSDOM(REQUEST_KEY, v, false, transport))
	);

	assert.equal(fakeState().maxActive, 1, 'never two VMs alive on the shared globals');
	assert.equal(calls.page, 3);
	assert.deepEqual(
		tokens.map((t) => decodeToken(t).split('|')[1]),
		videos
	);
});

test('the video ID is the content binding and the request key goes to GenerateIT', async () => {
	const { transport, calls } = createTransport({ interpreterPath: uniquePath() });
	const token = await mintPoTokenInJSDOM(REQUEST_KEY, 'dQw4w9WgXcQ', false, transport);
	assert.equal(decodeToken(token), 'program-1|dQw4w9WgXcQ');
	assert.deepEqual(calls.generateItBodies[0], [REQUEST_KEY, 'snapshot:program-1']);
});

test('an empty minted token is an error, never an empty string', async () => {
	globalThis.__fakeBgMintEmpty = true;
	const { transport } = createTransport({ interpreterPath: uniquePath() });
	await assert.rejects(mintPoTokenInJSDOM(REQUEST_KEY, 'videoA', false, transport), {
		name: 'PoTokenError',
		stage: 'mint'
	});
});

test('a failed mint does not block the next one', async () => {
	const failing = createTransport({ interpreterPath: uniquePath(), generateItStatus: 403 });
	await assert.rejects(mintPoTokenInJSDOM(REQUEST_KEY, 'videoA', false, failing.transport));
	const ok = createTransport({ interpreterPath: uniquePath() });
	const token = await mintPoTokenInJSDOM(REQUEST_KEY, 'videoA', false, ok.transport);
	assert.match(decodeToken(token), /\|videoA$/);
});

test('assertBrowserRuntime rejects a leftover Node.js navigator', () => {
	const dom = new JSDOM('', {
		url: 'https://www.youtube.com/',
		resources: { userAgent: USER_AGENT }
	});
	const restore = installBrowserGlobals(dom);
	try {
		assertBrowserRuntime(dom, USER_AGENT);
		const nodeLike = { userAgent: 'Node.js/26' };
		Object.defineProperty(globalThis, 'navigator', { value: nodeLike, configurable: true });
		assert.throws(() => assertBrowserRuntime(dom, USER_AGENT), {
			stage: 'runtime',
			message: /navigator, userAgent/
		});
	} finally {
		dom.window.close();
		restore();
	}
});

/**
 * The Android minter's pattern: one shared window, interpreter loaded once,
 * and each mint writes the global `yt.config_` from its own challenge page.
 */
async function androidStyleMints(videos, lock) {
	const dom = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>', {
		url: 'https://www.youtube.com/',
		resources: { userAgent: USER_AGENT }
	});
	const restore = installBrowserGlobals(dom);
	try {
		new Function(FAKE_INTERPRETER)();
		const { transport } = createTransport({ interpreterPath: uniquePath() });
		const mintOne = async (video) => {
			const { ytConfig, challengeResponse } = await fetchInnerTubeChallenge(false, transport);
			globalThis.yt = { config_: JSON.parse(ytConfig) };
			return mintPoToken(REQUEST_KEY, video, challengeResponse, transport);
		};
		return await Promise.all(videos.map((v) => lock(() => mintOne(v))));
	} finally {
		dom.window.close();
		restore();
	}
}

test('without the lock, concurrent Android-style mints snapshot the wrong ytcfg', async () => {
	// Documents the failure the lock prevents: another mint overwrites the
	// global yt.config_ while this one's VM is still running. Those tokens mint
	// without error but YouTube rejects them about a minute into playback.
	await androidStyleMints(['videoA', 'videoB', 'videoC'], (run) => run());
	assert.ok(fakeState().instances.some((i) => !i.configMatches));
});

test('withBotGuardLock keeps each mint on its own challenge page ytcfg (Android path)', async () => {
	const videos = ['videoA', 'videoB', 'videoC'];
	const tokens = await androidStyleMints(videos, withBotGuardLock);
	const { instances, maxActive } = fakeState();
	assert.ok(instances.every((i) => i.configMatches));
	assert.equal(maxActive, 1);
	assert.deepEqual(
		tokens.map((t) => decodeToken(t).split('|')[1]),
		videos
	);
});

test('JSDOM mints run BotGuard with the ytcfg of their own challenge page', async () => {
	const { transport } = createTransport({ interpreterPath: uniquePath() });
	await Promise.all(
		['videoA', 'videoB', 'videoC'].map((v) => mintPoTokenInJSDOM(REQUEST_KEY, v, false, transport))
	);
	assert.ok(fakeState().instances.every((i) => i.configMatches));
});

test('JSDOM mints and Android-style mints share the same lock', async () => {
	const dom = new JSDOM('', {
		url: 'https://www.youtube.com/',
		resources: { userAgent: USER_AGENT }
	});
	let releaseHeld;
	const held = withBotGuardLock(() => new Promise((resolve) => (releaseHeld = resolve)));
	const { transport, calls } = createTransport({ interpreterPath: uniquePath() });
	const jsdomMint = mintPoTokenInJSDOM(REQUEST_KEY, 'videoA', false, transport);
	await new Promise((resolve) => setTimeout(resolve, 20));
	assert.equal(calls.page, 0, 'JSDOM mint waits for the held lock');
	releaseHeld();
	await held;
	assert.match(decodeToken(await jsdomMint), /\|videoA$/);
	dom.window.close();
});

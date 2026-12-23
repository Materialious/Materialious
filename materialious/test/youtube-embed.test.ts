import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEmbedSession, youtubeEmbedUrl } from '../src/lib/player/youtubeEmbed.ts';

function setup() {
	const sent: Record<string, unknown>[] = [];
	const times: number[] = [];
	const errors: number[] = [];
	const state = {
		now: 10_000,
		ended: 0,
		seek: undefined as ((seconds: number) => void) | undefined
	};
	const session = createEmbedSession({
		send: (message) => sent.push(JSON.parse(message)),
		onPlaybackTime: (time, seek) => {
			times.push(time);
			state.seek = seek;
		},
		onEnded: () => state.ended++,
		onError: (code) => errors.push(code),
		now: () => state.now
	});
	const receive = (event: string, info?: unknown) =>
		session.receive(JSON.stringify({ event, info }));
	return { session, sent, times, errors, state, receive };
}

test('subscribes once when the iframe answers', () => {
	const { session, sent, receive } = setup();
	session.listen();
	assert.equal(sent[0].event, 'listening');
	assert.equal(session.connected, false);

	receive('readyToListen');
	assert.equal(sent[1].event, 'listening');
	assert.equal(session.connected, false);

	receive('initialDelivery', {});
	receive('infoDelivery', {});
	assert.equal(session.connected, true);
	assert.deepEqual(
		sent.slice(2).map(({ func, args }) => [func, args]),
		[
			['addEventListener', ['onStateChange']],
			['addEventListener', ['onError']]
		]
	);
});

test('reports time only while playing', () => {
	const { times, receive } = setup();
	receive('initialDelivery', { playerState: -1, currentTime: 0 });
	receive('infoDelivery', { playerState: 1, currentTime: 1 });
	receive('infoDelivery', { currentTime: 2 });
	receive('onStateChange', 2);
	receive('infoDelivery', { currentTime: 3 });
	assert.deepEqual(times, [1, 2]);
});

test('ignores stale positions right after a seek', () => {
	const { times, sent, state, receive } = setup();
	receive('infoDelivery', { playerState: 1, currentTime: 5 });
	state.seek?.(30);
	assert.deepEqual([sent.at(-1)?.func, sent.at(-1)?.args], ['seekTo', [30, true]]);
	state.now += 749;
	receive('infoDelivery', { currentTime: 5.5 });
	state.now += 1;
	receive('infoDelivery', { currentTime: 30.7 });
	assert.deepEqual(times, [5, 30.7]);
});

test('fires ended once per playthrough', () => {
	const { state, receive } = setup();
	receive('onStateChange', 0);
	assert.equal(state.ended, 0);
	for (let run = 1; run <= 2; run++) {
		receive('onStateChange', 1);
		receive('infoDelivery', { playerState: 0 });
		receive('onStateChange', 0);
		assert.equal(state.ended, run);
	}
});

test('reports only real error codes, once', () => {
	const { errors, receive } = setup();
	for (const info of [undefined, null, 'oops', {}, 0]) receive('onError', info);
	assert.deepEqual(errors, []);
	receive('onError', 150);
	receive('onError', 150);
	assert.deepEqual(errors, [150]);
});

test('ignores malformed messages', () => {
	const { session, times } = setup();
	for (const data of [undefined, 5, {}, '', '{', 'null', '[]', '"x"', '{"event":1}']) {
		session.receive(data);
	}
	assert.equal(session.connected, false);
	session.receive('{"event":"infoDelivery","info":null}');
	session.receive('{"event":"infoDelivery","info":{"playerState":1,"currentTime":"4"}}');
	assert.deepEqual(times, []);
});

test('only sends web origins to YouTube', () => {
	const options = { startTime: 12.9, autoplay: true, pageOrigin: 'https://example.com' };
	const web = new URL(youtubeEmbedUrl('aaaaaaaaaaa', options));
	assert.equal(web.origin + web.pathname, 'https://www.youtube-nocookie.com/embed/aaaaaaaaaaa');
	assert.equal(web.searchParams.get('origin'), 'https://example.com');
	assert.equal(web.searchParams.get('start'), '12');
	assert.equal(web.searchParams.get('autoplay'), '1');

	for (const pageOrigin of ['null', 'capacitor-electron://-']) {
		const url = new URL(youtubeEmbedUrl('aaaaaaaaaaa', { ...options, pageOrigin }));
		assert.equal(url.searchParams.has('origin'), false);
	}
});

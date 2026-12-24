import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	deriveTransferRoom,
	formatTransferCode,
	generateTransferCode,
	parseTransferInput,
	transferLink
} from '../src/lib/deviceTransfer/code.ts';
import {
	historyLimit,
	mergeFavourites,
	mergeHistory,
	mergePlaylists,
	mergeSubscriptions
} from '../src/lib/deviceTransfer/merge.ts';
import {
	maxPayloadBytes,
	parseTransferPayload,
	serializeTransferData,
	type TransferData
} from '../src/lib/deviceTransfer/payload.ts';

const code = '7K3MQ9TX2HVBR4WD';

const watched = (videoId: string, time: number, progress = 0) => ({
	author: 'Author',
	authorId: 'channel',
	watched: new Date(time),
	lengthSeconds: 60,
	progress,
	id: videoId,
	title: videoId,
	thumbnail: 'https://example.com/a.jpg',
	videoId,
	type: 'historyVideo' as const
});

const entry = (id: string, videoId = 'dQw4w9WgXcQ') => ({
	id,
	videoId,
	title: id,
	author: 'Author',
	authorId: 'channel',
	thumbnail: '',
	lengthSeconds: 60,
	viewCount: 1
});

const playlist = (title: string, updated: number, ids: string[], created = 1) => ({
	playlistId: 'local-1',
	title,
	created: new Date(created),
	updated: new Date(updated),
	videos: ids.map((id) => entry(id))
});

const data = (): TransferData => ({
	history: [watched('dQw4w9WgXcQ', 5000, 12)],
	subscriptions: [{ channelId: 'channel', channelName: 'Author' }],
	favourites: [{ channelId: 'channel', created: new Date(1000) }],
	playlists: [playlist('Mix', 3000, ['a', 'b'])]
});

test('generated codes are valid and differ', () => {
	const first = generateTransferCode();
	assert.match(first, /^[0-9A-HJKMNP-TV-Z]{16}$/);
	assert.notEqual(first, generateTransferCode());
	assert.equal(parseTransferInput(formatTransferCode(first)), first);
});

test('reads codes however they are typed or linked', () => {
	assert.equal(formatTransferCode(code), '7K3M-Q9TX-2HVB-R4WD');
	assert.equal(parseTransferInput(' 7k3m q9tx-2hvb r4wd '), code);
	assert.equal(parseTransferInput('OIL0000000000000'), '0110000000000000');
	const app = transferLink('app', code, 'https://example.com/');
	const browser = transferLink('browser', code, 'https://example.com/');
	assert.equal(app, `materialious-auth://link#${code}`);
	assert.equal(browser, `https://example.com/#transfer=${code}`);
	assert.equal(parseTransferInput(app), code);
	assert.equal(parseTransferInput(browser), code);
});

test('rejects anything that is not a code', () => {
	for (const input of [
		'',
		'7K3M',
		code + 'A',
		'https://example.com/link',
		'https://a.bc/defghjkm',
		'U'.repeat(16)
	]) {
		assert.equal(parseTransferInput(input), null, input);
	}
});

test('relays never learn the code from the room', async () => {
	const room = await deriveTransferRoom(code);
	assert.deepEqual(room, await deriveTransferRoom(code));
	assert.notEqual(room.roomId, room.password);
	assert.ok(!room.roomId.includes(code) && !room.password.includes(code));
	assert.notEqual(room.roomId, (await deriveTransferRoom('0'.repeat(16))).roomId);
});

test('data survives being sent', () => {
	assert.deepEqual(parseTransferPayload(serializeTransferData(data())), { data: data() });
});

test('rejects other versions and damaged data', () => {
	const change = (edit: (payload: any) => void) => {
		const payload = JSON.parse(serializeTransferData(data()));
		edit(payload);
		return parseTransferPayload(JSON.stringify(payload));
	};
	assert.deepEqual(
		change((p) => (p.version = 2)),
		{ error: 'version' }
	);
	const invalid = { error: 'invalid' };
	assert.deepEqual(parseTransferPayload('not json'), invalid);
	assert.deepEqual(parseTransferPayload('null'), invalid);
	assert.deepEqual(
		change((p) => (p.history[0].watched = 'yesterday')),
		invalid
	);
	assert.deepEqual(
		change((p) => (p.history[0].watched = 1e300)),
		invalid
	);
	assert.deepEqual(
		change((p) => (p.history[0].thumbnail = 'javascript:alert(1)')),
		invalid
	);
	assert.deepEqual(
		change((p) => (p.playlists[0].playlistId = 'materialious-1')),
		invalid
	);
	assert.deepEqual(parseTransferPayload(' '.repeat(maxPayloadBytes + 1)), invalid);
});

test('history keeps the latest watch of each video', () => {
	const merged = mergeHistory(
		[watched('a', 100, 5), watched('b', 300, 1)],
		[watched('a', 200, 9), watched('b', 250, 2), watched('c', 50)]
	);
	assert.deepEqual(
		merged.map((video) => [video.videoId, video.progress]),
		[
			['b', 1],
			['a', 9],
			['c', 0]
		]
	);
});

test('history keeps the newest entries up to the limit', () => {
	const local = Array.from({ length: historyLimit }, (_, i) => watched(`l${i}`, 1000 + i));
	const merged = mergeHistory(local, [watched('old', 1), watched('new', 9999)]);
	assert.equal(merged.length, 1000);
	assert.equal(merged[0].videoId, 'new');
	assert.ok(!merged.some((video) => video.videoId === 'old'));
});

test('subscriptions and favourites are combined', () => {
	assert.deepEqual(
		mergeSubscriptions(
			[{ channelId: 'a', channelName: 'Local' }],
			[
				{ channelId: 'a', channelName: 'Remote' },
				{ channelId: 'b', channelName: 'B' }
			]
		),
		[
			{ channelId: 'a', channelName: 'Local' },
			{ channelId: 'b', channelName: 'B' }
		]
	);
	assert.deepEqual(
		mergeFavourites(
			[{ channelId: 'a', created: new Date(5) }],
			[
				{ channelId: 'a', created: new Date(2) },
				{ channelId: 'b', created: new Date(9) }
			]
		),
		[
			{ channelId: 'a', created: new Date(2) },
			{ channelId: 'b', created: new Date(9) }
		]
	);
});

test('the newer playlist sets title and order, and no entry is lost', () => {
	const older = playlist('Old', 100, ['a', 'b', 'c'], 1);
	const newer = playlist('New', 200, ['d', 'b'], 2);
	const expected = playlist('New', 200, ['d', 'b', 'a', 'c'], 1);
	assert.deepEqual(mergePlaylists([older], [newer]), [expected]);
	assert.deepEqual(mergePlaylists([newer], [older]), [expected]);
});

test('both devices agree, and merging again changes nothing', () => {
	const other = data();
	other.playlists = [playlist('Other', 3000, ['b', 'z'])];
	other.history = [watched('dQw4w9WgXcQ', 5000, 40)];
	const here = data();
	const onA = mergePlaylists(here.playlists, other.playlists);
	const onB = mergePlaylists(other.playlists, here.playlists);
	assert.deepEqual(onA, onB);
	assert.deepEqual(mergePlaylists(onA, onB), onA);
	const historyA = mergeHistory(here.history, other.history);
	assert.deepEqual(historyA, mergeHistory(other.history, here.history));
	assert.deepEqual(mergeHistory(historyA, historyA), historyA);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { channelIdRegex, isChannelId, normalizeYouTubeCsvRows } from '../src/lib/youtubeCsv.ts';

function csvRows(csv: string) {
	const [header, ...lines] = csv.trim().split('\n');
	const keys = header.split(',');
	return lines.map((line) => {
		const values = line.split(',');
		return Object.fromEntries(keys.map((key, i) => [key, values[i]]));
	});
}

const ENGLISH = `Channel ID,Channel URL,Channel title
UCAAAAAAAAAAAAAAAAAAAAAA,http://www.youtube.com/channel/UCAAAAAAAAAAAAAAAAAAAAAA,First Channel
UCBBBBBBBBBBBBBBBBBBBBBB,http://www.youtube.com/channel/UCBBBBBBBBBBBBBBBBBBBBBB,Second, with comma
`;

const ITALIAN = `ID canale,URL canale,Titolo canale
UCAAAAAAAAAAAAAAAAAAAAAA,http://www.youtube.com/channel/UCAAAAAAAAAAAAAAAAAAAAAA,Primo canale
UCBBBBBBBBBBBBBBBBBBBBBB,http://www.youtube.com/channel/UCBBBBBBBBBBBBBBBBBBBBBB,Secondo canale
`;

const JAPANESE = `チャンネル ID,チャンネル URL,チャンネル名
UCAAAAAAAAAAAAAAAAAAAAAA,http://www.youtube.com/channel/UCAAAAAAAAAAAAAAAAAAAAAA,最初のチャンネル
`;

test('reads English Takeout headers by name', () => {
	const rows = normalizeYouTubeCsvRows(csvRows(ENGLISH));

	assert.equal(rows.length, 2);
	assert.equal(rows[0]['Channel ID'], 'UCAAAAAAAAAAAAAAAAAAAAAA');
	assert.equal(rows[0]['Channel title'], 'First Channel');
	assert.equal(rows[1]['Channel title'], 'Second');
});

test('reads localized Takeout headers by column position', () => {
	assert.deepEqual(normalizeYouTubeCsvRows(csvRows(ITALIAN)), [
		{
			'Channel ID': 'UCAAAAAAAAAAAAAAAAAAAAAA',
			'Channel title': 'Primo canale'
		},
		{
			'Channel ID': 'UCBBBBBBBBBBBBBBBBBBBBBB',
			'Channel title': 'Secondo canale'
		}
	]);

	assert.deepEqual(normalizeYouTubeCsvRows(csvRows(JAPANESE)), [
		{
			'Channel ID': 'UCAAAAAAAAAAAAAAAAAAAAAA',
			'Channel title': '最初のチャンネル'
		}
	]);
});

test('accepts older header spellings', () => {
	const rows = normalizeYouTubeCsvRows([
		{ 'Channel Id': 'UCAAAAAAAAAAAAAAAAAAAAAA', 'Channel Title': 'Old Header' }
	]);

	assert.deepEqual(rows, [
		{ 'Channel ID': 'UCAAAAAAAAAAAAAAAAAAAAAA', 'Channel title': 'Old Header' }
	]);
});

test('rejects a CSV whose first column does not hold channel IDs', () => {
	assert.deepEqual(normalizeYouTubeCsvRows(csvRows(`Name,Description\nfoo,bar\nbaz,qux\n`)), []);
	assert.deepEqual(
		normalizeYouTubeCsvRows([{ 'Channel ID': 'not-a-channel-id', 'Channel title': 'Whatever' }]),
		[]
	);
});

test('handles an empty CSV', () => {
	assert.deepEqual(normalizeYouTubeCsvRows([]), []);
});

test('channel id pattern matches Takeout IDs', () => {
	assert.ok(isChannelId('UCAAAAAAAAAAAAAAAAAAAAAA'));
	assert.ok(isChannelId(' UCAAAAAAAAAAAAAAAAAAAAAA '));
	assert.ok(!isChannelId('123456789012345678901234'));
	assert.ok(!isChannelId('UCAAAAAAAAAAAAAAAAAAAAA'));
	assert.ok(!isChannelId(undefined));
	assert.ok(channelIdRegex.test('UCAAAAAAAAAAAAAAAAAAAAAA'));
});

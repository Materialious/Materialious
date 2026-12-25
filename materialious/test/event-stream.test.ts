import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';

import { openEventStream } from '../src/lib/eventStream.ts';

async function serve(t: TestContext, listener: RequestListener): Promise<string> {
	const server = createServer(listener);
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	t.after(() => {
		server.closeAllConnections();
		server.close();
	});
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('delivers messages split across chunks and ignores heartbeats', async (t) => {
	const url = await serve(t, async (_req, res) => {
		const bytes = Buffer.from(': ping\n\ndata: {"a":"é"}\n\ndata: two\r\n\r\n');
		// Splits inside the two-byte é and inside the CRLF terminator.
		const cuts = [0, 12, bytes.indexOf(0xc3) + 1, bytes.length - 3, bytes.length];
		for (let i = 1; i < cuts.length; i++) {
			res.write(bytes.subarray(cuts[i - 1], cuts[i]));
			await wait(10);
		}
	});

	const messages: string[] = [];
	await new Promise<void>((resolve) => {
		const stream = openEventStream({
			connect: (signal) => fetch(url, { signal }),
			onMessage: (data) => {
				messages.push(data);
				if (messages.length === 2) {
					stream.close();
					resolve();
				}
			}
		});
	});
	assert.deepEqual(messages, ['{"a":"é"}', 'two']);
});

test('reconnects after the server drops the stream', async (t) => {
	let requests = 0;
	const url = await serve(t, (_req, res) => {
		requests++;
		if (requests === 2) res.writeHead(503).end();
		else res.end(`data: ${requests}\n\n`);
	});

	const messages: string[] = [];
	let disconnects = 0;
	await new Promise<void>((resolve) => {
		const stream = openEventStream({
			connect: (signal) => fetch(url, { signal }),
			onMessage: (data) => {
				messages.push(data);
				if (data === '3') {
					stream.close();
					resolve();
				}
			},
			onDisconnect: () => disconnects++,
			retryMs: 5
		});
	});
	assert.deepEqual(messages, ['1', '3']);
	assert.equal(disconnects, 2);
});

test('does not retry when the server refuses the request', async (t) => {
	let requests = 0;
	const url = await serve(t, (_req, res) => {
		requests++;
		res.writeHead(401).end();
	});

	await new Promise<void>((resolve) => {
		openEventStream({
			connect: (signal) => fetch(url, { signal }),
			onMessage: () => assert.fail('no message expected'),
			onDisconnect: resolve,
			retryMs: 5
		});
	});
	await wait(50);
	assert.equal(requests, 1);
});

test('close ends the request without reporting a disconnect', async (t) => {
	let closed!: () => void;
	const requestClosed = new Promise<void>((resolve) => (closed = resolve));
	let requests = 0;
	const url = await serve(t, (_req, res) => {
		requests++;
		res.on('close', closed);
		res.write('data: hi\n\n');
	});

	let disconnects = 0;
	const stream = openEventStream({
		connect: (signal) => fetch(url, { signal }),
		onMessage: () => stream.close(),
		onDisconnect: () => disconnects++,
		retryMs: 5
	});
	await requestClosed;
	await wait(50);
	assert.equal(requests, 1);
	assert.equal(disconnects, 0);
});

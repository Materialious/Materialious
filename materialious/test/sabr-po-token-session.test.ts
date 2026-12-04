// Run with: node --test test/  (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SabrStreamingAdapter } from 'googlevideo/sabr-streaming-adapter';
import { SabrUmpProcessor } from 'googlevideo/sabr-streaming-adapter';
import { CompositeBuffer, UmpWriter } from 'googlevideo/ump';
import { StreamProtectionStatus, UMPPartId } from 'googlevideo/protos';
import { base64ToU8 } from 'googlevideo/utils';

import { PlaybackPoTokenSession } from '../src/lib/player/sabr/poTokenSession.ts';

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

function createSession(
	overrides: Partial<ConstructorParameters<typeof PlaybackPoTokenSession>[0]> = {}
) {
	const controller = new AbortController();
	const mintCalls: boolean[] = [];
	let clock = 1_000_000;
	const session = new PlaybackPoTokenSession({
		videoId: 'videoA',
		mint: async (forceRefresh) => {
			mintCalls.push(forceRefresh);
			return `token-${mintCalls.length}`;
		},
		signal: controller.signal,
		refreshCooldownMs: 15_000,
		now: () => clock,
		...overrides
	});
	return {
		session,
		controller,
		mintCalls,
		advance: (ms: number) => {
			clock += ms;
		}
	};
}

// Base64 tokens so they survive SabrStreamingAdapter's base64 decoding.
const TOKEN_A = 'QUFBQUFBQUE';
const TOKEN_B = 'QkJCQkJCQkI';

/** Encodes a UMP response containing a single stream protection status part. */
function umpWithProtectionStatus(status: number): Uint8Array {
	const buffer = new CompositeBuffer();
	new UmpWriter(buffer).write(
		UMPPartId.STREAM_PROTECTION_STATUS,
		StreamProtectionStatus.encode({ status }).finish()
	);
	const out = new Uint8Array(buffer.getLength());
	let offset = 0;
	for (const chunk of buffer.chunks) {
		out.set(chunk, offset);
		offset += chunk.length;
	}
	return out;
}

/** Runs a mocked UMP response through googlevideo's own processor. */
async function protectionStatusFromUmp(status: number): Promise<number | undefined> {
	const metadata = { isSABR: true, isUMP: true, streamInfo: {} } as never as {
		streamInfo?: { streamProtectionStatus?: { status?: number } };
	};
	const processor = new SabrUmpProcessor(metadata as never);
	await processor.processChunk(umpWithProtectionStatus(status));
	processor.dispose();
	return metadata.streamInfo?.streamProtectionStatus?.status;
}

test('the initial token is attached to the first requests without minting', async () => {
	const { session, mintCalls } = createSession({ initialToken: TOKEN_A });
	assert.equal(await session.getTokenForRequest(), TOKEN_A);
	assert.equal(await session.getTokenForRequest(), TOKEN_A);
	assert.deepEqual(mintCalls, []);
	assert.equal(session.diagnostics.tokenSource, 'initial');
	assert.equal(session.diagnostics.requestsWithToken, 2);
});

test('simultaneous audio and video requests share a single in-flight mint', async () => {
	const pending = deferred<string>();
	let calls = 0;
	const { session } = createSession({
		mint: () => {
			calls++;
			return pending.promise;
		}
	});

	const requests = Array.from({ length: 5 }, () => session.getTokenForRequest());
	pending.resolve(TOKEN_A);
	assert.deepEqual(await Promise.all(requests), Array(5).fill(TOKEN_A));
	assert.equal(calls, 1);
});

test('a refreshed token is used by subsequent requests', async () => {
	const { session, mintCalls } = createSession({ initialToken: TOKEN_A });
	await session.refresh();
	assert.deepEqual(mintCalls, [true]);
	assert.equal(await session.getTokenForRequest(), 'token-1');
	assert.equal(session.diagnostics.tokenSource, 'refreshed');
});

test('requests made during a refresh wait for the new token instead of the rejected one', async () => {
	const pending = deferred<string>();
	const { session } = createSession({ initialToken: TOKEN_A, mint: () => pending.promise });
	const refreshing = session.refresh();
	assert.equal(session.currentToken, undefined, 'rejected token is no longer handed out');
	const request = session.getTokenForRequest();
	pending.resolve(TOKEN_B);
	await refreshing;
	assert.equal(await request, TOKEN_B);
});

test('a disposed session never receives a late token', async () => {
	const pending = deferred<string>();
	const { session } = createSession({ mint: () => pending.promise });
	const request = session.getTokenForRequest();
	session.dispose();
	pending.resolve(TOKEN_A);
	await assert.rejects(request, { name: 'AbortError' });
	assert.equal(session.currentToken, undefined);
	await assert.rejects(session.getTokenForRequest(), { name: 'AbortError' });
});

test("an old video's slow mint cannot leak into the next video's session", async () => {
	const oldMint = deferred<string>();
	const oldSession = createSession({ videoId: 'old', mint: () => oldMint.promise }).session;
	const oldRequest = oldSession.getTokenForRequest();
	oldSession.dispose();

	const { session: newSession } = createSession({ videoId: 'new', initialToken: TOKEN_B });
	oldMint.resolve(TOKEN_A);
	await assert.rejects(oldRequest);
	assert.equal(await newSession.getTokenForRequest(), TOKEN_B);
});

test('an aborted playback signal stops token delivery', async () => {
	const { session, controller } = createSession({ initialToken: TOKEN_A });
	controller.abort();
	await assert.rejects(session.getTokenForRequest());
});

test('a failed mint rejects the request instead of sending an empty token', async () => {
	const { session } = createSession({
		mint: async () => {
			throw new Error('BotGuard failed');
		}
	});
	await assert.rejects(session.getTokenForRequest(), /BotGuard failed/);
	assert.equal(session.diagnostics.mintFailures, 1);
	assert.equal(session.diagnostics.requestsWithToken, 0);
});

test('an empty minted token is rejected', async () => {
	const { session } = createSession({ mint: async () => '' });
	await assert.rejects(session.getTokenForRequest(), /empty/);
});

test('refreshes are rate limited and deduplicated', async () => {
	const { session, mintCalls, advance } = createSession({ initialToken: TOKEN_A });
	await Promise.all([session.refresh(), session.refresh()]);
	await session.refresh();
	assert.equal(mintCalls.length, 1);
	advance(15_000);
	await session.refresh();
	assert.equal(mintCalls.length, 2);
});

test('status 1 (accepted) never triggers a refresh', async () => {
	const { session, mintCalls } = createSession({ initialToken: TOKEN_A });
	for (let i = 0; i < 10; i++) await session.onStreamProtectionStatus(1);
	assert.deepEqual(mintCalls, []);
	assert.equal(session.diagnostics.lastStatus, 1);
	assert.equal(session.diagnostics.firstStatusAtMs[1], 0);
});

test('status 2 (pending) refreshes at most once per token, not on every response', async () => {
	const firstMint = deferred<string>();
	const secondMint = deferred<string>();
	const mints = [firstMint, secondMint];
	let calls = 0;
	const { session, advance } = createSession({
		initialToken: TOKEN_A,
		mint: () => mints[calls++].promise
	});

	// Pending is reported on every response while attestation is pending.
	for (let i = 0; i < 5; i++) await session.onStreamProtectionStatus(2);
	assert.equal(calls, 1, 'one refresh for the initial token');

	firstMint.resolve(TOKEN_B);
	assert.equal(await session.getTokenForRequest(), TOKEN_B);
	// More pending responses for the same (refreshed) token, within cooldown.
	for (let i = 0; i < 5; i++) await session.onStreamProtectionStatus(2);
	assert.equal(calls, 1, 'cooldown holds');

	// After the cooldown the refreshed token gets one chance of its own…
	advance(15_000);
	await session.onStreamProtectionStatus(2);
	assert.equal(calls, 2);
	secondMint.resolve('token-final');
	assert.equal(await session.getTokenForRequest(), 'token-final');

	// …and no endless 15-second minting loop for a single token.
	advance(15_000);
	await session.onStreamProtectionStatus(2);
	advance(15_000);
	await session.onStreamProtectionStatus(2);
	assert.equal(calls, 3);
	advance(15_000);
	await session.onStreamProtectionStatus(2);
	assert.equal(calls, 3);
});

test('status 3 (rejected) refreshes and records what was delivered before it', async () => {
	const { session, mintCalls, advance } = createSession({ initialToken: TOKEN_A });
	await session.onStreamProtectionStatus(2);
	await session.getTokenForRequest();
	advance(60_000);
	session.onMediaDelivered(1000);
	session.onMediaDelivered(500);
	await session.onStreamProtectionStatus(3);

	assert.equal(mintCalls.length, 2);
	assert.equal(await session.getTokenForRequest(), 'token-2');
	const d = session.diagnostics;
	assert.equal(d.segmentsBeforeRejection, 2);
	assert.equal(d.bytesBeforeRejection, 1500);
	assert.equal(d.firstStatusAtMs[3], 60_000);
});

test('mocked UMP responses decode to the accepted, pending and rejected statuses', async () => {
	assert.equal(await protectionStatusFromUmp(1), 1);
	assert.equal(await protectionStatusFromUmp(2), 2);
	assert.equal(await protectionStatusFromUmp(3), 3);
});

test('an accepted UMP stream keeps playing on the initial token', async () => {
	const { session, mintCalls } = createSession({ initialToken: TOKEN_A });
	for (let i = 0; i < 20; i++) {
		await session.onStreamProtectionStatus((await protectionStatusFromUmp(1))!);
		session.onMediaDelivered(100_000);
	}
	assert.deepEqual(mintCalls, []);
	assert.equal(session.diagnostics.segmentsBeforeRejection, undefined);
	assert.equal(await session.getTokenForRequest(), TOKEN_A);
});

test('a pending-then-rejected UMP stream recovers with a refreshed token', async () => {
	const { session, mintCalls } = createSession({ initialToken: TOKEN_A });
	await session.onStreamProtectionStatus((await protectionStatusFromUmp(2))!);
	await session.getTokenForRequest();
	await session.onStreamProtectionStatus((await protectionStatusFromUmp(3))!);
	assert.equal(mintCalls.length, 1, 'cooldown: status 3 right after the pending refresh reuses it');
	assert.equal(await session.getTokenForRequest(), 'token-1');
});

test('the session token is what googlevideo puts in streamerContext.poToken', async () => {
	const { session } = createSession({ initialToken: TOKEN_A, mint: async () => TOKEN_B });
	const adapter = new SabrStreamingAdapter({
		playerAdapter: {
			getPlayerTime: () => 0,
			getPlaybackRate: () => 1,
			getBandwidthEstimate: () => 0,
			dispose: () => {}
		} as never,
		clientInfo: { clientName: 1, clientVersion: '2.0' }
	});
	adapter.setUstreamerConfig('AAAA');
	adapter.onMintPoToken(() => session.getTokenForRequest());

	const buildRequest = () =>
		(
			adapter as unknown as {
				createVideoPlaybackAbrRequest: (
					request: unknown,
					format: unknown,
					active: unknown
				) => Promise<{ streamerContext: { poToken?: Uint8Array } }>;
			}
		).createVideoPlaybackAbrRequest(
			{ segment: { getStartTime: () => 0 } },
			{ itag: 251 },
			{ audioFormat: { itag: 251 } }
		);

	assert.deepEqual((await buildRequest()).streamerContext.poToken, base64ToU8(TOKEN_A));
	await session.refresh();
	assert.deepEqual((await buildRequest()).streamerContext.poToken, base64ToU8(TOKEN_B));
	adapter.dispose();
});

test('a failed refresh does not start the cooldown, so recovery can retry', async () => {
	let fail = true;
	let calls = 0;
	const { session } = createSession({
		initialToken: TOKEN_A,
		mint: async () => {
			calls++;
			if (fail) throw new Error('GenerateIT failed');
			return TOKEN_B;
		}
	});
	await assert.rejects(session.onStreamProtectionStatus(3));
	fail = false;
	await session.onStreamProtectionStatus(3);
	assert.equal(calls, 2);
	assert.equal(await session.getTokenForRequest(), TOKEN_B);
});

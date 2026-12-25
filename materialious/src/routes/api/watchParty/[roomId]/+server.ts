import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import type { WatchPartyEvent } from '#lib/watchParty';
import { isOwnBackend } from '#lib/shared/index';
import {
	acquireConnection,
	broadcastWatchParty,
	createWatchPartyClientId,
	isValidRoomId,
	joinWatchParty,
	leaveWatchParty,
	releaseConnection,
	type WatchPartyClient
} from '#lib/server/watchParty';

const SSE_HEADERS = {
	'Content-Type': 'text/event-stream',
	'Cache-Control': 'no-cache, no-transform',
	Connection: 'keep-alive',
	'X-Accel-Buffering': 'no'
};

export const GET: RequestHandler = ({ params, locals, getClientAddress }) => {
	if (isOwnBackend()?.requireAuth && !locals.userId) error(401, 'Auth required');

	const { roomId } = params;
	if (!isValidRoomId(roomId)) error(400, 'Invalid room ID');

	const address = getClientAddress();
	if (!acquireConnection(address)) error(429, 'Too many watch party connections');

	const clientId = createWatchPartyClientId();
	const encoder = new TextEncoder();

	let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
	let heartbeat: ReturnType<typeof setInterval> | undefined;
	let stopped = false;
	// Messages sent while joining, before the stream has started.
	const pending: WatchPartyEvent[] = [];

	const stop = () => {
		if (stopped) return;
		stopped = true;
		if (heartbeat) clearInterval(heartbeat);
		leaveWatchParty(roomId, clientId);
		releaseConnection(address);
	};

	const send = (message: WatchPartyEvent) => {
		if (stopped) return;
		if (!controller) {
			pending.push(message);
			return;
		}
		try {
			controller.enqueue(encoder.encode(`data: ${JSON.stringify(message)}\n\n`));
		} catch {
			stop();
		}
	};

	const client: WatchPartyClient = { id: clientId, send };

	// Join before opening the stream so a full room or server gets a plain
	// error response instead of a stream that never delivers anything.
	const recent = joinWatchParty(roomId, client);
	if (!recent) {
		releaseConnection(address);
		error(503, 'Watch party is full');
	}

	const stream = new ReadableStream<Uint8Array>({
		start(c) {
			controller = c;

			controller.enqueue(
				encoder.encode(`data: ${JSON.stringify({ event: 'hello', clientId })}\n\n`)
			);

			for (const message of [...pending.splice(0), ...recent]) {
				send(message);
			}

			heartbeat = setInterval(() => {
				try {
					controller?.enqueue(encoder.encode(`: ping\n\n`));
				} catch {
					stop();
				}
			}, 25_000);
		},
		cancel() {
			stop();
		}
	});

	return new Response(stream, { headers: SSE_HEADERS });
};

export const POST: RequestHandler = async ({ params, locals, request }) => {
	if (isOwnBackend()?.requireAuth && !locals.userId) error(401, 'Auth required');

	if (!isValidRoomId(params.roomId)) error(400, 'Invalid room ID');

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return error(400, 'Invalid JSON body');
	}

	const clientId =
		typeof (body as { clientId?: unknown }).clientId === 'string'
			? (body as { clientId: string }).clientId
			: undefined;

	if (!broadcastWatchParty(params.roomId, clientId, body)) {
		return error(400, 'Invalid watch party event');
	}

	return new Response(undefined, { status: 204 });
};

import crypto from 'node:crypto';
import { watchPartyEventSchema, type WatchPartyEvent } from '#lib/watchParty';

export interface WatchPartyClient {
	id: string;
	send: (message: WatchPartyEvent) => void;
}

interface WatchPartyRoom {
	id: string;
	clients: Map<string, WatchPartyClient>;
	recent: WatchPartyEvent[];
	current?: WatchPartyEvent;
	lastActive: number;
}

const rooms = new Map<string, WatchPartyRoom>();

const RECENT_WINDOW_MS = 30_000;
const RECENT_LIMIT = 100;
const EMPTY_ROOM_TTL_MS = 15 * 60_000;

// Everything here lives in memory, so it is capped to stop one caller from
// exhausting the server.
export const MAX_ROOMS = 1000;
export const MAX_CLIENTS_PER_ROOM = 50;
export const MAX_CONNECTIONS_PER_ADDRESS = 10;

// Clients create room IDs from 24 random bytes (32 base64url characters).
// Anything far from that shape is rejected before it can allocate a room.
const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export function isValidRoomId(roomId: string): boolean {
	return ROOM_ID_PATTERN.test(roomId);
}

const connectionsByAddress = new Map<string, number>();

export function acquireConnection(address: string): boolean {
	const count = connectionsByAddress.get(address) ?? 0;
	if (count >= MAX_CONNECTIONS_PER_ADDRESS) return false;
	connectionsByAddress.set(address, count + 1);
	return true;
}

export function releaseConnection(address: string): void {
	const count = (connectionsByAddress.get(address) ?? 1) - 1;
	if (count <= 0) connectionsByAddress.delete(address);
	else connectionsByAddress.set(address, count);
}

function pruneExpiredRooms(): void {
	const now = Date.now();
	for (const [roomId, room] of rooms) {
		if (room.clients.size === 0 && now - room.lastActive > EMPTY_ROOM_TTL_MS) {
			rooms.delete(roomId);
		}
	}
}

function getOrCreateRoom(roomId: string): WatchPartyRoom | null {
	pruneExpiredRooms();

	let room = rooms.get(roomId);
	if (!room) {
		if (rooms.size >= MAX_ROOMS) return null;
		room = { id: roomId, clients: new Map(), recent: [], lastActive: Date.now() };
		rooms.set(roomId, room);
	}

	return room;
}

export function createWatchPartyClientId(): string {
	return crypto.randomUUID();
}

// Returns null when the server or room is full.
export function joinWatchParty(roomId: string, client: WatchPartyClient): WatchPartyEvent[] | null {
	const room = getOrCreateRoom(roomId);
	if (!room || room.clients.size >= MAX_CLIENTS_PER_ROOM) return null;
	room.clients.set(client.id, client);
	room.lastActive = Date.now();

	if (room.current) {
		client.send({
			event: 'goToVideo',
			videoId: room.current.videoId,
			sent: new Date().toISOString(),
			currentTime: room.current.currentTime
		});

		if (room.current.event !== 'goToVideo') {
			client.send(room.current);
		}
	}

	return room.recent;
}

export function broadcastWatchParty(
	roomId: string,
	fromClientId: string | undefined,
	input: unknown
): boolean {
	const parsed = watchPartyEventSchema.safeParse(input);
	if (!parsed.success) return false;

	// Only clients holding an open connection to the room may drive it. This
	// also means a broadcast can never create a room.
	const room = rooms.get(roomId);
	if (!room || !fromClientId || !room.clients.has(fromClientId)) return false;

	const event: WatchPartyEvent = parsed.data;

	const now = Date.now();
	room.recent = room.recent.filter((e) => now - new Date(e.sent).getTime() < RECENT_WINDOW_MS);
	room.recent.push(event);
	if (room.recent.length > RECENT_LIMIT) {
		room.recent.shift();
	}

	room.current = event;

	for (const [clientId, client] of room.clients) {
		if (clientId === fromClientId) continue;
		client.send(event);
	}

	room.lastActive = now;

	return true;
}

export function leaveWatchParty(roomId: string, clientId: string): void {
	const room = rooms.get(roomId);
	if (!room) return;

	room.clients.delete(clientId);
	room.lastActive = Date.now();
}

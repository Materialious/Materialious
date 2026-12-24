import { isAndroidTv } from '#lib/utils';
import { Capacitor } from '@capacitor/core';
import z from 'zod';
import { invalidatePersonalPlaylists } from '#lib/api';
import { refreshSubscriptionFeed } from '#lib/api/youtubejs/subscriptions';
import { watchHistoryEnabledStore } from '#lib/store';
import { get } from 'svelte/store';
import { deriveTransferRoom } from './code';
import { applyTransferData, readTransferData } from './data';
import {
	maxPayloadBytes,
	parseTransferPayload,
	serializeTransferData,
	transferVersion
} from './payload';

export const transferTtlMs = 5 * 60 * 1000;
const transferTimeoutMs = 2 * 60 * 1000;
// Lets the final message arrive before the connection closes.
const leaveDelayMs = 2000;

export type TransferFailure =
	| 'unsupported'
	| 'expired'
	| 'relays'
	| 'connection'
	| 'used'
	| 'left'
	| 'declined'
	| 'version'
	| 'invalid'
	| 'tooLarge'
	| 'unconfirmed'
	| 'failed';

const deviceSummarySchema = z.object({
	version: z.number(),
	label: z.string().max(100),
	historyEnabled: z.boolean(),
	counts: z.object({
		history: z.number().int().nonnegative(),
		subscriptions: z.number().int().nonnegative(),
		playlists: z.number().int().nonnegative()
	})
});
type DeviceSummary = z.output<typeof deviceSummarySchema>;

export type TransferState =
	| { phase: 'connecting' }
	| { phase: 'confirm'; own: DeviceSummary; other: DeviceSummary; accepted: boolean }
	| { phase: 'transferring' }
	| { phase: 'done' }
	| { phase: 'failed'; reason: TransferFailure };

export interface TransferSession {
	/** Agree to merge. Data is only sent once the other device agrees too. */
	confirm: () => void;
	cancel: () => void;
}

function deviceLabel(): string {
	if (isAndroidTv()) return 'Android TV';
	const agent = navigator.userAgent;
	const system =
		[
			['Android', /Android/],
			['iOS', /iPhone|iPad/],
			['Windows', /Windows/],
			['macOS', /Mac OS/],
			['Linux', /Linux/]
		].find(([, pattern]) => (pattern as RegExp).test(agent))?.[0] ?? '';
	if (Capacitor.getPlatform() !== 'web') return `Materialious (${system})`;
	const browser =
		[
			['Firefox', /Firefox|FxiOS/],
			['Edge', /Edg/],
			['Chrome', /Chrome|CriOS/],
			['Safari', /Safari/]
		].find(([, pattern]) => (pattern as RegExp).test(agent))?.[0] ?? 'Browser';
	return system ? `${browser} (${system})` : `${browser}`;
}

async function createDeviceSummary(): Promise<DeviceSummary> {
	const data = await readTransferData();
	return {
		version: transferVersion,
		label: deviceLabel(),
		historyEnabled: get(watchHistoryEnabledStore),
		counts: {
			history: data.history.length,
			subscriptions: data.subscriptions.length,
			playlists: data.playlists.length
		}
	};
}

/** Meet the other device holding `code`, then merge once both sides agree. */
export function startTransfer(
	code: string,
	onUpdate: (state: TransferState) => void
): TransferSession {
	let ended = false;
	let merged = false;
	let write: Promise<void> | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let leave = () => {};
	let sendAccept = () => {};
	let sendCancel = () => {};
	let accept = () => {};

	function expireAfter(milliseconds: number, reason: TransferFailure) {
		clearTimeout(timer);
		timer = setTimeout(() => void interrupt(reason), milliseconds);
	}

	function end(state?: TransferState) {
		if (ended) return;
		ended = true;
		clearTimeout(timer);
		setTimeout(leave, leaveDelayMs);
		if (state) onUpdate(state);
	}

	const fail = (reason: TransferFailure) => end({ phase: 'failed', reason });

	/** Stop early, without claiming nothing changed if this device's write goes through. */
	async function interrupt(reason: TransferFailure) {
		await write?.catch(() => {});
		fail(merged ? 'unconfirmed' : reason);
	}

	async function connect() {
		// Browsers only offer encryption to secure pages.
		if (!globalThis.crypto?.subtle || typeof RTCPeerConnection === 'undefined') {
			return fail('unsupported');
		}

		const [{ joinRoom }, { roomId, password }, own] = await Promise.all([
			import('trystero'),
			deriveTransferRoom(code),
			createDeviceSummary()
		]);
		if (ended) return;

		const room = joinRoom(
			{
				appId: 'github.com/Materialious/Materialious/device-transfer',
				password,
				identity: 'none',
				maxUsers: 2,
				maxReceiveBytes: maxPayloadBytes,
				relayConfig: { warnOnRelayFailure: false },
				rtcConfig: { iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] }
			},
			roomId
		);
		leave = () => void room.leave().catch(() => {});

		const summaryAction = room.makeAction<DeviceSummary>('summary');
		const acceptAction = room.makeAction<boolean>('accept');
		const dataAction = room.makeAction<string>('data');
		const doneAction = room.makeAction<boolean>('done');
		const cancelAction = room.makeAction<boolean>('cancel');

		let peer: string | undefined;
		let other: DeviceSummary | undefined;
		let accepted = false;
		let otherAccepted = false;
		let sending = false;
		let otherMerged = false;

		const send = <T>(
			action: { send: (data: T, options: { target: string }) => Promise<void> },
			data: T
		) => {
			if (peer) action.send(data, { target: peer }).catch(() => interrupt('left'));
		};
		const fromPeer =
			<T>(handler: (data: T) => void | Promise<void>) =>
			(data: T, { peerId }: { peerId: string }) => {
				if (ended || peerId !== peer) return;
				Promise.resolve(handler(data)).catch((error) => {
					console.error('Device transfer failed', error);
					fail('failed');
				});
			};

		async function sendDataWhenAgreed() {
			if (!accepted || !otherAccepted || !other || sending) return;
			sending = true;
			onUpdate({ phase: 'transferring' });
			expireAfter(transferTimeoutMs, 'left');
			const data = await readTransferData();
			if (!own.historyEnabled || !other.historyEnabled) data.history = [];
			const payload = serializeTransferData(data);
			if (new TextEncoder().encode(payload).length >= maxPayloadBytes) {
				send(cancelAction, true);
				return fail('tooLarge');
			}
			send(dataAction, payload);
		}

		const finishWhenMerged = () => {
			if (merged && otherMerged) end({ phase: 'done' });
		};

		sendAccept = () => send(acceptAction, true);
		sendCancel = () => send(cancelAction, true);
		accept = () => {
			if (!other || accepted) return;
			accepted = true;
			onUpdate({ phase: 'confirm', own, other, accepted });
			sendAccept();
			void sendDataWhenAgreed().catch(() => fail('failed'));
		};

		summaryAction.onMessage((message, { peerId }) => {
			if (ended || other || (peer && peer !== peerId)) return;
			peer = peerId;
			const summary = deviceSummarySchema.safeParse(message);
			if (!summary.success) return fail('invalid');
			if (summary.data.version !== transferVersion) return fail('version');
			other = summary.data;
			expireAfter(transferTtlMs, 'expired');
			onUpdate({ phase: 'confirm', own, other, accepted });
		});
		acceptAction.onMessage(
			fromPeer(async () => {
				otherAccepted = true;
				await sendDataWhenAgreed();
			})
		);
		dataAction.onMessage(
			fromPeer(async (payload) => {
				// The other device can't push data here before this one agrees.
				if (!accepted || !other || write) return;
				const result = parseTransferPayload(payload);
				if ('error' in result) {
					sendCancel();
					return fail(result.error);
				}
				write = applyTransferData(result.data, own.historyEnabled && other.historyEnabled).then(
					() => {
						merged = true;
					}
				);
				await write;
				invalidatePersonalPlaylists();
				refreshSubscriptionFeed(result.data.subscriptions.map(({ channelId }) => channelId));
				send(doneAction, true);
				finishWhenMerged();
			})
		);
		doneAction.onMessage(
			fromPeer(() => {
				otherMerged = true;
				finishWhenMerged();
			})
		);
		cancelAction.onMessage(fromPeer(() => interrupt('declined')));

		room.onPeerLeave(({ peerId }) => {
			if (peerId === peer) void interrupt('left');
		});
		room.onError(({ code: error }) => {
			if (error === 'room-full') fail('used');
			if (peer) return;
			if (error === 'relay-failed') fail('relays');
			if (error === 'peer-connect-failed') fail('connection');
		});
		room.onPeerJoin(({ peerId }) => {
			if (ended || (peer && peer !== peerId)) return;
			peer = peerId;
			send(summaryAction, own);
		});
	}

	onUpdate({ phase: 'connecting' });
	expireAfter(transferTtlMs, 'expired');
	connect().catch((error) => {
		console.error('Unable to start device transfer', error);
		fail('failed');
	});

	return {
		confirm: () => accept(),
		cancel: () => {
			sendCancel();
			end();
		}
	};
}

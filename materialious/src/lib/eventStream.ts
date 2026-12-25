export type EventStream = { close(): void };

type EventStreamOptions = {
	/** Starts the request. Called again for every reconnect. */
	connect: (signal: AbortSignal) => Promise<Response>;
	onMessage: (data: string) => void;
	onDisconnect?: () => void;
	retryMs?: number;
};

// Retrying won't change these answers, unlike a full or restarting server.
const REFUSED_STATUSES = [400, 401, 403, 404];

/**
 * Reads server-sent events through fetch. EventSource can't send an
 * Authorization header, which the apps need to sign in to a remote backend.
 */
export function openEventStream({
	connect,
	onMessage,
	onDisconnect,
	retryMs = 3000
}: EventStreamOptions): EventStream {
	const controller = new AbortController();
	const { signal } = controller;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;

	async function run() {
		let refused = false;
		try {
			const response = await connect(signal);
			if (response.ok && response.body) {
				await readMessages(response.body, (data) => {
					if (!signal.aborted) onMessage(data);
				});
			} else {
				refused = REFUSED_STATUSES.includes(response.status);
				await response.body?.cancel();
			}
		} catch {
			// Network failure or close(); both are handled below.
		}

		if (signal.aborted) return;
		if (!refused) retryTimer = setTimeout(run, retryMs);
		onDisconnect?.();
	}

	void run();

	return {
		close() {
			controller.abort();
			clearTimeout(retryTimer);
		}
	};
}

// Only handles single-line `data:` messages, which is all the backend sends.
async function readMessages(body: ReadableStream<Uint8Array>, onMessage: (data: string) => void) {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = '';

	while (true) {
		const { done, value } = await reader.read();
		if (done) return;

		buffer += decoder.decode(value, { stream: true });
		const lines = buffer.split('\n');
		buffer = lines.pop() ?? '';
		for (const line of lines) {
			if (line.startsWith('data:')) onMessage(line.slice(5).trim());
		}
	}
}

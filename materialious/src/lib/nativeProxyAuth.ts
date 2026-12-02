import { Capacitor } from '@capacitor/core';
import { Nodejs } from '@capawesome/capacitor-nodejs';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { secureStorageReady } from './secureStorage';
import sodium from 'libsodium-wrappers-sumo';
import { timeout } from '#lib/utils';
import { get } from 'svelte/store';
import { interfaceAllowInsecureRequests } from '#lib/stores';

const TOKEN_KEY = 'androidProxySessionToken';
const TOKEN_HEADER = 'X-Materialious-Session';

let provisionedToken: Promise<string> | undefined;

async function waitForNode(): Promise<void> {
	let ready = false;
	while (!ready) {
		({ ready } = await Nodejs.isReady());
		if (!ready) await timeout(100);
	}
}

async function provisionToken(): Promise<string> {
	await sodium.ready;
	await secureStorageReady;
	let token = await SecureStorage.getItem(TOKEN_KEY);

	if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
		token = sodium.to_base64(sodium.randombytes_buf(32), sodium.base64_variants.URLSAFE_NO_PADDING);
		await SecureStorage.setItem(TOKEN_KEY, token);
	}

	await waitForNode();

	const requestId = sodium.to_hex(sodium.randombytes_buf(16));
	const acknowledged = new Promise<void>((resolve) => {
		const listener = Nodejs.addListener('message', (event) => {
			if (event.eventName !== 'proxy-session-ready' || event.args[0] !== requestId) return;
			void listener.then((handle) => handle.remove());
			resolve();
		});
	});

	// The persisted TLS setting rides on the acknowledged handshake, so every proxied
	// request (which awaits this token) is guaranteed to see it — including after a cold start.
	await Nodejs.send({
		eventName: 'set-proxy-session',
		args: [token, requestId, get(interfaceAllowInsecureRequests)]
	});
	await acknowledged;
	return token;
}

export function getNativeProxyToken(): Promise<string> {
	if (Capacitor.getPlatform() !== 'android') return Promise.resolve('');
	provisionedToken ??= provisionToken().catch((error) => {
		provisionedToken = undefined;
		throw error;
	});
	return provisionedToken;
}

// Keeps the native TLS verification in sync with the setting for the whole app lifetime,
// independent of whether any settings UI is mounted (it never is on Android TV).
function syncInsecureTlsSetting() {
	const platform = Capacitor.getPlatform();
	let isInitialValue = true;

	interfaceAllowInsecureRequests.subscribe(async (isAllowed) => {
		const initial = isInitialValue;
		isInitialValue = false;
		try {
			if (platform === 'android') {
				// The initial value is delivered by the session handshake in provisionToken.
				if (initial) return;
				await waitForNode();
				await Nodejs.send({ eventName: 'set-insecure-tls', args: [isAllowed] });
			} else if (platform === 'electron') {
				await window.electronAPI.setAllowInsecureSSL(isAllowed);
			}
		} catch {
			// Android re-applies the persisted setting on the next session handshake.
		}
	});
}

syncInsecureTlsSetting();

export { TOKEN_HEADER };

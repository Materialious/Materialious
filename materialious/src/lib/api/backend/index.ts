import { get } from 'svelte/store';
import sodium from 'libsodium-wrappers-sumo';
import { authTokenStore, rawMasterKeyStore } from '#lib/store';
import type { Solution, Challenge } from 'altcha-lib/types';
import { backendFetch } from './request';
import type { IsOwnBackend } from '#lib/shared/index';
import { USERNAME_TAKEN } from '#lib/auth/userCreateError';
import { configBackendCache, materialiousBackendStore } from '#lib/stores/backend';

export type DerivePassword = (rawPassword: string, passwordSalt: Uint8Array) => Promise<Uint8Array>;
type captchaPayload = { solution: Solution; challenge: Challenge };

export type CreateUserResult = 'success' | 'username_taken' | 'failed';

export async function createUserBackend(
	username: string,
	rawPassword: string,
	captchaPayload: captchaPayload | null,
	derivePassword: DerivePassword
): Promise<CreateUserResult> {
	await sodium.ready;

	const passwordSalt = sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES);

	const loginHash = await derivePassword(rawPassword, passwordSalt);

	const decryptionKeySalt = sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES);
	const rawDecryptionKey = await deriveDecryptionKey(rawPassword, decryptionKeySalt);

	const rawDecryptionMasterKey = sodium.randombytes_buf(sodium.crypto_secretbox_KEYBYTES);
	const decryptionMasterKeyNonce = sodium.randombytes_buf(sodium.crypto_secretbox_NONCEBYTES);

	const masterKeyCipher = sodium.crypto_secretbox_easy(
		rawDecryptionMasterKey,
		decryptionMasterKeyNonce,
		rawDecryptionKey
	);

	const userCreateResp = await backendFetch('/api/user/create', {
		method: 'POST',
		body: JSON.stringify({
			username: username,
			password: {
				hash: sodium.to_base64(loginHash),
				salt: sodium.to_base64(passwordSalt)
			},
			decryptionKeySalt: sodium.to_base64(decryptionKeySalt),
			masterKey: {
				cipher: sodium.to_base64(masterKeyCipher),
				nonce: sodium.to_base64(decryptionMasterKeyNonce)
			},
			captchaPayload
		})
	});

	if (!userCreateResp.ok) {
		const body = await userCreateResp.json().catch(() => null);
		if (body?.message === USERNAME_TAKEN || body?.error === USERNAME_TAKEN) {
			return USERNAME_TAKEN;
		}
		return 'failed';
	}

	const createJson = await userCreateResp.json().catch(() => null);
	if (createJson?.token) {
		authTokenStore.set(createJson.token);
	}

	rawMasterKeyStore.set(sodium.to_base64(rawDecryptionMasterKey));

	return 'success';
}

export async function loginUserBackend(
	username: string,
	rawPassword: string,
	captchaPayload: captchaPayload | null,
	derivePassword: DerivePassword,
	twoFactorToken?: string
): Promise<'success' | 'two_factor_required' | 'failed'> {
	await sodium.ready;

	const passwordSaltsResp = await backendFetch(`/api/user/${encodeURIComponent(username)}/public`);
	if (!passwordSaltsResp.ok) return 'failed';

	const passwordSalts = await passwordSaltsResp.json();

	const loginHash = await derivePassword(
		rawPassword,
		sodium.from_base64(passwordSalts.passwordSalt)
	);

	const loginResp = await backendFetch('/api/user/login', {
		method: 'POST',
		body: JSON.stringify({
			username,
			passwordHash: sodium.to_base64(loginHash),
			captchaPayload,
			twoFactorToken
		})
	});

	if (!loginResp.ok) {
		const body = await loginResp.json().catch(() => null);
		return body?.error === 'two_factor_required' ? 'two_factor_required' : 'failed';
	}

	const loginJson = await loginResp.json();

	const rawDecryptionKey = await deriveDecryptionKey(
		rawPassword,
		sodium.from_base64(passwordSalts.decryptionKeySalt)
	);

	const rawDecryptionMasterKey = sodium.crypto_secretbox_open_easy(
		sodium.from_base64(loginJson.masterKeyCipher),
		sodium.from_base64(loginJson.masterKeyNonce),
		rawDecryptionKey
	);

	if (loginJson.token) {
		authTokenStore.set(loginJson.token);
	}

	rawMasterKeyStore.set(sodium.to_base64(rawDecryptionMasterKey));

	return 'success';
}

export async function deriveDecryptionKey(
	rawPassword: string,
	salt: Uint8Array
): Promise<Uint8Array> {
	await sodium.ready;

	return sodium.crypto_pwhash(
		sodium.crypto_secretbox_KEYBYTES,
		rawPassword,
		salt,
		sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE,
		sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE,
		sodium.crypto_pwhash_ALG_DEFAULT
	);
}

export type SensitiveActionResult = 'success' | 'two_factor_required' | 'failed';

async function sensitiveActionResult(response: Response): Promise<SensitiveActionResult> {
	if (response.ok) return 'success';
	const body = await response.json().catch(() => null);
	return body?.error === 'two_factor_required' ? 'two_factor_required' : 'failed';
}

export async function deleteUserBackend(
	currentPassword: string,
	derivePassword: DerivePassword,
	twoFactorToken?: string
): Promise<SensitiveActionResult> {
	await sodium.ready;
	const meResp = await backendFetch('/api/user/me');
	if (!meResp.ok) return 'failed';
	const me = await meResp.json();
	const loginHash = await derivePassword(currentPassword, sodium.from_base64(me.passwordSalt));
	const response = await backendFetch('/api/user/delete', {
		method: 'DELETE',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ currentPasswordHash: sodium.to_base64(loginHash), twoFactorToken })
	});
	return sensitiveActionResult(response);
}

export async function resetPasswordBackend(
	currentPassword: string,
	newPassword: string,
	derivePassword: DerivePassword,
	twoFactorToken?: string
): Promise<SensitiveActionResult> {
	await sodium.ready;

	const meResp = await backendFetch('/api/user/me');
	if (!meResp.ok) return 'failed';
	const me = await meResp.json();

	const currentPasswordSalt = sodium.from_base64(me.passwordSalt);
	const currentLoginHash = await derivePassword(currentPassword, currentPasswordSalt);

	const newPasswordSalt = sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES);
	const newLoginHash = await derivePassword(newPassword, newPasswordSalt);

	const newDecryptionKeySalt = sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES);
	const newRawDecryptionKey = await deriveDecryptionKey(newPassword, newDecryptionKeySalt);

	const rawMasterKeyBase64 = get(rawMasterKeyStore);
	if (!rawMasterKeyBase64) return 'failed';
	const rawDecryptionMasterKey = sodium.from_base64(rawMasterKeyBase64);

	const newNonce = sodium.randombytes_buf(sodium.crypto_secretbox_NONCEBYTES);
	const newMasterKeyCipher = sodium.crypto_secretbox_easy(
		rawDecryptionMasterKey,
		newNonce,
		newRawDecryptionKey
	);

	const resp = await backendFetch('/api/user/passwordReset', {
		method: 'POST',
		body: JSON.stringify({
			currentPasswordHash: sodium.to_base64(currentLoginHash),
			password: {
				hash: sodium.to_base64(newLoginHash),
				salt: sodium.to_base64(newPasswordSalt)
			},
			decryptionKeySalt: sodium.to_base64(newDecryptionKeySalt),
			masterKey: {
				cipher: sodium.to_base64(newMasterKeyCipher),
				nonce: sodium.to_base64(newNonce)
			},
			twoFactorToken
		})
	});

	const result = await sensitiveActionResult(resp);
	if (result !== 'success') return result;

	// Raw master key hasn't changed, but re-set it to keep store fresh
	rawMasterKeyStore.set(rawMasterKeyBase64);

	return 'success';
}

export async function configBackend(): Promise<IsOwnBackend | null> {
	let resp: Response;
	try {
		resp = await backendFetch('/api/config');
	} catch {
		return null;
	}

	if (!resp.ok) return null;

	let configJson: IsOwnBackend | undefined;
	try {
		configJson = await resp.json();
	} catch {
		// Continue regardless
	}

	if (!configJson) return null;

	return configJson;
}

let tvBackendConfig:
	{ url: string; config?: IsOwnBackend; request?: Promise<IsOwnBackend | null> } | undefined;

export async function loadTvBackendConfig({ refresh = false } = {}): Promise<IsOwnBackend | null> {
	const url = get(materialiousBackendStore);
	if (tvBackendConfig?.url !== url) {
		tvBackendConfig = url ? { url } : undefined;
		configBackendCache.set(undefined);
	}

	const backend = tvBackendConfig;
	if (!backend) return null;
	if (backend.config && !refresh) return backend.config;

	backend.request ??= configBackend()
		.then((config) => {
			if (backend !== tvBackendConfig || url !== get(materialiousBackendStore)) return null;
			if (config) {
				backend.config = config;
				configBackendCache.set(config);
			}
			return config;
		})
		.finally(() => {
			backend.request = undefined;
		});

	// First use of an instance waits for its config. A refresh can reuse the current config.
	return backend.config ?? backend.request;
}

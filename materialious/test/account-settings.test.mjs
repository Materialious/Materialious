import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { after, before, mock, test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { Capacitor } from '@capacitor/core';
import { serialize } from '@macfja/serializer';
import { get } from 'svelte/store';

const preference = 'allowInsecureRequests';
const deviceSettings = new Map([[preference, serialize('true')]]);
const accountSettings = new Map([
	[preference, 'true'],
	['autoPlay', 'false']
]);
const accountReads = [];
const accountWrites = [];

export const secureStorage = {
	setKeyPrefix: async () => {},
	getItem: async (key) => deviceSettings.get(key) ?? null,
	setItem: async (key, value) => deviceSettings.set(key, value)
};

export async function getKeyValue(key) {
	accountReads.push(key);
	return accountSettings.get(key) ?? null;
}

export async function addOrUpdateKeyValue(key) {
	accountWrites.push(key);
}

// Replace the platform and network boundaries while running the real stores and sync.
const libUrl = new URL('../src/lib/', import.meta.url);
const fixtureUrl = JSON.stringify(import.meta.url);
const stubs = new Map([
	['$app/state', 'export const page = {};'],
	['$app/env', 'export const browser = true;'],
	[
		'$app/env/public',
		`export const PUBLIC_BUILD_WITH_BACKEND = '', PUBLIC_REQUIRE_BROWSER_COMPANION = '',
		PUBLIC_INTERNAL_AUTH = '', PUBLIC_REQUIRE_AUTH = '', PUBLIC_REGISTRATION_ALLOWED = '',
		PUBLIC_DANGEROUS_ALLOW_ANY_PROXY = '', PUBLIC_CAPTCHA_DISABLED = '', PUBLIC_QUICK_CONNECT = '',
		PUBLIC_ADMIN_USERNAMES = '';`
	],
	[
		'@aparajita/capacitor-secure-storage',
		`export { secureStorage as SecureStorage } from ${fixtureUrl};`
	],
	['#lib/api/backend/keyvalue', `export { getKeyValue, addOrUpdateKeyValue } from ${fixtureUrl};`]
]);

let stores;
let settings;
before(async () => {
	const getPlatform = mock.method(Capacitor, 'getPlatform', () => 'android');
	const hooks = registerHooks({
		resolve(specifier, context, nextResolve) {
			const stub = stubs.get(specifier);
			if (stub) return nextResolve(`data:text/javascript,${encodeURIComponent(stub)}`, context);
			if (
				context.parentURL?.startsWith(libUrl.href) &&
				(specifier.startsWith('#lib/') || specifier.startsWith('.')) &&
				!extname(specifier)
			) {
				const path = specifier.startsWith('#lib/')
					? new URL(specifier.slice('#lib/'.length), libUrl).href
					: specifier;
				try {
					return nextResolve(`${path}.ts`, context);
				} catch {
					return nextResolve(`${path}/index.ts`, context);
				}
			}
			return nextResolve(specifier, context);
		},
		load(url, context, nextLoad) {
			if (url === new URL('env.ts', libUrl).href) {
				return {
					format: 'module',
					source: 'export const getPublicEnv = () => undefined;',
					shortCircuit: true
				};
			}
			return nextLoad(url, context);
		}
	});
	after(() => {
		hooks.deregister();
		getPlatform.mock.restore();
	});
	stores = await import('../src/lib/stores/index.ts');
	settings = await import('../src/lib/externalSettings/index.ts');
	await stores.hydrateSettings();
});

test('a legacy string in native storage does not enable insecure requests', () => {
	assert.strictEqual(get(stores.interfaceAllowInsecureRequests), false);
});

test('Materialious account sync preserves the Android TLS preference', async () => {
	stores.interfaceAllowInsecureRequests.set(true);
	stores.materialiousBackendStore.set('https://materialious.example');
	stores.configBackendCache.set({ internalAuth: true });
	stores.rawMasterKeyStore.set('test-account-key');

	await settings.syncSettingsToBackend();
	await setImmediate();

	assert.strictEqual(get(stores.playerAutoPlayStore), false);
	assert.strictEqual(get(stores.interfaceAllowInsecureRequests), true);
	assert.strictEqual(deviceSettings.get(preference), serialize(true));
	assert.ok(!accountReads.includes(preference));

	stores.interfaceAllowInsecureRequests.set(false);
	await settings.importSettingsFromAccount();
	assert.strictEqual(get(stores.interfaceAllowInsecureRequests), false);

	await settings.exportSettingsToAccount();
	assert.ok(!accountReads.includes(preference));
	assert.ok(!accountWrites.includes(preference));
});

test('every account-synced setting survives a round trip through its schema', async () => {
	const { persistedStores } = await import('../src/lib/externalSettings/settings.ts');
	stores.engineFallbacksStore.set(['youtubejs', 'invidious']);

	for (const { name, store, schema, serialize: toAccount } of persistedStores) {
		const value = get(store);
		if (value === undefined || value === null) continue;
		const synced = toAccount ? toAccount(value) : value.toString();
		assert.deepStrictEqual(settings.parseWithSchema(schema, synced), value, name);
	}
});

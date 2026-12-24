import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { writable } from 'svelte/store';

// Source modules use bundler-style extensionless imports; resolve them to .ts here.
registerHooks({
	resolve(specifier, context, nextResolve) {
		if (specifier.startsWith('./keybind')) return nextResolve(`${specifier}.ts`, context);
		return nextResolve(specifier, context);
	}
});

const { createKeybindRegistry } = await import('../src/lib/keybindRegistry.ts');

function setup(initial: Record<string, string>) {
	const keys = new Map<string, () => unknown>();
	const id = (combo: string, event?: string) => (event ? `${combo}:${event}` : combo);
	const binder = {
		bind: (combo: string, handler: any, event?: string) => keys.set(id(combo, event), handler),
		unbind: (combo: string, event?: string) => keys.delete(id(combo, event))
	};
	const store = writable<any>(initial);
	return { keys, store, bindAction: createKeybindRegistry(binder, store) };
}

test('a changed keybind replaces the old key immediately', () => {
	const { keys, store, bindAction } = setup({ seekBack: 'left' });
	const start = () => {};
	const stop = () => {};
	bindAction('seekBack', start);
	bindAction('seekBack', stop, 'keyup');

	store.set({ seekBack: 'j' });

	assert.deepEqual(
		[...keys],
		[
			['j', start],
			['j:keyup', stop]
		]
	);
});

test('actions can swap keys, one change at a time or at once', () => {
	const { keys, store, bindAction } = setup({ togglePlay: 'space', toggleSubtitles: 'c' });
	const play = () => {};
	const subtitles = () => {};
	bindAction('togglePlay', play);
	bindAction('toggleSubtitles', subtitles);

	store.set({ togglePlay: 'c', toggleSubtitles: 'c' });
	store.set({ togglePlay: 'c', toggleSubtitles: 'space' });
	assert.equal(keys.get('c'), play);
	assert.equal(keys.get('space'), subtitles);

	store.set({ togglePlay: 'space', toggleSubtitles: 'c' });
	assert.equal(keys.get('space'), play);
	assert.equal(keys.get('c'), subtitles);
});

test('removing a binding keeps another handler for the same key', () => {
	const { keys, store, bindAction } = setup({ togglePlay: 'space' });
	const older = () => {};
	const newer = () => {};
	const removeOlder = bindAction('togglePlay', older);
	const removeNewer = bindAction('togglePlay', newer);

	removeOlder();
	assert.equal(keys.get('space'), newer);
	removeNewer();
	assert.equal(keys.size, 0);

	store.set({ togglePlay: 'p' });
	assert.equal(keys.size, 0);
});

test('search also binds the macOS command key', () => {
	const { keys, store, bindAction } = setup({ search: 'ctrl+k' });
	bindAction('search', () => {});
	assert.deepEqual([...keys.keys()], ['ctrl+k', 'command+k']);

	store.set({ search: '/' });
	assert.deepEqual([...keys.keys()], ['/']);
});

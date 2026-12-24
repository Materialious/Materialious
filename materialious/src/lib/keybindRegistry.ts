import type { Keybinds } from './stores/keybinds';

export type KeybindHandler = (event: KeyboardEvent, combo: string) => boolean | void;
export type KeybindEvent = 'keydown' | 'keyup' | 'keypress';

interface KeyBinder {
	bind(keys: string, handler: KeybindHandler, event?: string): unknown;
	unbind(keys: string, event?: string): unknown;
}

interface Registration {
	action: keyof Keybinds;
	handler: KeybindHandler;
	event?: KeybindEvent;
}

interface Binding {
	combo: string;
	handler: KeybindHandler;
	event?: KeybindEvent;
}

function combosFor(action: keyof Keybinds, combo: string): string[] {
	if (!combo) return [];
	// Search also responds to the macOS equivalent.
	if (action === 'search' && combo.startsWith('ctrl')) {
		return [combo, combo.replace('ctrl', 'command')];
	}
	return [combo];
}

/**
 * Binds handlers to actions rather than keys, so changed keybinds apply immediately.
 *
 * All bindings are reconciled together: unbinding works by key, so components
 * rebinding independently could remove a key another action has just taken.
 * If actions share a key, the latest registration wins.
 */
export function createKeybindRegistry(
	binder: KeyBinder,
	keybinds: { subscribe(run: (value: Keybinds) => void): () => void }
) {
	const registrations = new Set<Registration>();
	let bound = new Map<string, Binding>();
	let current: Keybinds | undefined;

	function sync() {
		if (!current) return;

		const wanted = new Map<string, Binding>();
		for (const { action, handler, event } of registrations) {
			for (const combo of combosFor(action, current[action])) {
				wanted.set(`${combo}:${event ?? ''}`, { combo, handler, event });
			}
		}

		for (const [id, { combo, event }] of bound) {
			if (!wanted.has(id)) binder.unbind(combo, event);
		}
		for (const [id, { combo, handler, event }] of wanted) {
			if (bound.get(id)?.handler !== handler) binder.bind(combo, handler, event);
		}

		bound = wanted;
	}

	keybinds.subscribe((value) => {
		current = value;
		sync();
	});

	/** Returns a function that removes the binding. */
	return function bindAction(
		action: keyof Keybinds,
		handler: KeybindHandler,
		event?: KeybindEvent
	): () => void {
		const registration = { action, handler, event };
		registrations.add(registration);
		sync();

		return () => {
			if (registrations.delete(registration)) sync();
		};
	};
}

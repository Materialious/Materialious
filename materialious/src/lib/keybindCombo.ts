import type { Keybinds } from './stores/keybinds';

type KeyPress = Pick<
	KeyboardEvent,
	'key' | 'keyCode' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'
>;

const IGNORED_KEYS = ['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'Dead', 'Unidentified'];

// Browser key names that Mousetrap spells differently.
const MOUSETRAP_NAMES: Record<string, string> = {
	' ': 'space',
	Escape: 'esc',
	Delete: 'del',
	Insert: 'ins',
	ArrowUp: 'up',
	ArrowDown: 'down',
	ArrowLeft: 'left',
	ArrowRight: 'right'
};

// Mousetrap matches the unshifted symbol when other modifiers are held.
const UNSHIFTED: Record<string, string> = {
	'~': '`',
	_: '-',
	'+': '=',
	':': ';',
	'"': "'",
	'<': ',',
	'>': '.',
	'?': '/',
	'|': '\\',
	'{': '[',
	'}': ']'
};

const KEY_LABELS: Record<string, string> = {
	ctrl: 'Ctrl',
	alt: 'Alt',
	shift: 'Shift',
	command: '⌘',
	space: 'Space',
	esc: 'Esc',
	escape: 'Esc',
	enter: 'Enter',
	up: '↑',
	down: '↓',
	left: '←',
	right: '→'
};

export function heldModifiers(event: Omit<KeyPress, 'key' | 'keyCode'>): string[] {
	const modifiers: string[] = [];
	if (event.ctrlKey) modifiers.push('ctrl');
	if (event.altKey) modifiers.push('alt');
	if (event.shiftKey) modifiers.push('shift');
	if (event.metaKey) modifiers.push('command');
	return modifiers;
}

/** The Mousetrap combo for a keydown, or undefined while only modifiers are held. */
export function comboFromEvent(event: KeyPress): string | undefined {
	if (IGNORED_KEYS.includes(event.key)) return;

	const modifiers = heldModifiers(event);
	let key = MOUSETRAP_NAMES[event.key] ?? event.key.toLowerCase();

	if (event.key.length === 1 && event.key !== ' ' && modifiers.length > 0) {
		const base = String.fromCharCode(event.keyCode).toLowerCase();
		if (/^[a-z0-9]$/.test(base)) {
			key = base;
		} else if (modifiers.length === 1 && event.shiftKey) {
			// The symbol already implies shift; Mousetrap never matches "shift+?".
			return key;
		} else {
			key = UNSHIFTED[key] ?? key;
		}
	}

	return [...modifiers, key].join('+');
}

/** Splits a combo into display labels, e.g. "ctrl+k" into ["Ctrl", "K"]. */
export function comboLabels(combo: string): string[] {
	if (!combo) return [];
	// A trailing "+" is the plus key itself rather than a separator.
	const keys = combo.endsWith('+')
		? [...combo.slice(0, -1).split('+').filter(Boolean), '+']
		: combo.split('+');

	return keys.map(
		(key) =>
			KEY_LABELS[key] ??
			(key.length === 1 ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.slice(1))
	);
}

/** Every combo an action responds to. */
export function combosFor(action: keyof Keybinds, combo: string): string[] {
	if (!combo) return [];
	// Search also responds to the macOS equivalent.
	if (action === 'search' && combo.startsWith('ctrl')) {
		return [combo, combo.replace('ctrl', 'command')];
	}
	return [combo];
}

/** The other actions that would respond to the same keys as `combo` on `action`. */
export function conflictingActions(
	binds: Keybinds,
	action: keyof Keybinds,
	combo: string
): (keyof Keybinds)[] {
	const combos = combosFor(action, combo);
	return (Object.keys(binds) as (keyof Keybinds)[]).filter(
		(other) =>
			other !== action && combosFor(other, binds[other]).some((used) => combos.includes(used))
	);
}

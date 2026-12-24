import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comboFromEvent, comboLabels, conflictingActions } from '../src/lib/keybindCombo.ts';

function press(key: string, keyCode: number, modifiers: object = {}) {
	return comboFromEvent({
		key,
		keyCode,
		ctrlKey: false,
		altKey: false,
		shiftKey: false,
		metaKey: false,
		...modifiers
	});
}

test('records combos in the form Mousetrap matches', () => {
	assert.equal(press('k', 75), 'k');
	assert.equal(press(' ', 32), 'space');
	assert.equal(press('Escape', 27), 'esc');
	assert.equal(press('Delete', 46), 'del');
	assert.equal(press('ArrowLeft', 37, { shiftKey: true }), 'shift+left');
	assert.equal(press('K', 75, { ctrlKey: true, shiftKey: true }), 'ctrl+shift+k');
	assert.equal(press('!', 49, { shiftKey: true }), 'shift+1');
	assert.equal(press('?', 191, { shiftKey: true }), '?');
	assert.equal(press('<', 188, { ctrlKey: true, shiftKey: true }), 'ctrl+shift+,');
	assert.equal(press('Control', 17, { ctrlKey: true }), undefined);
});

test('formats combos for display', () => {
	assert.deepEqual(comboLabels('ctrl+k'), ['Ctrl', 'K']);
	assert.deepEqual(comboLabels('shift+left'), ['Shift', '←']);
	assert.deepEqual(comboLabels('+'), ['+']);
	assert.deepEqual(comboLabels('ctrl++'), ['Ctrl', '+']);
	assert.deepEqual(comboLabels('pageup'), ['Pageup']);
	assert.deepEqual(comboLabels(''), []);
});

test('finds conflicts, including the macOS search alias', () => {
	const binds = { togglePlay: 'space', toggleSubtitles: 'c', search: 'ctrl+k' } as any;
	assert.deepEqual(conflictingActions(binds, 'togglePlay', 'c'), ['toggleSubtitles']);
	assert.deepEqual(conflictingActions(binds, 'togglePlay', 'command+k'), ['search']);
	assert.deepEqual(conflictingActions(binds, 'togglePlay', 'space'), []);
});

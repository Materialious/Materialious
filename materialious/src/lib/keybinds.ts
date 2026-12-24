import Mousetrap from 'mousetrap';
import { createKeybindRegistry } from './keybindRegistry';
import { keybindStore } from './store';

export const bindAction = createKeybindRegistry(Mousetrap, keybindStore);

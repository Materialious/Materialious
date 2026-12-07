// Copies the compiled @materialious/shared code into the Android on-device
// Node.js project, so Android mints PoTokens and downloads videos with exactly
// the same code as the web server and Electron. Runs after `shared` is built.
import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'shared', 'dist');
const target = join(root, 'static', 'nodejsAndroid', 'shared');

rmSync(target, { recursive: true, force: true });
// Leftover from before the whole shared package was synced.
rmSync(join(root, 'static', 'nodejsAndroid', 'potoken'), { recursive: true, force: true });
cpSync(source, target, {
	recursive: true,
	filter: (path) => !path.endsWith('.d.ts') && !path.endsWith('.map')
});
// The Android project is CommonJS; mark the copied files as ES modules.
writeFileSync(join(target, 'package.json'), JSON.stringify({ type: 'module' }, null, '\t') + '\n');
console.log('Synced shared code to static/nodejsAndroid/shared');

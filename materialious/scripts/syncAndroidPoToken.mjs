// Copies the compiled BotGuard/PoToken runtime from @materialious/shared into
// the Android on-device Node.js project, so Android mints tokens with exactly
// the same code as the web server and Electron. Runs after `shared` is built.
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'shared', 'dist');
const target = join(root, 'static', 'nodejsAndroid', 'potoken');

mkdirSync(target, { recursive: true });
for (const file of ['poToken.js', 'browserRuntime.js']) {
	copyFileSync(join(source, file), join(target, file));
}
// The Android project is CommonJS; mark the copied files as ES modules.
writeFileSync(join(target, 'package.json'), JSON.stringify({ type: 'module' }, null, '\t') + '\n');
console.log('Synced PoToken runtime to static/nodejsAndroid/potoken');

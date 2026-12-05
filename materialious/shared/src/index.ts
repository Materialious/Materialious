// Browser-safe entry. The BotGuard/PoToken runtime is not exported here so it
// stays out of the web bundle: servers and Electron use './jsdom', Android's
// on-device runtime uses the compiled files copied by syncAndroidPoToken.mjs.
export { sanitizeFilename } from './filename.js';

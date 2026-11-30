// Only desktop builds (ELECTRON_BUILD=true) include the desktop updater bridge.
export function watchUpdates(): void {}
export async function checkForUpdate(): Promise<void> {}
export async function installUpdate(): Promise<void> {}
export function dismissUpdatePrompt(): void {}
export async function setAutomaticUpdates(): Promise<void> {}
export async function setUpdateChecksDisabled(): Promise<void> {}

// The standard Android build never includes the APK updater.
export async function checkForUpdate(): Promise<void> {}
export async function installUpdate(): Promise<void> {}

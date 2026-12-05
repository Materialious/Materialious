import { loginInvidious, type InvidiousCredentials } from '@materialious/shared/invidious';
import type { CapacitorElectronConfig } from '@capacitor-community/electron';
import { getCapacitorElectronConfig } from '@capacitor-community/electron';
import { mintPoTokenInJSDOM } from '@materialious/shared/jsdom';
import {
	createDownload,
	getDownloadSession,
	SabrStream,
	type DownloadFormatSelection
} from '@materialious/shared/download';
import {
	app,
	BrowserWindow,
	dialog,
	ipcMain,
	net,
	session,
	type IpcMainEvent,
	type IpcMainInvokeEvent
} from 'electron';
import electronIsDev from 'electron-is-dev';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { ElectronCapacitorApp, setupContentSecurityPolicy, setupReloadWatcher } from './setup';
import { createUpdater, type Updater } from './updater';

// Graceful handling of unhandled errors.
import('electron-unhandled')
	.then(({ default: unhandled }) => unhandled())
	.catch((error) => console.error(error));

// Get Config options from capacitor.config
const capacitorFileConfig: CapacitorElectronConfig = getCapacitorElectronConfig();

// Initialize our app. You can pass menu templates into the app here.
// const myCapacitorApp = new ElectronCapacitorApp(capacitorFileConfig);
const myCapacitorApp = new ElectronCapacitorApp(capacitorFileConfig);

// If we are in Dev mode, use the file watcher components.
if (electronIsDev) {
	setupReloadWatcher(myCapacitorApp);
}

let allowInsecureSSL = false;
let updates: Updater | undefined;

function sendUpdateState(state: ReturnType<Updater['getState']>) {
	const window = myCapacitorApp.getMainWindow();
	if (window && !window.isDestroyed()) window.webContents.send('update-state', state);
}

// Run Application
(async () => {
	// Wait for electron app to be ready.
	await app.whenReady();
	// Security - Set Content-Security-Policy based on whether or not we are in dev mode.
	setupContentSecurityPolicy(myCapacitorApp.getCustomURLScheme(), capacitorFileConfig.appId);
	// The preload asks whether self updates are supported, so decide before opening a window.
	updates = await createUpdater(sendUpdateState).catch((error) => {
		console.error('Could not set up updates:', error);
		return undefined;
	});
	// Initialize our app, build windows, and load content.
	await myCapacitorApp.init();
	void updates?.start().catch((error) => console.error('Could not check for updates:', error));
})();

app.on('certificate-error', (event, webContents, url, error, certificate, callback) => {
	if (allowInsecureSSL) {
		event.preventDefault(); // prevent default behavior (blocking the cert)
		callback(true); // trust the certificate
	} else {
		callback(false); // reject others
	}
});

// Handle when all of our windows are close (platforms have their own expectations).
app.on('window-all-closed', function () {
	// Recreating the main window to switch title bars momentarily closes every window.
	if (myCapacitorApp.isRecreatingWindow()) return;
	// On OS X it is common for applications and their menu bar
	// to stay active until the user quits explicitly with Cmd + Q
	if (process.platform !== 'darwin') {
		app.quit();
	}
});

// When the dock icon is clicked.
app.on('activate', async function () {
	// On OS X it's common to re-create a window in the app when the
	// dock icon is clicked and there are no other windows open.
	if (myCapacitorApp.getMainWindow().isDestroyed()) {
		await myCapacitorApp.init();
	}
});

// Place all ipc or other electron api calls and custom functionality under this line
ipcMain.handle('loginInvidious', async (event, credentials: InvidiousCredentials) => {
	if (event.sender !== myCapacitorApp.getMainWindow().webContents) {
		throw new Error('Unknown login caller');
	}
	if (
		!credentials ||
		typeof credentials.instance !== 'string' ||
		typeof credentials.username !== 'string' ||
		typeof credentials.password !== 'string'
	) {
		throw new Error('Invalid login request');
	}
	return loginInvidious(credentials);
});

ipcMain.handle(
	'generatePoToken',
	async (_, requestKey: string, contentBinding: string, forceRefresh = false) => {
		// Minting runs in a JSDOM inside this (Node.js) main process. The shared
		// minter replaces Node's own `navigator` with the JSDOM one for the
		// duration of the mint; BotGuard rejects a "Node.js" navigator.
		// Electron's global fetch uses Undici, whose default response-header limit
		// can reject YouTube's headers. Use Chromium's network stack instead.
		return await mintPoTokenInJSDOM(
			requestKey,
			contentBinding,
			forceRefresh,
			(input, init) => net.fetch(input instanceof URL ? input.href : input, init)
		);
	}
);

ipcMain.handle('setAllowInsecureSSL', async (_, allow) => {
	allowInsecureSSL = allow;
	await session.defaultSession.clearAuthCache();
	await session.defaultSession.clearCache();

	return allowInsecureSSL;
});

function isMainWindowSender(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
	const window = myCapacitorApp.getMainWindow();
	return !!window && !window.isDestroyed() && event.sender === window.webContents;
}

ipcMain.on('window-control', (event, action) => {
	if (!isMainWindowSender(event)) return;
	if (action === 'minimize' || action === 'maximize' || action === 'close') {
		myCapacitorApp.windowControl(action);
	}
});

ipcMain.handle('window-maximized', (event) => {
	if (!isMainWindowSender(event)) throw new Error('Invalid window request');
	return myCapacitorApp.isWindowMaximized();
});

ipcMain.handle('get-custom-title-bar', (event) => {
	if (!isMainWindowSender(event)) throw new Error('Invalid window request');
	return myCapacitorApp.getCustomTitleBar();
});

ipcMain.handle('set-custom-title-bar', async (event, enabled: boolean) => {
	if (!isMainWindowSender(event) || typeof enabled !== 'boolean') {
		throw new Error('Invalid window request');
	}
	await myCapacitorApp.setCustomTitleBar(enabled);
	return myCapacitorApp.getCustomTitleBar();
});

ipcMain.on('update-supported', (event) => {
	event.returnValue = isMainWindowSender(event) && updates?.getState().supported === true;
});

ipcMain.handle('update-command', async (event, command: unknown, enabled: unknown) => {
	if (!isMainWindowSender(event) || !updates?.getState().supported) {
		throw new Error('Invalid update request');
	}
	switch (command) {
		case 'state':
			return updates.getState();
		case 'check':
			return await updates.check();
		case 'install':
			return await updates.install();
		case 'dismiss':
			return updates.dismissPrompt();
		case 'automatic':
			if (typeof enabled !== 'boolean') throw new Error('Invalid update preference');
			return updates.setAutomatic(enabled);
		case 'checksDisabled':
			if (typeof enabled !== 'boolean') throw new Error('Invalid update preference');
			return updates.setChecksDisabled(enabled);
		default:
			throw new Error('Unknown update request');
	}
});

ipcMain.handle('getDownloadFormats', async (_, videoId: string) => {
	const session = await getDownloadSession(videoId, app.getPath('userData'));
	const video = await session.getInfo(videoId);
	const sabrStream = new SabrStream(video);

	return {
		title: sabrStream.getTitle(),
		formats: sabrStream.getFormats().filter((format) => !format.hasText)
	};
});

ipcMain.handle(
	'downloadVideo',
	async (
		event,
		payload: { videoId: string; selection: DownloadFormatSelection }
	) => {
		const { videoId, selection } = payload;

		const win = BrowserWindow.fromWebContents(event.sender);
		if (!win) throw new Error('No window found');

		const session = await getDownloadSession(videoId, app.getPath('userData'));
		const video = await session.getInfo(videoId);

		const resolved = await createDownload({
			media: video,
			selection,
			onProgress: (progress) => {
				event.sender.send('download-progress', { videoId, progress });
			}
		});

		const { canceled, filePath } = await dialog.showSaveDialog(win, {
			title: 'Download video',
			defaultPath: resolved.filename,
			filters: [
				{ name: 'Media', extensions: [resolved.container] },
				{ name: 'All files', extensions: ['*'] }
			]
		});

		if (canceled || !filePath) {
			await resolved.close?.();
			return { canceled: true };
		}

		try {
			const nodeStream = Readable.fromWeb(
				resolved.stream as unknown as import('node:stream/web').ReadableStream
			);
			await pipeline(nodeStream, createWriteStream(filePath));
		} catch (err) {
			await resolved.close?.();
			throw err;
		} finally {
			await resolved.close?.();
		}

		return { path: filePath };
	}
);

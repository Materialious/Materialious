const { contextBridge, ipcRenderer } = require('electron');
require('./rt/electron-rt');

contextBridge.exposeInMainWorld('electronAPI', {
	platform: process.platform,
	customTitleBarSupported: process.platform === 'win32' || process.platform === 'linux',
	loginInvidious: (credentials: { instance: string; username: string; password: string }) =>
		ipcRenderer.invoke('loginInvidious', credentials),
	generatePoToken: (requestKey: string, contentBinding: string, forceRefresh = false) =>
		ipcRenderer.invoke('generatePoToken', requestKey, contentBinding, forceRefresh),
	setAllowInsecureSSL: async (allow: boolean) => {
		return await ipcRenderer.invoke('setAllowInsecureSSL', allow);
	},
	windowControl: (action: 'minimize' | 'maximize' | 'close') =>
		ipcRenderer.send('window-control', action),
	isWindowMaximized: () => ipcRenderer.invoke('window-maximized'),
	getCustomTitleBar: () => ipcRenderer.invoke('get-custom-title-bar'),
	setCustomTitleBar: (enabled: boolean) => ipcRenderer.invoke('set-custom-title-bar', enabled),
	onWindowState: (callback: (state: { maximized: boolean }) => void) => {
		const listener = (_event: unknown, state: { maximized: boolean }) => callback(state);
		ipcRenderer.on('window-state', listener);
		return () => ipcRenderer.removeListener('window-state', listener);
	},
	// Decided by the main process before the window opens; false for package manager installs.
	selfUpdateSupported: ipcRenderer.sendSync('update-supported') === true,
	updates: {
		getState: () => ipcRenderer.invoke('update-command', 'state'),
		check: () => ipcRenderer.invoke('update-command', 'check'),
		install: () => ipcRenderer.invoke('update-command', 'install'),
		dismissPrompt: () => ipcRenderer.invoke('update-command', 'dismiss'),
		setAutomatic: (enabled: boolean) => ipcRenderer.invoke('update-command', 'automatic', enabled),
		setChecksDisabled: (disabled: boolean) =>
			ipcRenderer.invoke('update-command', 'checksDisabled', disabled),
		onState: (callback: (state: unknown) => void) => {
			const listener = (_event: unknown, state: unknown) => callback(state);
			ipcRenderer.on('update-state', listener);
			return () => ipcRenderer.removeListener('update-state', listener);
		}
	},
	getDownloadFormats: (videoId: string) => ipcRenderer.invoke('getDownloadFormats', videoId),
	downloadVideo: (payload: unknown) => ipcRenderer.invoke('downloadVideo', payload),
	onDownloadProgress: (callback: (videoId: string, progress: number) => void) => {
		ipcRenderer.on('download-progress', (_event: unknown, data: { videoId: string; progress: number }) => {
			callback(data.videoId, data.progress);
		});
	},
	removeDownloadProgressListener: () => {
		ipcRenderer.removeAllListeners('download-progress');
	}
});

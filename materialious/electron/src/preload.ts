const { contextBridge, ipcRenderer } = require('electron');
require('./rt/electron-rt');

contextBridge.exposeInMainWorld('electronAPI', {
	platform: process.platform,
	customTitleBarSupported: process.platform === 'win32' || process.platform === 'linux',
	loginInvidious: (credentials: { instance: string; username: string; password: string }) =>
		ipcRenderer.invoke('loginInvidious', credentials),
	generatePoToken: (requestKey: string, visitorData: string, forceRefresh = false) =>
		ipcRenderer.invoke('generatePoToken', requestKey, visitorData, forceRefresh),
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
	doUpdateCheck: (disableAutoUpdate: boolean) =>
		ipcRenderer.invoke('doUpdateCheck', disableAutoUpdate),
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

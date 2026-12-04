import type { CapacitorElectronConfig } from '@capacitor-community/electron';
import {
	CapacitorSplashScreen,
	CapElectronEventEmitter,
	setupCapacitorElectronPlugins
} from '@capacitor-community/electron';
import { USER_AGENT } from 'bgutils-js/utils';
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import chokidar, { FSWatcher } from 'chokidar';
import type { MenuItemConstructorOptions } from 'electron';
import {
	app,
	BrowserWindow,
	Menu,
	MenuItem,
	nativeImage,
	session,
	shell,
	Tray,
	globalShortcut
} from 'electron';
import electronIsDev from 'electron-is-dev';
import electronServe from 'electron-serve';
import windowStateKeeper from 'electron-window-state';
import { join } from 'path';

// Define components for a watcher to detect when the webapp is changed so we can reload in Dev mode.
const reloadWatcher: {
  debouncer: undefined | ReturnType<typeof setTimeout>,
  ready: boolean,
  watcher: FSWatcher | null
} = {
	debouncer: undefined,
	ready: false,
	watcher: null
};
export function setupReloadWatcher(electronCapacitorApp: ElectronCapacitorApp): void {
	reloadWatcher.watcher = chokidar
		.watch(join(app.getAppPath(), 'app'), {
			ignored: /[/\\]\./,
			persistent: true
		})
		.on('ready', () => {
			reloadWatcher.ready = true;
		})
		.on('all', (_event, _path) => {
			if (reloadWatcher.ready) {
				clearTimeout(reloadWatcher.debouncer);
				reloadWatcher.debouncer = setTimeout(async () => {
					electronCapacitorApp.getMainWindow().webContents.reload();
					reloadWatcher.ready = false;
					clearTimeout(reloadWatcher.debouncer);
					reloadWatcher.debouncer = undefined;
					reloadWatcher.watcher = null;
					setupReloadWatcher(electronCapacitorApp);
				}, 1500);
			}
		});
}

// Define our class to manage our app.
export class ElectronCapacitorApp {
	private MainWindow: BrowserWindow | undefined = undefined;
	private SplashScreen: CapacitorSplashScreen | undefined = undefined;
	private TrayIcon: Tray  | undefined = undefined;
	private CapacitorFileConfig: CapacitorElectronConfig;
	private TrayMenuTemplate: (MenuItem | MenuItemConstructorOptions)[] = [
		new MenuItem({ label: 'Quit App', role: 'quit' })
	];
  private mainWindowState: windowStateKeeper.State | undefined = undefined;
	private loadWebApp;
	private customScheme: string;
	private pendingDeepLinks: string[] = [];
	private deepLinkProtocol = 'materialious';
	// Windows and Linux use a frameless window whose title bar the app draws itself.
	// macOS keeps its native traffic lights.
	private customTitleBar = process.platform !== 'darwin';
	private recreatingWindow = false;

	constructor(
		capacitorFileConfig: CapacitorElectronConfig,
		trayMenuTemplate?: (MenuItemConstructorOptions | MenuItem)[]
	) {
		this.CapacitorFileConfig = capacitorFileConfig;

		this.customScheme = this.CapacitorFileConfig.electron?.customUrlScheme ?? 'capacitor-electron';
		this.registerDeepLinking();

		if (trayMenuTemplate) {
			this.TrayMenuTemplate = trayMenuTemplate;
		}

		// Setup our web app loader, this lets us load apps like react, vue, and angular without changing their build chains.
		this.loadWebApp = electronServe({
			directory: join(app.getAppPath(), 'app'),
			scheme: this.customScheme
		});
	}

	private registerDeepLinking(): void {
		if (!app.requestSingleInstanceLock()) {
			app.quit();
			return;
		}

		if (process.env.NODE_ENV === 'development' && process.platform === 'win32') {
			app.setAsDefaultProtocolClient(this.deepLinkProtocol, process.execPath, [
				path.resolve(process.argv[1])
			]);
		} else {
			app.setAsDefaultProtocolClient(this.deepLinkProtocol);
		}

		this.queueDeepLink(process.argv.find((arg) => arg.startsWith(`${this.deepLinkProtocol}://`)));
		app.on('second-instance', (_event, commandLine) => {
			this.queueDeepLink(commandLine.find((arg) => arg.startsWith(`${this.deepLinkProtocol}://`)));
			this.focusMainWindow();
		});
		app.on('open-url', (event, url) => {
			event.preventDefault();
			this.queueDeepLink(url);
			this.focusMainWindow();
		});
	}

	private focusMainWindow(): void {
		const window = this.MainWindow;
		if (!window || window.isDestroyed()) return;
		if (window.isMinimized()) window.restore();
		window.show();
		window.focus();
	}

	private queueDeepLink(url?: string): void {
		if (!url || !url.startsWith(`${this.deepLinkProtocol}://`)) return;
		this.pendingDeepLinks.push(url);
		this.flushDeepLinks();
	}

	private flushDeepLinks(): void {
		const window = this.MainWindow;
		if (!window || window.isDestroyed() || window.webContents.isLoading()) return;
		for (const url of this.pendingDeepLinks.splice(0)) window.webContents.send('appUrlOpen', url);
	}

	// Helper function to load in the app.
	private async loadMainWindow(thisRef: any) {
		await thisRef.loadWebApp(thisRef.MainWindow);
	}

	// Expose the mainWindow ref for use outside of the class.
	getMainWindow(): BrowserWindow {
		return this.MainWindow as BrowserWindow;
	}

	getCustomURLScheme(): string {
		return this.customScheme;
	}

	isCustomTitleBarSupported(): boolean {
		return process.platform === 'win32' || process.platform === 'linux';
	}

	getCustomTitleBar(): boolean {
		return this.customTitleBar;
	}

	isRecreatingWindow(): boolean {
		return this.recreatingWindow;
	}

	private titleBarStateFile(): string {
		return join(app.getPath('userData'), 'window.json');
	}

	private async readCustomTitleBar(): Promise<boolean> {
		if (!this.isCustomTitleBarSupported()) return false;
		try {
			const data = JSON.parse(await readFile(this.titleBarStateFile(), 'utf8'));
			return data?.customTitleBar !== false;
		} catch {
			// Custom title bars are the default for new desktop installs.
			return true;
		}
	}

	private async writeCustomTitleBar(enabled: boolean): Promise<void> {
		try {
			await mkdir(app.getPath('userData'), { recursive: true });
			await writeFile(
				this.titleBarStateFile(),
				JSON.stringify({ customTitleBar: enabled })
			);
		} catch {
			// Failing to remember the preference should not break the window switch.
		}
	}

	/** Switches between the app's own toolbar and the native OS title bar. */
	async setCustomTitleBar(enabled: boolean): Promise<void> {
		if (!this.isCustomTitleBarSupported() || enabled === this.customTitleBar) return;
		this.customTitleBar = enabled;
		await this.writeCustomTitleBar(enabled);

		const window = this.MainWindow;
		if (!window || window.isDestroyed()) return;
		// The frame can only be chosen when a window is created, so recreate it.
		this.recreatingWindow = true;
		window.close();
	}

	windowControl(action: 'minimize' | 'maximize' | 'close'): void {
		const window = this.MainWindow;
		if (!window || window.isDestroyed()) return;
		if (action === 'minimize') {
			window.minimize();
		} else if (action === 'maximize') {
			if (window.isMaximized()) window.unmaximize();
			else window.maximize();
		} else if (action === 'close') {
			window.close();
		}
	}

	isWindowMaximized(): boolean {
		const window = this.MainWindow;
		return !!window && !window.isDestroyed() && window.isMaximized();
	}

	private sendWindowState(window: BrowserWindow): void {
		if (!window.isDestroyed()) {
			window.webContents.send('window-state', { maximized: window.isMaximized() });
		}
	}

	private appIcon() {
		return nativeImage.createFromPath(
			join(app.getAppPath(), 'assets', process.platform === 'win32' ? 'appIcon.ico' : 'appIcon.png')
		);
	}

	private createMainWindow(): BrowserWindow {
		// Setup preload script path and construct our main window.
		const preloadPath = join(app.getAppPath(), 'build', 'src', 'preload.js');
		const window = new BrowserWindow({
			icon: this.appIcon(),
			show: false,
			x: this.mainWindowState?.x,
			y: this.mainWindowState?.y,
			width: this.mainWindowState?.width,
			height: this.mainWindowState?.height,
			// Windows and Linux render the app's own top toolbar; macOS keeps its native title bar.
			...(this.isCustomTitleBarSupported() && this.customTitleBar ? { frame: false } : {}),
			webPreferences: {
				nodeIntegration: true,
				contextIsolation: true,
				webSecurity: false,
				// Use preload to inject the electron varriant overrides for capacitor plugins.
				// preload: join(app.getAppPath(), "node_modules", "@capacitor-community", "electron", "dist", "runtime", "electron-rt.js"),
				preload: preloadPath
			}
		});
		this.MainWindow = window;
		this.mainWindowState?.manage(window);

		if (this.CapacitorFileConfig?.electron?.backgroundColor) {
			window.setBackgroundColor(this.CapacitorFileConfig.electron.backgroundColor);
		}

		window.on('maximize', () => this.sendWindowState(window));
		window.on('unmaximize', () => this.sendWindowState(window));

		window.on('closed', () => {
			// If we close the main window with the splashscreen enabled we need to destory the ref.
			const splash = this.SplashScreen?.getSplashWindow();
			if (splash && !splash.isDestroyed()) splash.close();

			// Switching title bars recreates the window; bring it straight back.
			if (this.recreatingWindow) {
				this.createMainWindow();
				void this.loadMainWindow(this);
				this.recreatingWindow = false;
			}
		});

		this.setupWindow(window);
		return window;
	}

	private setupWindow(window: BrowserWindow): void {
		window.webContents.setWindowOpenHandler((details) => {
			shell.openExternal(details.url);
			return { action: 'deny' };
		});
		window.webContents.on('will-navigate', (event, _newURL) => {
			if (!window.webContents.getURL().includes(this.customScheme)) {
				event.preventDefault();
			}
		});
		// Zoom in/out with Ctrl/Cmd +/-
		window.webContents.on('before-input-event', (event, input) => {
			if (input.control || input.meta) {
				if (input.key === '=' || input.key === '+' || input.key === 'Equal') {
					event.preventDefault();
					const zoom = window.webContents.getZoomLevel();
					window.webContents.setZoomLevel(zoom + 0.5);
				} else if (input.key === '-' || input.key === 'Minus') {
					event.preventDefault();
					const zoom = window.webContents.getZoomLevel();
					window.webContents.setZoomLevel(zoom - 0.5);
				} else if (input.key === '0' || input.key === 'Digit0') {
					event.preventDefault();
					window.webContents.setZoomLevel(0);
				}
			}
		});

		// When the web app is loaded we hide the splashscreen if needed and show the mainwindow.
		window.webContents.on('dom-ready', () => {
			const splash = this.SplashScreen?.getSplashWindow();
			if (this.CapacitorFileConfig.electron?.splashScreenEnabled && splash && !splash.isDestroyed()) {
				splash.hide();
			}
			if (!this.CapacitorFileConfig.electron?.hideMainWindowOnLaunch) {
				window.show();
			}
			setTimeout(() => {
				if (electronIsDev) {
					window.webContents.openDevTools();
				}
				CapElectronEventEmitter.emit('CAPELECTRON_DeeplinkListenerInitialized', '');
				this.flushDeepLinks();
			}, 400);
		});
		window.webContents.on('did-finish-load', () => this.flushDeepLinks());
	}

	async init(): Promise<void> {
		this.mainWindowState = windowStateKeeper({
			defaultWidth: 1920,
			defaultHeight: 1080
		});
		this.customTitleBar = this.isCustomTitleBarSupported()
			? await this.readCustomTitleBar()
			: false;

		const icon = this.appIcon();
		this.createMainWindow();

		// When the tray icon is enabled, setup the options.
		if (this.CapacitorFileConfig.electron?.trayIconAndMenuEnabled) {
			this.TrayIcon = new Tray(icon);
			this.TrayIcon.on('double-click', () => {
				if (this.MainWindow) {
					if (this.MainWindow.isVisible()) {
						this.MainWindow.hide();
					} else {
						this.MainWindow.show();
						this.MainWindow.focus();
					}
				}
			});
			this.TrayIcon.on('click', () => {
				if (this.MainWindow) {
					if (this.MainWindow.isVisible()) {
						this.MainWindow.hide();
					} else {
						this.MainWindow.show();
						this.MainWindow.focus();
					}
				}
			});
			this.TrayIcon.setToolTip(app.getName());
			this.TrayIcon.setContextMenu(Menu.buildFromTemplate(this.TrayMenuTemplate));
		}

		// Disable Menu Bar at the top.
		Menu.setApplicationMenu(null);

		// If the splashscreen is enabled, show it first while the main window loads then switch it out for the main window, or just load the main window from the start.
		if (this.CapacitorFileConfig.electron?.splashScreenEnabled) {
			this.SplashScreen = new CapacitorSplashScreen({
				imageFilePath: join(
					app.getAppPath(),
					'assets',
					this.CapacitorFileConfig.electron?.splashScreenImageName ?? 'splash.png'
				),
				windowWidth: 400,
				windowHeight: 400
			});
			this.SplashScreen.init(this.loadMainWindow, this);
		} else {
			this.loadMainWindow(this);
		}
		globalShortcut.register('Control+Shift+I', () => {
			this.MainWindow?.webContents.toggleDevTools();
		});
		globalShortcut.register('Alt+F4', () => {
			app.quit();
		});
		globalShortcut.register('CommandOrControl+Q', () => {
			app.quit();
		});
		// Link electron plugins into the system.
		setupCapacitorElectronPlugins();
	}
}

// Set a CSP up for our application based on the custom scheme
export function setupContentSecurityPolicy(customScheme: string, appId?: string): void {
	session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
		callback({
			responseHeaders: {
				...details.responseHeaders
			}
		});
	});

	session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
		const uri = new URL(details.url);

		// Chromium does not send the app's custom URL scheme as a web referrer.
		// Identify the app on the official YouTube embed navigation.
		const embedNavigation =
			details.resourceType === 'subFrame' &&
			details.webContents?.getURL().startsWith(`${customScheme}://`) &&
			uri.origin === 'https://www.youtube-nocookie.com' &&
			/^\/embed\/[a-zA-Z0-9_-]{11}$/.test(uri.pathname);
		if (embedNavigation || details.frame?.url.startsWith('https://www.youtube-nocookie.com/embed/')) {
			if (
				embedNavigation &&
				appId &&
				!Object.keys(details.requestHeaders).some((key) => key.toLowerCase() === 'referer')
			) {
				details.requestHeaders.Referer = `https://${appId}/`;
			}
			callback({ requestHeaders: details.requestHeaders });
			return;
		}

		const sidHeader = Object.keys(details.requestHeaders).find(
			(key) => key.toLowerCase() === 'x-invidious-sid'
		);
		if (sidHeader) {
			const sid = details.requestHeaders[sidHeader];
			delete details.requestHeaders[sidHeader];
			if (/^SID=[^\s;,]+$/.test(sid) && uri.pathname.includes('/api/v1/auth/')) {
				details.requestHeaders['Cookie'] = sid;
				for (const key of Object.keys(details.requestHeaders)) {
					if (key.toLowerCase() === 'authorization') delete details.requestHeaders[key];
				}
			}
		}

		details.requestHeaders['User-Agent'] = USER_AGENT;
		details.requestHeaders['origin'] = uri.origin;
		details.requestHeaders['host'] = uri.host;

		callback({ requestHeaders: details.requestHeaders });
	});
}

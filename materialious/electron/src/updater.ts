import { app, autoUpdater as nativeUpdater } from 'electron';
import {
	AppImageUpdater,
	autoUpdater,
	DebUpdater,
	RpmUpdater,
	type AppUpdater
} from 'electron-updater';
import { execFile } from 'node:child_process';
import {
	existsSync,
	mkdirSync,
	readFileSync,
	realpathSync,
	renameSync,
	writeFileSync
} from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const checkInterval = 6 * 60 * 60 * 1000;
// The deb and rpm package name electron-builder derives from package.json.
const packageName = 'materialious';

export type UpdateStatus =
	'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'installing' | 'error';

export type UpdateState = {
	supported: boolean;
	automatic: boolean;
	// Skip the launch and background checks; manual checks still run.
	checksDisabled: boolean;
	status: UpdateStatus;
	version?: string;
	progress?: number;
	message?: string;
	prompt: boolean;
};

// The deb and rpm targets record the name of the package electron-builder created.
// A different owner means someone else repackaged the app and manages its updates.
async function ownedByOurPackage(command: string, args: string[]): Promise<boolean> {
	try {
		const { stdout } = await execFileAsync(command, args, { timeout: 10_000 });
		const owner = stdout.trim().split(/[:\n]/, 1)[0].trim();
		return owner === packageName;
	} catch {
		// The package manager is missing, or no package owns the executable (for example an
		// AUR package that unpacked the deb). Either way the system package manager is not ours.
		return false;
	}
}

async function getLinuxUpdater(): Promise<AppUpdater | undefined> {
	// Sandboxed stores update the app themselves.
	if (process.env.SNAP || process.env.FLATPAK_ID || existsSync('/.flatpak-info')) return;
	if (isAbsolute(process.env.APPIMAGE ?? '')) return new AppImageUpdater();

	let packageType: string | undefined;
	try {
		packageType = readFileSync(join(process.resourcesPath, 'package-type'), 'utf8').trim();
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
			console.error('Could not read update package type:', error);
		}
	}

	const executable = realpathSync(process.execPath);
	if (packageType === 'deb') {
		if (await ownedByOurPackage('dpkg-query', ['-S', executable])) return new DebUpdater();
	} else if (packageType === 'rpm') {
		if (await ownedByOurPackage('rpm', ['-qf', '--queryformat', '%{NAME}\n', executable])) {
			return new RpmUpdater();
		}
	}
	// The zip build, and anything a distribution or other packager built, has no updater.
	return;
}

async function getUpdater(): Promise<AppUpdater | undefined> {
	// Packagers can remove app-update.yml to turn self updates off.
	if (!app.isPackaged || !existsSync(join(process.resourcesPath, 'app-update.yml'))) return;
	switch (process.platform) {
		case 'linux':
			return getLinuxUpdater();
		case 'win32': {
			// The zip and 7z packages share the Windows app bundle. Only NSIS adds an uninstaller.
			const executable = basename(process.execPath, '.exe');
			if (existsSync(join(dirname(process.execPath), `Uninstall ${executable}.exe`))) {
				return autoUpdater;
			}
			return;
		}
		case 'darwin':
			// Squirrel.Mac requires a signing identity. Release builds can also be ad hoc signed.
			return execFileAsync('/usr/bin/codesign', [
				'--verify',
				'--ignore-resources',
				'-R=anchor apple generic',
				resolve(process.resourcesPath, '../..')
			]).then(
				() => autoUpdater,
				() => undefined
			);
	}
}

function errorMessage(error: unknown, fallback: string): string {
	return error instanceof Error && error.message ? error.message : fallback;
}

export type Updater = Awaited<ReturnType<typeof createUpdater>>;

export async function createUpdater(send: (state: UpdateState) => void) {
	const updater = await getUpdater();
	const supported = Boolean(updater);
	const settingsFile = join(app.getPath('userData'), 'updates.json');
	let automatic = false;
	let checksDisabled = false;
	if (supported) {
		try {
			const settings = JSON.parse(readFileSync(settingsFile, 'utf8'));
			automatic = settings?.automatic === true;
			checksDisabled = settings?.checksDisabled === true;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
				console.error('Could not read update settings:', error);
			}
		}
	}

	let state: UpdateState = { supported, automatic, checksDisabled, status: 'idle', prompt: false };
	let checking: Promise<void> | undefined;
	let downloading: Promise<void> | undefined;
	let downloaded = false;

	function publish(changes: Partial<UpdateState>) {
		state = { ...state, ...changes };
		send(state);
	}

	function saveSettings() {
		// Rename a complete settings file into place so an interrupted write keeps the previous choice.
		const temporaryFile = `${settingsFile}.tmp`;
		mkdirSync(dirname(settingsFile), { recursive: true });
		writeFileSync(
			temporaryFile,
			JSON.stringify({ automatic: state.automatic, checksDisabled: state.checksDisabled })
		);
		renameSync(temporaryFile, settingsFile);
	}

	if (updater) {
		updater.autoDownload = false;
		updater.autoInstallOnAppQuit = automatic;
		updater.on('error', (error) => {
			console.error('Update failed:', error);
			if (state.status === 'installing') {
				publish({
					status: 'error',
					message: errorMessage(error, 'The update could not be installed')
				});
			}
		});
		updater.on('download-progress', (info) => {
			if (state.status === 'downloading' && Number.isFinite(info.percent)) {
				publish({ progress: Math.max(0, Math.min(100, info.percent)) });
			}
		});
	}

	function download(): Promise<void> {
		if (downloading) return downloading;
		if (!updater || downloaded || !state.version) return Promise.resolve();
		publish({ status: 'downloading', progress: 0, message: undefined });
		downloading = updater
			.downloadUpdate()
			.then(
				() => {
					downloaded = true;
					publish({ status: 'ready', progress: undefined });
				},
				(error) =>
					publish({
						status: 'error',
						progress: undefined,
						message: errorMessage(error, 'The update could not be downloaded')
					})
			)
			.finally(() => {
				downloading = undefined;
			});
		return downloading;
	}

	function check(onLaunch = false): Promise<void> {
		if (checking) return checking;
		if (!updater || ['downloading', 'ready', 'installing'].includes(state.status)) {
			return Promise.resolve();
		}
		publish({ status: 'checking', version: undefined, message: undefined });
		checking = updater
			.checkForUpdates()
			.then(
				(result) => {
					if (result?.isUpdateAvailable) {
						downloaded = false;
						publish({
							status: 'available',
							version: result.updateInfo.version,
							prompt: state.prompt || (onLaunch && !state.automatic)
						});
						if (state.automatic) void download();
					} else {
						publish({ status: 'current' });
					}
				},
				(error) => publish({ status: 'error', message: errorMessage(error, 'Update check failed') })
			)
			.finally(() => {
				checking = undefined;
			});
		return checking;
	}

	async function install(): Promise<void> {
		if (!updater || state.status === 'installing') return;
		await download();
		if (!downloaded) return;
		publish({ status: 'installing', message: undefined });
		if (updater instanceof AppImageUpdater) {
			// The AppImage updater starts its replacement before this process releases the
			// single-instance lock. Schedule the replacement through Electron after a successful
			// install instead.
			let executable = process.env.APPIMAGE;
			const trackPath = (path: string) => {
				executable = path;
			};
			updater.once('appimage-filename-updated', trackPath);
			const relaunch = () => {
				updater.removeListener('appimage-filename-updated', trackPath);
				app.relaunch({ execPath: executable, args: process.argv.slice(1) });
			};
			nativeUpdater.once('before-quit-for-update', relaunch);
			updater.quitAndInstall(true, false);
			if (state.status === 'error') {
				updater.removeListener('appimage-filename-updated', trackPath);
				nativeUpdater.removeListener('before-quit-for-update', relaunch);
			}
		} else {
			updater.quitAndInstall(true, true);
		}
	}

	return {
		getState: () => state,
		check: () => check(),
		install,
		async start() {
			if (!updater) return;
			setInterval(() => {
				if (state.automatic && !state.checksDisabled) void check();
			}, checkInterval).unref();
			if (!state.checksDisabled) await check(true);
		},
		dismissPrompt() {
			if (state.prompt) publish({ prompt: false });
		},
		setAutomatic(enabled: boolean) {
			if (!updater || enabled === state.automatic) return;
			publish({ automatic: enabled, prompt: false });
			saveSettings();
			updater.autoInstallOnAppQuit = enabled;
			if (enabled && state.status === 'available') void download();
		},
		setChecksDisabled(disabled: boolean) {
			if (!updater || disabled === state.checksDisabled) return;
			publish({ checksDisabled: disabled });
			saveSettings();
		}
	};
}

import { updateChecksDisabled, updateState, type UpdateState } from '#lib/stores/update';

type DesktopUpdateState = Required<Pick<UpdateState, 'status' | 'prompt' | 'automatic'>> &
	Pick<UpdateState, 'version' | 'progress' | 'message'> & { checksDisabled: boolean };

let watching = false;

function api() {
	const updates = window.electronAPI?.updates;
	if (!updates) throw new Error('Desktop updates are unavailable');
	return updates;
}

function apply(state: DesktopUpdateState) {
	updateState.set({
		status: state.status,
		version: state.version,
		progress: state.progress,
		message: state.message,
		prompt: state.prompt,
		automatic: state.automatic
	});
	updateChecksDisabled.set(state.checksDisabled);
}

function fail(error: unknown, fallback: string) {
	updateState.update((state) => ({
		...state,
		status: 'error',
		message: error instanceof Error ? error.message : fallback
	}));
}

// The main process checks on launch and keeps the state; mirror it into the store.
export function watchUpdates(): void {
	if (watching) return;
	watching = true;
	api().onState((state) => apply(state as DesktopUpdateState));
	void api()
		.getState()
		.then((state) => apply(state as DesktopUpdateState))
		.catch((error) => fail(error, 'Could not read the update state'));
}

export async function checkForUpdate(): Promise<void> {
	try {
		await api().check();
	} catch (error) {
		fail(error, 'Update check failed');
	}
}

export async function installUpdate(): Promise<void> {
	try {
		await api().install();
	} catch (error) {
		fail(error, 'Update failed');
	}
}

export function dismissUpdatePrompt(): void {
	void api()
		.dismissPrompt()
		.catch(() => {});
}

export async function setAutomaticUpdates(enabled: boolean): Promise<void> {
	try {
		await api().setAutomatic(enabled);
	} catch (error) {
		fail(error, 'Could not save the update preference');
	}
}

export async function setUpdateChecksDisabled(disabled: boolean): Promise<void> {
	try {
		await api().setChecksDisabled(disabled);
	} catch (error) {
		fail(error, 'Could not save the update preference');
	}
}

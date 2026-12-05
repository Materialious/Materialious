// A stand-in for YouTube's BotGuard interpreter and endpoints, so the mint
// lifecycle can be tested without the network. Tokens it mints decode to
// "<challenge program>|<content binding>".

export const GLOBAL_NAME = 'fakeBotGuard';

/** Interpreter source. Evaluated by the code under test like the real one. */
export const FAKE_INTERPRETER = `
const state = (globalThis.__fakeBg ??= { evaluations: 0, instances: [], active: 0, maxActive: 0 });
state.evaluations++;
globalThis.${GLOBAL_NAME} = {
	a(program, setup) {
		const instance = {
			program,
			shutdown: false,
			env: {
				userAgent: navigator.userAgent,
				windowUserAgent: window.navigator.userAgent,
				navigatorIsWindows: navigator === window.navigator,
				href: location.href,
				origin: globalThis.origin,
				hasDocument: typeof document.createElement === 'function',
				hasYtConfig: !!(globalThis.yt && globalThis.yt.config_)
			}
		};
		state.instances.push(instance);
		state.active++;
		state.maxActive = Math.max(state.maxActive, state.active);
		const snapshot = (callback, [, , webPoSignalOutput]) => {
			if (instance.shutdown) throw new Error('VM is shut down');
			webPoSignalOutput[0] = async () => async (binding) => {
				if (instance.shutdown) throw new Error('VM is shut down');
				if (globalThis.__fakeBgMintEmpty) return new Uint8Array();
				return new TextEncoder().encode(program + '|' + new TextDecoder().decode(binding));
			};
			setTimeout(() => {
				// Like the real VM, read the page config while the snapshot runs.
				// A token is only valid with the ytcfg from its challenge's page.
				instance.snapshotEventId = globalThis.yt?.config_?.EVENT_ID;
				instance.configMatches = instance.snapshotEventId === program.replace('program-', 'event-');
				callback('snapshot:' + program);
			}, 1);
		};
		const shutdown = () => {
			instance.shutdown = true;
			state.active--;
		};
		setup(snapshot, shutdown, () => {}, () => {});
		return [() => 'sync'];
	}
};
`;

export function fakeState() {
	return globalThis.__fakeBg;
}

export function resetFake() {
	delete globalThis.__fakeBg;
	delete globalThis.__fakeBgMintEmpty;
	delete globalThis[GLOBAL_NAME];
}

export function decodeToken(token) {
	return Buffer.from(token.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}

/**
 * Creates a fetch transport serving a YouTube page with a new challenge
 * program on every request.
 */
export function createTransport({
	interpreterPath = '/js/th/fake.js',
	generateItStatus = 200,
	interpreterSource = FAKE_INTERPRETER
} = {}) {
	const calls = { page: 0, interpreter: 0, generateIt: 0, generateItBodies: [] };
	const transport = async (input, init) => {
		const url = typeof input === 'string' ? input : input.url;
		if (url === 'https://www.youtube.com') {
			calls.page++;
			const challenge = {
				R: {
					bgChallenge: {
						interpreterUrl: {
							privateDoNotAccessOrElseTrustedResourceUrlWrappedValue: `//www.google.com${interpreterPath}`
						},
						interpreterHash: 'fake-hash',
						program: `program-${calls.page}`,
						globalName: GLOBAL_NAME
					}
				}
			};
			return new Response(
				`<script>ytcfg.set({"INNERTUBE_CONTEXT":{},"EVENT_ID":"event-${calls.page}"});</script>` +
					`<script>window.ytAtN(${JSON.stringify(challenge)})</script>`
			);
		}
		if (url === `https://www.google.com${interpreterPath}`) {
			calls.interpreter++;
			return new Response(interpreterSource);
		}
		if (url.includes('GenerateIT')) {
			calls.generateIt++;
			calls.generateItBodies.push(JSON.parse(init.body));
			if (generateItStatus !== 200) return new Response('', { status: generateItStatus });
			return Response.json([Buffer.from('integrity').toString('base64'), 43200, 100, 'fallback']);
		}
		throw new Error(`Unexpected request: ${url}`);
	};
	return { transport, calls };
}

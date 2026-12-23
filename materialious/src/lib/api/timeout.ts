/**
 * Runs an abortable task, rejecting once `timeoutMs` passes or `callerSignal`
 * aborts. Rejection does not depend on the task honouring its signal, as some
 * platforms replace `fetch` with a native transport.
 */
export async function runWithTimeout<T>(
	task: (signal: AbortSignal) => Promise<T>,
	timeoutMs: number,
	callerSignal?: AbortSignal | null
): Promise<T> {
	callerSignal?.throwIfAborted();

	const controller = new AbortController();
	const interrupted = new Promise<never>((_, reject) => {
		controller.signal.addEventListener('abort', () => reject(controller.signal.reason), {
			once: true
		});
	});
	const onCallerAbort = () => controller.abort(callerSignal?.reason);
	callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
	const timer = setTimeout(
		() => controller.abort(new DOMException('The request timed out', 'TimeoutError')),
		timeoutMs
	);

	try {
		return await Promise.race([task(controller.signal), interrupted]);
	} finally {
		clearTimeout(timer);
		callerSignal?.removeEventListener('abort', onCallerAbort);
	}
}

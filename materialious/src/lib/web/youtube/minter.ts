export async function webPoTokenMinter(
	requestKey: string,
	contentBinding: string,
	forceRefresh = false
): Promise<string> {
	const resp = await fetch('/api/poToken/', {
		signal: AbortSignal.timeout(60_000),
		body: JSON.stringify({
			requestKey,
			contextData: contentBinding,
			forceRefresh
		}),
		method: 'POST'
	});

	if (!resp.ok) {
		let errorMsg = 'An error occurred';
		try {
			errorMsg = (await resp.json()).message;
		} catch {
			// Ignore error
		}

		throw new Error(errorMsg);
	}

	const token = await resp.text();
	if (!token) throw new Error('Server returned an empty playback token');
	return token;
}

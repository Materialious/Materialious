// Crockford base32 without I, L, O and U, as used by Quick Connect.
const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const codeLength = 16;

export const transferLinkHost = 'link';
const appLink = `materialious-auth://${transferLinkHost}`;
const browserPrefix = 'transfer=';

export const isTransferLink = (hash: string) => hash.startsWith(`#${browserPrefix}`);

export function generateTransferCode(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(codeLength));
	return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
}

export function formatTransferCode(code: string): string {
	return code.match(/.{1,4}/g)?.join('-') ?? '';
}

/** Read a typed code, or the code from an app or browser link. */
export function parseTransferInput(input: string): string | null {
	const text = input.includes('#') ? input.slice(input.lastIndexOf('#') + 1) : input;
	const code = text
		.replace(browserPrefix, '')
		.toUpperCase()
		.replace(/[\s-]/g, '')
		.replace(/[IL]/g, '1')
		.replace(/O/g, '0');
	const valid = code.length === codeLength && [...code].every((char) => alphabet.includes(char));
	return valid ? code : null;
}

/** The code follows `#`, so it is never sent to the server hosting the page. */
export function transferLink(target: 'app' | 'browser', code: string, browserPage: string): string {
	return `${target === 'app' ? `${appLink}#` : `${browserPage}#${browserPrefix}`}${code}`;
}

async function hash(text: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Relays see a hash of the room name, so neither value may reveal the code. */
export async function deriveTransferRoom(
	code: string
): Promise<{ roomId: string; password: string }> {
	const [roomId, password] = await Promise.all([
		hash(`materialious-transfer-room:${code}`),
		hash(`materialious-transfer-password:${code}`)
	]);
	return { roomId, password };
}

import { generateCode, isCode, normalizeCode } from '#lib/shared/code.ts';

const codeLength = 16;

export const transferLinkHost = 'link';
const appLink = `materialious-auth://${transferLinkHost}`;
const browserPrefix = 'transfer=';

export const isTransferLink = (hash: string) => hash.startsWith(`#${browserPrefix}`);

export function generateTransferCode(): string {
	return generateCode(codeLength);
}

export function formatTransferCode(code: string): string {
	return code.match(/.{1,4}/g)?.join('-') ?? '';
}

/** Read a typed code, or the code from an app or browser link. */
export function parseTransferInput(input: string): string | null {
	const text = input.includes('#') ? input.slice(input.lastIndexOf('#') + 1) : input;
	const typed = text.replace(browserPrefix, '');
	// Normalizing drops punctuation, which could make an unrelated link look like a code.
	if (/[^0-9A-Z\s-]/i.test(typed)) return null;
	const code = normalizeCode(typed);
	return isCode(code, codeLength) ? code : null;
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

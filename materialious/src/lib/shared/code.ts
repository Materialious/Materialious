// Crockford base32 without I, L, O and U, so codes are easy to read and type.
const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function generateCode(length: number): string {
	const bytes = crypto.getRandomValues(new Uint8Array(length));
	return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
}

/** Drop separators and read easily confused letters as the digits they look like. */
export function normalizeCode(code: string): string {
	return code
		.toUpperCase()
		.replace(/[^0-9A-Z]/g, '')
		.replace(/[IL]/g, '1')
		.replace(/O/g, '0');
}

/** Whether an already normalized code could have come from `generateCode`. */
export function isCode(code: string, length: number): boolean {
	return code.length === length && [...code].every((char) => alphabet.includes(char));
}

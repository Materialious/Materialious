import crypto from 'crypto';

// The browser sends an Argon2id output (crypto_pwhash), not the password. Storing
// that value directly would let anyone holding a database dump log in with it, so
// the server stores a hash of it instead. The input is already a high-entropy
// key, so a fast hash is enough: there is no low-entropy secret to brute force.
const PREFIX = 'sha256$';

export function hashLoginHash(clientHash: string): string {
	return PREFIX + crypto.createHash('sha256').update(clientHash, 'utf8').digest('hex');
}

export function isServerHashed(stored: string): boolean {
	return stored.startsWith(PREFIX);
}

export function loginHashMatches(clientHash: string, stored: string): boolean {
	const expected = Buffer.from(stored, 'utf8');
	const actual = Buffer.from(hashLoginHash(clientHash), 'utf8');
	return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

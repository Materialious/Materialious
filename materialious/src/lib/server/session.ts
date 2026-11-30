import type { Cookies } from '@sveltejs/kit';
import { sign, unsign } from 'cookie-signature';
import crypto from 'crypto';
import { Op } from 'sequelize';
import { COOKIE_SECRET } from '$app/env/private';
import { getSequelize } from './database';

// Sessions slide: each one lasts SESSION_TTL_MS from when it was last used.
// lastUsed is only written once per REFRESH_INTERVAL_MS to keep request
// handling read-only most of the time.
const SESSION_TTL_MS = 60 * 24 * 60 * 60 * 1000;
const REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;
const COOKIE_NAME = 'userid';

export type ResolvedSession = {
	userId: string;
	sessionId: string;
	refreshed: boolean;
};

function hashToken(token: string): string {
	return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

async function purgeExpiredSessions() {
	await getSequelize().SessionTable.destroy({
		where: { expires: { [Op.lt]: new Date() } }
	});
}

// Returns the token handed to the client. The random part is what the
// database knows (hashed); the signature ties it to COOKIE_SECRET, so
// rotating that secret still signs everyone out.
export async function createSession(userId: string): Promise<string> {
	await purgeExpiredSessions();

	const token = crypto.randomBytes(32).toString('base64url');
	const now = new Date();
	await getSequelize().SessionTable.create({
		id: hashToken(token),
		UserId: userId,
		expires: new Date(now.getTime() + SESSION_TTL_MS),
		lastUsed: now
	});

	return sign(token, COOKIE_SECRET as string);
}

export async function resolveSession(signedToken: string): Promise<ResolvedSession | null> {
	const token = unsign(signedToken, COOKIE_SECRET as string);
	if (!token) return null;

	const now = new Date();
	const session = await getSequelize().SessionTable.findOne({
		where: { id: hashToken(token), expires: { [Op.gt]: now } }
	});
	if (!session) return null;

	const sessionId = session.get('id') as string;
	const lastUsed = session.get('lastUsed') as Date;
	let refreshed = false;

	if (now.getTime() - new Date(lastUsed).getTime() > REFRESH_INTERVAL_MS) {
		await getSequelize().SessionTable.update(
			{ lastUsed: now, expires: new Date(now.getTime() + SESSION_TTL_MS) },
			{ where: { id: sessionId } }
		);
		refreshed = true;
	}

	return { userId: session.get('UserId') as string, sessionId, refreshed };
}

export async function revokeSession(sessionId: string) {
	await getSequelize().SessionTable.destroy({ where: { id: sessionId } });
}

// Used after credential changes so other devices have to sign in again.
export async function revokeOtherSessions(userId: string, keepSessionId?: string) {
	await getSequelize().SessionTable.destroy({
		where: {
			UserId: userId,
			...(keepSessionId ? { id: { [Op.ne]: keepSessionId } } : {})
		}
	});
}

export function getSessionCookie(cookies: Cookies): string | undefined {
	return cookies.get(COOKIE_NAME);
}

export function setSessionCookie(token: string, cookies: Cookies) {
	cookies.set(COOKIE_NAME, token, {
		httpOnly: true,
		path: '/api',
		maxAge: SESSION_TTL_MS / 1000
	});
}

export function clearSessionCookie(cookies: Cookies) {
	cookies.delete(COOKIE_NAME, { path: '/api' });
}

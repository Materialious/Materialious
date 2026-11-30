import { clearSessionCookie, revokeSession } from '#lib/server/session';

export async function DELETE({ cookies, locals }) {
	if (locals.sessionId) await revokeSession(locals.sessionId);
	clearSessionCookie(cookies);

	return new Response();
}

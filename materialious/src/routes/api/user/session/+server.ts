import { error } from '@sveltejs/kit';
import { isOwnBackend } from '#lib/shared/index';
import { createSession } from '#lib/server/session';

// Issues a separate session for another device (used by Quick Connect), so
// that device can be signed out without affecting this one.
export async function POST({ locals }) {
	if (!isOwnBackend()?.internalAuth || !locals.userId) throw error(401);

	return Response.json(
		{ token: await createSession(locals.userId) },
		{ headers: { 'Cache-Control': 'no-store' } }
	);
}

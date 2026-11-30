import { authenticateUser, getUser } from '#lib/server/user';
import { requireTwoFactorIfEnabled } from '#lib/server/twoFactor';
import { clearSessionCookie } from '#lib/server/session';
import { isOwnBackend } from '#lib/shared/index';
import { error } from '@sveltejs/kit';
import z from 'zod';

const deleteSchema = z.object({
	currentPasswordHash: z.string().min(1).max(255),
	twoFactorToken: z
		.string()
		.regex(/^[0-9]{6}$/)
		.optional()
});

export async function DELETE({ locals, request, cookies }) {
	if (!isOwnBackend()?.internalAuth || !locals.userId) throw error(401);
	const body = deleteSchema.safeParse(await request.json().catch(() => null));
	if (!body.success) throw error(400, 'Current password is required');

	const user = await getUser(locals.userId);
	await authenticateUser(user.data.username, body.data.currentPasswordHash);

	const twoFactorResponse = await requireTwoFactorIfEnabled(user.data, body.data.twoFactorToken);
	if (twoFactorResponse) return twoFactorResponse;

	await user.delete();
	clearSessionCookie(cookies);

	return new Response(null, { status: 204 });
}

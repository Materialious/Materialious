import { getUser, authenticateUser } from '#lib/server/user';
import { requireTwoFactorIfEnabled } from '#lib/server/twoFactor';
import { revokeOtherSessions } from '#lib/server/session';
import { isOwnBackend } from '#lib/shared/index';
import { error } from '@sveltejs/kit';
import z from 'zod';

const zUserPasswordReset = z.object({
	currentPasswordHash: z.string().max(255),
	password: z.object({
		hash: z.string().max(255),
		salt: z.string().max(255)
	}),
	decryptionKeySalt: z.string().max(255),
	masterKey: z.object({
		cipher: z.string().max(255),
		nonce: z.string().max(255)
	}),
	twoFactorToken: z
		.string()
		.regex(/^[0-9]{6}$/)
		.optional()
});

export async function POST({ request, locals }) {
	if (!isOwnBackend()?.internalAuth || !locals.userId) throw error(401);

	const data = zUserPasswordReset.safeParse(await request.json().catch(() => null));
	if (!data.success) throw error(400, 'Invalid password reset request');

	const user = await getUser(locals.userId);

	// Verify current password before allowing reset
	await authenticateUser(user.data.username, data.data.currentPasswordHash);

	const twoFactorResponse = await requireTwoFactorIfEnabled(user.data, data.data.twoFactorToken);
	if (twoFactorResponse) return twoFactorResponse;

	await user.resetPassword(data.data.password, data.data.decryptionKeySalt, data.data.masterKey);

	// Anyone holding an old session loses access once the password changes.
	await revokeOtherSessions(user.id, locals.sessionId);

	return new Response('', { status: 200 });
}

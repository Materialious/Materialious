import { authenticateUser } from '#lib/server/user';
import { error } from '@sveltejs/kit';
import z from 'zod';
import { requireTwoFactorIfEnabled } from '#lib/server/twoFactor';
import { isOwnBackend } from '#lib/shared/index';
import { createSession, setSessionCookie } from '#lib/server/session';
import { captchaPayload, verifyCaptcha } from '#lib/server/captcha';

const zUserLogin = z.object({
	username: z.string(),
	passwordHash: z.string(),
	captchaPayload: captchaPayload.nullable(),
	twoFactorToken: z
		.string()
		.regex(/^[0-9]{6}$/)
		.optional()
});

export async function POST({ request, cookies, locals }) {
	if (!isOwnBackend()?.internalAuth) {
		throw error(500);
	}

	const userLogin = zUserLogin.safeParse(await request.json().catch(() => null));

	if (!userLogin.success) throw error(401);

	await verifyCaptcha(
		userLogin.data.captchaPayload && {
			solution: userLogin.data.captchaPayload.solution,
			challenge: userLogin.data.captchaPayload.challenge,
			key: locals.captchaKey,
			signature: locals.captchaSignature
		}
	);

	const userModel = await authenticateUser(userLogin.data.username, userLogin.data.passwordHash);

	const twoFactorResponse = await requireTwoFactorIfEnabled(
		userModel.data,
		userLogin.data.twoFactorToken
	);
	if (twoFactorResponse) return twoFactorResponse;

	const token = await createSession(userModel.id);
	setSessionCookie(token, cookies);

	return Response.json(
		{
			token,
			masterKeyCipher: userModel.data.masterKeyCipher,
			masterKeyNonce: userModel.data.masterKeyNonce
		},
		{ headers: { 'Cache-Control': 'no-store' } }
	);
}

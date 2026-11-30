import { isOwnBackend } from '#lib/shared/index';
import { createUser } from '#lib/server/user';
import { error } from '@sveltejs/kit';
import z from 'zod';
import { createSession, setSessionCookie } from '#lib/server/session';
import { captchaPayload, verifyCaptcha } from '#lib/server/captcha';

const zUserCreate = z.object({
	username: z.string().min(3).max(18),
	password: z.object({
		hash: z.string().max(255),
		salt: z.string().max(255)
	}),
	decryptionKeySalt: z.string().max(255),
	masterKey: z.object({
		cipher: z.string().max(255),
		nonce: z.string().max(255)
	}),
	captchaPayload: captchaPayload.nullable()
});

export async function POST({ request, cookies, locals }) {
	if (!isOwnBackend()?.internalAuth || !isOwnBackend()?.registrationAllowed) {
		throw error(500);
	}

	const userToCreate = zUserCreate.safeParse(await request.json());

	if (!userToCreate.success) throw error(400);

	await verifyCaptcha(
		userToCreate.data.captchaPayload && {
			solution: userToCreate.data.captchaPayload.solution,
			challenge: userToCreate.data.captchaPayload.challenge,
			key: locals.captchaKey,
			signature: locals.captchaSignature
		}
	);

	const createdUser = await createUser({
		username: userToCreate.data.username,
		password: {
			hash: userToCreate.data.password.hash,
			salt: userToCreate.data.password.salt
		},
		decryptionKeySalt: userToCreate.data.decryptionKeySalt,
		masterKey: {
			cipher: userToCreate.data.masterKey.cipher,
			nonce: userToCreate.data.masterKey.nonce
		}
	});

	const token = await createSession(createdUser.id);
	setSessionCookie(token, cookies);

	return Response.json({ token });
}

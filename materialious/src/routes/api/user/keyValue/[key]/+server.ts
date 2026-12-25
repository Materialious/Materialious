import { categoriesKey } from '#lib/categories';
import { persistedStoreKeys } from '#lib/externalSettings/settings';
import { getUser } from '#lib/server/user';
import { error } from '@sveltejs/kit';
import z from 'zod';

function keyAllowed(key: string) {
	if (key !== categoriesKey && !persistedStoreKeys.includes(key)) throw error(400);
}

export async function GET({ locals, params }) {
	keyAllowed(params.key);

	const user = await getUser(locals.userId);

	return Response.json(await user.getKeyValue(params.key));
}

export async function DELETE({ locals, params }) {
	keyAllowed(params.key);

	const user = await getUser(locals.userId);
	await user.deleteKeyValue(params.key);

	return new Response();
}

// MySQL's TEXT holds 65,535 bytes. Settings are small, but categories list many channels.
const maxCategoriesLength = 60_000;
const maxSettingLength = 3000;

const zUpdateKeyStore = z.object({
	valueCipher: z.string().max(maxCategoriesLength),
	valueNonce: z.string().max(255)
});

export async function POST({ locals, params, request }) {
	keyAllowed(params.key);

	const user = await getUser(locals.userId);

	const keyValue = zUpdateKeyStore.safeParse(await request.json());

	if (!keyValue.success) throw error(400);
	if (params.key !== categoriesKey && keyValue.data.valueCipher.length > maxSettingLength) {
		throw error(400);
	}

	await user.addOrUpdateKeyValue(params.key, keyValue.data.valueCipher, keyValue.data.valueNonce);

	return new Response();
}

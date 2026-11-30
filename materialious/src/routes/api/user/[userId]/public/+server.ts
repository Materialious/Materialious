import { getSequelize } from '#lib/server/database';
import { isOwnBackend } from '#lib/shared/index';
import { Op } from 'sequelize';
import sodium from 'libsodium-wrappers-sumo';

let decoyKey: Uint8Array | undefined;

// The key is stored so decoy salts stay the same across restarts; otherwise
// a changing answer would itself reveal that the account does not exist.
async function getDecoyKey(): Promise<Uint8Array> {
	if (decoyKey) return decoyKey;
	await sodium.ready;

	const { ServerSettingTable } = getSequelize();
	await ServerSettingTable.findOrCreate({
		where: { key: 'decoySaltKey' },
		defaults: {
			value: sodium.to_base64(sodium.randombytes_buf(sodium.crypto_generichash_KEYBYTES))
		}
	});
	// Re-read so concurrent first requests all end up with the stored value.
	const stored = await ServerSettingTable.findByPk('decoySaltKey');
	decoyKey = sodium.from_base64(stored!.get('value') as string);
	return decoyKey;
}

// Unknown usernames get salts derived from the name, so this endpoint gives
// the same kind of answer whether or not the account exists.
async function decoySalts(username: string) {
	const digest = sodium.crypto_generichash(
		sodium.crypto_pwhash_SALTBYTES * 2,
		`decoy:${username}`,
		await getDecoyKey()
	);
	return {
		decryptionKeySalt: sodium.to_base64(digest.slice(sodium.crypto_pwhash_SALTBYTES)),
		passwordSalt: sodium.to_base64(digest.slice(0, sodium.crypto_pwhash_SALTBYTES))
	};
}

export async function GET({ params }) {
	if (!isOwnBackend()?.internalAuth) {
		return new Response('', { status: 500 });
	}

	await sodium.ready;

	const user = await getSequelize().UserTable.findOne({
		where: { [Op.or]: [{ id: params.userId }, { username: params.userId }] },
		attributes: ['passwordSalt', 'decryptionKeySalt']
	});

	if (!user) {
		return Response.json(await decoySalts(params.userId));
	}

	return Response.json({
		decryptionKeySalt: user.get('decryptionKeySalt'),
		passwordSalt: user.get('passwordSalt')
	});
}

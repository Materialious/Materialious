import {
	getSequelize,
	type ChannelSubscriptionModel,
	type UserKeyStoreModel,
	type UserTableModel
} from './database';
import { Op } from 'sequelize';
import crypto from 'crypto';
import { error } from '@sveltejs/kit';
import { USERNAME_TAKEN } from '#lib/auth/userCreateError';
import { hashLoginHash, loginHashMatches } from './password';

export class User {
	data: UserTableModel;

	constructor(data: UserTableModel) {
		this.data = data;
	}

	public get id() {
		return this.data.id;
	}

	async delete() {
		await deleteUserAndData(this.id);
	}

	async subscriptionRssUpdated(id: string) {
		await getSequelize().ChannelSubscriptionTable.update(
			{ lastRSSFetch: new Date() },
			{
				where: {
					id: id,
					UserId: this.id
				}
			}
		);
	}

	async addSubscription(subscription: Omit<ChannelSubscriptionModel, 'userId'>) {
		if (await this.amSubscribed(subscription.id)) return;

		await getSequelize().ChannelSubscriptionTable.create({
			...subscription,
			UserId: this.id
		});
	}

	async removeSubscription(id: string) {
		await getSequelize().ChannelSubscriptionTable.destroy({
			where: {
				id,
				UserId: this.id
			}
		});
	}

	async amSubscribed(id: string): Promise<boolean> {
		return (
			(await getSequelize().ChannelSubscriptionTable.count({
				where: {
					id,
					UserId: this.id
				}
			})) > 0
		);
	}

	async subscriptions(): Promise<ChannelSubscriptionModel[]> {
		const subscriptions = await getSequelize().ChannelSubscriptionTable.findAll({
			where: {
				UserId: this.id
			}
		});

		if (!subscriptions) return [];

		return subscriptions as unknown as ChannelSubscriptionModel[];
	}

	async resetPassword(
		password: {
			hash: string;
			salt: string;
		},
		decryptionKeySalt: string,
		masterKey: {
			cipher: string;
			nonce: string;
		}
	) {
		await getSequelize().UserTable.update(
			{
				passwordHash: hashLoginHash(password.hash),
				passwordSalt: password.salt,
				decryptionKeySalt,
				masterKeyCipher: masterKey.cipher,
				masterKeyNonce: masterKey.nonce
			},
			{ where: { id: this.id } }
		);
	}

	async getKeyValue(key: string): Promise<UserKeyStoreModel> {
		const keyStore = await getSequelize().UserKeyValueTable.findOne({
			where: {
				UserId: this.id,
				key
			}
		});

		if (!keyStore) {
			throw error(404);
		}

		const keyStoreModel = keyStore as unknown as UserKeyStoreModel;

		return {
			key: keyStoreModel.key,
			valueCipher: keyStoreModel.valueCipher,
			valueNonce: keyStoreModel.valueNonce
		};
	}

	async addOrUpdateKeyValue(key: string, valueCipher: string, valueNonce: string) {
		const keyStore = await getSequelize().UserKeyValueTable.findOne({
			where: {
				UserId: this.id,
				key
			}
		});

		if (keyStore) {
			await keyStore.update({
				valueCipher,
				valueNonce
			});
		} else {
			await getSequelize().UserKeyValueTable.create({
				key,
				valueCipher,
				valueNonce,
				UserId: this.id
			});
		}
	}

	async deleteKeyValue(key: string) {
		await getSequelize().UserKeyValueTable.destroy({
			where: {
				UserId: this.id,
				key
			}
		});
	}
}

export type CreateUser = {
	username: string;
	password: {
		hash: string;
		salt: string;
	};
	decryptionKeySalt: string;
	masterKey: {
		cipher: string;
		nonce: string;
	};
};

export async function createUser(user: CreateUser): Promise<User> {
	const id = crypto.randomUUID().toString();

	const createdUser = {
		id,
		username: user.username,
		passwordHash: hashLoginHash(user.password.hash),
		passwordSalt: user.password.salt,
		created: new Date(),
		decryptionKeySalt: user.decryptionKeySalt,
		masterKeyCipher: user.masterKey.cipher,
		masterKeyNonce: user.masterKey.nonce
	};

	let userCreated: boolean;
	try {
		await getSequelize().UserTable.create(createdUser);
		userCreated = true;
	} catch {
		userCreated = false;
	}

	if (!userCreated) {
		throw error(409, USERNAME_TAKEN);
	}

	return new User(createdUser as UserTableModel);
}

export async function getUser(identifier: string | null | undefined): Promise<User> {
	// Routes pass locals.userId, which is undefined without a valid session.
	// Querying with it makes sequelize reject the where clause and the route
	// answers 500; a missing identifier is an unauthenticated caller.
	if (!identifier) {
		throw error(401);
	}

	const user = await getSequelize().UserTable.findOne({
		where: {
			[Op.or]: [{ id: identifier }, { username: identifier }]
		}
	});

	if (!user) {
		throw error(404);
	}

	return new User(user as UserTableModel);
}

export async function authenticateUser(username: string, passwordHash: string): Promise<User> {
	const user = await getSequelize().UserTable.findOne({
		where: {
			username
		}
	});

	if (!user) {
		throw error(404);
	}

	const userModel = user as UserTableModel;

	if (loginHashMatches(passwordHash, userModel.passwordHash)) {
		return new User(userModel);
	}

	throw error(404);
}

// Rows in child tables are removed explicitly rather than relying on database
// cascades: hasMany defaults to ON DELETE SET NULL, which leaves the user's
// encrypted data behind with no owner.
export async function deleteUserAndData(userId: string): Promise<void> {
	const db = getSequelize();
	await db.sequelize.transaction(async (transaction) => {
		const playlists = await db.UserPlaylistTable.findAll({
			where: { UserId: userId },
			attributes: ['id'],
			transaction
		});
		const playlistIds = playlists.map((playlist) => playlist.get('id') as string);
		if (playlistIds.length > 0) {
			await db.UserPlaylistVideoTable.destroy({
				where: { playlistId: { [Op.in]: playlistIds } },
				transaction
			});
		}
		await db.UserPlaylistTable.destroy({ where: { UserId: userId }, transaction });
		await db.ChannelSubscriptionTable.destroy({ where: { UserId: userId }, transaction });
		await db.UserKeyValueTable.destroy({ where: { UserId: userId }, transaction });
		await db.UserHistoryTable.destroy({ where: { UserId: userId }, transaction });
		await db.SessionTable.destroy({ where: { UserId: userId }, transaction });
		await db.UserTable.destroy({ where: { id: userId }, transaction });
	});
}

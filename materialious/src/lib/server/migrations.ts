import { DataTypes, Op, type Sequelize } from 'sequelize';
import { hashLoginHash, isServerHashed } from './password';

export const twoFactorColumns = {
	twoFactorSecret: { type: DataTypes.STRING, allowNull: true },
	twoFactorVerified: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
	twoFactorLastTimeStep: { type: DataTypes.BIGINT, allowNull: true }
};

export async function runSequelizeMigrations(sequelize: Sequelize) {
	const queryInterface = sequelize.getQueryInterface();

	const userColumns = await queryInterface.describeTable('Users');
	for (const [name, definition] of Object.entries(twoFactorColumns)) {
		if (!(name in userColumns)) await queryInterface.addColumn('Users', name, definition);
	}

	const historyColumns = await queryInterface.describeTable('UserHistories');

	if (!('authorIdCipher' in historyColumns)) {
		await queryInterface.addColumn('UserHistories', 'authorIdCipher', {
			type: DataTypes.STRING,
			allowNull: true
		});
	}

	if (!('authorIdNonce' in historyColumns)) {
		await queryInterface.addColumn('UserHistories', 'authorIdNonce', {
			type: DataTypes.STRING,
			allowNull: true
		});
	}

	// 255 characters is too few for channel categories, long non-Latin text and thumbnail URLs.
	await widenToText(sequelize, 'UserKeyValue', 'valueCipher');
	await widenToText(sequelize, 'UserHistory', 'titleCipher');
	await widenToText(sequelize, 'UserHistory', 'authorCipher');
	await widenToText(sequelize, 'UserHistory', 'thumbnailCipher');
	await widenToText(sequelize, 'Subscriptions', 'channelNameCipher');
	await hashLegacyPasswordHashes(sequelize);
	await deleteOrphanedUserData(sequelize);
}

// Lifts the 255 character limit of a required string column. SQLite never enforced
// it, and changing a column there means rebuilding the table.
async function widenToText(sequelize: Sequelize, model: string, column: string) {
	if (sequelize.getDialect() === 'sqlite') return;
	const queryInterface = sequelize.getQueryInterface();
	const table = sequelize.models[model].getTableName();
	const columns = await queryInterface.describeTable(table);
	if (/text/i.test(columns[column].type)) return;
	await queryInterface.changeColumn(table, column, {
		type: DataTypes.TEXT,
		allowNull: false
	});
}

// Older versions stored the browser's login hash as-is. Wrap each one in the
// server-side hash so a leaked database no longer contains login credentials.
async function hashLegacyPasswordHashes(sequelize: Sequelize) {
	const UserTable = sequelize.models.User;
	const legacyUsers = await UserTable.findAll({
		attributes: ['id', 'passwordHash'],
		where: { passwordHash: { [Op.notLike]: 'sha256$%' } }
	});

	for (const user of legacyUsers) {
		const stored = user.get('passwordHash') as string;
		if (isServerHashed(stored)) continue;
		// Conditional on the old value so concurrent runs cannot double-hash.
		await UserTable.update(
			{ passwordHash: hashLoginHash(stored) },
			{ where: { id: user.get('id'), passwordHash: stored } }
		);
	}
}

// Self-deletion used to remove only the user row, leaving that user's
// subscriptions, history, settings and playlists behind with a NULL owner.
async function deleteOrphanedUserData(sequelize: Sequelize) {
	const { UserPlaylist, UserPlaylistVideo, Subscriptions, UserKeyValue, UserHistory } =
		sequelize.models;

	const orphanedPlaylists = await UserPlaylist.findAll({
		attributes: ['id'],
		where: { UserId: null }
	});
	const playlistIds = orphanedPlaylists.map((playlist) => playlist.get('id') as string);
	if (playlistIds.length > 0) {
		await UserPlaylistVideo.destroy({ where: { playlistId: { [Op.in]: playlistIds } } });
		await UserPlaylist.destroy({ where: { id: { [Op.in]: playlistIds } } });
	}

	for (const model of [Subscriptions, UserKeyValue, UserHistory]) {
		await model.destroy({ where: { UserId: null } });
	}
}

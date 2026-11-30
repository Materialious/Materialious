import { deleteUserAndData, getUser } from '#lib/server/user';
import { getSequelize } from '#lib/server/database';
import { error } from '@sveltejs/kit';
import { isAdminUsername } from '#lib/shared/index';

export async function DELETE({ locals, params }) {
	if (!locals.userId) throw error(401);

	const user = await getUser(locals.userId);
	if (!isAdminUsername(user.data.username)) {
		throw error(403);
	}

	const targetUser = await getSequelize().UserTable.findOne({
		where: { id: params.userId }
	});

	if (!targetUser) {
		throw error(404);
	}

	await deleteUserAndData(params.userId);

	return new Response();
}

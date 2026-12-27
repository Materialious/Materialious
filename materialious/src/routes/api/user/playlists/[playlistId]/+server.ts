import { error } from '@sveltejs/kit';
import { getSequelize } from '#lib/server/database';
import { encryptedPlaylist, ownedPlaylist } from '#lib/server/playlists';

export async function GET({ locals, params }) {
	return Response.json(await ownedPlaylist(locals.userId, params.playlistId));
}

export async function PATCH({ locals, params, request }) {
	if (!locals.userId) error(401, 'Unauthorized');
	const data = encryptedPlaylist.safeParse(await request.json());
	if (!data.success) error(400, 'Invalid encrypted playlist');
	const [updated] = await getSequelize().UserPlaylistTable.update(data.data, {
		where: { UserId: locals.userId, id: params.playlistId }
	});
	if (!updated) error(404, 'Playlist not found');
	return new Response(null, { status: 204 });
}

export async function DELETE({ locals, params }) {
	if (!locals.userId) error(401, 'Unauthorized');
	await getSequelize().UserPlaylistTable.destroy({
		where: { UserId: locals.userId, id: params.playlistId }
	});
	return new Response(null, { status: 204 });
}

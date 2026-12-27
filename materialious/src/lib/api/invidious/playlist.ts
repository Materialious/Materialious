import { get } from 'svelte/store';
import type { PlaylistPage, PlaylistPageVideo } from '../model';
import { buildAuthHeaders, buildPath, fetchErrorHandle } from './request';
import { invidiousAuthStore } from '#lib/store';

export async function getPlaylistInvidious(
	playlistId: string,
	page: number = 1,
	fetchOptions: RequestInit = {}
): Promise<PlaylistPage> {
	let resp;

	const path = buildPath(`${get(invidiousAuthStore) ? 'auth/' : ''}playlists/${playlistId}`);
	path.searchParams.set('page', page.toString());

	if (get(invidiousAuthStore)) {
		resp = await fetch(path, {
			...buildAuthHeaders(),
			...fetchOptions
		});
	} else {
		resp = await fetch(path, fetchOptions);
	}
	await fetchErrorHandle(resp);
	return await resp.json();
}

// /auth/playlists only embeds the first 100 videos of each playlist. Passing a
// videoId as `continuation` makes Invidious look up that video's position and
// return the page of videos around it, so entries past 100 can be found.
export async function findPlaylistVideoEntriesInvidious(
	playlistId: string,
	videoId: string,
	fetchOptions: RequestInit = {}
): Promise<PlaylistPageVideo[]> {
	const path = buildPath(`auth/playlists/${playlistId}`);
	path.searchParams.set('continuation', videoId);
	const resp = await fetchErrorHandle(
		await fetch(path, { ...buildAuthHeaders(), ...fetchOptions })
	);
	const playlist: PlaylistPage = await resp.json();
	return playlist.videos.filter((video) => video.videoId === videoId);
}

export async function getPersonalPlaylistsInvidious(
	fetchOptions: RequestInit = {}
): Promise<PlaylistPage[]> {
	const resp = await fetchErrorHandle(
		await fetch(buildPath('auth/playlists'), { ...buildAuthHeaders(), ...fetchOptions })
	);
	return await resp.json();
}

export async function renamePersonalPlaylistInvidious(playlistId: string, title: string) {
	const headers: Record<string, Record<string, string>> = buildAuthHeaders();
	headers['headers']['Content-type'] = 'application/json';

	await fetchErrorHandle(
		await fetch(buildPath(`auth/playlists/${playlistId}`), {
			method: 'PATCH',
			body: JSON.stringify({ title }),
			...headers
		})
	);
}

export async function deletePersonalPlaylistInvidious(playlistId: string) {
	await fetchErrorHandle(
		await fetch(buildPath(`auth/playlists/${playlistId}`), {
			method: 'DELETE',
			...buildAuthHeaders()
		})
	);
}

export async function postPersonalPlaylistInvidious(
	title: string,
	privacy: 'public' | 'private' | 'unlisted',
	fetchOptions: RequestInit = {}
) {
	const headers: Record<string, Record<string, string>> = buildAuthHeaders();
	headers['headers']['Content-type'] = 'application/json';

	const response = await fetchErrorHandle(
		await fetch(buildPath('auth/playlists'), {
			method: 'POST',
			body: JSON.stringify({
				title: title,
				privacy: privacy
			}),
			...headers,
			...fetchOptions
		})
	);
	const created = await response.json();
	if (typeof created.playlistId !== 'string' || !created.playlistId)
		throw new Error('Playlist creation returned no ID');
	return created.playlistId;
}

export async function addPlaylistVideoInvidious(
	playlistId: string,
	videoId: string,
	fetchOptions: RequestInit = {}
) {
	const headers: Record<string, Record<string, string>> = buildAuthHeaders();
	headers['headers']['Content-type'] = 'application/json';

	await fetchErrorHandle(
		await fetch(buildPath(`auth/playlists/${playlistId}/videos`), {
			method: 'POST',
			body: JSON.stringify({
				videoId: videoId
			}),
			...headers,
			...fetchOptions
		})
	);
}

export async function removePlaylistVideoInvidious(
	playlistId: string,
	indexId: string,
	fetchOptions: RequestInit = {}
) {
	await fetchErrorHandle(
		await fetch(buildPath(`auth/playlists/${playlistId}/videos/${indexId}`), {
			method: 'DELETE',
			...buildAuthHeaders(),
			...fetchOptions
		})
	);
}

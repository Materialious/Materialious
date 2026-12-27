import { localDb, requestPersistentStorage, type LocalPlaylist } from '#lib/dexie';
import { createId } from '#lib/id';
import { getBestThumbnail } from '#lib/images';
import type { PlaylistPage, PlaylistPageVideo } from '../model';

const prefix = 'local-';
const pageSize = 100;

export const isLocalPlaylist = (id: string) => id.startsWith(prefix);

function toPlaylistPage(playlist: LocalPlaylist): PlaylistPage {
	const videos = playlist.videos.map(
		(video, index) =>
			({
				type: 'video',
				videoId: video.videoId,
				title: video.title,
				author: video.author,
				authorId: video.authorId,
				videoThumbnails: [{ url: video.thumbnail, width: 0, height: 0 }],
				lengthSeconds: video.lengthSeconds,
				viewCount: video.viewCount,
				indexId: video.id,
				index
			}) satisfies PlaylistPageVideo
	);
	return {
		title: playlist.title,
		videos,
		updated: playlist.updated.getTime() / 1000,
		type: 'playlist',
		playlistId: playlist.playlistId,
		playlistThumbnail: playlist.videos[0]?.thumbnail ?? '',
		author: '',
		authorId: '',
		authorVerified: false,
		videoCount: videos.length,
		description: '',
		descriptionHtml: '',
		viewCount: 0,
		isListed: false
	};
}

export async function getPersonalPlaylistsLocal(): Promise<PlaylistPage[]> {
	const playlists = await localDb.playlists.toArray();
	playlists.sort((a, b) => b.updated.getTime() - a.updated.getTime());
	return playlists.map(toPlaylistPage);
}

export async function getPlaylistLocal(id: string, page = 1): Promise<PlaylistPage> {
	const playlist = await localDb.playlists.get(id);
	if (!playlist) throw new Error('This playlist is not on this device');
	const result = toPlaylistPage(playlist);
	return { ...result, videos: result.videos.slice((page - 1) * pageSize, page * pageSize) };
}

export async function postPersonalPlaylistLocal(title: string): Promise<string> {
	requestPersistentStorage();
	const playlistId = prefix + createId();
	const now = new Date();
	await localDb.playlists.add({ playlistId, title, created: now, updated: now, videos: [] });
	return playlistId;
}

export async function renamePersonalPlaylistLocal(id: string, title: string) {
	const updated = await localDb.playlists.update(id, { title, updated: new Date() });
	if (!updated) throw new Error('This playlist is not on this device');
}

export async function deletePersonalPlaylistLocal(id: string) {
	await localDb.playlists.delete(id);
}

async function updateVideos(
	id: string,
	change: (videos: LocalPlaylist['videos']) => LocalPlaylist['videos']
) {
	await localDb.transaction('rw', localDb.playlists, async () => {
		const playlist = await localDb.playlists.get(id);
		if (!playlist) throw new Error('This playlist is not on this device');
		await localDb.playlists.put({
			...playlist,
			updated: new Date(),
			videos: change(playlist.videos)
		});
	});
}

export async function addPlaylistVideoLocal(
	id: string,
	video: Omit<PlaylistPageVideo, 'index' | 'indexId'>
) {
	await updateVideos(id, (videos) => [
		...videos,
		{
			id: createId(),
			videoId: video.videoId,
			title: video.title,
			author: video.author,
			authorId: video.authorId,
			thumbnail: getBestThumbnail(video.videoThumbnails),
			lengthSeconds: video.lengthSeconds,
			viewCount: video.viewCount ?? 0
		}
	]);
}

export async function removePlaylistVideoLocal(id: string, indexId: string) {
	await updateVideos(id, (videos) => videos.filter((video) => video.id !== indexId));
}

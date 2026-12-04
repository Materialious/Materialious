import { getWatchPage, getWatchPlayer } from '#lib/watch';

export function load({ params, url }) {
	const videoId = params.slug;
	const page = getWatchPage(videoId, url);

	return {
		streamed: {
			page,
			player: getWatchPlayer(videoId, url, page)
		}
	};
}

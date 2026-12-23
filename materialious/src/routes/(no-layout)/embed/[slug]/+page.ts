import { getVideo } from '#lib/api/index';
import { playerProxyVideosStore, playerYouTubeEmbedFallback } from '#lib/store';
import { unavailablePlaybackVideo } from '#lib/watch';
import { error } from '@sveltejs/kit';
import { get } from 'svelte/store';

export async function load({ params }) {
	let video;
	try {
		video = await getVideo(
			params.slug,
			get(playerProxyVideosStore),
			undefined,
			get(playerYouTubeEmbedFallback)
		);
	} catch (errorMessage: any) {
		video = unavailablePlaybackVideo(params.slug, errorMessage);
		if (!video) error(500, errorMessage);
	}

	return {
		video: video,
		content: {
			description: '',
			timestamps: []
		},
		playlistId: null
	};
}

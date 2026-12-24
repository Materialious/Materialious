import { isMaterialiousPlaylist } from './api/backend/playlist';
import { isLocalPlaylist } from './api/local/playlist';

export function playlistProviderLabel(
	playlistId: string,
	translate: (key: string) => string
): string {
	if (isLocalPlaylist(playlistId)) return translate('playlist.thisDevice');
	return isMaterialiousPlaylist(playlistId) ? 'Materialious' : 'Invidious';
}

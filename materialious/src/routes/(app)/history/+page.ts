import { getWatchHistory } from '#lib/api/index';

export async function load({ url }) {
	const unfinished = url.searchParams.get('unfinished') === 'true';
	return { unfinished, videos: await getWatchHistory({ unfinished }) };
}

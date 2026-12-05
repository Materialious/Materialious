import z from 'zod';

const zYouTubeCsvSubs = z.array(
	z.object({
		'Channel ID': z.string(),
		'Channel title': z.string()
	})
);

export const channelIdRegex = /^UC[\w-]{22}$/;

type YouTubeCsvRow = {
	'Channel ID': string;
	'Channel title': string;
};

export function isChannelId(value: string | undefined) {
	return channelIdRegex.test(value?.trim() ?? '');
}

/**
 * Turns parsed CSV rows into the YouTube Takeout shapes this module accepts.
 *
 * Headers are matched by name when they are English. A localized export
 * translates them, so when that match fails the columns are read by
 * position instead: Takeout always writes Channel ID, Channel URL then
 * Channel title, in that order. Every first column value must then look like
 * a channel ID, so an unrelated CSV is still rejected.
 *
 * Kept free of app imports so it can be unit tested with plain Node.
 */
export function normalizeYouTubeCsvRows(rows: Record<string, string | undefined>[]) {
	if (rows.length === 0) return [];

	// YouTube's export uses "Channel Id" and "Channel Title". Normalize
	// header casing and spacing so it also accepts the older header names.
	const byHeader = rows.map((row: Record<string, string | undefined>) => {
		const fields = Object.fromEntries(
			Object.entries(row).map(([key, value]) => [key.toLowerCase().replace(/[^a-z]/g, ''), value])
		);

		return {
			'Channel ID': fields.channelid,
			'Channel title': fields.channeltitle
		};
	});

	if (zYouTubeCsvSubs.safeParse(byHeader).success) {
		const rows = zYouTubeCsvSubs.parse(byHeader);

		if (rows.every((row) => isChannelId(row['Channel ID']))) {
			return rows;
		}
	}

	const byPosition = rows.map((row) => {
		const cells = Object.values(row);

		return {
			'Channel ID': isChannelId(cells[0]) ? cells[0]!.trim() : undefined,
			'Channel title': cells[2]
		};
	});

	const looksLikeTakeout = byPosition.every(
		(row) => typeof row['Channel ID'] === 'string' && typeof row['Channel title'] === 'string'
	);

	if (!looksLikeTakeout) return [];

	return byPosition as YouTubeCsvRow[];
}

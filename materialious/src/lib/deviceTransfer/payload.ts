import z from 'zod';
import { maxCategoryNameLength } from '../categories.ts';

export const transferVersion = 1;
export const maxPayloadBytes = 10 * 1024 * 1024;

const text = z.string().max(1000);
const id = z.string().min(1).max(200);
const count = z.number().nonnegative();
// The largest time a Date can hold.
const date = z
	.number()
	.min(0)
	.max(8.64e15)
	.transform((time) => new Date(time));
const imageUrl = z
	.string()
	.max(4000)
	.refine((url) => url === '' || /^(https?:)?\/\//i.test(url));

export const categorySchema = z.object({
	id,
	name: z.string().trim().min(1).max(maxCategoryNameLength),
	channelIds: z.array(id),
	created: date,
	updated: date
});

const transferSchema = z.object({
	history: z
		.array(
			z.object({
				author: text,
				authorId: id.optional(),
				watched: date,
				lengthSeconds: count,
				progress: count,
				id,
				title: text,
				thumbnail: imageUrl,
				videoId: id,
				type: z.literal('historyVideo')
			})
		)
		.max(5000),
	subscriptions: z.array(z.object({ channelId: id, channelName: text })),
	favourites: z.array(z.object({ channelId: id, created: date })),
	playlists: z.array(
		z.object({
			playlistId: id.startsWith('local-'),
			title: text,
			created: date,
			updated: date,
			videos: z.array(
				z.object({
					id,
					videoId: id,
					title: text,
					author: text,
					authorId: z.string().max(200),
					thumbnail: imageUrl,
					lengthSeconds: count,
					viewCount: count
				})
			)
		})
	),
	// Missing from versions without categories.
	categories: z.array(categorySchema).default([])
});

export type TransferData = z.output<typeof transferSchema>;

export function serializeTransferData(data: TransferData): string {
	return JSON.stringify({ version: transferVersion, ...data }, function (key, value) {
		// Dates are already strings by the time a replacer sees `value`.
		return this[key] instanceof Date ? this[key].getTime() : value;
	});
}

/** Everything is checked before any of it is used, as it comes from another device. */
export function parseTransferPayload(
	json: string
): { data: TransferData } | { error: 'version' | 'invalid' } {
	if (json.length > maxPayloadBytes) return { error: 'invalid' };
	let payload: unknown;
	try {
		payload = JSON.parse(json);
	} catch {
		return { error: 'invalid' };
	}
	const header = z.object({ version: z.number() }).safeParse(payload);
	if (!header.success) return { error: 'invalid' };
	if (header.data.version !== transferVersion) return { error: 'version' };
	const result = transferSchema.safeParse(payload);
	return result.success ? { data: result.data } : { error: 'invalid' };
}

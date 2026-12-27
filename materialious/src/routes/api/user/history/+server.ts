import { getSequelize } from '#lib/server/database';
import { error } from '@sveltejs/kit';
import z from 'zod';
import { col, literal, Op, where } from 'sequelize';
import { historyOffset, MIN_REMAINING_SECONDS, MIN_WATCHED_SECONDS } from '#lib/watchProgress';
import { HISTORY_CULLING } from '$app/env/private';

const zUserHistory = z.object({
	id: z.string().max(255),
	watched: z.coerce.date(),
	progress: z.number().max(115200),
	lengthSeconds: z.number().max(115200),
	title: z.object({
		cipher: z.string().max(4096),
		nonce: z.string().max(255)
	}),
	author: z.object({
		cipher: z.string().max(4096),
		nonce: z.string().max(255)
	}),
	authorId: z
		.object({
			cipher: z.string().max(255),
			nonce: z.string().max(255)
		})
		.optional(),
	thumbnail: z.object({
		cipher: z.string().max(1000),
		nonce: z.string().max(255)
	}),
	videoId: z.object({
		cipher: z.string().max(255),
		nonce: z.string().max(255)
	})
});

export async function POST({ locals, request }) {
	if (!locals.userId) throw error(401, 'Unauthorized');

	const data = zUserHistory.safeParse(await request.json());

	if (!data.success) throw error(400, 'Invalid request');

	const history = await getSequelize().UserHistoryTable.findOne({
		where: {
			UserId: locals.userId,
			id: data.data.id
		}
	});

	const toStore = {
		watched: data.data.watched,
		lengthSeconds: data.data.lengthSeconds,
		titleCipher: data.data.title.cipher,
		titleNonce: data.data.title.nonce,
		authorCipher: data.data.author.cipher,
		authorNonce: data.data.author.nonce,
		authorIdCipher: data.data.authorId?.cipher ?? null,
		authorIdNonce: data.data.authorId?.nonce ?? null,
		thumbnailCipher: data.data.thumbnail.cipher,
		thumbnailNonce: data.data.thumbnail.nonce,
		videoIdCipher: data.data.videoId.cipher,
		videoIdNonce: data.data.videoId.nonce
	};

	if (history) {
		await history.update(toStore);
	} else {
		await getSequelize().UserHistoryTable.create({
			UserId: locals.userId,
			id: data.data.id,
			progress: data.data.progress,
			...toStore
		});
	}

	// Cull any history older than HISTORY_CULLING days.
	// -1 disables culling, defaults to 365 days.
	const cullingDays = HISTORY_CULLING ? Number(HISTORY_CULLING) : 365;
	if (cullingDays >= 0) {
		const cullingDate = new Date();
		cullingDate.setDate(cullingDate.getDate() - cullingDays);

		// Not awaited so the response isn't delayed, but a failure must be caught:
		// an unhandled rejection terminates the Node process.
		getSequelize()
			.UserHistoryTable.destroy({
				where: {
					UserId: locals.userId,
					watched: {
						[Op.lt]: cullingDate
					}
				}
			})
			.catch((err) => console.error('Failed to cull watch history:', err));
	}

	return new Response();
}

export async function GET({ locals, url }) {
	if (!locals.userId) throw error(401, 'Unauthorized');

	const limit = 100;
	const videoHashes = url.searchParams.get('videoHashes');
	let videoHashesList: string[] = [];

	if (videoHashes) {
		videoHashesList = videoHashes.split(',');
	}

	const whereClause: any = {
		UserId: locals.userId
	};

	if (videoHashesList.length > 0) {
		whereClause.id = { [Op.in]: videoHashesList };
	}

	if (url.searchParams.get('unfinished') === 'true') {
		whereClause.progress = { [Op.gte]: MIN_WATCHED_SECONDS };
		// Same rule as isUnfinished, so pages are full.
		whereClause[Op.and] = where(
			literal(`progress + ${MIN_REMAINING_SECONDS}`),
			Op.lt,
			col('lengthSeconds')
		);
	}

	const history = await getSequelize().UserHistoryTable.findAll({
		where: whereClause,
		limit,
		offset: historyOffset(url.searchParams.get('page'), limit),
		order: [['watched', 'DESC']]
	});

	return Response.json(history);
}

export async function DELETE({ locals }) {
	if (!locals.userId) throw error(401, 'Unauthorized');

	await getSequelize().UserHistoryTable.destroy({
		where: {
			UserId: locals.userId
		}
	});

	return new Response();
}

import { getDownloadSession, SabrStream } from '@materialious/shared/download';
import { error } from '@sveltejs/kit';
import z from 'zod';
import { isOwnBackend } from '#lib/shared/index';
import { assertDownloadEnabled } from '#lib/server/downloadAvailability';

const zFormatsSchema = z.object({
	videoId: z.string().length(11)
});

export async function POST({ request, locals }) {
	assertDownloadEnabled();
	if (isOwnBackend()?.requireAuth && !locals.userId) {
		throw error(401);
	}

	const data = zFormatsSchema.safeParse(await request.json());

	if (!data.success) {
		throw error(400, 'Invalid request');
	}

	try {
		const session = await getDownloadSession(data.data.videoId);
		const video = await session.getInfo(data.data.videoId);
		const sabrStream = new SabrStream(video);

		return Response.json({
			title: sabrStream.getTitle(),
			formats: sabrStream.getFormats().filter((format) => !format.hasText)
		});
	} catch (err) {
		console.error('Failed to fetch video formats:', err);
		throw error(500, 'Failed to fetch video formats');
	}
}

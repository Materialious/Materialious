import { mintPoTokenInJSDOM } from '@materialious/shared/jsdom';
import { error } from '@sveltejs/kit';
import z from 'zod';
import { isOwnBackend } from '#lib/shared/index';

const zPoTokenGenSchema = z.object({
	requestKey: z.string(),
	// The content binding the token is minted for (the video ID).
	contextData: z.string().min(1),
	forceRefresh: z.boolean().default(false)
});

export async function POST({ request, locals }) {
	if (isOwnBackend()?.requireAuth && !locals.userId) {
		throw error(401);
	}

	const data = zPoTokenGenSchema.safeParse(await request.json());

	if (!data.success) {
		throw error(400, 'Invalid request');
	}

	const { requestKey, contextData, forceRefresh } = data.data;

	try {
		return new Response(await mintPoTokenInJSDOM(requestKey, contextData, forceRefresh), {
			status: 200
		});
	} catch (err) {
		console.error('Failed to generate PO token:', err);
		throw error(500, 'Failed to generate PO token');
	}
}

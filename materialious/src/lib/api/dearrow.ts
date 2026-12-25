import { get } from 'svelte/store';
import { fetchErrorHandle } from './invidious/request';
import { deArrowInstanceStore, deArrowThumbnailInstanceStore } from '#lib/store';
import type { DeArrow } from './model';

export async function getDeArrow(videoId: string, fetchOptions?: RequestInit): Promise<DeArrow> {
	const resp = await fetchErrorHandle(
		await fetch(`${get(deArrowInstanceStore)}/api/branding?videoID=${videoId}`, fetchOptions)
	);
	return await resp.json();
}

/** The title and the moment for the thumbnail that DeArrow would show, if it has better ones. */
export function pickDeArrow(deArrow: DeArrow): { title?: string; timestamp?: number } {
	const title = deArrow.titles.find(
		({ locked, votes, original }) => locked || votes > 0 || !original
	);
	const thumbnail = deArrow.thumbnails.find(
		({ timestamp, locked, votes, original }) =>
			timestamp !== null && (locked || votes > 0 || !original)
	);
	return { title: title?.title.replace('>', ''), timestamp: thumbnail?.timestamp ?? undefined };
}

export async function getThumbnailDeArrow(
	videoId: string,
	time: number,
	fetchOptions?: RequestInit
): Promise<string> {
	const resp = await fetchErrorHandle(
		await fetch(
			`${get(deArrowThumbnailInstanceStore)}/api/v1/getThumbnail?videoID=${videoId}&time=${time}`,
			fetchOptions
		)
	);
	return URL.createObjectURL(await resp.blob());
}

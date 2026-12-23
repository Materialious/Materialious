import { SponsorBlock, type Category } from 'sponsorblock-api';
import { get } from 'svelte/store';
import { getPublicEnv } from './env';
import { _ } from './i18n/index';
import { sponsorBlockUrlStore, sponsorBlockUserIDStore } from './store';

export type DraftSegment = {
	startTime: number;
	endTime: number;
	category?: Category;
};

export type SubmittedSegment = {
	UUID: string;
	category: Category;
	segment: [number, number];
};

export type SponsorBlockSubmissionReceipt = {
	videoID: string;
	baseURL: string;
	segments: SubmittedSegment[];
};

export type SponsorBlockVerification = {
	confirmed: string[];
	notFound: string[];
	unavailable: string[];
};

/** Segment categories, with the i18n key used to label each one. */
export const sponsorBlockCategories: { labelKey: string; category: Category }[] = [
	{ labelKey: 'layout.sponsors.sponsor', category: 'sponsor' },
	{ labelKey: 'layout.sponsors.unpaidSelfPromotion', category: 'selfpromo' },
	{ labelKey: 'layout.sponsors.interactionReminder', category: 'interaction' },
	{ labelKey: 'layout.sponsors.intermissionIntroAnimation', category: 'intro' },
	{ labelKey: 'layout.sponsors.credits', category: 'outro' },
	{ labelKey: 'layout.sponsors.preViewRecapHook', category: 'preview' },
	{ labelKey: 'layout.sponsors.tangentJokes', category: 'filler' }
];

/** The configured instance URL, always ending in a slash so paths resolve against it. */
function getSponsorBlockBaseURL(): string {
	const baseURL = get(sponsorBlockUrlStore)?.trim();

	if (!baseURL) {
		throw new Error(get(_)('layout.sponsors.errors.urlNotConfigured'));
	}

	return baseURL.endsWith('/') ? baseURL : `${baseURL}/`;
}

function sponsorBlockUserAgent(): string {
	const version = getPublicEnv('APP_VERSION');
	return version ? `Materialious/${version}` : 'Materialious';
}

/**
 * Generates an identifier compatible with SponsorBlock's user-ID format.
 *
 * Based on:
 * https://github.com/ajayyy/maze-utils/blob/6b1ba69c38d967ef60bf21e153492a769e3449fe/src/setup.ts
 */
export function generateSponsorBlockUserID(length = 36): string {
	if (!globalThis.crypto?.getRandomValues) {
		throw new Error(get(_)('layout.sponsors.errors.secureRandomUnavailable'));
	}

	const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
	const values = new Uint32Array(length);
	globalThis.crypto.getRandomValues(values);

	return Array.from(values, (value) => charset[value % charset.length]).join('');
}

export function getOrCreateSponsorBlockUserID() {
	let userID = get(sponsorBlockUserIDStore)?.trim();

	if (!userID) {
		userID = generateSponsorBlockUserID();
		sponsorBlockUserIDStore.set(userID);
	}

	return userID;
}

export function createSponsorBlockClient(userID = getOrCreateSponsorBlockUserID()): SponsorBlock {
	return new SponsorBlock(userID, {
		baseURL: getSponsorBlockBaseURL(),
		userAgent: 'Materialious'
	});
}

/**
 * Submit directly because sponsorblock-api does not send the video duration
 * or expose the response containing the server-generated segment UUIDs.
 */
export async function submitSponsorBlockSegments(
	videoID: string,
	segments: DraftSegment[],
	videoDuration: number,
	userID = getOrCreateSponsorBlockUserID()
): Promise<SponsorBlockSubmissionReceipt> {
	const baseURL = getSponsorBlockBaseURL();

	if (!Number.isFinite(videoDuration) || videoDuration <= 0) {
		throw new Error(get(_)('layout.sponsors.errors.invalidDuration'));
	}

	if (!segments.length) {
		throw new Error(get(_)('layout.sponsors.errors.noSegments'));
	}

	const url = new URL('api/skipSegments', baseURL);
	const clamp = (time: number) => Math.max(0, Math.min(time, videoDuration));

	const payload = {
		videoID,
		userID,
		videoDuration,
		service: 'YouTube',
		userAgent: sponsorBlockUserAgent(),
		segments: segments.map(({ startTime, endTime, category }) => {
			if (!category) {
				throw new Error(get(_)('layout.sponsors.errors.missingCategory'));
			}

			if (!Number.isFinite(startTime) || !Number.isFinite(endTime)) {
				throw new Error(get(_)('layout.sponsors.errors.invalidTimestamps'));
			}

			const start = clamp(Math.min(startTime, endTime));
			const end = clamp(Math.max(startTime, endTime));

			if (end <= start) {
				throw new Error(get(_)('layout.sponsors.errors.invalidTimestamps'));
			}

			return {
				segment: [start, end],
				category,
				actionType: 'skip',
				description: ''
			};
		})
	};

	const response = await fetch(url, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json'
		},
		body: JSON.stringify(payload)
	});

	if (!response.ok) {
		const message = (await response.text()).trim();

		throw new Error(
			message || get(_)('layout.sponsors.errors.submissionFailed', { status: response.status })
		);
	}

	// Do not treat a successful HTTP status as proof of persistence.
	const invalidReceipt = () => new Error(get(_)('layout.sponsors.errors.invalidReceipt'));
	let submitted: unknown;
	try {
		submitted = await response.json();
	} catch {
		throw invalidReceipt();
	}
	if (
		!Array.isArray(submitted) ||
		submitted.length !== payload.segments.length ||
		!submitted.every(
			(segment) =>
				segment &&
				typeof segment.UUID === 'string' &&
				segment.UUID.length > 0 &&
				typeof segment.category === 'string' &&
				Array.isArray(segment.segment) &&
				segment.segment.length === 2 &&
				segment.segment.every((time: unknown) => typeof time === 'number' && Number.isFinite(time))
		) ||
		new Set(submitted.map((segment) => segment.UUID)).size !== submitted.length
	) {
		throw invalidReceipt();
	}

	return { videoID, baseURL, segments: submitted as SubmittedSegment[] };
}

/**
 * Check a receipt against the same instance that accepted it. This is a read-only
 * check, not a second submission. A missing row is not proof of a specific cause.
 */
export async function verifySponsorBlockSubmission(
	receipt: SponsorBlockSubmissionReceipt
): Promise<SponsorBlockVerification> {
	const result: SponsorBlockVerification = { confirmed: [], notFound: [], unavailable: [] };

	// Individual lookups avoid the API's 10-UUID limit and ambiguous partial results.
	for (const { UUID } of receipt.segments) {
		const url = new URL('api/segmentInfo', receipt.baseURL);
		url.searchParams.set('UUID', UUID);

		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 8000);
		try {
			const response = await fetch(url, {
				headers: { Accept: 'application/json' },
				cache: 'no-store',
				signal: controller.signal
			});

			if (response.status === 400) {
				result.notFound.push(UUID);
			} else if (response.ok) {
				const rows: unknown = await response.json();
				if (
					Array.isArray(rows) &&
					rows.some((row) => row?.UUID === UUID && row.videoID === receipt.videoID)
				) {
					result.confirmed.push(UUID);
				} else {
					result.unavailable.push(UUID);
				}
			} else {
				result.unavailable.push(UUID);
			}
		} catch {
			result.unavailable.push(UUID);
		} finally {
			clearTimeout(timeout);
		}
	}

	return result;
}

export async function getSponsorBlockUsername(client?: SponsorBlock): Promise<string> {
	const sponsorBlock = client ?? createSponsorBlockClient();

	return (await sponsorBlock.getUsername()).trim();
}

/**
 * Workaround for the broken `SponsorBlock#setUsername()` implementation
 * in the `sponsorblock-api` package.
 *
 * The package currently performs `GET /api/setUsername`, but SponsorBlock
 * expects `POST /api/setUsername`.
 */
export async function setSponsorBlockUsername(
	username: string,
	userID = getOrCreateSponsorBlockUserID()
): Promise<string> {
	const trimmedUsername = username.trim();

	if (!trimmedUsername) {
		throw new Error(get(_)('layout.sponsors.errors.emptyUsername'));
	}

	const baseURL = getSponsorBlockBaseURL();

	const url = new URL('api/setUsername', baseURL);

	url.searchParams.set('userID', userID);
	url.searchParams.set('username', trimmedUsername);

	const response = await fetch(url, {
		method: 'POST',
		headers: {
			Accept: '*/*',
			'Content-Type': 'application/json'
		},
		body: JSON.stringify({})
	});

	if (!response.ok) {
		const message = (await response.text()).trim();

		throw new Error(
			message || get(_)('layout.sponsors.errors.usernameUpdateFailed', { status: response.status })
		);
	}

	return trimmedUsername;
}

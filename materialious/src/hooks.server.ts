import { isOwnBackend } from '#lib/shared/index';
import { getSequelize } from '#lib/server/database';
import { runSequelizeMigrations } from '#lib/server/migrations';
import { getSessionCookie, resolveSession, setSessionCookie } from '#lib/server/session';

import {
	DATABASE_CONNECTION_URI,
	COOKIE_SECRET,
	RATE_LIMIT_DISABLED,
	PUBLIC_RATE_LIMIT_DISABLED
} from '$app/env/private';

import { RateLimiter } from 'sveltekit-rate-limiter/server';
import sodium from 'libsodium-wrappers-sumo';

let captchaKey = '';
let captchaSignature = '';
sodium.ready.then(() => {
	captchaKey = sodium.to_base64(sodium.randombytes_buf(32));
	captchaSignature = sodium.to_base64(sodium.randombytes_buf(32));
});

let sequelizeAuthenticated = false;

const strictLimiter = new RateLimiter({
	IP: [10, 'm']
});

const moderateLimiter = new RateLimiter({
	IP: [60, 'm']
});

const relaxedLimiter = new RateLimiter({
	IP: [120, 'm']
});

const sensitiveRoutes = new Set([
	'/api/user/delete',
	'/api/user/2fa',
	'/api/user/2fa/verify',
	'/api/user/create',
	'/api/user/login',
	'/api/user/passwordReset',
	'/api/invidious/login'
]);

// Endpoints that are expensive to serve or reveal whether an account exists.
// The proxy is deliberately absent: video playback sends it many requests per
// second, so a per-IP cap there would break normal viewing.
const moderateRoutes = new Set([
	'/api/captcha',
	'/api/poToken',
	'/api/download',
	'/api/download/formats',
	'/api/user/[userId]/public',
	'/api/user/session'
]);

function isRelaxedRoute(routeId: string): boolean {
	return (
		routeId === '/api/user/quickConnect' ||
		routeId.startsWith('/api/user/quickConnect/') ||
		routeId === '/api/watchParty/[roomId]'
	);
}

async function rateLimited(event: Parameters<typeof strictLimiter.isLimited>[0]) {
	if (RATE_LIMIT_DISABLED || PUBLIC_RATE_LIMIT_DISABLED) return undefined;

	// Match the resolved route so percent-encoded URLs cannot bypass limits.
	const routeId = event.route.id ?? '';
	const limiter = sensitiveRoutes.has(routeId)
		? strictLimiter
		: moderateRoutes.has(routeId)
			? moderateLimiter
			: isRelaxedRoute(routeId)
				? relaxedLimiter
				: undefined;

	if (!limiter || !(await limiter.isLimited(event))) return undefined;

	return new Response(JSON.stringify({ error: 'Too Many Requests' }), {
		status: 429,
		headers: { 'Content-Type': 'application/json' }
	});
}

export async function handle({ event, resolve }) {
	// Rate limits apply whether or not internal auth is enabled.
	const limitedResponse = await rateLimited(event);
	if (limitedResponse) return limitedResponse;

	if (!isOwnBackend()?.internalAuth) {
		return await resolve(event);
	}

	event.locals.captchaKey = captchaKey;
	event.locals.captchaSignature = captchaSignature;

	if (DATABASE_CONNECTION_URI) {
		const sequelize = getSequelize();
		if (!sequelizeAuthenticated) {
			await sequelize.sequelize.sync();
			await sequelize.sequelize.authenticate();
			await runSequelizeMigrations(sequelize.sequelize);
			sequelizeAuthenticated = true;
		}

		if (!COOKIE_SECRET) {
			throw new Error('Cookie secret must be set');
		}

		if (COOKIE_SECRET.length < 16) {
			throw new Error('COOKIE_SECRET must be at least 16 characters long');
		}

		const cookieToken = getSessionCookie(event.cookies);
		if (cookieToken) {
			const session = await resolveSession(cookieToken);
			if (session) {
				event.locals.userId = session.userId;
				event.locals.sessionId = session.sessionId;
				// Keep the cookie lifetime in step with the sliding server expiry.
				if (session.refreshed) setSessionCookie(cookieToken, event.cookies);
			}
		}

		const authorization = event.request.headers.get('authorization');
		if (!event.locals.userId && authorization?.startsWith('Bearer ')) {
			const session = await resolveSession(authorization.slice(7));
			if (session) {
				event.locals.userId = session.userId;
				event.locals.sessionId = session.sessionId;
			}
		}
	}

	return await resolve(event);
}

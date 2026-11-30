import { isOwnBackend } from '#lib/shared/index';
import {
	configuredInstanceHosts,
	upstreamFetch,
	type UpstreamResponse
} from '#lib/server/upstream';

import { WHITELIST_BASE_DOMAIN } from '$app/env/private';

import { error } from '@sveltejs/kit';
import { PUBLIC_PROXY_DISABLED, PUBLIC_REQUIRE_BROWSER_COMPANION } from '$app/env/public';
import { parse as tldParse } from 'tldts';
import { USER_AGENT } from 'bgutils-js/utils';
import sodium from 'libsodium-wrappers-sumo';

const ALLOWED_HEADERS = [
	'Origin',
	'X-Requested-With',
	'Content-Type',
	'Accept',
	'Authorization',
	'X-Invidious-SID',
	'x-goog-visitor-id',
	'x-goog-api-key',
	'x-origin',
	'x-youtube-client-version',
	'x-youtube-client-name',
	'x-goog-api-format-version',
	'x-goog-authuser',
	'x-user-agent',
	'Accept-Language',
	'X-Goog-FieldMask',
	'Range',
	'Referer',
	'Cookie'
].join(', ');

// Only these request headers reach the upstream. Anything else, notably the
// client IP headers a reverse proxy adds (X-Real-IP, Forwarded,
// CF-Connecting-IP, X-Forwarded-*), is dropped so users' addresses are not
// passed on to Google or other upstreams.
const FORWARDED_HEADERS = new Set([
	'accept',
	'accept-language',
	'authorization',
	'content-type',
	'range',
	'if-range',
	'if-none-match',
	'if-modified-since',
	'x-origin',
	'x-user-agent'
]);
const FORWARDED_HEADER_PREFIXES = ['x-goog-', 'x-youtube-'];

function forwardedHeaders(incoming: Headers): Headers {
	const headers = new Headers();
	incoming.forEach((value, name) => {
		const key = name.toLowerCase();
		if (
			FORWARDED_HEADERS.has(key) ||
			FORWARDED_HEADER_PREFIXES.some((prefix) => key.startsWith(prefix))
		) {
			headers.set(key, value);
		}
	});
	return headers;
}

// Exact hosts for YouTube and Google APIs. Both domains have many other
// subdomains (some serving user-controlled content), so they are not allowed
// wholesale.
const builtInHosts: string[] = [
	'youtube.com',
	'www.youtube.com',
	'm.youtube.com',
	'music.youtube.com',
	'consent.youtube.com',
	'suggestqueries-clients6.youtube.com',
	'youtubei.googleapis.com',
	'jnn-pa.googleapis.com'
];

// Base domains whose every subdomain is allowed. Video and image CDN hosts
// are numerous and change constantly, so they cannot be listed one by one.
const builtInBaseDomains: string[] = [
	'ytimg.com',
	'googlevideo.com',
	'returnyoutubedislikeapi.com',
	'ajay.app'
];

// Operator-configured domains may use any port.
const operatorBaseDomains: string[] = [];

if (WHITELIST_BASE_DOMAIN) {
	for (const baseDomain of WHITELIST_BASE_DOMAIN.split(',')) {
		if (baseDomain) operatorBaseDomains.push(baseDomain);
	}
}

const MAX_REDIRECTS = 5;

type ProxyRestrictions = NonNullable<ReturnType<typeof isOwnBackend>>;

function isAllowedTarget(
	url: URL,
	restrictions: ProxyRestrictions,
	userId: string | undefined
): boolean {
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;

	if (configuredInstanceHosts.includes(url.host)) return true;

	// Built-in hosts are only reachable on their scheme's default port, so the
	// proxy can't be pointed at arbitrary services on those hosts.
	if (url.port === '' && builtInHosts.includes(url.hostname)) return true;

	const baseDomain = tldParse(url.hostname).domain;
	if (baseDomain) {
		if (operatorBaseDomains.includes(baseDomain)) return true;
		if (builtInBaseDomains.includes(baseDomain) && url.port === '') return true;
	}

	// allowAnyProxy allows a instance owner to bypass the whitelist.
	// BUT is extremely strict.
	// AND I still don't recommend this.
	return (
		restrictions.allowAnyProxy &&
		restrictions.requireAuth &&
		!restrictions.registrationAllowed &&
		!!userId
	);
}

async function proxyRequest(
	request: Request,
	urlToProxy: string,
	userId: string | undefined = undefined
): Promise<Response> {
	if (PUBLIC_PROXY_DISABLED === 'true' || PUBLIC_REQUIRE_BROWSER_COMPANION === 'true') {
		throw error(404, 'Proxy endpoint disabled');
	}

	const backendRestrictions = isOwnBackend();
	if (!backendRestrictions) {
		throw error(400, 'How did you get here?');
	}

	if (backendRestrictions.requireAuth && !userId) {
		throw error(401, 'Auth required');
	}

	let urlToProxyObj: URL;
	try {
		// SvelteKit already decodes the route parameter. A second decode
		// changes escaped delimiters inside YouTube's signed live URLs.
		urlToProxyObj = new URL(urlToProxy);
	} catch {
		throw error(400, 'Invalid URL');
	}

	if (!isAllowedTarget(urlToProxyObj, backendRestrictions, userId)) {
		throw error(400, 'URL not whitelisted');
	}

	const requestHeaders = forwardedHeaders(request.headers);
	requestHeaders.set('origin', urlToProxyObj.origin);
	requestHeaders.set('user-agent', USER_AGENT);

	const sid = request.headers.get('x-invidious-sid');
	if (sid) {
		if (!/^SID=[^\s;,]+$/.test(sid)) throw error(400, 'Invalid SID');
		requestHeaders.set('cookie', sid);
		requestHeaders.delete('authorization');
	}

	// Redirects are followed by hand so every hop is checked against the
	// whitelist; letting fetch follow them would allow an open redirect on an
	// allowed domain to reach internal services.
	const requestOptions: RequestInit = {
		redirect: 'manual',
		headers: requestHeaders,
		...(request.body ? { duplex: 'half' } : {})
	};

	let body: any = request.body;
	if (body) {
		if (request.headers.has('__is_base64_encoded')) {
			await sodium.ready;
			body = Uint8Array.from(sodium.from_base64(await request.text()));
		} else if (request.method !== 'GET' && request.method !== 'HEAD') {
			body = await request.blob();
		}
	}

	const signal = AbortSignal.timeout(10000);

	const fetchHop = async (
		target: URL,
		method: string,
		requestBody: any
	): Promise<UpstreamResponse> => {
		try {
			return await upstreamFetch(target, {
				...requestOptions,
				method,
				body: requestBody,
				signal
			});
		} catch (err) {
			// Details stay in the server log: echoing connection errors back
			// would let callers probe which hosts and ports are reachable.
			const cause = (err as any)?.cause;
			const detail = cause?.code
				? `${(err as any).toString()} (${cause.code}: ${cause.message})`
				: (err as any).toString();
			console.warn(`Proxy request to ${target.host} failed: ${detail}`);
			throw error(500, 'Upstream request failed');
		}
	};

	let target = urlToProxyObj;
	let method = request.method;
	let response = await fetchHop(target, method, body);

	for (let redirects = 0; ; redirects++) {
		const location = response.headers.get('location');
		if (response.status < 300 || response.status >= 400 || response.status === 304 || !location) {
			break;
		}

		await response.body?.cancel();

		if (sid) throw error(502, 'Unexpected authenticated redirect');
		if (redirects >= MAX_REDIRECTS) throw error(502, 'Too many redirects');

		let next: URL;
		try {
			next = new URL(location, target);
		} catch {
			throw error(502, 'Invalid redirect');
		}

		if (!isAllowedTarget(next, backendRestrictions, userId)) {
			throw error(400, 'Redirect target not whitelisted');
		}

		// Same method rewriting browsers apply when following redirects.
		if (
			response.status === 303 ||
			((response.status === 301 || response.status === 302) && method === 'POST')
		) {
			method = method === 'HEAD' ? 'HEAD' : 'GET';
			body = undefined;
			requestHeaders.delete('content-type');
		}

		// Credentials must not follow a redirect to a different origin.
		if (next.origin !== target.origin) {
			requestHeaders.delete('authorization');
		}

		requestHeaders.set('host', next.host);
		requestHeaders.set('origin', next.origin);
		target = next;
		response = await fetchHop(target, method, body);
	}

	const responseHeaders = new Headers(response.headers);
	responseHeaders.delete('content-encoding');
	responseHeaders.delete('content-length');
	responseHeaders.delete('set-cookie');

	// Upstream content is served from this origin. Without these headers, a
	// whitelisted host that serves user-uploaded files (storage.googleapis.com)
	// could deliver HTML that runs script with access to the user's session and
	// stored encryption keys. Neither header affects fetch(), <video> or <img>.
	responseHeaders.set('Content-Security-Policy', "default-src 'none'; sandbox");
	responseHeaders.set('X-Content-Type-Options', 'nosniff');

	return new Response(response.body, {
		status: response.status,
		headers: responseHeaders
	});
}

export async function GET({ request, params, locals }) {
	return await proxyRequest(request, params.urlToProxy, locals.userId);
}
export async function PATCH({ request, params, locals }) {
	return await proxyRequest(request, params.urlToProxy, locals.userId);
}

export async function DELETE({ request, params, locals }) {
	return await proxyRequest(request, params.urlToProxy, locals.userId);
}

export async function PUT({ request, params, locals }) {
	return await proxyRequest(request, params.urlToProxy, locals.userId);
}

export async function POST({ request, params, locals }) {
	return await proxyRequest(request, params.urlToProxy, locals.userId);
}

export async function OPTIONS({ request }) {
	return new Response('', {
		status: 200,
		headers: new Headers({
			'Access-Control-Allow-Origin': request.headers.get('origin') || '',
			'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, OPTIONS',
			'Access-Control-Allow-Headers': ALLOWED_HEADERS,
			'Access-Control-Max-Age': '86400',
			'Access-Control-Allow-Credentials': 'true'
		})
	});
}

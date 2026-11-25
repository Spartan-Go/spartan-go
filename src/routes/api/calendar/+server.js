import { syncFeed, calendarId } from '#lib/server/calendar.js';
import { inWorkerd } from '#lib/server/runtime.js';

// The root layout prerenders pages; this must stay live, or the calendar
// would be frozen into a static file at build time.
export const prerender = false;

/**
 * Reading the school's feed and turning it into days is the most expensive thing the server does (about 5 ms of CPU
 * for the ~300 KB feed once warm, and more on a cold start; a request on Cloudflare's Free plan gets 10 ms). So on Cloudflare the finished answer is
 * kept in the Cache API of the data centre that made it, for as long as its own Cache-Control says (30 minutes, the
 * same as the CDN on the old host), and only the first request after that pays for the feed. The cache is
 * keyed by the calendar id alone: no cookie, header or other query parameter can make another entry. Only a good
 * answer is kept (a 502 is never cached), and a phone's own "no-cache" is ignored on purpose, or every phone would
 * skip the cache. Outside Cloudflare (vite dev, tests, preview) there is no cache and nothing changes.
 *
 * Requests that arrive while the first one is still working share its answer instead of each reading the feed.
 */
const working = new Map();

/** The cache this request may use, or null. In dev the adapter also fakes `caches`, so the Worker is asked for by name. */
function edgeCache() {
	try {
		return inWorkerd() && typeof caches !== 'undefined'
			? /** @type {any} */ (caches).default
			: null;
	} catch {
		return null;
	}
}

const encoder = new TextEncoder();

/**
 * @param {string} id
 * @param {{ match: Function, put: Function } | null} cache
 * @param {Request} key
 */
async function build(id, cache, key) {
	const r = await syncFeed(id);
	const text = JSON.stringify(r.body);
	const headers = {
		'content-type': 'application/json',
		'content-length': String(encoder.encode(text).byteLength),
		'cache-control': r.cacheControl
	};
	// Only a good answer is kept. Keeping it is never worth failing the request for.
	if (cache && r.status === 200) {
		try {
			await cache.put(key, new Response(text, { status: r.status, headers }));
		} catch {
			/* served this once, not kept */
		}
	}
	return { status: r.status, text, headers };
}

/** Server-side so it dodges CORS and the bot protection on the LCUSD pages. */
/** @type {import('./$types').RequestHandler} */
export async function GET({ url }) {
	const id = calendarId(url.searchParams.get('id') ?? '');
	const cache = edgeCache();
	const key = new Request(`${url.origin}${url.pathname}?id=${id}`);

	if (cache) {
		try {
			const hit = await cache.match(key);
			if (hit) {
				const headers = new Headers(hit.headers);
				headers.set('x-calendar-cache', 'hit');
				return new Response(hit.body, { status: hit.status, headers });
			}
		} catch {
			/* a cache that fails is a cache that missed */
		}
	}

	let job = working.get(id);
	if (!job) {
		job = build(id, cache, key).finally(() => working.delete(id));
		working.set(id, job);
	}
	const r = await job;
	const headers = new Headers(r.headers);
	if (cache) headers.set('x-calendar-cache', 'miss');
	return new Response(r.text, { status: r.status, headers });
}

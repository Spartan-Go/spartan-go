import { syncFeed, calendarId, FRESH_SECONDS } from '#lib/server/calendar.js';
import { inWorkerd } from '#lib/server/runtime.js';

// The root layout prerenders pages; this must stay live, or the calendar
// would be frozen into a static file at build time.
export const prerender = false;

/**
 * Reading the school's feed and turning it into days is the most expensive thing the server does (about 2 to 5 ms of
 * CPU for the ~300 KB feed once warm, more on a cold start; a request on Cloudflare's Free plan gets 10 ms). So on
 * Cloudflare the finished answer is kept in the Cache API of the data centre that made it, and a request almost
 * never pays for the feed:
 *
 *  - for 30 minutes (FRESH_SECONDS, the same as the CDN on the old host) the kept answer is simply returned;
 *  - after that it is still returned at once (marked `stale`), and the feed is read AFTER the response is sent
 *    (Cloudflare's waitUntil), so the request a student is waiting on never carries the cost, and a read that does
 *    not finish (a feed that is down, a cold Worker that runs out of CPU) costs the student nothing: the next
 *    request tries again, and a feed that just failed is left alone for a minute;
 *  - only a data centre that holds no answer at all (the first request there, or none for 3 days) reads the feed
 *    while the student waits. Without `waitUntil` (it is looked up, never assumed) every old answer is treated so.
 *
 * The cache is keyed by the calendar id alone: no cookie, header or other query parameter can make another entry.
 * Only a good answer is kept (a 502 is never cached), and a phone's own "no-cache" is ignored on purpose, or every
 * phone would skip the cache. Outside Cloudflare (vite dev, tests, preview) there is no cache and nothing changes.
 *
 * Requests that arrive while a reading is under way share its answer instead of each reading the feed. A reading
 * ends in at most FEED_TIMEOUT_MS (a feed that never answers is the 502 path like any other failure, and the entry
 * in `working` is let go, so the next request reads again); Cloudflare itself sets no limit on such a request.
 */
const FRESH_MS = FRESH_SECONDS * 1000;
/** How long the cache holds an answer, so a stale one is still there to serve while its renewal runs (3 days: a long weekend). */
const KEEP_SECONDS = 3 * 24 * 60 * 60;
/** The Cache-Control of an answer that is old: whoever holds it asks again soon. */
const STALE_CACHE_CONTROL = 'public, max-age=60';
/** After a failed reading of the feed, a stale answer is served without trying again for this long. */
const RETRY_AFTER_FAILURE_MS = 60 * 1000;
/** The header that says when a kept answer was made (the cache's own Age is not relied on). */
const BUILT = 'x-calendar-built';

/** @type {Map<string, Promise<Built>>} the readings under way, by calendar id */
const working = new Map();
/** @type {Map<string, number>} when the last reading of each calendar failed */
const failedAt = new Map();

/** @typedef {{ status: number, text: string, headers: Record<string, string>, timedOut: boolean }} Built */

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

/**
 * Cloudflare's `waitUntil` (keeps the Worker alive for a job after the response is sent), or null where there is
 * none. The adapter does not hand the request's context to the app, so it is read from `cloudflare:workers`.
 * @returns {Promise<((job: Promise<unknown>) => void) | null>}
 */
async function afterResponse() {
	if (!inWorkerd()) return null;
	try {
		const { waitUntil } = await import('cloudflare:workers');
		return typeof waitUntil === 'function' ? waitUntil : null;
	} catch {
		return null;
	}
}

const encoder = new TextEncoder();

/**
 * Read the feed, make the answer and keep it. Never rejects.
 * @param {string} id
 * @param {{ match: Function, put: Function } | null} cache
 * @param {Request} key
 * @returns {Promise<Built>}
 */
async function build(id, cache, key) {
	const r = await syncFeed(id);
	const text = JSON.stringify(r.body);
	/** @type {Record<string, string>} */
	const headers = {
		'content-type': 'application/json',
		'content-length': String(encoder.encode(text).byteLength),
		'cache-control': r.cacheControl
	};
	if (r.status === 200) failedAt.delete(id);
	else failedAt.set(id, Date.now());
	// Only a good answer is kept. Keeping it is never worth failing the request for.
	if (cache && r.status === 200) {
		try {
			await cache.put(
				key,
				new Response(text, {
					status: r.status,
					// the cache holds it longer than it is fresh; BUILT says how old it is
					headers: {
						...headers,
						'cache-control': `public, max-age=${KEEP_SECONDS}`,
						[BUILT]: String(Date.now())
					}
				})
			);
		} catch {
			/* served this once, not kept */
		}
	}
	return { status: r.status, text, headers, timedOut: r.timedOut === true };
}

/**
 * Start reading the feed for `id`, unless a reading is already under way: that one is shared.
 * @param {string} id
 * @param {{ match: Function, put: Function } | null} cache
 * @param {Request} key
 */
function reading(id, cache, key) {
	let job = working.get(id);
	if (!job) {
		job = build(id, cache, key).finally(() => working.delete(id));
		working.set(id, job);
	}
	return job;
}

/**
 * A kept answer as the student gets it.
 * @param {Response} hit @param {'hit' | 'stale'} state
 */
function fromCache(hit, state) {
	const headers = new Headers(hit.headers);
	headers.delete(BUILT);
	headers.set(
		'cache-control',
		state === 'hit' ? `public, max-age=${FRESH_SECONDS}` : STALE_CACHE_CONTROL
	);
	headers.set('x-calendar-cache', state);
	return new Response(hit.body, { status: hit.status, headers });
}

/**
 * Server-side: a browser page cannot read the district's calendar (CORS), and the server identifies itself
 * as a normal browser because the district's website only answers browsers (see calendar.js).
 */
/** @type {import('./$types').RequestHandler} */
export async function GET({ url }) {
	const id = calendarId(url.searchParams.get('id') ?? '');
	const cache = edgeCache();
	const key = new Request(`${url.origin}${url.pathname}?id=${id}`);

	if (cache) {
		try {
			const hit = await cache.match(key);
			if (hit) {
				const age = Date.now() - Number(hit.headers.get(BUILT));
				if (age >= 0 && age < FRESH_MS) return fromCache(hit, 'hit');
				// Old: serve it now and renew it behind the response, if the Worker can do that.
				const later = await afterResponse();
				if (later) {
					const failed = failedAt.get(id);
					if (
						!working.has(id) &&
						!(failed !== undefined && Date.now() - failed < RETRY_AFTER_FAILURE_MS)
					)
						later(reading(id, cache, key).catch(() => {}));
					return fromCache(hit, 'stale');
				}
			}
		} catch {
			/* a cache that fails is a cache that missed */
		}
	}

	const shared = working.has(id);
	let r = await reading(id, cache, key);
	// A reading that another request started can fail with that request: its client left and the runtime cut off
	// what it was waiting for. Try once for ourselves (requests behind us then share our reading). Not after a
	// timeout: the feed already had its time, and trying again would make everyone who waited, wait twice as long.
	if (shared && r.status !== 200 && !r.timedOut) r = await reading(id, cache, key);
	const headers = new Headers(r.headers);
	if (cache) headers.set('x-calendar-cache', 'miss');
	return new Response(r.text, { status: r.status, headers });
}

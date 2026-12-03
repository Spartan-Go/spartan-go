/**
 * A small answer cache that lives in the memory of one server instance: the Netlify stand-in for Cloudflare's Cache
 * API (the calendar route only needs `match` and `put`). Netlify keeps a function instance warm for a while and then
 * drops it, and starts more instances when many requests arrive at once, so each instance has its own copy and a
 * restart empties it. That is fine: it only saves reading the school's feed again, and the CDN in front keeps the
 * answer too (the calendar's Cache-Control).
 *
 * It copies what the Cache API does that the route relies on: it stores a response by its address, hands back a
 * fresh Response every time (the body can be read again), and forgets an answer when its own `max-age` runs out.
 * It holds at most `max` answers (the oldest goes first), so it cannot grow: the route only keeps the six calendars.
 */

/**
 * @typedef {object} MemoryCache
 * @property {(request: Request) => Promise<Response | undefined>} match
 * @property {(request: Request, response: Response) => Promise<void>} put
 * @property {() => number} size how many answers are held (for tests)
 */

/** @param {string | null} cacheControl the seconds in max-age=N, or null when there is none */
function maxAgeSeconds(cacheControl) {
	const m = /(?:^|[\s,])max-age=(\d+)/i.exec(cacheControl ?? '');
	return m ? Number(m[1]) : null;
}

/**
 * @param {{ max?: number }} [options]
 * @returns {MemoryCache}
 */
export function createMemoryCache({ max = 8 } = {}) {
	/** @type {Map<string, { body: string, status: number, headers: [string, string][], until: number }>} */
	const kept = new Map();
	return {
		async match(request) {
			const key = request.url;
			const e = kept.get(key);
			if (!e) return undefined;
			if (Date.now() >= e.until) {
				kept.delete(key);
				return undefined;
			}
			return new Response(e.body, { status: e.status, headers: e.headers });
		},
		async put(request, response) {
			const key = request.url;
			// Like the Cache API, an answer with no max-age is not kept for later
			const seconds = maxAgeSeconds(response.headers.get('cache-control'));
			if (!seconds) return;
			const body = await response.text();
			kept.delete(key); // a new copy goes to the back of the queue
			kept.set(key, {
				body,
				status: response.status,
				headers: [...response.headers],
				until: Date.now() + seconds * 1000
			});
			while (kept.size > max) kept.delete(/** @type {string} */ (kept.keys().next().value));
		},
		size: () => kept.size
	};
}

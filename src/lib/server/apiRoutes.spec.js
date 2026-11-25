/**
 * The /api routes that are not the usage counters (those are in routes.spec.js): every answer sets its own
 * Cache-Control (Cloudflare Pages' `_headers` file only reaches static files), and the calendar answer is kept
 * in the Worker's cache so only one request in 30 minutes reads the school's feed.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';

beforeEach(() => {
	// no AI key from this machine: nothing here may reach the network
	for (const k of Object.keys(process.env))
		if (/^(ZHIPU|GLM|LLM|XIAOMI|MOONSHOT|KIMI|DASHSCOPE|QWEN)_/i.test(k)) vi.stubEnv(k, '');
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

const VEVENT = (/** @type {string} */ title, /** @type {string} */ day) =>
	`BEGIN:VEVENT\r\nSUMMARY:${title}\r\nDTSTART;VALUE=DATE:${day}\r\nEND:VEVENT\r\n`;
const FEED =
	'BEGIN:VCALENDAR\r\n' +
	VEVENT('Winter Break - No School', '20261221') +
	VEVENT('Minimum Day (1:03pm)', '20261119') +
	'END:VCALENDAR\r\n';

/** The Worker's cache, as the routes see it: `caches.default` with match and put, kept in a map. */
function fakeCaches() {
	/** @type {Map<string, { body: string, status: number, headers: [string, string][] }>} */
	const kept = new Map();
	const calls = { match: 0, put: 0 };
	return {
		kept,
		calls,
		default: {
			async match(/** @type {Request} */ req) {
				calls.match++;
				const e = kept.get(new URL(req.url).href);
				return e ? new Response(e.body, { status: e.status, headers: e.headers }) : undefined;
			},
			async put(/** @type {Request} */ req, /** @type {Response} */ res) {
				calls.put++;
				kept.set(new URL(req.url).href, {
					body: await res.text(),
					status: res.status,
					headers: [...res.headers]
				});
			}
		}
	};
}

/**
 * The feed address is fetched through this. `wait` holds the answer for that long, so requests can overlap.
 * @param {{ status?: number, wait?: number }} [o]
 */
function stubFeed({ status = 200, wait = 0 } = {}) {
	const fetchFn = vi.fn(async () => {
		if (wait) await new Promise((r) => setTimeout(r, wait));
		return new Response(status === 200 ? FEED : 'nope', { status });
	});
	vi.stubGlobal('fetch', fetchFn);
	return fetchFn;
}

/** A fresh copy of the route (it remembers requests in flight) @param {{ worker?: boolean }} [o] */
async function load({ worker = true } = {}) {
	vi.resetModules();
	if (worker) vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
	const mod = await import('../../routes/api/calendar/+server.js');
	/** @param {string} [query] */
	return (query = '?id=3') =>
		mod.GET(/** @type {any} */ ({ url: new URL('https://spartan.test/api/calendar' + query) }));
}

describe('GET /api/calendar in the Worker', () => {
	it('reads the feed once, keeps the answer, and answers the next requests from the cache with the same body and headers', async () => {
		const feed = stubFeed();
		const cache = fakeCaches();
		vi.stubGlobal('caches', cache);
		const get = await load();
		const first = await get();
		expect(first.status).toBe(200);
		expect(first.headers.get('x-calendar-cache')).toBe('miss');
		expect(first.headers.get('cache-control')).toBe('public, max-age=1800');
		expect(first.headers.get('content-type')).toBe('application/json');
		const text = await first.text();
		expect(first.headers.get('content-length')).toBe(String(new TextEncoder().encode(text).length));
		expect(Object.keys(JSON.parse(text))).toEqual(['events', 'overrides', 'notes', 'meta']);
		expect(feed).toHaveBeenCalledTimes(1);
		expect([...cache.kept.keys()]).toEqual(['https://spartan.test/api/calendar?id=3']);

		const second = await get();
		expect(second.status).toBe(200);
		expect(second.headers.get('x-calendar-cache')).toBe('hit');
		expect(second.headers.get('cache-control')).toBe('public, max-age=1800');
		expect(second.headers.get('content-type')).toBe('application/json');
		expect(await second.text()).toBe(text);
		expect(feed).toHaveBeenCalledTimes(1); // nothing more was read
	});

	it('keeps one entry per calendar: other parameters, a made-up id or none at all do not make more', async () => {
		const feed = stubFeed();
		const cache = fakeCaches();
		vi.stubGlobal('caches', cache);
		const get = await load();
		await get('?id=3');
		for (const q of ['?id=3&x=1', '?id=3&cachebust=' + Math.random(), '?x=1&id=3', '?id=3&id=2'])
			expect((await get(q)).headers.get('x-calendar-cache'), q).toBe('hit');
		expect(feed).toHaveBeenCalledTimes(1);
		// no id, an unknown one and one named like part of Object are all calendar 2: one more entry, not many
		for (const q of ['', '?id=', '?id=9', '?id=constructor', '?id=__proto__', '?id=2'])
			await get(q);
		expect(feed).toHaveBeenCalledTimes(2);
		expect([...cache.kept.keys()].sort()).toEqual([
			'https://spartan.test/api/calendar?id=2',
			'https://spartan.test/api/calendar?id=3'
		]);
	});

	it('ignores what the phone sends about caching or who it is: a no-cache request still gets the cached answer', async () => {
		const feed = stubFeed();
		vi.stubGlobal('caches', fakeCaches());
		vi.resetModules();
		vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
		const { GET } = await import('../../routes/api/calendar/+server.js');
		const call = (/** @type {Record<string, string>} */ headers) =>
			GET(
				/** @type {any} */ ({
					url: new URL('https://spartan.test/api/calendar?id=3'),
					request: new Request('https://spartan.test/api/calendar?id=3', { headers })
				})
			);
		await call({});
		const again = await call({ 'cache-control': 'no-cache', pragma: 'no-cache', cookie: 'a=b' });
		expect(again.headers.get('x-calendar-cache')).toBe('hit');
		expect(again.headers.get('set-cookie')).toBeNull();
		expect(feed).toHaveBeenCalledTimes(1);
	});

	it('never keeps a failure: a feed that is down is a 502 with no-store, asked for again next time', async () => {
		const feed = stubFeed({ status: 503 });
		const cache = fakeCaches();
		vi.stubGlobal('caches', cache);
		const get = await load();
		const bad = await get();
		expect(bad.status).toBe(502);
		expect(bad.headers.get('cache-control')).toBe('no-store');
		expect((await bad.json()).meta.error).toBe('HTTP 503');
		expect(cache.calls.put).toBe(0);
		await get();
		expect(feed).toHaveBeenCalledTimes(2);
		// and when it is back, the good answer is kept
		stubFeed();
		expect((await get()).status).toBe(200);
		expect(cache.calls.put).toBe(1);
	});

	it('requests that arrive while the feed is being read share that one reading', async () => {
		const feed = stubFeed({ wait: 30 });
		vi.stubGlobal('caches', fakeCaches());
		const get = await load();
		const answers = await Promise.all(Array.from({ length: 12 }, () => get()));
		expect(feed).toHaveBeenCalledTimes(1);
		const texts = await Promise.all(answers.map((a) => a.text()));
		expect(new Set(texts).size).toBe(1);
		expect(answers.every((a) => a.status === 200)).toBe(true);
	});

	it('a cache that fails is a cache that missed: the answer still comes', async () => {
		const feed = stubFeed();
		vi.stubGlobal('caches', {
			default: {
				match: async () => {
					throw new Error('cache down');
				},
				put: async () => {
					throw new Error('cache down');
				}
			}
		});
		const get = await load();
		const res = await get();
		expect(res.status).toBe(200);
		expect(Object.keys(await res.json())).toContain('events');
		expect(feed).toHaveBeenCalledTimes(1);
	});

	it('a Worker without a cache at all still answers', async () => {
		stubFeed();
		vi.stubGlobal('caches', undefined);
		const res = await (await load())();
		expect(res.status).toBe(200);
		expect(res.headers.get('x-calendar-cache')).toBeNull();
	});
});

describe('GET /api/calendar outside the Worker (vite dev, preview, tests)', () => {
	it('never uses a cache, even when the Cloudflare adapter fakes one for development, and says nothing about it', async () => {
		const feed = stubFeed();
		const cache = fakeCaches();
		vi.stubGlobal('caches', cache);
		const get = await load({ worker: false });
		const a = await get();
		const b = await get();
		expect([a.status, b.status]).toEqual([200, 200]);
		expect(a.headers.get('x-calendar-cache')).toBeNull();
		expect(a.headers.get('cache-control')).toBe('public, max-age=1800');
		expect(a.headers.get('content-type')).toBe('application/json');
		expect(cache.calls).toEqual({ match: 0, put: 0 });
		expect(feed).toHaveBeenCalledTimes(2); // each request reads the feed, as before
	});

	it('works with no caches global at all', async () => {
		stubFeed();
		vi.stubGlobal('caches', undefined);
		expect((await (await load({ worker: false }))()).status).toBe(200);
	});
});

describe('every /api answer sets its own Cache-Control', () => {
	/** @param {unknown} body */
	const jsonPost = (body) =>
		new Request('https://spartan.test/api/x', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: typeof body === 'string' ? body : JSON.stringify(body)
		});

	it('ask: 400 for no question and 503 with no provider are no-store', async () => {
		vi.stubGlobal('fetch', vi.fn());
		const { POST } = await import('../../routes/api/ask/+server.js');
		for (const body of [
			'',
			'{"question":"  "}',
			'not json',
			'{"question":"when is lunch?","facts":"x"}'
		]) {
			const res = await POST(/** @type {any} */ ({ request: jsonPost(body) }));
			expect([400, 503]).toContain(res.status);
			expect(res.headers.get('cache-control'), body).toBe('no-store');
		}
		expect(fetch).not.toHaveBeenCalled();
	});

	it('summary: 400 for no context and 503 with no provider are no-store', async () => {
		vi.stubGlobal('fetch', vi.fn());
		const { POST } = await import('../../routes/api/summary/+server.js');
		for (const body of ['', '{}', 'not json', '{"date":"2026-11-14","dayName":"Saturday"}']) {
			const res = await POST(/** @type {any} */ ({ request: jsonPost(body) }));
			expect([400, 503]).toContain(res.status);
			expect(res.headers.get('cache-control'), body).toBe('no-store');
		}
		expect(fetch).not.toHaveBeenCalled();
	});

	it('the stats answers carry no-store and noindex too (routes.spec.js checks each of them)', async () => {
		const { STATS_HEADERS } = await import('./statsHttp.js');
		expect(STATS_HEADERS['Cache-Control']).toBe('no-store');
		expect(STATS_HEADERS['X-Robots-Tag']).toBe('noindex, nofollow');
	});
});

/**
 * GET /api/calendar as the OLD Netlify site runs it: the same route file, with `#host` pointing at host/netlify.js
 * (the `netlify` project in vite.config.js). The fake runtime is what the Netlify adapter hands every request:
 * `platform.context`, with a `waitUntil` on it (or without one, to see what the route does then). Nothing here talks
 * to Netlify, and nothing may touch Cloudflare's `caches`: that is checked.
 *
 * The Cloudflare version of every one of these is in apiRoutes.spec.js. The rules are the same on both hosts (30 minutes
 * fresh, an old answer is renewed after the response, a failure is never kept, a feed that never answers ends in 8 s);
 * what differs is where the answer is kept (the memory of this function instance) and what happens when nothing can
 * run after the response.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { FEED_TIMEOUT_MS } from './calendar.js';

const T0 = Date.parse('2026-11-24T12:00:00Z');
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

beforeEach(() => {
	for (const k of Object.keys(process.env))
		if (/^(ZHIPU|GLM|LLM|XIAOMI|MOONSHOT|KIMI|DASHSCOPE|QWEN)_/i.test(k)) vi.stubEnv(k, '');
	// Cloudflare's cache must never be used by a Netlify build, even if some global of that name exists
	vi.stubGlobal('caches', {
		default: {
			match: () => {
				throw new Error('the Cache API was used on the Netlify host');
			},
			put: () => {
				throw new Error('the Cache API was used on the Netlify host');
			}
		}
	});
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
	vi.doUnmock('cloudflare:workers');
});

const VEVENT = (/** @type {string} */ title, /** @type {string} */ day) =>
	`BEGIN:VEVENT\r\nSUMMARY:${title}\r\nDTSTART;VALUE=DATE:${day}\r\nEND:VEVENT\r\n`;
const FEED =
	'BEGIN:VCALENDAR\r\n' +
	VEVENT('Winter Break - No School', '20261221') +
	VEVENT('Minimum Day (1:03pm)', '20261119') +
	'END:VCALENDAR\r\n';

/** Only Date is faked, so the stubbed feed's own waits still run. */
const clock = (/** @type {number} */ at) => {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(at);
};

/** @param {{ status?: number, wait?: number, body?: string }} [o] */
function stubFeed({ status = 200, wait = 0, body = FEED } = {}) {
	const fetchFn = vi.fn(async () => {
		if (wait) await new Promise((r) => setTimeout(r, wait));
		return new Response(status === 200 ? body : 'nope', { status });
	});
	vi.stubGlobal('fetch', fetchFn);
	return fetchFn;
}

/** A feed that answers when told to. */
function heldFeed() {
	/** @type {((text: string) => void)[]} */
	const waiting = [];
	const fetchFn = vi.fn(
		() => new Promise((resolve) => waiting.push((text) => resolve(new Response(text))))
	);
	vi.stubGlobal('fetch', fetchFn);
	return { fetchFn, answer: (/** @type {string} */ text) => waiting.shift()?.(text) };
}

/** A feed that takes the request and says nothing, ever. */
const hungFeed = () => {
	const fetchFn = vi.fn(() => new Promise(() => {}));
	vi.stubGlobal('fetch', fetchFn);
	return fetchFn;
};

/**
 * A fresh copy of the route (it remembers requests in flight, and the host file remembers the answers: a new copy is a
 * new function instance). `context`: what the adapter calls platform.context; `null` = no platform at all (vite preview).
 * `later` collects the jobs given to context.waitUntil; `withWaitUntil: false` leaves waitUntil off the context.
 * @param {{ context?: object | null, withWaitUntil?: boolean }} [o]
 */
async function load({ context, withWaitUntil = true } = {}) {
	vi.resetModules();
	/** @type {Promise<unknown>[]} */
	const later = [];
	const ctx =
		context === null
			? undefined
			: (context ?? {
					site: { id: 'site-1' },
					ip: '203.0.113.7',
					...(withWaitUntil
						? { waitUntil: (/** @type {Promise<unknown>} */ job) => later.push(job) }
						: {})
				});
	const mod = await import('../../routes/api/calendar/+server.js');
	/** @param {string} [query] */
	const get = (query = '?id=3') =>
		mod.GET(
			/** @type {any} */ ({
				url: new URL('https://spartan.test/api/calendar' + query),
				platform: ctx ? { context: ctx } : undefined
			})
		);
	return { get, later };
}

describe('GET /api/calendar on Netlify: the answer is kept in the memory of the function', () => {
	it('reads the feed once and answers the next requests from memory, with the same body and headers', async () => {
		const feed = stubFeed();
		const { get } = await load();
		const first = await get();
		expect(first.status).toBe(200);
		expect(first.headers.get('x-calendar-cache')).toBe('miss');
		expect(first.headers.get('cache-control')).toBe('public, max-age=1800');
		expect(first.headers.get('content-type')).toBe('application/json');
		const text = await first.text();
		expect(first.headers.get('content-length')).toBe(String(new TextEncoder().encode(text).length));
		expect(Object.keys(JSON.parse(text))).toEqual(['events', 'overrides', 'notes', 'meta']);
		expect(feed).toHaveBeenCalledTimes(1);

		const second = await get();
		expect(second.status).toBe(200);
		expect(second.headers.get('x-calendar-cache')).toBe('hit');
		expect(second.headers.get('cache-control')).toBe('public, max-age=1800');
		expect(second.headers.get('content-type')).toBe('application/json');
		expect(second.headers.get('x-calendar-built')).toBeNull(); // how old it is stays inside the cache
		expect(await second.text()).toBe(text);
		expect(feed).toHaveBeenCalledTimes(1);
	});

	it('keeps one answer per calendar: other parameters, a made-up id or none at all do not make more', async () => {
		const feed = stubFeed();
		const { get } = await load();
		await get('?id=3');
		for (const q of ['?id=3&x=1', '?id=3&cachebust=' + Math.random(), '?x=1&id=3', '?id=3&id=2'])
			expect((await get(q)).headers.get('x-calendar-cache'), q).toBe('hit');
		expect(feed).toHaveBeenCalledTimes(1);
		// no id, an unknown one and one named like part of Object are all calendar 2
		for (const q of ['', '?id=', '?id=9', '?id=constructor', '?id=__proto__', '?id=2'])
			await get(q);
		expect(feed).toHaveBeenCalledTimes(2);
	});

	it('a new function instance starts empty (the memory is per instance, not shared)', async () => {
		const feed = stubFeed();
		const a = await load();
		await a.get();
		expect((await a.get()).headers.get('x-calendar-cache')).toBe('hit');
		const b = await load(); // another instance of the function
		expect((await b.get()).headers.get('x-calendar-cache')).toBe('miss');
		expect(feed).toHaveBeenCalledTimes(2);
	});

	it('ignores what the phone sends about caching: a no-cache request still gets the kept answer', async () => {
		const feed = stubFeed();
		vi.resetModules();
		const { GET } = await import('../../routes/api/calendar/+server.js');
		const call = (/** @type {Record<string, string>} */ headers) =>
			GET(
				/** @type {any} */ ({
					url: new URL('https://spartan.test/api/calendar?id=3'),
					request: new Request('https://spartan.test/api/calendar?id=3', { headers }),
					platform: { context: {} }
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
		const { get } = await load();
		const bad = await get();
		expect(bad.status).toBe(502);
		expect(bad.headers.get('cache-control')).toBe('no-store');
		expect((await bad.json()).meta.error).toBe('HTTP 503');
		await get();
		expect(feed).toHaveBeenCalledTimes(2);
		stubFeed(); // and when it is back, the good answer is kept
		expect((await get()).status).toBe(200);
		expect((await get()).headers.get('x-calendar-cache')).toBe('hit');
	});

	/** @type {[string, string][]} */
	const NOT_A_CALENDAR = [
		['an HTML page', '<!doctype html><html><body>Just a moment...</body></html>'],
		['an empty body', ''],
		['a calendar with no events', 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n']
	];
	for (const [what, body] of NOT_A_CALENDAR)
		it(`never keeps ${what} that the feed answers with 200: a 502 with no-store`, async () => {
			const feed = stubFeed({ body });
			const { get } = await load();
			const bad = await get();
			expect(bad.status).toBe(502);
			expect(bad.headers.get('cache-control')).toBe('no-store');
			expect((await bad.json()).meta.error).toMatch(
				/^the feed (did not look like a calendar|had no events)$/
			);
			await get();
			expect(feed).toHaveBeenCalledTimes(2); // nothing was kept
		});

	it('requests that arrive while the feed is being read share that one reading', async () => {
		const feed = stubFeed({ wait: 30 });
		const { get } = await load();
		const all = await Promise.all([get(), get(), get(), get()]);
		expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200]);
		expect(feed).toHaveBeenCalledTimes(1);
	});

	it('uses no cache and says nothing about one for a request with no Netlify context (vite preview, a test)', async () => {
		const feed = stubFeed();
		const { get } = await load({ context: null });
		const a = await get();
		const b = await get();
		expect([a.status, b.status]).toEqual([200, 200]);
		expect(a.headers.get('x-calendar-cache')).toBeNull();
		expect(feed).toHaveBeenCalledTimes(2);
	});

	it('keeps an old answer for 3 days to hand out while it is renewed, and forgets it after that: a new reading, not an ancient calendar', async () => {
		clock(T0);
		const feed = stubFeed();
		const { get, later } = await load();
		await get();
		clock(T0 + 3 * DAY - MIN);
		expect((await get()).headers.get('x-calendar-cache')).toBe('stale'); // still there to hand out at once
		await Promise.all(later);
		expect(feed).toHaveBeenCalledTimes(2);

		const other = await load(); // the same, but nobody asks for 3 days and a minute
		clock(T0);
		await other.get();
		clock(T0 + 3 * DAY + MIN);
		expect((await other.get()).headers.get('x-calendar-cache')).toBe('miss');
		expect(other.later).toHaveLength(0); // nothing was served from memory, so nothing was renewed behind it
		expect(feed).toHaveBeenCalledTimes(4);
	});
});

describe('GET /api/calendar on Netlify: an answer older than 30 minutes is renewed after the response (context.waitUntil)', () => {
	it('returns it fresh for 29 minutes, then serves the old answer at once, reads the feed behind the response, and the next request gets the new one', async () => {
		clock(T0);
		const held = heldFeed();
		const { get, later } = await load();
		const firstP = get();
		await vi.waitFor(() => expect(held.fetchFn).toHaveBeenCalledTimes(1));
		held.answer(FEED);
		const first = await firstP;
		const firstText = await first.text();

		clock(T0 + 29 * MIN);
		expect((await get()).headers.get('x-calendar-cache')).toBe('hit');
		expect(held.fetchFn).toHaveBeenCalledTimes(1);
		expect(later).toHaveLength(0);

		clock(T0 + 31 * MIN);
		const stale = await get();
		expect(stale.status).toBe(200);
		expect(stale.headers.get('x-calendar-cache')).toBe('stale');
		expect(stale.headers.get('cache-control')).toBe('public, max-age=60');
		expect(stale.headers.get('x-calendar-built')).toBeNull();
		expect(await stale.text()).toBe(firstText);
		expect(later).toHaveLength(1); // handed to context.waitUntil
		expect(held.fetchFn).toHaveBeenCalledTimes(2);

		// a request that comes while it runs does not start another
		expect((await get()).headers.get('x-calendar-cache')).toBe('stale');
		expect(held.fetchFn).toHaveBeenCalledTimes(2);
		expect(later).toHaveLength(1);

		held.answer(FEED + VEVENT('Snow Day', '20261201'));
		await Promise.all(later);
		const fresh = await get();
		expect(fresh.headers.get('x-calendar-cache')).toBe('hit');
		expect(Object.keys((await fresh.json()).events)).toContain('12/01/2026');
		expect(held.fetchFn).toHaveBeenCalledTimes(2);
	});

	it('a renewal that fails keeps the old answer, and the feed is left alone for a minute', async () => {
		clock(T0);
		stubFeed();
		const { get, later } = await load();
		const firstText = await (await get()).text();

		clock(T0 + 31 * MIN);
		const feed = stubFeed({ status: 503 });
		const a = await get();
		expect([a.status, a.headers.get('x-calendar-cache')]).toEqual([200, 'stale']);
		await Promise.all(later);
		expect(feed).toHaveBeenCalledTimes(1);

		clock(T0 + 31 * MIN + 30 * 1000);
		expect(await (await get()).text()).toBe(firstText);
		expect(feed).toHaveBeenCalledTimes(1); // no new attempt inside the minute

		clock(T0 + 31 * MIN + 61 * 1000);
		await get();
		expect(feed).toHaveBeenCalledTimes(2);
	});

	it('a renewal that gets a page that is not a calendar keeps the old answer too', async () => {
		clock(T0);
		stubFeed();
		const { get, later } = await load();
		const firstText = await (await get()).text();
		clock(T0 + 31 * MIN);
		stubFeed({ body: '<html><body>Access denied</body></html>' });
		await get();
		await Promise.all(later);
		clock(T0 + 31 * MIN + 30 * 1000);
		expect(await (await get()).text()).toBe(firstText);
	});
});

describe('GET /api/calendar on Netlify: when nothing can run after the response (no context.waitUntil)', () => {
	it('an old answer is read again while the student waits, and the new one replaces it', async () => {
		clock(T0);
		const feed = stubFeed();
		const { get } = await load({ withWaitUntil: false });
		await get();
		clock(T0 + 31 * MIN);
		stubFeed({ body: FEED + VEVENT('Snow Day', '20261201') });
		const again = await get();
		expect(again.status).toBe(200);
		expect(again.headers.get('x-calendar-cache')).toBe('miss');
		expect(Object.keys((await again.json()).events)).toContain('12/01/2026');
		expect(feed).toHaveBeenCalledTimes(1); // the first stub; the second one took the renewal
		expect((await get()).headers.get('x-calendar-cache')).toBe('hit');
	});

	it('if the feed cannot be read then, the old answer is still handed out (stale), not an error', async () => {
		clock(T0);
		stubFeed();
		const { get } = await load({ withWaitUntil: false });
		const firstText = await (await get()).text();
		clock(T0 + 31 * MIN);
		const feed = stubFeed({ status: 503 });
		const a = await get();
		expect([a.status, a.headers.get('x-calendar-cache')]).toEqual([200, 'stale']);
		expect(a.headers.get('cache-control')).toBe('public, max-age=60');
		expect(await a.text()).toBe(firstText);
		expect(feed).toHaveBeenCalledTimes(1);
	});

	it('and the feed is then left alone for a minute: the next requests get the old answer without waiting', async () => {
		clock(T0);
		stubFeed();
		const { get } = await load({ withWaitUntil: false });
		const firstText = await (await get()).text();
		clock(T0 + 31 * MIN);
		const feed = stubFeed({ status: 503 });
		await get();
		clock(T0 + 31 * MIN + 20 * 1000);
		const b = await get();
		expect([b.status, b.headers.get('x-calendar-cache')]).toEqual([200, 'stale']);
		expect(await b.text()).toBe(firstText);
		expect(feed).toHaveBeenCalledTimes(1);
		clock(T0 + 31 * MIN + 61 * 1000);
		await get();
		expect(feed).toHaveBeenCalledTimes(2);
	});

	it('a request that comes while a reading is under way gets the old answer at once and does not wait for it', async () => {
		clock(T0);
		stubFeed();
		const { get } = await load({ withWaitUntil: false });
		await get();
		clock(T0 + 31 * MIN);
		const held = heldFeed();
		const slow = get(); // starts the renewal and waits for it
		await vi.waitFor(() => expect(held.fetchFn).toHaveBeenCalledTimes(1));
		const quick = await get(); // does not wait
		expect(quick.headers.get('x-calendar-cache')).toBe('stale');
		expect(held.fetchFn).toHaveBeenCalledTimes(1);
		held.answer(FEED);
		expect((await slow).headers.get('x-calendar-cache')).toBe('miss');
	});

	it('with no old answer at all, a feed that is down is a 502 (there is nothing to hand out)', async () => {
		stubFeed({ status: 503 });
		const { get } = await load({ withWaitUntil: false });
		const res = await get();
		expect(res.status).toBe(502);
		expect(res.headers.get('cache-control')).toBe('no-store');
	});
});

describe('GET /api/calendar on Netlify: a feed that never answers (the same 8 seconds as on Cloudflare)', () => {
	const timers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
	/** @param {Promise<Response> | Response} p */
	function watch(p) {
		const w = /** @type {{ done: boolean, res: Response | null }} */ ({ done: false, res: null });
		Promise.resolve(p).then((r) => {
			w.done = true;
			w.res = r;
		});
		return w;
	}

	it('ends in a 502 within FEED_TIMEOUT_MS, keeps nothing, and a healthy feed works the next time', async () => {
		expect(FEED_TIMEOUT_MS).toBe(8000);
		timers();
		vi.setSystemTime(T0);
		const feed = hungFeed();
		const { get } = await load();
		const first = watch(get());
		await vi.advanceTimersByTimeAsync(FEED_TIMEOUT_MS - 1);
		expect(first.done).toBe(false);
		await vi.advanceTimersByTimeAsync(2);
		expect(first.done).toBe(true);
		expect(first.res?.status).toBe(502);
		expect(first.res?.headers.get('cache-control')).toBe('no-store');
		expect((await /** @type {Response} */ (first.res).json()).meta.error).toMatch(
			/did not answer within/
		);
		stubFeed();
		const second = await get();
		expect([second.status, second.headers.get('x-calendar-cache')]).toEqual([200, 'miss']);
		expect(feed).toHaveBeenCalledTimes(1);
	});

	it('a hung renewal behind a kept answer ends too, and the old answer keeps being served', async () => {
		timers();
		vi.setSystemTime(T0);
		stubFeed();
		const { get, later } = await load();
		const firstText = await (await get()).text();
		vi.setSystemTime(T0 + 31 * MIN);
		const feed = hungFeed();
		expect((await get()).headers.get('x-calendar-cache')).toBe('stale');
		expect(later).toHaveLength(1);
		let ended = false;
		later[0].then(() => (ended = true));
		await vi.advanceTimersByTimeAsync(FEED_TIMEOUT_MS - 1);
		expect(ended).toBe(false);
		await vi.advanceTimersByTimeAsync(2);
		expect(ended).toBe(true); // the job given to waitUntil ends, so the function is not held for it
		expect(await (await get()).text()).toBe(firstText);
		expect(feed).toHaveBeenCalledTimes(1);
	});

	it('with no waitUntil, a hung renewal ends in 8 s and the old answer is handed out', async () => {
		timers();
		vi.setSystemTime(T0);
		stubFeed();
		const { get } = await load({ withWaitUntil: false });
		const firstText = await (await get()).text();
		vi.setSystemTime(T0 + 31 * MIN);
		hungFeed();
		const w = watch(get());
		await vi.advanceTimersByTimeAsync(FEED_TIMEOUT_MS - 1);
		expect(w.done).toBe(false);
		await vi.advanceTimersByTimeAsync(2);
		expect(w.done).toBe(true);
		expect([w.res?.status, w.res?.headers.get('x-calendar-cache')]).toEqual([200, 'stale']);
		expect(await /** @type {Response} */ (w.res).text()).toBe(firstText);
	});
});

describe('GET /api/calendar on Netlify touches nothing of Cloudflare', () => {
	it('never asks for cloudflare:workers, even where a Cloudflare-looking global exists', async () => {
		const factory = vi.fn(() => ({ env: {}, waitUntil: () => {} }));
		vi.doMock('cloudflare:workers', factory);
		vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
		stubFeed();
		const { get } = await load();
		await get();
		clock(T0 + 40 * MIN);
		await get(); // an old answer: the renewal is where cloudflare:workers would have been asked for waitUntil
		expect(factory).not.toHaveBeenCalled();
	});
});

/**
 * The /api routes that are not the usage counters (those are in routes.spec.js): every answer sets its own
 * Cache-Control (Cloudflare Pages' `_headers` file only reaches static files), and the calendar answer is kept
 * in the Worker's cache so a request almost never reads the school's feed: it is renewed after the response once
 * it is 30 minutes old.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { FEED_TIMEOUT_MS } from './calendar.js';

beforeEach(() => {
	// no AI key from this machine: nothing here may reach the network
	for (const k of Object.keys(process.env))
		if (/^(ZHIPU|GLM|LLM|XIAOMI|MOONSHOT|KIMI|DASHSCOPE|QWEN)_/i.test(k)) vi.stubEnv(k, '');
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
 * The feed address is fetched through this. `wait` holds the answer for that long, so requests can overlap;
 * `body` is what a 200 carries (the real feed by default).
 * @param {{ status?: number, wait?: number, body?: string }} [o]
 */
function stubFeed({ status = 200, wait = 0, body = FEED } = {}) {
	const fetchFn = vi.fn(async () => {
		if (wait) await new Promise((r) => setTimeout(r, wait));
		return new Response(status === 200 ? body : 'nope', { status });
	});
	vi.stubGlobal('fetch', fetchFn);
	return fetchFn;
}

/**
 * A fresh copy of the route (it remembers requests in flight).
 * `waitUntil`: what `cloudflare:workers` offers for work after the response; null = the module has none, and
 * leaving it out = the module cannot be loaded at all (Node).
 * @param {{ worker?: boolean, waitUntil?: ((job: Promise<unknown>) => void) | null }} [o]
 */
async function load({ worker = true, waitUntil } = {}) {
	vi.resetModules();
	if (worker) vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
	if (waitUntil !== undefined)
		vi.doMock('cloudflare:workers', () => (waitUntil ? { env: {}, waitUntil } : { env: {} }));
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

	// What a bot check or an error page does: answers 200 and sends something that is not a calendar.
	/** @type {[string, string][]} */
	const NOT_A_CALENDAR = [
		['an HTML page', '<!doctype html><html><body>Just a moment...</body></html>'],
		['an empty body', ''],
		['binary junk', String.fromCharCode(...Array.from({ length: 500 }, (_, i) => (i * 37) % 256))],
		['a calendar with no events', 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n']
	];
	for (const [what, body] of NOT_A_CALENDAR)
		it(`never keeps ${what} that the feed answers with 200: a 502 with no-store, asked for again next time`, async () => {
			const feed = stubFeed({ body });
			const cache = fakeCaches();
			vi.stubGlobal('caches', cache);
			const get = await load();
			const bad = await get();
			expect(bad.status).toBe(502);
			expect(bad.headers.get('cache-control')).toBe('no-store');
			const answer = await bad.json();
			expect(answer.meta.error).toMatch(/^the feed (did not look like a calendar|had no events)$/);
			expect(answer.events).toEqual({});
			expect(cache.calls.put).toBe(0);
			expect(cache.kept.size).toBe(0);
			await get();
			expect(feed).toHaveBeenCalledTimes(2); // nothing was kept, so the feed is asked again
			stubFeed();
			const good = await get(); // and when the feed is a calendar again, it is kept
			expect(good.status).toBe(200);
			expect(Object.keys((await good.json()).events)).toContain('12/21/2026');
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

describe('GET /api/calendar: an answer older than 30 minutes is renewed after the response', () => {
	const T0 = Date.parse('2026-11-24T12:00:00Z');
	const MIN = 60 * 1000;
	/** Only Date is faked, so the stubbed feed's own waits still run. */
	const clock = (/** @type {number} */ at) => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(at);
	};
	/** A feed that answers when told to, so a test can look at the world while a reading is still under way. */
	function heldFeed() {
		/** @type {((text: string) => void)[]} */
		const waiting = [];
		const fetchFn = vi.fn(
			() => new Promise((resolve) => waiting.push((text) => resolve(new Response(text))))
		);
		vi.stubGlobal('fetch', fetchFn);
		return { fetchFn, answer: (/** @type {string} */ text) => waiting.shift()?.(text) };
	}

	it('keeps an answer for 3 days, says how old it is only inside the cache, and returns it fresh for 30 minutes', async () => {
		clock(T0);
		const feed = stubFeed();
		const cache = fakeCaches();
		vi.stubGlobal('caches', cache);
		/** @type {Promise<unknown>[]} */
		const later = [];
		const get = await load({ waitUntil: (job) => later.push(job) });
		await (await get()).text();
		const kept = [...cache.kept.values()][0];
		const keptHeaders = Object.fromEntries(kept.headers);
		expect(keptHeaders['cache-control']).toBe('public, max-age=259200');
		expect(keptHeaders['x-calendar-built']).toBe(String(T0));

		clock(T0 + 29 * MIN);
		const hit = await get();
		expect(hit.headers.get('x-calendar-cache')).toBe('hit');
		expect(hit.headers.get('cache-control')).toBe('public, max-age=1800');
		expect(hit.headers.get('x-calendar-built')).toBeNull();
		expect(feed).toHaveBeenCalledTimes(1);
		expect(later).toHaveLength(0);
	});

	it('serves the old answer at once, reads the feed behind the response, and the next request gets the new answer', async () => {
		clock(T0);
		const held = heldFeed();
		const cache = fakeCaches();
		vi.stubGlobal('caches', cache);
		/** @type {Promise<unknown>[]} */
		const later = [];
		const get = await load({ waitUntil: (job) => later.push(job) });
		const firstP = get(); // nothing is kept yet: this one has to wait for the feed
		await vi.waitFor(() => expect(held.fetchFn).toHaveBeenCalledTimes(1));
		held.answer(FEED);
		const first = await firstP;
		const firstText = await first.text();
		expect(first.headers.get('x-calendar-cache')).toBe('miss');

		clock(T0 + 31 * MIN);
		const stale = await get(); // returns while the feed has not been asked for an answer
		expect(stale.status).toBe(200);
		expect(stale.headers.get('x-calendar-cache')).toBe('stale');
		expect(stale.headers.get('cache-control')).toBe('public, max-age=60');
		expect(stale.headers.get('x-calendar-built')).toBeNull();
		expect(await stale.text()).toBe(firstText);
		expect(later).toHaveLength(1);
		expect(held.fetchFn).toHaveBeenCalledTimes(2); // the renewal is under way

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
		const cache = fakeCaches();
		vi.stubGlobal('caches', cache);
		/** @type {Promise<unknown>[]} */
		const later = [];
		const get = await load({ waitUntil: (job) => later.push(job) });
		stubFeed();
		const firstText = await (await get()).text();

		clock(T0 + 31 * MIN);
		const feed = stubFeed({ status: 503 });
		const a = await get();
		expect([a.status, a.headers.get('x-calendar-cache')]).toEqual([200, 'stale']);
		await Promise.all(later);
		expect(feed).toHaveBeenCalledTimes(1);
		expect(cache.calls.put).toBe(1); // the failure was not kept

		clock(T0 + 31 * MIN + 30 * 1000);
		const b = await get();
		expect(await b.text()).toBe(firstText); // still the old answer
		expect(feed).toHaveBeenCalledTimes(1); // no new attempt inside the minute

		clock(T0 + 31 * MIN + 61 * 1000);
		await get();
		expect(feed).toHaveBeenCalledTimes(2);
	});

	it('a renewal that gets a page that is not a calendar keeps the old answer too, and nothing replaces it', async () => {
		clock(T0);
		const cache = fakeCaches();
		vi.stubGlobal('caches', cache);
		/** @type {Promise<unknown>[]} */
		const later = [];
		const get = await load({ waitUntil: (job) => later.push(job) });
		stubFeed();
		const firstText = await (await get()).text();

		clock(T0 + 31 * MIN);
		const feed = stubFeed({ body: '<html><body>Access denied</body></html>' });
		const a = await get();
		expect([a.status, a.headers.get('x-calendar-cache')]).toEqual([200, 'stale']);
		await Promise.all(later);
		expect(feed).toHaveBeenCalledTimes(1);
		expect(cache.calls.put).toBe(1); // the page was not kept

		clock(T0 + 31 * MIN + 30 * 1000);
		const b = await get();
		expect(await b.text()).toBe(firstText); // still the calendar, not an empty one
		expect(feed).toHaveBeenCalledTimes(1);
	});

	it('where the Worker cannot work after a response, an old answer is read again while the student waits', async () => {
		for (const waitUntil of [null, undefined]) {
			clock(T0);
			const feed = stubFeed();
			vi.stubGlobal('caches', fakeCaches());
			const get = await load({ waitUntil });
			await get();
			clock(T0 + 31 * MIN);
			const again = await get();
			expect(again.headers.get('x-calendar-cache')).toBe('miss');
			expect(feed).toHaveBeenCalledTimes(2);
		}
	});

	it('an entry with no age on it counts as old', async () => {
		clock(T0);
		const feed = stubFeed();
		const cache = fakeCaches();
		vi.stubGlobal('caches', cache);
		/** @type {Promise<unknown>[]} */
		const later = [];
		const get = await load({ waitUntil: (job) => later.push(job) });
		await get();
		const entry = [...cache.kept.values()][0];
		entry.headers = entry.headers.filter(([k]) => k !== 'x-calendar-built');
		const res = await get();
		expect(res.headers.get('x-calendar-cache')).toBe('stale');
		await Promise.all(later);
		expect(feed).toHaveBeenCalledTimes(2);
	});
});

describe('GET /api/calendar: an entry whose age cannot be believed counts as old', () => {
	const T0 = Date.parse('2026-11-24T12:00:00Z');
	const MIN = 60 * 1000;

	it('an entry stamped in the future (a wrong clock, a damaged stamp) is renewed, not kept fresh for ever', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(T0);
		const feed = stubFeed();
		const cache = fakeCaches();
		vi.stubGlobal('caches', cache);
		/** @type {Promise<unknown>[]} */
		const later = [];
		const get = await load({ waitUntil: (job) => later.push(job) });
		await get();
		const entry = [...cache.kept.values()][0];
		// the stamp says it was made an hour from now: a negative age must not pass for "less than 30 minutes"
		entry.headers = entry.headers.map(([k, v]) => [
			k,
			k === 'x-calendar-built' ? String(T0 + 60 * MIN) : v
		]);
		const res = await get();
		expect(res.headers.get('x-calendar-cache')).toBe('stale');
		await Promise.all(later);
		expect(feed).toHaveBeenCalledTimes(2); // it was read again behind the response
	});
});

describe('GET /api/calendar: a feed that never answers (Cloudflare sets no limit on a request of its own)', () => {
	const T0 = Date.parse('2026-11-24T12:00:00Z');
	const MIN = 60 * 1000;
	const clock = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
	/** A feed that takes the request and says nothing, ever (and ignores the abort signal, to be strict). */
	const hungFeed = () => {
		const fetchFn = vi.fn(() => new Promise(() => {}));
		vi.stubGlobal('fetch', fetchFn);
		return fetchFn;
	};
	/** Says whether a request has finished, without waiting for it. @param {Promise<Response> | Response} p */
	function watch(p) {
		const w = /** @type {{ done: boolean, res: Response | null }} */ ({ done: false, res: null });
		Promise.resolve(p).then((r) => {
			w.done = true;
			w.res = r;
		});
		return w;
	}

	it('the first request ends in the 502 path within the time allowed, and the next one, once the feed is healthy, succeeds', async () => {
		clock();
		vi.setSystemTime(T0);
		const feed = hungFeed();
		const cache = fakeCaches();
		vi.stubGlobal('caches', cache);
		const get = await load();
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
		expect(cache.calls.put).toBe(0); // a failure is never kept

		stubFeed(); // the feed is back
		const second = await get();
		expect(second.status).toBe(200);
		expect(second.headers.get('x-calendar-cache')).toBe('miss');
		expect(feed).toHaveBeenCalledTimes(1); // the hung one was not asked again; the healthy stub took the second
		expect(cache.calls.put).toBe(1);
	});

	it('requests that joined the hung reading end together at the same moment, and none of them waits a second time', async () => {
		clock();
		vi.setSystemTime(T0);
		const feed = hungFeed();
		vi.stubGlobal('caches', fakeCaches());
		const get = await load();
		const first = watch(get());
		await vi.advanceTimersByTimeAsync(3000);
		const joiners = [watch(get()), watch(get()), watch(get())];
		await vi.advanceTimersByTimeAsync(FEED_TIMEOUT_MS - 3000 + 1);
		expect([first, ...joiners].map((w) => w.done)).toEqual([true, true, true, true]);
		expect([first, ...joiners].map((w) => w.res?.status)).toEqual([502, 502, 502, 502]);
		expect(feed).toHaveBeenCalledTimes(1); // one reading, shared; no second try after a timeout
		await vi.advanceTimersByTimeAsync(FEED_TIMEOUT_MS * 2);
		expect(feed).toHaveBeenCalledTimes(1); // and nothing is still running in the background
	});

	it('a hung renewal behind a kept answer ends too, the old answer keeps being served, and the feed is asked again after a minute', async () => {
		clock();
		vi.setSystemTime(T0);
		const cache = fakeCaches();
		vi.stubGlobal('caches', cache);
		/** @type {Promise<unknown>[]} */
		const later = [];
		const get = await load({ waitUntil: (job) => later.push(job) });
		stubFeed();
		const firstText = await (await get()).text();

		vi.setSystemTime(T0 + 31 * MIN);
		const feed = hungFeed();
		const stale = await get();
		expect(stale.headers.get('x-calendar-cache')).toBe('stale');
		expect(later).toHaveLength(1);
		expect(feed).toHaveBeenCalledTimes(1);
		let ended = false;
		later[0].then(() => (ended = true));
		await vi.advanceTimersByTimeAsync(FEED_TIMEOUT_MS - 1);
		expect(ended).toBe(false);
		await vi.advanceTimersByTimeAsync(2);
		expect(ended).toBe(true); // the job waitUntil was given ends, so the Worker is not held for it
		expect(await (await get()).text()).toBe(firstText); // still the old answer
		expect(feed).toHaveBeenCalledTimes(1); // and left alone for a minute

		vi.setSystemTime(T0 + 31 * MIN + FEED_TIMEOUT_MS + 61 * 1000);
		stubFeed();
		await get(); // stale: starts a renewal (the shared reading was let go, so nothing blocks it)
		expect(later).toHaveLength(2);
		await Promise.all(later);
		expect((await get()).headers.get('x-calendar-cache')).toBe('hit');
	});
});

describe('GET /api/calendar: a reading that another request started and lost', () => {
	it('requests that were waiting on it read the feed again for themselves, once between them', async () => {
		vi.stubGlobal('caches', fakeCaches());
		let calls = 0;
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				calls++;
				await new Promise((r) => setTimeout(r, 20));
				// the first reading is cut off, as when the client that started it leaves; later ones work
				if (calls === 1) throw new Error('The operation was aborted');
				return new Response(FEED);
			})
		);
		const get = await load();
		const answers = await Promise.all([get(), get(), get(), get()]);
		expect(answers.map((a) => a.status)).toEqual([502, 200, 200, 200]);
		expect(calls).toBe(2); // one more reading, shared by the three that waited
	});

	it('does not read again for a failure it started itself (a feed that is down is one request)', async () => {
		vi.stubGlobal('caches', fakeCaches());
		const feed = stubFeed({ status: 503, wait: 20 });
		const get = await load();
		const answers = await Promise.all([get()]);
		expect(answers[0].status).toBe(502);
		expect(feed).toHaveBeenCalledTimes(1);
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

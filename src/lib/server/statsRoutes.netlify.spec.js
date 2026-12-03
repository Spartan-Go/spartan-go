/**
 * The three /api/stats endpoints as the OLD Netlify site runs them: the same route files, with `#host` pointing at
 * host/netlify.js (the `netlify` project in vite.config.js), a fake Netlify request (`platform.context`) and a fake
 * `@netlify/blobs`. Nothing here talks to Netlify. The Cloudflare version of this is in routes.spec.js; the PRIVACY rules
 * are the same on both hosts, and these tests are where that is shown for Netlify:
 *
 *  - counting ships OFF: nothing is read or kept unless STATS_ENABLED is exactly "1";
 *  - the dashboard needs STATS_KEY, at least 16 characters, in the x-stats-key header;
 *  - what is kept is counters only: no address, no user agent, no header, no body, no per-device record;
 *  - the counters go to Netlify Blobs on a Netlify request, never to files, and never to Cloudflare's D1.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MAX_BODY_BYTES } from '#lib/stats/stats-shared.js';

const KEY = 'dev-dashboard-key'; // 17 characters: a key must be at least 16

/** @type {string[]} */
const dirs = [];
async function tmp() {
	const d = await mkdtemp(path.join(tmpdir(), 'spartan-netlify-routes-'));
	dirs.push(d);
	return d;
}
afterEach(async () => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.doUnmock('@netlify/blobs');
	vi.doUnmock('cloudflare:workers');
	vi.restoreAllMocks();
	while (dirs.length)
		await rm(/** @type {string} */ (dirs.pop()), { recursive: true, force: true });
});

/**
 * A stand-in for `getStore` from @netlify/blobs: one in-memory store with the calls the app uses, a conditional write
 * (onlyIfNew / onlyIfMatch, like Netlify's), and a log of how it was opened.
 * @param {{ failWith?: Error, alwaysLoseTheRace?: boolean }} [o]
 */
function fakeBlobs({ failWith, alwaysLoseTheRace = false } = {}) {
	/** @type {Map<string, { data: unknown, etag: string }>} */
	const m = new Map();
	let n = 0;
	/** @type {{ name: string, consistency: string }[]} */
	const opened = [];
	const store = {
		async getWithMetadata(/** @type {string} */ k) {
			const e = m.get(k);
			return e ? { data: JSON.parse(JSON.stringify(e.data)), etag: e.etag, metadata: {} } : null;
		},
		async get(/** @type {string} */ k) {
			const e = m.get(k);
			return e ? JSON.parse(JSON.stringify(e.data)) : null;
		},
		async setJSON(/** @type {string} */ k, /** @type {unknown} */ v, /** @type {any} */ o = {}) {
			const e = m.get(k);
			if (
				alwaysLoseTheRace ||
				(o.onlyIfNew && e) ||
				(o.onlyIfMatch !== undefined && e?.etag !== o.onlyIfMatch)
			)
				return { modified: false };
			m.set(k, { data: JSON.parse(JSON.stringify(v)), etag: 'e' + ++n });
			return { modified: true };
		},
		async list({ prefix = '' } = {}) {
			return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
		},
		async delete(/** @type {string} */ k) {
			m.delete(k);
		}
	};
	const getStore = vi.fn((/** @type {{ name: string, consistency: string }} */ opts) => {
		opened.push(opts);
		if (failWith) throw failWith;
		return store;
	});
	return { getStore, m, opened };
}

/**
 * Fresh route modules (they keep a store in memory), a fake Blobs and a folder for the file store.
 * @param {{ enabled?: boolean | string, key?: string, blobs?: ReturnType<typeof fakeBlobs> }} [o]
 */
async function load({ enabled = true, key = KEY, blobs = fakeBlobs() } = {}) {
	vi.resetModules();
	const root = path.join(await tmp(), 'stats');
	vi.stubEnv('STATS_DEV_DIR', root);
	vi.stubEnv('STATS_ENABLED', enabled === true ? '1' : enabled === false ? '' : enabled);
	vi.stubEnv('STATS_KEY', key);
	vi.doMock('@netlify/blobs', () => ({ getStore: blobs.getStore }));
	const d1 = vi.fn(() => ({ env: {} }));
	vi.doMock('cloudflare:workers', d1);
	const ping = await import('../../routes/api/stats/ping/+server.js');
	const config = await import('../../routes/api/stats/config/+server.js');
	const summary = await import('../../routes/api/stats/summary/+server.js');
	return { root, blobs, d1, ping, config, summary };
}

/** What the Netlify adapter hands every request. */
const netlify = () => ({ context: { site: { id: 'site-1' }, ip: '203.0.113.9', waitUntil() {} } });

const good = () => ({
	v: '2.2',
	first: true,
	band: '912',
	lunch: 'auto',
	p0: false,
	h24: false,
	nav: 'top',
	theme: 'system',
	accent: 'blue',
	wallpaper: false,
	notify: false,
	ondevice: false,
	asks: { instant: 1 }
});

/** @param {unknown} body @param {Record<string, string>} [headers] */
const post = (body, headers = {}) =>
	new Request('https://spartan-go.netlify.app/api/stats/ping', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', ...headers },
		body: typeof body === 'string' ? body : JSON.stringify(body)
	});
/** @param {string} [key] */
const get = (key) =>
	new Request('https://spartan-go.netlify.app/api/stats/summary', {
		headers: key === undefined ? {} : { 'x-stats-key': key }
	});

/** @param {Map<string, { data: unknown }>} m the whole store as one string */
const everything = (m) => JSON.stringify([...m.entries()]);

describe('counting ships OFF on Netlify', () => {
	it('with STATS_ENABLED unset, empty, or anything but exactly "1": config says off, a ping is a 204 and nothing is opened, read or kept', async () => {
		for (const enabled of [false, '0', 'true', 'yes', ' 1', '1 ', 'on']) {
			const { ping, config, blobs, root } = await load({ enabled });
			const c = await config.GET(/** @type {any} */ ({}));
			expect(await c.json(), String(enabled)).toEqual({ enabled: false });
			const res = await ping.POST(
				/** @type {any} */ ({ request: post(good()), platform: netlify() })
			);
			expect(res.status, String(enabled)).toBe(204);
			expect(blobs.getStore, String(enabled)).not.toHaveBeenCalled();
			expect(blobs.m.size).toBe(0);
			await expect(readdir(root)).rejects.toThrow(); // and no file either
		}
	});

	it('with counting off, a ping that is not even valid gets the same empty 204 and is not looked at', async () => {
		const { ping, blobs } = await load({ enabled: false });
		for (const body of ['not json', '{}', JSON.stringify({ ...good(), band: 'x'.repeat(5000) })]) {
			const res = await ping.POST(
				/** @type {any} */ ({ request: post(body), platform: netlify() })
			);
			expect(res.status).toBe(204);
		}
		expect(blobs.getStore).not.toHaveBeenCalled();
	});

	it('with counting on, config says so (and only that), and the answer is never cached, indexed, or shared with another site', async () => {
		const { config } = await load();
		const res = await config.GET(/** @type {any} */ ({}));
		expect(await res.json()).toEqual({ enabled: true });
		expect(res.headers.get('cache-control')).toBe('no-store');
		expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
		expect(res.headers.get('access-control-allow-origin')).toBeNull();
	});
});

describe('POST /api/stats/ping on Netlify: counters only, in Netlify Blobs', () => {
	it('with counting on: 204, and the day gets one more tally in the store named "stats", never in a file', async () => {
		const { ping, blobs, root } = await load();
		const res = await ping.POST(
			/** @type {any} */ ({ request: post(good()), platform: netlify() })
		);
		expect(res.status).toBe(204);
		expect(res.headers.get('cache-control')).toBe('no-store');
		expect(blobs.opened.every((o) => o.name === 'stats')).toBe(true);
		const keys = [...blobs.m.keys()].sort();
		expect(keys.some((k) => /^daily\/\d{4}-\d{2}-\d{2}\/[0-7]$/.test(k))).toBe(true);
		expect(keys.some((k) => /^totals\/[0-7]$/.test(k))).toBe(true); // first: true
		expect(keys.every((k) => /^(daily\/[\d-]+\/\d|totals\/\d|classes|teachers)$/.test(k))).toBe(
			true
		);
		await expect(readdir(root)).rejects.toThrow(); // the file store was never made
	});

	it('keeps no address, user agent, header or body anywhere: only counters', async () => {
		const { ping, blobs } = await load();
		const request = post(
			{ ...good(), classes: ['Algebra 1'] },
			{
				'user-agent': 'SecretBrowser/9.9 (zq-device-model)',
				'x-forwarded-for': '203.0.113.77',
				'x-nf-client-connection-ip': '203.0.113.78',
				cookie: 'session=zq-cookie',
				referer: 'https://example.test/zq-referrer',
				'accept-language': 'zz-ZZ'
			}
		);
		const res = await ping.POST(
			/** @type {any} */ ({
				request,
				platform: netlify(),
				getClientAddress: () => '203.0.113.79'
			})
		);
		expect(res.status).toBe(204);
		const text = everything(blobs.m);
		for (const needle of [
			'SecretBrowser',
			'zq-device-model',
			'203.0.113',
			'zq-cookie',
			'zq-referrer',
			'zz-ZZ',
			'site-1',
			'Algebra' // the opted-in name is only a key in a map of counts, lowercased
		])
			expect(text).not.toContain(needle);
		expect(text).toContain('algebra 1');
		// no list of pings: the number of entries does not grow with the number of pings
		const before = blobs.m.size;
		for (let i = 0; i < 12; i++)
			await ping.POST(
				/** @type {any} */ ({ request: post({ ...good(), first: false }), platform: netlify() })
			);
		expect(blobs.m.size).toBeLessThanOrEqual(before + 8); // at most the 8 parts of the day
	});

	it('refuses an invalid ping with a 400 that repeats nothing, and a body one byte over 2 KB with a 413, and stores nothing', async () => {
		const { ping, blobs } = await load();
		const bad = await ping.POST(
			/** @type {any} */ ({ request: post({ ...good(), band: 'zq-secret' }), platform: netlify() })
		);
		expect(bad.status).toBe(400);
		expect(await bad.text()).not.toContain('zq-secret');
		const notJson = await ping.POST(
			/** @type {any} */ ({ request: post('not json'), platform: netlify() })
		);
		expect(notJson.status).toBe(400);
		const big = await ping.POST(
			/** @type {any} */ ({ request: post(' '.repeat(MAX_BODY_BYTES + 1)), platform: netlify() })
		);
		expect(big.status).toBe(413);
		expect(blobs.m.size).toBe(0);
	});

	it('a burst of 30 pings at once loses none (the bell): the day parts add up to 30', async () => {
		const { ping, summary, blobs } = await load();
		const results = await Promise.all(
			Array.from({ length: 30 }, () =>
				ping.POST(
					/** @type {any} */ ({ request: post({ ...good(), first: false }), platform: netlify() })
				)
			)
		);
		expect(results.map((r) => r.status)).toEqual(Array(30).fill(204));
		let total = 0;
		for (const [k, v] of blobs.m)
			if (k.startsWith('daily/')) total += /** @type {any} */ (v.data).pings;
		expect(total).toBe(30);
		expect(
			(await summary.GET(/** @type {any} */ ({ request: get(KEY), platform: netlify() }))).status
		).toBe(200);
	});

	it('a request with no Netlify context (vite preview) counts into files, as before, and Blobs is never opened', async () => {
		const { ping, blobs, root } = await load();
		const res = await ping.POST(/** @type {any} */ ({ request: post(good()) }));
		expect(res.status).toBe(204);
		expect(blobs.getStore).not.toHaveBeenCalled();
		expect((await readdir(root)).length).toBeGreaterThan(0);
	});

	it('if Blobs is not available (no Netlify environment), the ping fails with a 500 and the log names only the kind of error; nothing is written to disk', async () => {
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		const boom = Object.assign(new Error('secret-detail: the site id is zq-site'), {
			name: 'MissingBlobsEnvironmentError'
		});
		const { ping, summary, root } = await load({ blobs: fakeBlobs({ failWith: boom }) });
		const res = await ping.POST(
			/** @type {any} */ ({
				request: post(
					{ ...good(), classes: ['Algebra 1'] },
					{
						'user-agent': 'SecretBrowser/9.9 (zq-device-model)',
						'x-forwarded-for': '203.0.113.77',
						'x-nf-client-connection-ip': '203.0.113.78'
					}
				),
				platform: netlify(),
				getClientAddress: () => '203.0.113.79'
			})
		);
		expect(res.status).toBe(500);
		expect(await res.text()).not.toContain('zq-site');
		const dash = await summary.GET(/** @type {any} */ ({ request: get(KEY), platform: netlify() }));
		expect(dash.status).toBe(500);
		expect(await dash.json()).toEqual({ error: 'unavailable' });
		const logged = err.mock.calls.map((c) => c.join(' ')).join('\n');
		expect(logged).toContain('MissingBlobsEnvironmentError');
		expect(logged).not.toContain('zq-site');
		expect(logged).not.toContain('Algebra');
		for (const needle of ['SecretBrowser', 'zq-device-model', '203.0.113', 'secret-detail'])
			expect(logged).not.toContain(needle);
		await expect(readdir(root)).rejects.toThrow();
	});

	it('a counter that stays busy is a 500 (the phone asks again later), not a lost count that looks saved', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { ping } = await load({ blobs: fakeBlobs({ alwaysLoseTheRace: true }) });
		const res = await ping.POST(
			/** @type {any} */ ({ request: post(good()), platform: netlify() })
		);
		expect(res.status).toBe(500);
	}, 60_000);
});

describe('GET /api/stats/summary on Netlify: the dashboard', () => {
	it('is a plain 401 without the key, with a wrong key, with a key that is too short and with no key set: all look the same', async () => {
		const { summary } = await load();
		/** @type {Set<string>} */
		const seen = new Set();
		for (const k of [undefined, '', 'wrong-key-wrong-key', 'short']) {
			const res = await summary.GET(/** @type {any} */ ({ request: get(k), platform: netlify() }));
			expect(res.status).toBe(401);
			seen.add(await res.text());
		}
		const tooShort = await load({ key: 'tooshort-key' }); // 12 characters
		const res = await tooShort.summary.GET(
			/** @type {any} */ ({ request: get('tooshort-key'), platform: netlify() })
		);
		expect(res.status).toBe(401);
		seen.add(await res.text());
		const unset = await load({ key: '' });
		const res2 = await unset.summary.GET(
			/** @type {any} */ ({ request: get(''), platform: netlify() })
		);
		expect(res2.status).toBe(401);
		seen.add(await res2.text());
		expect(seen.size).toBe(1);
	});

	it('reads the key only from the x-stats-key header, never the URL', async () => {
		const { summary } = await load();
		const res = await summary.GET(
			/** @type {any} */ ({
				request: new Request(`https://spartan-go.netlify.app/api/stats/summary?key=${KEY}`),
				platform: netlify()
			})
		);
		expect(res.status).toBe(401);
	});

	it('gives the right key the totals counted through Blobs, with or without counting on', async () => {
		const blobs = fakeBlobs();
		const on = await load({ blobs });
		for (let i = 0; i < 5; i++)
			await on.ping.POST(
				/** @type {any} */ ({ request: post({ ...good(), first: i < 2 }), platform: netlify() })
			);
		const live = await on.summary.GET(
			/** @type {any} */ ({ request: get(KEY), platform: netlify() })
		);
		expect(live.status).toBe(200);
		expect(live.headers.get('cache-control')).toBe('no-store');
		expect(live.headers.get('x-robots-tag')).toBe('noindex, nofollow');
		expect(live.headers.get('access-control-allow-origin')).toBeNull();
		const s = await live.json();
		expect(s.collecting).toBe(true);
		// today is not a complete day, so it is not in the series, but the counters are in Blobs
		let total = 0;
		for (const [k, v] of blobs.m)
			if (k.startsWith('daily/')) total += /** @type {any} */ (v.data).pings;
		expect(total).toBe(5);

		// counting turned off: the stored totals can still be read with the key, and nothing new is counted
		const off = await load({ enabled: false, blobs });
		const after = await off.summary.GET(
			/** @type {any} */ ({ request: get(KEY), platform: netlify() })
		);
		expect(after.status).toBe(200);
		expect((await after.json()).collecting).toBe(false);
		await off.ping.POST(/** @type {any} */ ({ request: post(good()), platform: netlify() }));
		let total2 = 0;
		for (const [k, v] of blobs.m)
			if (k.startsWith('daily/')) total2 += /** @type {any} */ (v.data).pings;
		expect(total2).toBe(5);
	});

	it('says in the server log, once and never in an answer, that a key is too short', async () => {
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { summary } = await load({ key: 'tooshort-key' });
		for (let i = 0; i < 3; i++) {
			const res = await summary.GET(
				/** @type {any} */ ({ request: get('tooshort-key'), platform: netlify() })
			);
			expect(await res.text()).not.toMatch(/short|character/i);
		}
		expect(err.mock.calls.filter((c) => /shorter than 16/.test(String(c[0])))).toHaveLength(1);
	});
});

describe('the Netlify host never reaches for Cloudflare', () => {
	it('no counter call asks for cloudflare:workers (D1), whether counting is on or off', async () => {
		for (const enabled of [true, false]) {
			const { ping, config, summary, d1 } = await load({ enabled });
			await config.GET(/** @type {any} */ ({}));
			await ping.POST(/** @type {any} */ ({ request: post(good()), platform: netlify() }));
			await summary.GET(/** @type {any} */ ({ request: get(KEY), platform: netlify() }));
			expect(d1).not.toHaveBeenCalled();
		}
	});
});

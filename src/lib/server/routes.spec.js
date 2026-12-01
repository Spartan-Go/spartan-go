/**
 * The three /api/stats endpoints, called the way SvelteKit calls them, against a folder of files (and, at the end,
 * inside the Worker's world against a D1 stand-in): what each says with collection off and on, what a ping may be,
 * what is kept (counters only) and what never is (the address, the user agent, the body), who may read the summary,
 * and what happens when the project has no database.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createD1Fake } from './d1Fake.js';
import { mkdtemp, rm, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MAX_BODY_BYTES } from '#lib/stats/stats-shared.js';

/** @type {string[]} */
const dirs = [];
async function tmp() {
	const d = await mkdtemp(path.join(tmpdir(), 'spartan-routes-'));
	dirs.push(d);
	return d;
}

/** Fresh route modules (they keep a store in memory) pointed at a new folder. */
const KEY = 'dev-dashboard-key'; // 17 characters: a key must be at least 16
async function load({ enabled = true, key = KEY, dir = '' } = {}) {
	vi.resetModules();
	const root = dir || path.join(await tmp(), 'stats');
	vi.stubEnv('STATS_DEV_DIR', root);
	vi.stubEnv('STATS_ENABLED', enabled ? '1' : '');
	vi.stubEnv('STATS_KEY', key);
	const ping = await import('../../routes/api/stats/ping/+server.js');
	const config = await import('../../routes/api/stats/config/+server.js');
	const summary = await import('../../routes/api/stats/summary/+server.js');
	return { root, ping, config, summary };
}

afterEach(async () => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.doUnmock('cloudflare:workers');
	vi.useRealTimers();
	vi.restoreAllMocks();
	while (dirs.length)
		await rm(/** @type {string} */ (dirs.pop()), { recursive: true, force: true });
});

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
	new Request('http://localhost/api/stats/ping', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', ...headers },
		body: typeof body === 'string' ? body : JSON.stringify(body)
	});

/** @param {string} [key] */
const get = (key) =>
	new Request('http://localhost/api/stats/summary', {
		headers: key === undefined ? {} : { 'x-stats-key': key }
	});

/** @param {string} dir the text of every file under it */
async function allText(dir) {
	/** @type {string[]} */
	const out = [];
	/** @param {string} d */
	const walk = async (d) => {
		for (const e of await readdir(d, { withFileTypes: true })) {
			const full = path.join(d, e.name);
			if (e.isDirectory()) await walk(full);
			else out.push(e.name + '\n' + (await readFile(full, 'utf8')));
		}
	};
	await walk(dir);
	return out.join('\n');
}

/** @param {Response} res */
const noCors = (res) =>
	expect([...res.headers.keys()].filter((h) => h.startsWith('access-control-'))).toEqual([]);

describe('GET /api/stats/config', () => {
	it('says collection is off unless STATS_ENABLED is "1"', async () => {
		const off = await load({ enabled: false });
		const res = await off.config.GET(/** @type {any} */ ({}));
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ enabled: false });
		for (const v of ['0', 'true', 'yes']) {
			vi.stubEnv('STATS_ENABLED', v);
			expect(await (await off.config.GET(/** @type {any} */ ({}))).json()).toEqual({
				enabled: false
			});
		}
		vi.stubEnv('STATS_ENABLED', '1');
		expect(await (await off.config.GET(/** @type {any} */ ({}))).json()).toEqual({ enabled: true });
	});

	it('is never cached, never indexed, never shared with another site, and says nothing else', async () => {
		const { config } = await load();
		const res = await config.GET(/** @type {any} */ ({}));
		expect(res.headers.get('cache-control')).toBe('no-store');
		expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
		noCors(res);
		expect(Object.keys(await res.json())).toEqual(['enabled']);
	});
});

describe('POST /api/stats/ping', () => {
	it('with collection off: 204, and nothing is read, checked or stored, whatever was sent', async () => {
		const { ping, root } = await load({ enabled: false });
		for (const body of [good(), { junk: true }, 'not json', '', 'x'.repeat(5000)]) {
			const res = await ping.POST(/** @type {any} */ ({ request: post(body) }));
			expect(res.status).toBe(204);
			expect(await res.text()).toBe('');
			expect(res.headers.get('cache-control')).toBe('no-store');
		}
		await expect(readdir(root)).rejects.toThrow(); // not even the folder was made
	});

	it('with collection on: 204, and the day gets one more tally', async () => {
		const { ping, root } = await load();
		const res = await ping.POST(/** @type {any} */ ({ request: post(good()) }));
		expect(res.status).toBe(204);
		expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
		noCors(res);
		const files = (await readdir(root, { recursive: true })).map(String).sort();
		expect(files).toEqual([
			'daily',
			expect.stringMatching(/^daily\/\d{4}-\d{2}-\d{2}$/),
			expect.stringMatching(/^daily\/\d{4}-\d{2}-\d{2}\/[0-7]\.json$/),
			'totals',
			expect.stringMatching(/^totals\/[0-7]\.json$/)
		]);
	});

	it('refuses an invalid ping with a 400 that repeats nothing and stores nothing', async () => {
		const { ping, root } = await load();
		const secret = 'zq-secret-17';
		for (const body of [
			{ ...good(), [secret]: 1 },
			{ ...good(), band: secret },
			{ ...good(), asks: { [secret]: 1 } },
			[1, 2],
			'null',
			'{"v":',
			'',
			secret
		]) {
			const res = await ping.POST(/** @type {any} */ ({ request: post(body) }));
			expect(res.status).toBe(400);
			expect(await res.text()).not.toContain(secret);
			noCors(res);
		}
		await expect(readdir(root)).rejects.toThrow();
	});

	it('takes a body of exactly 2 KB and refuses one byte more with a 413', async () => {
		const { ping } = await load();
		const base = JSON.stringify(good());
		const exact = base + ' '.repeat(MAX_BODY_BYTES - base.length);
		expect(exact.length).toBe(2048);
		expect((await ping.POST(/** @type {any} */ ({ request: post(exact) }))).status).toBe(204);
		expect((await ping.POST(/** @type {any} */ ({ request: post(exact + ' ') }))).status).toBe(413);
		// A declared size over the limit is refused before the body is read.
		const lying = post(good(), { 'content-length': '999999' });
		expect((await ping.POST(/** @type {any} */ ({ request: lying }))).status).toBe(413);
		// Counted in bytes, not characters: 700 three-byte letters is over 2 KB.
		const wide = JSON.stringify({ ...good(), v: '€'.repeat(700) });
		expect((await ping.POST(/** @type {any} */ ({ request: post(wide) }))).status).toBe(413);
	});

	it('keeps no address, user agent, header or body anywhere: only counters', async () => {
		const { ping, root } = await load();
		const request = post(
			{ ...good(), classes: ['Algebra 1'] },
			{
				'user-agent': 'SecretBrowser/9.9 (zq-device-model)',
				'x-forwarded-for': '203.0.113.77',
				'cf-connecting-ip': '203.0.113.78',
				cookie: 'session=zq-cookie',
				referer: 'https://example.test/zq-referrer',
				'accept-language': 'zz-ZZ'
			}
		);
		const res = await ping.POST(
			/** @type {any} */ ({ request, getClientAddress: () => '203.0.113.79' })
		);
		expect(res.status).toBe(204);
		const text = await allText(root);
		for (const needle of [
			'SecretBrowser',
			'zq-device-model',
			'203.0.113',
			'zq-cookie',
			'zq-referrer',
			'zz-ZZ',
			'Algebra'
		])
			expect(text).not.toContain(needle);
		expect(text).toContain('algebra 1'); // the opted-in name is only a key in a map of counts, lowercased
	});

	it('logs nothing for good pings and only the kind of error for a failed save', async () => {
		const info = vi.spyOn(console, 'log').mockImplementation(() => {});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		const ok = await load();
		await ok.ping.POST(
			/** @type {any} */ ({ request: post({ ...good(), classes: ['Algebra 1'] }) })
		);
		expect(info).not.toHaveBeenCalled();
		expect(warn).not.toHaveBeenCalled();
		expect(err).not.toHaveBeenCalled();

		// A file where the folder should be: every write fails.
		const blocked = path.join(await tmp(), 'in-the-way');
		await writeFile(blocked, 'x');
		const bad = await load({ dir: blocked });
		const res = await bad.ping.POST(
			/** @type {any} */ ({
				request: post({ ...good(), classes: ['Algebra 1'] }, { 'x-forwarded-for': '203.0.113.5' })
			})
		);
		expect(res.status).toBe(500);
		expect(await res.text()).toBe('Not accepted');
		expect(err).toHaveBeenCalledTimes(1);
		expect(String(err.mock.calls[0][0])).toMatch(/^stats: could not save a count \(\w+\)$/);
		expect(JSON.stringify(err.mock.calls)).not.toMatch(/algebra|203\.0\.113|dev-dashboard-key/i);
	});
});

describe('GET /api/stats/summary', () => {
	/** @param {Response | Promise<Response>} input */
	const settle = async (input) => {
		const res = await input;
		return { status: res.status, body: await res.text(), headers: [...res.headers].sort() };
	};

	it('is a plain 401 without the key, with a wrong key, with a key that is too short and with no key set: all look the same', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const setKey = await load();
		const unset = await load({ key: '' });
		// The key is read from the environment on each request, so say which it is before each group.
		vi.stubEnv('STATS_KEY', KEY);
		const none = await settle(setKey.summary.GET(/** @type {any} */ ({ request: get() })));
		const wrong = await settle(setKey.summary.GET(/** @type {any} */ ({ request: get('wrong') })));
		vi.stubEnv('STATS_KEY', 'devkey'); // set, and typed exactly, but too short to be a key
		const tooShort = await settle(
			setKey.summary.GET(/** @type {any} */ ({ request: get('devkey') }))
		);
		vi.stubEnv('STATS_KEY', '');
		const unsetWithHeader = await settle(
			unset.summary.GET(/** @type {any} */ ({ request: get(KEY) }))
		);
		const unsetEmpty = await settle(unset.summary.GET(/** @type {any} */ ({ request: get('') })));
		vi.stubEnv('STATS_KEY', undefined); // not set at all
		const missing = await settle(unset.summary.GET(/** @type {any} */ ({ request: get(KEY) })));
		expect(process.env.STATS_KEY).toBeUndefined();
		expect(missing).toEqual(none);
		expect(none.status).toBe(401);
		expect(none.body).toBe('{"error":"unauthorized"}');
		expect(wrong).toEqual(none);
		expect(tooShort).toEqual(none);
		expect(unsetWithHeader).toEqual(none);
		expect(unsetEmpty).toEqual(none);
		expect(none.headers).toContainEqual(['cache-control', 'no-store']);
		expect(none.headers).toContainEqual(['x-robots-tag', 'noindex, nofollow']);
		expect(none.headers.filter(([h]) => h.startsWith('access-control-'))).toEqual([]);
	});

	it('says in the server log, once and never in an answer, that a key is too short', async () => {
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { summary } = await load({ key: 'devkey' });
		for (let i = 0; i < 3; i++) await summary.GET(/** @type {any} */ ({ request: get('devkey') }));
		expect(err).toHaveBeenCalledTimes(1);
		expect(String(err.mock.calls[0][0])).toBe(
			'stats: STATS_KEY is shorter than 16 characters, so the dashboard stays closed'
		);
		expect(JSON.stringify(err.mock.calls)).not.toContain('devkey ');
		// A key that is not set at all is not worth a line: that is the normal state while counting is off.
		err.mockClear();
		const unset = await load({ key: '' });
		await unset.summary.GET(/** @type {any} */ ({ request: get('x') }));
		expect(err).not.toHaveBeenCalled();
	});

	it('reads the key only from the x-stats-key header, never the URL', async () => {
		const { summary } = await load();
		const request = new Request(`http://localhost/api/stats/summary?key=${KEY}&x-stats-key=${KEY}`);
		expect((await summary.GET(/** @type {any} */ ({ request }))).status).toBe(401);
	});

	it('answers a wrong key at once, with no wait: a flood of guesses holds nothing open', async () => {
		// With setTimeout stopped, any sleep in the route would hang these calls forever.
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const { summary } = await load();
		const answers = await Promise.all(
			Array.from({ length: 200 }, (_, i) =>
				summary.GET(/** @type {any} */ ({ request: get('guess-number-' + i) }))
			)
		);
		expect(answers.every((r) => r.status === 401)).toBe(true);
		expect((await summary.GET(/** @type {any} */ ({ request: get(KEY) }))).status).toBe(200);
	});

	it('gives the summary to the right key, with or without collection on, for complete days only', async () => {
		for (const enabled of [true, false]) {
			const { ping, summary } = await load({ enabled: true });
			vi.useFakeTimers({ toFake: ['Date'] });
			vi.setSystemTime(new Date('2026-11-13T20:00:00Z')); // yesterday in Los Angeles
			for (let i = 0; i < 6; i++)
				await ping.POST(
					/** @type {any} */ ({
						request: post({ ...good(), classes: ['Algebra 1', 'Ceramics'].slice(0, i ? 1 : 2) })
					})
				);
			vi.setSystemTime(new Date('2026-11-14T20:00:00Z'));
			// One more count today: it is in the counters, and not in the summary.
			await ping.POST(/** @type {any} */ ({ request: post({ ...good(), band: '78' }) }));
			vi.stubEnv('STATS_ENABLED', enabled ? '1' : '');
			const res = await summary.GET(/** @type {any} */ ({ request: get(KEY) }));
			expect(res.status).toBe(200);
			expect(res.headers.get('cache-control')).toBe('no-store');
			expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
			noCors(res);
			const j = await res.json();
			expect(j.collecting).toBe(enabled);
			expect(j.today).toBe('2026-11-14');
			expect(j.through).toBe('2026-11-13');
			expect(j.installs).toBe(6);
			expect(j.daily).toHaveLength(30);
			expect(j.daily.at(-1)).toEqual({ date: '2026-11-13', pings: 6 });
			expect(j.latest7.pings).toBe(6);
			expect(j.latest7.band).toEqual({ 912: 6 });
			// 6 phones share "algebra 1" (shown); one shared "ceramics" (never shown, and not even counted in the summary).
			expect(j.classes.shown).toEqual([{ name: 'algebra 1', count: 6 }]);
			expect(j.classes.someHidden).toBe(true);
			expect(JSON.stringify(j)).not.toContain('ceramics');
			vi.useRealTimers();
		}
	});

	it('answers 500 with nothing but a short message if the counters cannot be read', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const blocked = path.join(await tmp(), 'in-the-way');
		await writeFile(blocked, 'x'); // a file where the folder should be: reads fail with ENOTDIR
		const { summary } = await load({ dir: blocked });
		const res = await summary.GET(/** @type {any} */ ({ request: get(KEY) }));
		expect(res.status).toBe(500);
		expect(await res.json()).toEqual({ error: 'unavailable' });
	});
});

describe('in the Worker (Cloudflare), with and without the database', () => {
	/**
	 * The routes inside the Worker's world: navigator says so, and `cloudflare:workers` holds this environment.
	 * @param {Record<string, unknown>} env
	 * @param {{ enabled?: boolean }} [o]
	 */
	async function inWorker(env, { enabled = true } = {}) {
		vi.resetModules();
		vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
		const read = vi.fn(() => env);
		vi.doMock('cloudflare:workers', () => ({
			get env() {
				return read();
			}
		}));
		vi.stubEnv('STATS_DEV_DIR', path.join(await tmp(), 'must-stay-empty'));
		vi.stubEnv('STATS_ENABLED', enabled ? '1' : '');
		vi.stubEnv('STATS_KEY', KEY);
		return {
			read,
			ping: await import('../../routes/api/stats/ping/+server.js'),
			config: await import('../../routes/api/stats/config/+server.js'),
			summary: await import('../../routes/api/stats/summary/+server.js')
		};
	}

	it('counting on but no STATS_DB: every stats endpoint answers a plain 503 and the log says why in one line', async () => {
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { ping, config, summary } = await inWorker({});
		const answers = [
			await ping.POST(/** @type {any} */ ({ request: post(good()) })),
			await config.GET(/** @type {any} */ ({})),
			await summary.GET(/** @type {any} */ ({ request: get(KEY) }))
		];
		expect(answers.map((r) => r.status)).toEqual([503, 503, 503]);
		expect(await answers[0].text()).toBe('Unavailable');
		expect(await answers[1].json()).toEqual({ error: 'unavailable' });
		expect(await answers[2].json()).toEqual({ error: 'unavailable' });
		for (const r of answers) {
			expect(r.headers.get('cache-control')).toBe('no-store');
			expect(r.headers.get('x-robots-tag')).toBe('noindex, nofollow');
			noCors(r);
		}
		expect(err).toHaveBeenCalledTimes(3);
		for (const [line] of err.mock.calls) {
			expect(String(line)).toBe(
				'stats: no STATS_DB database is bound to this project, so the counters cannot be used (answering 503)'
			);
		}
		expect(JSON.stringify(err.mock.calls)).not.toContain(KEY);
	});

	it('a wrong dashboard key is still a plain 401 when there is no database (it never learns about the setup)', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { summary } = await inWorker({});
		expect((await summary.GET(/** @type {any} */ ({ request: get('wrong') }))).status).toBe(401);
		expect((await summary.GET(/** @type {any} */ ({ request: get() }))).status).toBe(401);
	});

	it('counting off: nothing touches the environment or the database, whatever is bound', async () => {
		const fake = createD1Fake();
		const { ping, config, read } = await inWorker({ STATS_DB: fake.db }, { enabled: false });
		const quiet = await inWorker({}, { enabled: false }); // not even a missing binding is looked at
		for (const w of [{ ping, config, read }, quiet]) {
			const c = await w.config.GET(/** @type {any} */ ({}));
			expect(c.status).toBe(200);
			expect(await c.json()).toEqual({ enabled: false });
			const p = await w.ping.POST(/** @type {any} */ ({ request: post(good()) }));
			expect(p.status).toBe(204);
			expect(w.read).not.toHaveBeenCalled();
		}
		expect(fake.queries).toBe(0);
	});

	it('with the database bound: a ping is counted in D1, and the dashboard reads it back, with no file made', async () => {
		const fake = createD1Fake();
		const { ping, config, summary } = await inWorker({ STATS_DB: fake.db });
		expect(await (await config.GET(/** @type {any} */ ({}))).json()).toEqual({ enabled: true });
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-11-13T20:00:00Z'));
		for (let i = 0; i < 6; i++)
			expect(
				(
					await ping.POST(
						/** @type {any} */ ({ request: post({ ...good(), classes: ['Algebra 1'] }) })
					)
				).status
			).toBe(204);
		vi.setSystemTime(new Date('2026-11-14T20:00:00Z'));
		const res = await summary.GET(/** @type {any} */ ({ request: get(KEY) }));
		expect(res.status).toBe(200);
		const j = await res.json();
		expect(j.daily.at(-1)).toEqual({ date: '2026-11-13', pings: 6 });
		expect(j.installs).toBe(6);
		expect(j.classes.shown).toEqual([{ name: 'algebra 1', count: 6 }]);
		const keys = fake.dump().map((r) => r.key);
		expect(keys.every((k) => /^(daily\/2026-11-13\/[0-7]|totals\/[0-7]|classes)$/.test(k))).toBe(
			true
		);
		// nothing about a request is in the database: no address, agent or header
		const everything = JSON.stringify(fake.dump());
		for (const needle of ['203.0.113', 'agent', 'Mozilla', 'cookie'])
			expect(everything).not.toContain(needle);
		expect(fake.queries).toBeLessThan(50 * 8); // (each request is its own invocation; this is only a sanity bound)
	});

	it('a counter that stays busy is a 500 that the log calls StatsStoreBusy: a crowd on one key, not a broken database', async () => {
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(Math, 'random').mockReturnValue(0); // the ping picks part 0 of the day, and waits the least
		/** @type {ReturnType<typeof createD1Fake>} */
		let fake;
		fake = createD1Fake({
			onQuery(sql) {
				// every write loses to another ping that got in first
				if (/^UPDATE/.test(sql)) fake.raw(`UPDATE stats_kv SET version = version + 1`);
			}
		});
		fake.raw(`INSERT INTO stats_kv (key, value) VALUES ('daily/2026-11-14/0', '{}')`);
		const { ping } = await inWorker({ STATS_DB: fake.db });
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-11-14T20:00:00Z'));
		const res = await ping.POST(/** @type {any} */ ({ request: post(good()) }));
		expect(res.status).toBe(500);
		expect(err).toHaveBeenCalledTimes(1);
		expect(String(err.mock.calls[0][0])).toBe('stats: could not save a count (StatsStoreBusy)');
	});

	it('a database that was never migrated answers 500, and the log names it and says to run the d1 migrations', async () => {
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		const fake = createD1Fake();
		fake.raw('DROP TABLE stats_kv'); // the database exists and is bound; the migration was forgotten
		const { ping, summary } = await inWorker({ STATS_DB: fake.db });
		expect((await ping.POST(/** @type {any} */ ({ request: post(good()) }))).status).toBe(500);
		expect((await summary.GET(/** @type {any} */ ({ request: get(KEY) }))).status).toBe(500);
		const lines = err.mock.calls.map((c) => String(c[0]));
		expect(lines).toHaveLength(2);
		expect(lines[0]).toMatch(
			/^stats: could not save a count \(StatsStoreNotMigrated\): .*run the d1 migrations/
		);
		expect(lines[1]).toMatch(
			/^stats: could not read the counts \(StatsStoreNotMigrated\): .*run the d1 migrations/
		);
		expect(lines.join('\n')).toContain('wrangler d1 migrations apply spartan-go-stats --remote');
		expect(lines.join('\n')).not.toMatch(/SQLITE|stats_kv|203\.0\.113/); // the database's own words stay out
	});

	it('a database that fails answers 500 for a ping and the dashboard, naming only the kind of error', async () => {
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		const broken = {
			prepare: () => {
				throw new Error('D1_ERROR: secret detail 203.0.113.9');
			},
			batch: async () => {
				throw new Error('D1_ERROR: secret detail 203.0.113.9');
			}
		};
		const { ping, summary } = await inWorker({ STATS_DB: broken });
		expect((await ping.POST(/** @type {any} */ ({ request: post(good()) }))).status).toBe(500);
		expect((await summary.GET(/** @type {any} */ ({ request: get(KEY) }))).status).toBe(500);
		expect(JSON.stringify(err.mock.calls)).not.toMatch(/secret|203\.0\.113/);
		expect(String(err.mock.calls[0][0])).toBe('stats: could not save a count (Error)');
	});
});

/**
 * Where the counters live. The same contract is checked on both homes:
 *  - the file store (development, tests, preview);
 *  - the Netlify Blobs store, run through the REAL @netlify/blobs client against the package's own local
 *    BlobsServer (the same HTTP protocol, ETags and conditional writes as Netlify). It is NOT run on Netlify itself.
 * Then the counters written through them (statsService.js): what files exist, what is in them, lazy retention.
 */
import { describe, it, expect, afterEach, beforeAll, afterAll, vi } from 'vitest';
import { mkdtemp, rm, readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getStore } from '@netlify/blobs';
import { BlobsServer } from '@netlify/blobs/server';
import { createFileStore, createBlobsStore, STORE_NAME } from './statsStore.js';
import { recordPing, loadSummary, isEnabled, dailyKeys, totalsKeys } from './statsService.js';
import { validatePing, SHARDS } from './stats.js';
import { shiftDate, RETENTION_DAYS } from '#lib/stats-shared.js';

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

/** @type {string[]} */
const dirs = [];
async function tmp() {
	const d = await mkdtemp(path.join(tmpdir(), 'spartan-stats-'));
	dirs.push(d);
	return d;
}
afterEach(async () => {
	vi.unstubAllEnvs();
	while (dirs.length)
		await rm(/** @type {string} */ (dirs.pop()), { recursive: true, force: true });
});

// ---------------------------------------------------------------------------------------------------------------
// The two homes, one contract
// ---------------------------------------------------------------------------------------------------------------

/** @type {BlobsServer} */ let server;
let address = '';

/**
 * The local server's GET sends no ETag header (Netlify's does, and getWithMetadata returns it), so without help
 * a read could never be matched by a conditional write. This remembers the ETag the server returned for each
 * write (the server DOES send that, and DOES enforce if-match / if-none-match with a 412) and hands it back on
 * the next read, which is what Netlify's own GET would do. Everything else is the real client over real HTTP.
 * @param {any} real the real store
 * @param {{ before?: (api: any, key: string) => Promise<void>, seen?: any[] }} [hooks] `before` runs once, just
 *   before the first conditional write (it is how a test makes another ping win a race); `seen` collects the
 *   options of every write.
 */
function withReadEtags(real, { before, seen } = {}) {
	/** @type {Map<string, string>} */
	const etags = new Map();
	/** @type {((api: any, key: string) => Promise<void>) | undefined} */
	let once = before;
	/** @type {any} */
	const api = {
		async setJSON(/** @type {string} */ k, /** @type {unknown} */ v, /** @type {any} */ o) {
			seen?.push(o);
			if (once && (o?.onlyIfMatch !== undefined || o?.onlyIfNew !== undefined)) {
				const hook = once;
				once = undefined;
				await hook(api, k);
			}
			const r = await real.setJSON(k, v, o);
			if (r.etag) etags.set(k, r.etag);
			return r;
		},
		async getWithMetadata(/** @type {string} */ k, /** @type {unknown} */ o) {
			const r = await real.getWithMetadata(k, o);
			if (r && !r.etag) r.etag = etags.get(k);
			return r;
		}
	};
	return new Proxy(real, {
		get(t, p) {
			if (p in api) return api[p];
			const v = t[p];
			return typeof v === 'function' ? v.bind(t) : v;
		}
	});
}

/**
 * The factory the Blobs store is given, pointed at the local server.
 * @param {{ uncached?: boolean, hooks?: Parameters<typeof withReadEtags>[1] }} [o]
 */
function localGetStore({ uncached = true, hooks } = {}) {
	/** @type {{ name: string, consistency: string }[]} */
	const calls = [];
	/** @param {{ name: string, consistency: 'strong' | 'eventual' }} opts */
	const make = (opts) => {
		calls.push(opts);
		return withReadEtags(
			getStore({
				...opts,
				siteID: 'test-site',
				token: 'test-token',
				edgeURL: address,
				...(uncached ? { uncachedEdgeURL: address } : {})
			}),
			hooks
		);
	};
	return { make, calls };
}

/** The local Blobs server keeps its files here, apart from the folders each test makes and removes. */
let serverDir = '';
beforeAll(async () => {
	serverDir = await mkdtemp(path.join(tmpdir(), 'spartan-blobs-'));
	server = new BlobsServer({ directory: serverDir, token: 'test-token' });
	({ address } = await server.start());
});
afterAll(async () => {
	await server.stop();
	await rm(serverDir, { recursive: true, force: true });
});

/** Both stores, empty: a folder of files, and a Blobs store of its own name on the local server. */
async function bothStores() {
	const { make } = localGetStore();
	const name = 'both' + Math.random().toString(36).slice(2);
	return /** @type {const} */ ([
		createFileStore(path.join(await tmp(), 'stats')),
		createBlobsStore((o) => make({ ...o, name }))
	]);
}

describe.each(['files', 'blobs'])('the %s store keeps the contract', (kind) => {
	/** @returns {Promise<import('./statsStore.js').StatsStore>} */
	const fresh = async () =>
		kind === 'files'
			? createFileStore(path.join(await tmp(), 'stats'))
			: // A new prefix per test: the Blobs server is shared by this file.
				(() => {
					const { make } = localGetStore();
					return createBlobsStore((o) =>
						make({ ...o, name: 'c' + Math.random().toString(36).slice(2) })
					);
				})();

	it('returns null for a key that was never written', async () => {
		expect(await (await fresh()).get('daily/2026-11-14')).toBeNull();
	});

	it('saves and reads back JSON, and replaces it', async () => {
		const s = await fresh();
		await s.set('totals', { installs: 3, since: '2026-09-02' });
		expect(await s.get('totals')).toEqual({ installs: 3, since: '2026-09-02' });
		await s.set('totals', { installs: 4 });
		expect(await s.get('totals')).toEqual({ installs: 4 });
	});

	it('lists the keys under a prefix, sorted, and deletes one', async () => {
		const s = await fresh();
		for (const k of ['daily/2026-11-02', 'daily/2026-11-01', 'classes', 'teachers'])
			await s.set(k, { k });
		expect(await s.list('daily/')).toEqual(['daily/2026-11-01', 'daily/2026-11-02']);
		expect(await s.list('')).toHaveLength(4);
		expect(await s.list('nothing/')).toEqual([]);
		await s.delete('daily/2026-11-01');
		await s.delete('daily/2026-11-01'); // deleting what is gone is fine
		expect(await s.list('daily/')).toEqual(['daily/2026-11-02']);
		expect(await s.get('daily/2026-11-01')).toBeNull();
	});

	it('update creates a missing key, then changes it, one step at a time', async () => {
		const s = await fresh();
		/** @type {(cur: any) => any} */
		const plusOne = (cur) => ({ n: (cur?.n ?? 0) + 1 });
		expect(await s.update('totals', plusOne)).toEqual({ n: 1 });
		for (let i = 0; i < 9; i++) await s.update('totals', plusOne);
		expect(await s.get('totals')).toEqual({ n: 10 });
	});

	it('refuses a key that is not a short lowercase path', async () => {
		const s = await fresh();
		for (const bad of [
			'',
			'../etc/passwd',
			'daily/../x',
			'/daily/x',
			'daily/',
			'daily//x',
			'Daily/x',
			'a b',
			'a.json',
			'a'.repeat(81)
		]) {
			await expect(s.get(bad)).rejects.toThrow('bad key');
			await expect(s.set(bad, 1)).rejects.toThrow('bad key');
			await expect(s.update(bad, () => 1)).rejects.toThrow('bad key');
			await expect(s.delete(bad)).rejects.toThrow('bad key');
		}
	});
});

describe('the file store', () => {
	it('puts each key in its own .json file, makes the folders, and leaves no temp files', async () => {
		const root = path.join(await tmp(), 'stats');
		const s = createFileStore(root);
		await s.set('daily/2026-11-14', { pings: 1 });
		await s.update('totals', () => ({ installs: 1 }));
		expect((await readdir(root)).sort()).toEqual(['daily', 'totals.json']);
		expect(await readdir(path.join(root, 'daily'))).toEqual(['2026-11-14.json']);
		expect(JSON.parse(await readFile(path.join(root, 'daily/2026-11-14.json'), 'utf8'))).toEqual({
			pings: 1
		});
	});

	it('does not lose a count when 50 pings land at once', async () => {
		const s = createFileStore(path.join(await tmp(), 'stats'));
		await Promise.all(
			Array.from({ length: 50 }, () => s.update('totals', (cur) => ({ n: (cur?.n ?? 0) + 1 })))
		);
		expect(await s.get('totals')).toEqual({ n: 50 });
	});

	it('keeps going when one change throws, and treats a damaged file as empty and repairs it', async () => {
		const root = path.join(await tmp(), 'stats');
		const s = createFileStore(root);
		await expect(
			s.update('totals', () => {
				throw new Error('boom');
			})
		).rejects.toThrow('boom');
		expect(await s.update('totals', () => ({ n: 1 }))).toEqual({ n: 1 });
		await mkdir(path.join(root, 'daily'), { recursive: true });
		await writeFile(path.join(root, 'daily/2026-11-14.json'), '{not json');
		expect(await s.get('daily/2026-11-14')).toBeNull();
		expect(await s.update('daily/2026-11-14', (cur) => ({ was: cur, n: 1 }))).toEqual({
			was: null,
			n: 1
		});
	});
});

describe('the Netlify Blobs store', () => {
	it('opens the store named "stats" with strong consistency, and only once', async () => {
		const { make, calls } = localGetStore();
		const s = createBlobsStore(make);
		await s.set('totals', { n: 1 });
		await s.get('totals');
		await s.list('');
		expect(calls).toEqual([{ name: STORE_NAME, consistency: 'strong' }]);
		expect(STORE_NAME).toBe('stats');
	});

	it('writes with a condition: only if new, or only if the entry is still the one that was read', async () => {
		/** @type {any[]} */
		const seen = [];
		const { make } = localGetStore({ hooks: { seen } });
		const store = createBlobsStore((o) =>
			make({ ...o, name: 'cond' + Math.random().toString(36).slice(2) })
		);
		await store.update('totals', () => ({ n: 1 }));
		await store.update('totals', () => ({ n: 2 }));
		expect(seen[0]).toEqual({ onlyIfNew: true });
		expect(Object.keys(seen[1])).toEqual(['onlyIfMatch']);
		expect(typeof seen[1].onlyIfMatch).toBe('string');
		expect(await store.get('totals')).toEqual({ n: 2 });
	});

	/** A store whose first conditional write loses a race to another ping writing the same key. @param {string} name */
	function racing(name) {
		let raced = 0;
		const { make } = localGetStore({
			hooks: {
				before: async (api, key) => {
					raced++;
					await sleep(15); // the server's etag comes from the file's time
					await api.setJSON(key, { n: 100 });
					await sleep(15);
				}
			}
		});
		const store = createBlobsStore((o) => make({ ...o, name }), { pause: async () => {} });
		return { store, raced: () => raced };
	}

	it('does not lose a count when another ping wrote in between: it reads again and redoes the change', async () => {
		const { store, raced } = racing('race-match');
		await store.set('totals', { n: 1 });
		const out = await store.update('totals', (cur) => ({ n: cur.n + 1 }));
		expect(raced()).toBe(1);
		expect(out).toEqual({ n: 101 }); // the other ping's 100, plus this one
		expect(await store.get('totals')).toEqual({ n: 101 });
	});

	it('does the same when two pings both try to create the day', async () => {
		const { store, raced } = racing('race-new');
		const out = await store.update('totals', (cur) => ({ n: (cur?.n ?? 0) + 1 }));
		expect(raced()).toBe(1);
		expect(out).toEqual({ n: 101 });
	});

	it('gives up with an error, not a silent loss, after too many lost races', async () => {
		let writes = 0;
		const stub = {
			getWithMetadata: async () => ({ data: { n: 1 }, etag: 'e', metadata: {} }),
			setJSON: async () => (writes++, { modified: false })
		};
		const s = createBlobsStore(() => stub, { tries: 3, pause: async () => {} });
		await expect(s.update('totals', (c) => c)).rejects.toThrow('stats store busy');
		expect(writes).toBe(3);
	});

	it('writes unconditionally only when Blobs gave no etag to match against', async () => {
		const calls = /** @type {any[]} */ ([]);
		const stub = {
			getWithMetadata: async () => ({ data: { n: 1 }, metadata: {} }),
			setJSON: async (
				/** @type {string} */ _k,
				/** @type {unknown} */ _v,
				/** @type {any} */ o
			) => (calls.push(o), { modified: true })
		};
		await createBlobsStore(() => stub).update('totals', () => ({ n: 2 }));
		expect(calls).toEqual([{}]);
	});

	it('falls back to ordinary reads, for good, when the environment has no uncached address (real client, real error)', async () => {
		const { make, calls } = localGetStore({ uncached: false });
		const name = 'fallback' + Date.now();
		const s = createBlobsStore((o) => make({ ...o, name }));
		await s.set('totals', { n: 1 });
		expect(await s.get('totals')).toEqual({ n: 1 });
		await s.update('totals', (c) => ({ n: c.n + 1 }));
		expect(await s.get('totals')).toEqual({ n: 2 });
		expect(calls.map((c) => c.consistency)).toEqual(['strong', 'eventual']);
	});

	it('shows any other error as it is', async () => {
		const s = createBlobsStore(() => {
			throw new Error('MissingBlobsEnvironmentError');
		});
		await expect(s.get('totals')).rejects.toThrow('MissingBlobsEnvironmentError');
	});
});

describe('choosing the store', () => {
	/** @param {string} dir */
	async function load(dir) {
		vi.resetModules();
		vi.stubEnv('STATS_DEV_DIR', dir);
		return import('./statsStore.js');
	}

	it('uses files outside Netlify (no platform), in STATS_DEV_DIR, and reuses the same store', async () => {
		const dir = path.join(await tmp(), 'dev');
		const { getStatsStore } = await load(dir);
		const a = await getStatsStore(undefined);
		await a.set('totals', { n: 1 });
		expect(await getStatsStore({})).toBe(a);
		expect(JSON.parse(await readFile(path.join(dir, 'totals.json'), 'utf8'))).toEqual({ n: 1 });
	});

	it('defaults to .stats-dev in the working folder', async () => {
		const cwd = await tmp();
		vi.resetModules();
		vi.stubEnv('STATS_DEV_DIR', '');
		const spy = vi.spyOn(process, 'cwd').mockReturnValue(cwd);
		const { getStatsStore } = await import('./statsStore.js');
		const s = await getStatsStore(undefined);
		await s.set('totals', { n: 1 });
		spy.mockRestore();
		expect(JSON.parse(await readFile(path.join(cwd, '.stats-dev', 'totals.json'), 'utf8'))).toEqual(
			{
				n: 1
			}
		);
	});

	it('uses Blobs, never files, when the adapter passes a Netlify context', async () => {
		const dir = path.join(await tmp(), 'dev');
		const { getStatsStore } = await load(dir);
		const s = await getStatsStore({ context: { site: { id: 'x' } } });
		// No Netlify environment here, so the real client refuses: it did not quietly write to disk instead.
		await expect(s.set('totals', { n: 1 })).rejects.toThrow(/Netlify Blobs/);
		await expect(readdir(dir)).rejects.toThrow();
	});
});

// ---------------------------------------------------------------------------------------------------------------
// The counters written through a store
// ---------------------------------------------------------------------------------------------------------------

const NOW = new Date('2026-11-14T20:00:00Z'); // 12 pm in Los Angeles: the day is 2026-11-14
const TODAY = '2026-11-14';

/** @param {object} [over] */
const ping = (over = {}) => {
	const r = validatePing({
		v: '2.2',
		first: false,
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
		asks: { instant: 1 },
		...over
	});
	if (!r.ok) throw new Error(r.reason);
	return r.ping;
};

/** Always the first part, so a test can say which file a count went to. */
const first = () => 0;

describe('recordPing', () => {
	/** @returns {Promise<import('./statsStore.js').StatsStore>} */
	const store = async () => createFileStore(path.join(await tmp(), 'stats'));
	const DAY = 'daily/' + TODAY + '/0';

	it('adds a ping into the day (Los Angeles date) and writes nothing else for a plain ping', async () => {
		const s = await store();
		await recordPing(s, ping(), NOW, first);
		expect(await s.list('')).toEqual([DAY]);
		expect((await s.get(DAY)).pings).toBe(1);
		await recordPing(s, ping({ band: '78' }), NOW, first);
		const d = await s.get(DAY);
		expect(d.pings).toBe(2);
		expect(d.band).toEqual({ 912: 1, 78: 1 });
	});

	it('uses the Los Angeles day, not the UTC one', async () => {
		const s = await store();
		await recordPing(s, ping(), new Date('2026-11-15T03:00:00Z'), first); // 7 pm on the 14th in Los Angeles
		expect(await s.list('')).toEqual(['daily/2026-11-14/0']);
	});

	it('counts a first ping as an install, in the day and in the all-time total', async () => {
		const s = await store();
		await recordPing(s, ping({ first: true }), NOW, first);
		await recordPing(s, ping({ first: true }), new Date('2026-11-16T20:00:00Z'), first);
		await recordPing(s, ping(), new Date('2026-11-16T21:00:00Z'), first);
		expect(await s.get('totals/0')).toEqual({ installs: 2, since: '2026-11-14' });
		expect((await s.get('daily/2026-11-16/0')).installs).toBe(1);
	});

	it('counts class and teacher names once per phone into the all-time maps, only when they came', async () => {
		const s = await store();
		await recordPing(s, ping(), NOW, first);
		expect(await s.get('classes')).toBeNull();
		await recordPing(
			s,
			ping({ classes: ['AP Chemistry', 'English 9'], teachers: ['Mr. Smith'] }),
			NOW,
			first
		);
		await recordPing(s, ping({ classes: ['ap chemistry'] }), NOW, first);
		expect(await s.get('classes')).toEqual({ 'ap chemistry': 2, 'english 9': 1 });
		expect(await s.get('teachers')).toEqual({ 'mr smith': 1 });
	});

	it('stores only counters: no ping, no name in a day file, no field that could name a phone', async () => {
		const s = await store();
		await recordPing(
			s,
			ping({ first: true, classes: ['AP Chemistry'], teachers: ['Mr. Smith'] }),
			NOW,
			first
		);
		expect((await s.list('')).sort()).toEqual(['classes', DAY, 'teachers', 'totals/0']);
		const day = JSON.stringify(await s.get(DAY));
		expect(day).not.toMatch(/chemistry|smith/);
		for (const word of ['ip', 'agent', 'header', 'id', 'email', 'time', 'at']) {
			expect(Object.keys(await s.get(DAY))).not.toContain(word);
		}
		// Nothing but numbers and maps of numbers (and the one date the install total starts from).
		const check = (/** @type {unknown} */ x) => {
			if (x && typeof x === 'object') Object.values(x).forEach(check);
			else expect(typeof x).toBe('number');
		};
		check(await s.get(DAY));
		check(await s.get('classes'));
		check(await s.get('teachers'));
		expect(await s.get('totals/0')).toEqual({ installs: 1, since: TODAY });
	});

	it('deletes days older than 400 days when it starts a new day, and not on the other pings', async () => {
		const s = await store();
		const old = 'daily/' + shiftDate(TODAY, -RETENTION_DAYS - 1) + '/0';
		const edge = 'daily/' + shiftDate(TODAY, -RETENTION_DAYS) + '/0';
		await s.set(old, { pings: 1 });
		await s.set(edge, { pings: 1 });
		await s.set('daily/not-a-date', { pings: 1 });
		const list = vi.spyOn(s, 'list');
		await recordPing(s, ping(), NOW, first); // starts today's file: this is when old days go
		expect(list).toHaveBeenCalledTimes(1);
		expect(await s.get(old)).toBeNull();
		expect(await s.get(edge)).toEqual({ pings: 1 });
		expect(await s.get('daily/not-a-date')).toEqual({ pings: 1 });
		// A later ping the same day, to the same part, does not even look.
		await s.set(old, { pings: 1 });
		await recordPing(s, ping(), NOW, first);
		expect(list).toHaveBeenCalledTimes(1);
		expect(await s.get(old)).toEqual({ pings: 1 });
	});

	it('lets the name counters and the install total fail without failing the ping, but not the day', async () => {
		const s = await store();
		const flaky = { ...s, update: vi.fn(s.update) };
		flaky.update.mockImplementation(async (key, change) => {
			if (key === 'classes' || key.startsWith('totals')) throw new Error('store hiccup');
			return s.update(key, change);
		});
		await recordPing(flaky, ping({ first: true, classes: ['ap chemistry'] }), NOW, first);
		expect((await s.get(DAY)).pings).toBe(1);

		const broken = { ...s, update: async () => Promise.reject(new Error('down')) };
		await expect(recordPing(broken, ping(), NOW, first)).rejects.toThrow('down');
	});

	describe('the parts of a day', () => {
		it('puts a ping in the part the random number picks, from 0 to 7, and never outside them', async () => {
			expect(SHARDS).toBe(8);
			const s = await store();
			for (const r of [0, 0.124, 0.125, 0.5, 0.999, 1, 1.5])
				await recordPing(s, ping(), NOW, () => r);
			const keys = (await s.list('daily/')).sort();
			// 0 and 0.124 are part 0, 0.125 is part 1, 0.5 is part 4, and 0.999, 1 and 1.5 are all part 7 (never past it).
			expect(keys).toEqual([0, 1, 4, 7].map((n) => `daily/${TODAY}/${n}`));
			for (const k of keys) expect(dailyKeys(TODAY)).toContain(k);
			const counts = await Promise.all(keys.map(async (k) => (await s.get(k)).pings));
			expect(counts.reduce((a, b) => a + b, 0)).toBe(7);
		});

		it('adds them all up when the dashboard reads', async () => {
			const s = await store();
			const day = (/** @type {number} */ back) => new Date(NOW.getTime() - back * 86400000);
			for (let i = 0; i < 40; i++)
				await recordPing(s, ping({ first: i < 20 }), day(1), () => i / 40);
			const sum = await loadSummary(s, { now: NOW });
			expect(sum.daily.at(-1)).toEqual({ date: shiftDate(TODAY, -1), pings: 40 });
			expect(sum.installs).toBe(20);
			expect(sum.latest7.pings).toBe(40);
			expect(sum.latest7.band).toEqual({ 912: 40 });
			expect((await s.list('totals/')).length).toBeGreaterThan(1); // the install total is split as well
		});

		/**
		 * An in-memory Blobs-like store with a conditional write, a round trip on every call and nothing else, run
		 * through the real createBlobsStore: the way a burst of pings at the bell behaves, in a few milliseconds.
		 */
		function casBlobs() {
			/** @type {Map<string, { data: unknown, etag: string }>} */
			const m = new Map();
			let n = 0;
			const stub = {
				async getWithMetadata(/** @type {string} */ k) {
					await sleep(2);
					const e = m.get(k);
					return e
						? { data: JSON.parse(JSON.stringify(e.data)), etag: e.etag, metadata: {} }
						: null;
				},
				async get(/** @type {string} */ k) {
					await sleep(2);
					const e = m.get(k);
					return e ? JSON.parse(JSON.stringify(e.data)) : null;
				},
				async setJSON(
					/** @type {string} */ k,
					/** @type {unknown} */ v,
					/** @type {any} */ o = {}
				) {
					await sleep(2);
					const e = m.get(k);
					if ((o.onlyIfNew && e) || (o.onlyIfMatch !== undefined && e?.etag !== o.onlyIfMatch))
						return { modified: false };
					m.set(k, { data: JSON.parse(JSON.stringify(v)), etag: 'e' + ++n });
					return { modified: true };
				},
				async list({ prefix = '' } = {}) {
					return {
						blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key }))
					};
				},
				async delete(/** @type {string} */ k) {
					m.delete(k);
				}
			};
			return { store: createBlobsStore(() => stub, { pause: async () => {} }), m };
		}

		it('takes a burst of 40 pings at once without losing or refusing one (the bell), because they are spread out', async () => {
			const { store: blobs } = casBlobs();
			let i = 0;
			const results = await Promise.allSettled(
				Array.from({ length: 40 }, () =>
					recordPing(blobs, ping({ first: true }), NOW, () => (i++ % 8) / 8)
				)
			);
			expect(results.filter((r) => r.status === 'rejected')).toHaveLength(0);
			const parts = await Promise.all(dailyKeys(TODAY).map((k) => blobs.get(k)));
			expect(parts.reduce((a, d) => a + (d?.pings ?? 0), 0)).toBe(40);
			const totals = await Promise.all(totalsKeys().map((k) => blobs.get(k)));
			expect(totals.reduce((a, t) => a + (t?.installs ?? 0), 0)).toBe(40);
		});
	});
});

describe('loadSummary', () => {
	it('builds the dashboard summary from what recordPing wrote, up to yesterday', async () => {
		const s = createFileStore(path.join(await tmp(), 'stats'));
		const day = (/** @type {number} */ back) => new Date(NOW.getTime() - back * 86400000);
		for (let i = 0; i < 6; i++)
			await recordPing(
				s,
				ping({ first: true, classes: ['Algebra 1'], teachers: ['Mr. Smith'] }),
				day(1),
				() => i / 6
			);
		await recordPing(s, ping({ classes: ['Underwater Basket'] }), day(2), first);
		await recordPing(s, ping({ band: '78', asks: { ai: 3 } }), day(3), first);
		// A count from today is not in the summary until the day is over, and neither is its install.
		await recordPing(s, ping({ first: true, band: '78', theme: 'dark' }), day(0), first);
		const sum = await loadSummary(s, { now: NOW, enabled: true });
		expect(sum.through).toBe(shiftDate(TODAY, -1));
		expect(sum.installs).toBe(6);
		expect(sum.daily.at(-1)).toEqual({ date: shiftDate(TODAY, -1), pings: 6 });
		expect(sum.daily.at(-2)?.pings).toBe(1);
		expect(sum.latest7.pings).toBe(6); // the two days with one ping each are too small to use
		expect(sum.latest7.band).toEqual({ 912: 6 });
		expect(sum.asks.latest7.ai).toBe(0);
		expect(sum.classes.shown).toEqual([{ name: 'algebra 1', count: 6 }]);
		expect(sum.classes.someHidden).toBe(false); // "underwater basket" is not a school name: dropped, never counted
		expect(sum.teachers.shown).toEqual([{ name: 'mr smith', count: 6 }]);
	});

	it('is a valid empty summary on a store with nothing in it', async () => {
		const s = createFileStore(path.join(await tmp(), 'stats'));
		const sum = await loadSummary(s, { now: NOW });
		expect(sum.installs).toBe(0);
		expect(sum.collecting).toBe(false);
		expect(sum.daily).toHaveLength(30);
	});
});

describe('isEnabled', () => {
	it('is true only for the exact text "1"', () => {
		expect(isEnabled({ STATS_ENABLED: '1' })).toBe(true);
		for (const v of [undefined, '', '0', 'true', 'yes', '11', ' 1', '1 ', 'on'])
			expect(isEnabled({ STATS_ENABLED: v })).toBe(false);
		expect(isEnabled({})).toBe(false);
	});
});

describe('both stores, one scenario', () => {
	it('recordPing leaves exactly the same counters in a folder of files and in Netlify Blobs', async () => {
		const [files, blobs] = await bothStores();
		/** @type {Record<string, unknown>[]} */
		const results = [];
		for (const store of [files, blobs]) {
			await recordPing(
				store,
				ping({ first: true, classes: ['Algebra 1'], teachers: ['Mr. Smith'] }),
				NOW,
				first
			);
			await recordPing(store, ping({ band: '78', asks: { ai: 2 } }), NOW, first);
			await recordPing(
				store,
				ping({ classes: ['algebra 1'] }),
				new Date('2026-11-15T20:00:00Z'),
				first
			);
			/** @type {Record<string, unknown>} */
			const all = {};
			for (const key of await store.list('')) all[key] = await store.get(key);
			results.push(all);
		}
		expect(Object.keys(results[0]).sort()).toEqual([
			'classes',
			'daily/2026-11-14/0',
			'daily/2026-11-15/0',
			'teachers',
			'totals/0'
		]);
		expect(results[1]).toEqual(results[0]);
		expect(results[0].classes).toEqual({ 'algebra 1': 2 });
	});
});

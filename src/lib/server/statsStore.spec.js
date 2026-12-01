/**
 * Where the counters live. The same contract is checked on both homes:
 *  - the file store (development, tests, preview);
 *  - the D1 store (production, on Cloudflare), run against a D1-shaped stand-in (d1Fake.js) that is real SQLite
 *    underneath, with the schema from migrations/0001_stats.sql. It is NOT run on Cloudflare itself: that is
 *    checked by hand against `wrangler pages dev`'s local D1 (see docs/deploying-cloudflare.md), and the first deploy.
 * Then the counters written through them (statsService.js): what files exist, what is in them, lazy retention.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { mkdtemp, rm, readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
	createD1Store,
	assertKey,
	StatsStoreUnavailable,
	StatsStoreBusy,
	StatsStoreNotMigrated,
	TABLE,
	BINDING
} from './statsStore.js';
import { createFileStore } from './statsFileStore.js';
import { inWorkerd } from './runtime.js';
import { errorKind, errorHint } from './statsHttp.js';
import { createD1Fake, D1_MAX_PARAMS } from './d1Fake.js';
import {
	recordPing,
	loadSummary,
	isEnabled,
	dailyKeys,
	totalsKeys,
	MAX_DELETES_PER_PING
} from './statsService.js';
import {
	validatePing,
	SHARDS,
	mergeDaily,
	mergeTotals,
	buildSummary,
	DETAIL_DAYS
} from './stats.js';
import { shiftDate, RETENTION_DAYS } from '#lib/stats/stats-shared.js';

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

/**
 * A D1 store on a stand-in database of its own. `pause` does not wait (the tests that care about waiting say so).
 * @param {Parameters<typeof createD1Fake>[0]} [fakeOptions]
 * @param {Parameters<typeof createD1Store>[1]} [storeOptions]
 */
function d1(fakeOptions, storeOptions) {
	const fake = createD1Fake(fakeOptions);
	const store = createD1Store(fake.db, { pause: async () => {}, ...storeOptions });
	return { fake, store };
}

/** Both stores, empty: a folder of files, and a D1 database of its own. */
async function bothStores() {
	return /** @type {const} */ ([createFileStore(path.join(await tmp(), 'stats')), d1().store]);
}

describe.each(['files', 'd1'])('the %s store keeps the contract', (kind) => {
	/** @returns {Promise<import('./statsStore.js').StatsStore>} */
	const fresh = async () =>
		kind === 'files' ? createFileStore(path.join(await tmp(), 'stats')) : d1().store;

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

	it('lists by prefix as startsWith does: "_" is a key character and matches only itself', async () => {
		const s = await fresh();
		const keys = ['a_b', 'axb', 'a_b/c', 'a-b', 'a%b', 'ab', 'b', 'daily/2026-11-14/0', 'daily0'];
		for (const k of keys.filter((k) => k !== 'a%b')) await s.set(k, { k });
		for (const prefix of [
			'a_',
			'a',
			'a_b',
			'a-',
			'ab',
			'daily/',
			'daily',
			'd',
			'z',
			'a_b/',
			'-',
			'_'
		]) {
			expect(await s.list(prefix), prefix).toEqual(
				keys.filter((k) => k !== 'a%b' && k.startsWith(prefix)).sort()
			);
		}
		// a prefix no key could have (a LIKE wildcard, a space, a capital) matches nothing
		for (const prefix of ['a%', '%', 'a b', 'A', 'a.'])
			expect(await s.list(prefix), prefix).toEqual([]);
	});

	it('getMany reads many keys at once and leaves out the ones with nothing', async () => {
		const s = await fresh();
		await s.set('classes', { a: 1 });
		await s.set('daily/2026-11-14/3', { pings: 2 });
		const got = await s.getMany([
			'daily/2026-11-14/3',
			'classes',
			'teachers',
			'daily/2026-11-14/4',
			'classes'
		]);
		expect([...got.entries()].sort()).toEqual([
			['classes', { a: 1 }],
			['daily/2026-11-14/3', { pings: 2 }]
		]);
		expect((await s.getMany([])).size).toBe(0);
	});

	it('update creates a missing key, then changes it, one step at a time', async () => {
		const s = await fresh();
		/** @type {(cur: any) => any} */
		const plusOne = (cur) => ({ n: (cur?.n ?? 0) + 1 });
		expect(await s.update('totals', plusOne)).toEqual({ n: 1 });
		for (let i = 0; i < 9; i++) await s.update('totals', plusOne);
		expect(await s.get('totals')).toEqual({ n: 10 });
	});

	it('keeps what a key holds exactly: nested counters, numbers, strings, empty maps', async () => {
		const s = await fresh();
		const value = {
			pings: 3,
			band: { 78: 1, 912: 2 },
			since: '2026-11-14',
			empty: {},
			list: [1, 'a']
		};
		await s.set('daily/2026-11-14/0', value);
		expect(await s.get('daily/2026-11-14/0')).toEqual(value);
		expect((await s.getMany(['daily/2026-11-14/0'])).get('daily/2026-11-14/0')).toEqual(value);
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
			await expect(s.getMany(['classes', bad])).rejects.toThrow('bad key');
			await expect(s.set(bad, 1)).rejects.toThrow('bad key');
			await expect(s.update(bad, () => 1)).rejects.toThrow('bad key');
			await expect(s.delete(bad)).rejects.toThrow('bad key');
		}
		expect(() => assertKey('daily/2026-11-14/7')).not.toThrow();
	});

	it('does not lose a count when 50 updates land at once', async () => {
		const s =
			kind === 'files'
				? await fresh()
				: // enough tries for 50 writers on ONE key, and a few milliseconds per query so they really interleave
					d1({ delay: () => Math.random() * 2 }, { tries: 60 }).store;
		await Promise.all(
			Array.from({ length: 50 }, () => s.update('totals', (cur) => ({ n: (cur?.n ?? 0) + 1 })))
		);
		expect(await s.get('totals')).toEqual({ n: 50 });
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

describe('the D1 store', () => {
	it('keeps everything in one table, stats_kv, made by the migration (a primary key on the key, no rowid)', () => {
		const { fake } = d1();
		const tables = /** @type {any[]} */ (
			fake.sqlite.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table'").all()
		);
		expect(tables.map((t) => t.name)).toEqual(['stats_kv']);
		expect(TABLE).toBe('stats_kv');
		expect(tables[0].sql).toMatch(/key\s+TEXT\s+NOT NULL\s+PRIMARY KEY/);
		expect(tables[0].sql).toMatch(/WITHOUT ROWID/);
		expect(tables[0].sql).toMatch(/version\s+INTEGER\s+NOT NULL\s+DEFAULT 0/);
	});

	it('writes with a condition: only if new (ON CONFLICT DO NOTHING), or only if the version is still the one it read', async () => {
		const { fake, store } = d1();
		await store.update('totals', () => ({ n: 1 }));
		await store.update('totals', () => ({ n: 2 }));
		await store.update('totals', () => ({ n: 3 }));
		const writes = fake.log.filter((q) => !/^SELECT/.test(q.sql));
		expect(writes[0].sql).toMatch(/^INSERT INTO stats_kv .* ON CONFLICT \(key\) DO NOTHING$/);
		expect(writes[1].sql).toMatch(/^UPDATE stats_kv SET .* WHERE key = \?1 AND version = \?3$/);
		expect(writes[1].args).toEqual(['totals', '{"n":2}', 0]); // the version it read
		expect(writes[2].args).toEqual(['totals', '{"n":3}', 1]); // and one more, after the write before it
		expect(await store.get('totals')).toEqual({ n: 3 });
		expect(fake.dump()).toEqual([{ key: 'totals', value: '{"n":3}', version: 2 }]);
	});

	/**
	 * A store whose first conditional write loses a race: another ping writes the same key (straight into the
	 * database) after this one has read it and before it writes.
	 * @param {(raw: ReturnType<typeof createD1Fake>['raw']) => void} other what the other ping does
	 */
	function racing(other) {
		let raced = 0;
		let armed = false;
		/** @type {ReturnType<typeof createD1Fake>} */
		let fake;
		fake = createD1Fake({
			onQuery(sql) {
				if (armed && raced === 0 && /^(UPDATE|INSERT)/.test(sql)) {
					raced++;
					other(fake.raw);
				}
			}
		});
		const store = createD1Store(fake.db, { pause: async () => {} });
		// Only the update under test races, not the writes that set the scene before it.
		return { store, fake, raced: () => raced, arm: () => void (armed = true) };
	}

	it('does not lose a count when another ping wrote in between: it reads again and redoes the change', async () => {
		const { store, raced, arm } = racing((raw) =>
			raw(`UPDATE stats_kv SET value = '{"n":100}', version = version + 1 WHERE key = 'totals'`)
		);
		await store.set('totals', { n: 1 });
		arm();
		const out = await store.update('totals', (cur) => ({ n: cur.n + 1 }));
		expect(raced()).toBe(1);
		expect(out).toEqual({ n: 101 }); // the other ping's 100, plus this one
		expect(await store.get('totals')).toEqual({ n: 101 });
	});

	it('does the same when two pings both try to create the key', async () => {
		const { store, raced, fake, arm } = racing((raw) =>
			raw(`INSERT INTO stats_kv (key, value) VALUES ('totals', '{"n":100}')`)
		);
		arm();
		const out = await store.update('totals', (cur) => ({ n: (cur?.n ?? 0) + 1 }));
		expect(raced()).toBe(1);
		expect(out).toEqual({ n: 101 });
		expect(fake.dump()).toEqual([{ key: 'totals', value: '{"n":101}', version: 1 }]);
	});

	it('does the same when another ping deleted the key in between: it creates it again from nothing', async () => {
		const { store, raced, arm } = racing((raw) => raw(`DELETE FROM stats_kv WHERE key = 'totals'`));
		await store.set('totals', { n: 5 });
		arm();
		const out = await store.update('totals', (cur) => ({ n: (cur?.n ?? 0) + 1 }));
		expect(raced()).toBe(1);
		expect(out).toEqual({ n: 1 });
	});

	it('a set between the read and the write wins the version check, so the update redoes itself on top of it', async () => {
		let mine = true;
		/** @type {ReturnType<typeof createD1Fake>} */
		let fake;
		const store = createD1Store(
			(fake = createD1Fake({
				async onQuery(sql) {
					if (mine && /^UPDATE/.test(sql)) {
						mine = false;
						// "set" is a write too: it must move the version on, whatever it wrote
						await other.set('totals', { n: 7 });
					}
				}
			})).db,
			{ pause: async () => {} }
		);
		const other = createD1Store(fake.db, { pause: async () => {} });
		await store.set('totals', { n: 1 });
		const out = await store.update('totals', (cur) => ({ n: cur.n + 1 }));
		expect(out).toEqual({ n: 8 });
		expect(await store.get('totals')).toEqual({ n: 8 });
	});

	it('gives up with an error, not a silent loss, after too many lost races', async () => {
		let conflicts = 0;
		/** @type {ReturnType<typeof createD1Fake>} */
		let fake;
		const store = createD1Store(
			(fake = createD1Fake({
				onQuery(sql) {
					// every time, someone else gets in first
					if (/^UPDATE/.test(sql)) {
						conflicts++;
						fake.raw(`UPDATE stats_kv SET version = version + 1 WHERE key = 'totals'`);
					}
				}
			})).db,
			{ tries: 3, pause: async () => {} }
		);
		await store.set('totals', { n: 1 });
		await expect(store.update('totals', (c) => ({ n: c.n + 1 }))).rejects.toThrow(
			'stats store busy'
		);
		expect(conflicts).toBe(3);
		expect(await store.get('totals')).toEqual({ n: 1 }); // nothing half-written
	});

	it('says it was busy by name, so the log can tell a crowd on one counter from a database that is down', async () => {
		/** @type {ReturnType<typeof createD1Fake>} */
		let fake;
		const store = createD1Store(
			(fake = createD1Fake({
				onQuery(sql) {
					if (/^UPDATE/.test(sql)) fake.raw(`UPDATE stats_kv SET version = version + 1`);
				}
			})).db,
			{ tries: 2, pause: async () => {} }
		);
		await store.set('totals', { n: 1 });
		/** @type {unknown} */ let busy;
		try {
			await store.update('totals', (c) => c);
		} catch (e) {
			busy = e;
		}
		expect(busy).toBeInstanceOf(StatsStoreBusy);
		expect(errorKind(busy)).toBe('StatsStoreBusy');
		expect(errorKind(new Error('x'))).toBe('Error');
		expect(errorKind(new StatsStoreUnavailable())).toBe('StatsStoreUnavailable');
	});

	it('does not wait after its last try', async () => {
		/** @type {number[]} */
		const waits = [];
		/** @type {ReturnType<typeof createD1Fake>} */
		let fake;
		const store = createD1Store(
			(fake = createD1Fake({
				onQuery(sql) {
					if (/^UPDATE/.test(sql)) fake.raw(`UPDATE stats_kv SET version = version + 1`);
				}
			})).db,
			{ tries: 1, pause: async (ms) => void waits.push(ms) }
		);
		await store.set('totals', { n: 1 });
		await expect(store.update('totals', (c) => c)).rejects.toThrow('stats store busy');
		expect(waits).toEqual([]);
	});

	it('tries 8 times by default, which is 16 queries: well inside the 50 a request may run on the Free plan', async () => {
		/** @type {ReturnType<typeof createD1Fake>} */
		let fake;
		fake = createD1Fake({
			budget: 50,
			onQuery(sql) {
				if (/^UPDATE/.test(sql)) fake.raw(`UPDATE stats_kv SET version = version + 1`);
			}
		});
		const store = createD1Store(fake.db, { pause: async () => {} });
		await store.set('totals', { n: 1 });
		fake.reset();
		await expect(store.update('totals', (c) => c)).rejects.toThrow('stats store busy');
		expect(fake.queries).toBe(16);
	});

	it('waits a random moment before it tries again, longer each time, and never for long', async () => {
		/** @type {number[]} */
		const waits = [];
		/** @type {ReturnType<typeof createD1Fake>} */
		let fake;
		const store = createD1Store(
			(fake = createD1Fake({
				onQuery(sql) {
					if (/^UPDATE/.test(sql)) fake.raw(`UPDATE stats_kv SET version = version + 1`);
				}
			})).db,
			{ tries: 8, pause: async (ms) => void waits.push(ms) }
		);
		await store.set('totals', { n: 1 });
		await expect(store.update('totals', (c) => c)).rejects.toThrow('stats store busy');
		expect(waits).toHaveLength(7); // after each lost try but the last: nothing follows that one
		waits.forEach((ms, i) => {
			expect(ms).toBeGreaterThanOrEqual(5);
			expect(ms).toBeLessThan(5 + Math.min(600, 30 * 2 ** i));
		});
	});

	it('under a burst on one key every update either counts or fails loudly: nothing is lost silently', async () => {
		const { store } = d1({ delay: () => Math.random() * 2 }); // the default number of tries
		const results = await Promise.allSettled(
			Array.from({ length: 50 }, () => store.update('totals', (cur) => ({ n: (cur?.n ?? 0) + 1 })))
		);
		const ok = results.filter((r) => r.status === 'fulfilled').length;
		for (const r of results)
			if (r.status === 'rejected') expect(String(r.reason)).toContain('stats store busy');
		expect(ok).toBeGreaterThan(0);
		expect((await store.get('totals')).n).toBe(ok);
	});

	it('shows any other database error as it is, and treats a damaged row as empty and repairs it', async () => {
		const down = createD1Store({
			prepare: () => {
				throw new Error('D1_ERROR: Network connection lost');
			},
			batch: async () => []
		});
		await expect(down.get('totals')).rejects.toThrow('Network connection lost');
		await expect(down.update('totals', () => 1)).rejects.toThrow('Network connection lost');

		const { fake, store } = d1();
		fake.raw(`INSERT INTO stats_kv (key, value) VALUES ('totals', '{not json')`);
		expect(await store.get('totals')).toBeNull();
		expect((await store.getMany(['totals'])).size).toBe(0);
		expect(await store.update('totals', (cur) => ({ was: cur, n: 1 }))).toEqual({
			was: null,
			n: 1
		});
		expect(await store.get('totals')).toEqual({ was: null, n: 1 });
	});

	it('reads any number of keys in ONE database batch, never more than 100 values to a statement (D1 allows 100)', async () => {
		const { fake, store } = d1();
		const keys = Array.from({ length: 258 }, (_, i) => `daily/2026-11-14/${i}`);
		for (const k of keys.slice(0, 5)) await store.set(k, { k });
		fake.reset();
		const got = await store.getMany(keys);
		expect(got.size).toBe(5);
		expect(fake.batches).toBe(1);
		expect(fake.queries).toBe(1);
		const statements = fake.log.filter((q) => q.sql.startsWith('SELECT'));
		expect(statements).toHaveLength(3);
		for (const q of statements) expect(q.args.length).toBeLessThanOrEqual(D1_MAX_PARAMS);
		expect(statements.reduce((a, q) => a + q.args.length, 0)).toBe(258);
	});

	it('lists with a range on the key, never LIKE', async () => {
		const { fake, store } = d1();
		await store.set('daily/2026-11-14/0', {});
		fake.reset();
		await store.list('daily/');
		await store.list('');
		expect(fake.log.map((q) => q.sql)).toEqual([
			'SELECT key FROM stats_kv WHERE key >= ?1 AND key < ?2 ORDER BY key',
			'SELECT key FROM stats_kv ORDER BY key'
		]);
		expect(fake.log[0].args).toEqual(['daily/', 'daily0']);
		expect(fake.log.some((q) => /LIKE|GLOB/i.test(q.sql))).toBe(false);
	});

	it('takes every value to the database as a bound value, never inside the SQL text', async () => {
		const { fake, store } = d1();
		await store.update('classes', () => ({ "o'brien": 1, 'x"; DROP TABLE stats_kv; --': 1 }));
		await store.getMany(['classes']);
		expect(await store.get('classes')).toEqual({ "o'brien": 1, 'x"; DROP TABLE stats_kv; --': 1 });
		for (const q of fake.log) expect(q.sql).not.toMatch(/brien|DROP|classes/);
	});
});

describe('choosing the store', () => {
	/** @param {string} dir */
	async function load(dir) {
		vi.resetModules();
		vi.stubEnv('STATS_DEV_DIR', dir);
		return import('./statsStore.js');
	}
	/**
	 * The Worker's world: navigator says so, and `cloudflare:workers` holds an environment.
	 * @param {Record<string, unknown>} env
	 */
	function asWorker(env) {
		vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
		vi.doMock('cloudflare:workers', () => ({ env }));
	}
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.doUnmock('cloudflare:workers');
	});

	it('uses files outside Cloudflare, in STATS_DEV_DIR, and reuses the same store', async () => {
		const dir = path.join(await tmp(), 'dev');
		const { getStatsStore, hasStatsStore } = await load(dir);
		expect(inWorkerd()).toBe(false);
		expect(await hasStatsStore()).toBe(true);
		const a = await getStatsStore();
		await a.set('totals', { n: 1 });
		expect(await getStatsStore()).toBe(a);
		expect(JSON.parse(await readFile(path.join(dir, 'totals.json'), 'utf8'))).toEqual({ n: 1 });
	});

	it('defaults to .stats-dev in the working folder', async () => {
		const cwd = await tmp();
		vi.resetModules();
		vi.stubEnv('STATS_DEV_DIR', '');
		const spy = vi.spyOn(process, 'cwd').mockReturnValue(cwd);
		const { getStatsStore } = await import('./statsStore.js');
		const s = await getStatsStore();
		await s.set('totals', { n: 1 });
		spy.mockRestore();
		expect(JSON.parse(await readFile(path.join(cwd, '.stats-dev', 'totals.json'), 'utf8'))).toEqual(
			{
				n: 1
			}
		);
	});

	it('says it is in the Worker only when navigator says so', async () => {
		expect(inWorkerd()).toBe(false);
		vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
		expect(inWorkerd()).toBe(true);
		vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0' });
		expect(inWorkerd()).toBe(false);
		vi.stubGlobal('navigator', undefined);
		expect(inWorkerd()).toBe(false);
	});

	it('uses the D1 binding, never files, in the Worker', async () => {
		const dir = path.join(await tmp(), 'dev');
		const fake = createD1Fake();
		asWorker({ [BINDING]: fake.db });
		const { getStatsStore, hasStatsStore } = await load(dir);
		expect(BINDING).toBe('STATS_DB');
		expect(await hasStatsStore()).toBe(true);
		const s = await getStatsStore();
		await s.set('totals', { n: 1 });
		expect(fake.dump()).toEqual([{ key: 'totals', value: '{"n":1}', version: 0 }]);
		expect(await getStatsStore()).toBe(s); // one store for as long as the binding is the same
		await expect(readdir(dir)).rejects.toThrow(); // and no folder was made, whatever STATS_DEV_DIR says
	});

	it('fails closed in the Worker when the binding is missing: an error, not a folder', async () => {
		const dir = path.join(await tmp(), 'dev');
		for (const env of [
			{},
			{ [BINDING]: undefined },
			{ [BINDING]: 'not a database' },
			{ [BINDING]: {} }
		]) {
			asWorker(env);
			const { getStatsStore, hasStatsStore, StatsStoreUnavailable: Unavailable } = await load(dir);
			expect(await hasStatsStore()).toBe(false);
			await expect(getStatsStore()).rejects.toBeInstanceOf(Unavailable);
			await expect(getStatsStore()).rejects.toThrow('STATS_DB binding is missing');
		}
		await expect(readdir(dir)).rejects.toThrow();
		expect(new StatsStoreUnavailable().name).toBe('StatsStoreUnavailable');
	});

	it('is also unavailable in the Worker if its environment cannot be read at all', async () => {
		vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
		vi.doMock('cloudflare:workers', () => {
			throw new Error('no such module');
		});
		const { getStatsStore, hasStatsStore } = await load(path.join(await tmp(), 'dev'));
		expect(await hasStatsStore()).toBe(false);
		await expect(getStatsStore()).rejects.toThrow('STATS_DB binding is missing');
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

		it('takes a burst of 40 pings at once without losing or refusing one (the bell), because they are spread out', async () => {
			// A few milliseconds per query, so the pings really interleave between a read and a write.
			const { store: db } = d1({ delay: () => Math.random() * 2 });
			let i = 0;
			const results = await Promise.allSettled(
				Array.from({ length: 40 }, () =>
					recordPing(db, ping({ first: true }), NOW, () => (i++ % 8) / 8)
				)
			);
			expect(results.filter((r) => r.status === 'rejected')).toHaveLength(0);
			const parts = await Promise.all(dailyKeys(TODAY).map((k) => db.get(k)));
			expect(parts.reduce((a, d) => a + (d?.pings ?? 0), 0)).toBe(40);
			const totals = await Promise.all(totalsKeys().map((k) => db.get(k)));
			expect(totals.reduce((a, t) => a + (t?.installs ?? 0), 0)).toBe(40);
		});

		it('keeps one ping inside the Free plan: at most 50 database queries, in the worst ordinary case', async () => {
			// The first ping of a new day, from a new phone that shares names, with a full day-set of old files to
			// delete: every kind of write one ping can make.
			const { fake, store: db } = d1({ budget: 50 });
			for (let d = 0; d < 3; d++)
				for (let part = 0; part < SHARDS; part++)
					await db.set(`daily/${shiftDate(TODAY, -RETENTION_DAYS - 1 - d)}/${part}`, { pings: 1 });
			fake.reset();
			await recordPing(
				db,
				ping({ first: true, classes: ['Algebra 1'], teachers: ['Mr. Smith'] }),
				NOW,
				first
			);
			// day 2, totals 2, classes 2, teachers 2, list 1, and at most MAX_DELETES_PER_PING deletes
			expect(fake.queries).toBe(2 + 2 + 2 + 2 + 1 + MAX_DELETES_PER_PING);
			expect(fake.queries).toBeLessThanOrEqual(50);
			// the 24 old files are not all gone: the rest go with the next day's first pings
			const left = (await db.list('daily/')).filter(
				(k) => k < `daily/${shiftDate(TODAY, -RETENTION_DAYS)}`
			);
			expect(left).toHaveLength(3 * SHARDS - MAX_DELETES_PER_PING);
		});

		it('a day with nothing to delete costs 2 queries for the day, and the other pings of the day 2 as well', async () => {
			const { fake, store: db } = d1({ budget: 50 });
			await recordPing(db, ping(), NOW, first);
			fake.reset();
			await recordPing(db, ping(), NOW, first);
			expect(fake.queries).toBe(2);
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

	it('is the summary of every day read in full: older days are added up for their counts only, and nothing shows', async () => {
		const s = createFileStore(path.join(await tmp(), 'stats'));
		const day = (/** @type {number} */ back) => new Date(NOW.getTime() - back * 86400000);
		// 40 days of pings that differ in every setting, so a setting read from the wrong day would change the answer
		for (let back = 0; back <= 40; back++)
			for (let i = 0; i < 7; i++)
				await recordPing(
					s,
					ping({
						first: i === 0,
						v: back % 3 ? '2.2' : '2.1',
						band: (back + i) % 2 ? '78' : '912',
						theme: ['system', 'dark', 'light'][(back + i) % 3],
						asks: { ai: back % 4, instant: i },
						classes: i < 6 ? ['Algebra 1'] : [],
						teachers: i < 6 ? ['Mr. Smith'] : []
					}),
					day(back),
					() => (back * 7 + i) / 300
				);
		const got = await loadSummary(s, { now: NOW, enabled: true });
		// the same summary from every day merged in full, the way it was before
		const dates = Array.from({ length: 31 }, (_, i) => shiftDate(TODAY, i - 30));
		const read = await s.getMany([
			...dates.flatMap(dailyKeys),
			...totalsKeys(),
			'classes',
			'teachers'
		]);
		/** @type {Record<string, unknown>} */
		const days = {};
		for (const date of dates) {
			const parts = dailyKeys(date)
				.map((k) => read.get(k))
				.filter((d) => d != null);
			if (parts.length) days[date] = mergeDaily(parts);
		}
		const want = buildSummary({
			today: TODAY,
			days,
			totals: mergeTotals(totalsKeys().map((k) => read.get(k))),
			classes: read.get('classes'),
			teachers: read.get('teachers'),
			enabled: true,
			now: NOW
		});
		expect(got).toEqual(want);
		expect(got.versions.byDay.some((d) => Object.keys(d.v).length > 0)).toBe(true);
		expect(got.latest7.used).toBe(7);
		expect(DETAIL_DAYS).toBeGreaterThanOrEqual(14); // the 14 days of version adoption come from the full read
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
	it('loadSummary gives the same summary from a folder of files and from D1, in one database batch', async () => {
		const [files, db] = await bothStores();
		/** @type {unknown[]} */
		const sums = [];
		for (const store of [files, db]) {
			for (let i = 0; i < 6; i++)
				await recordPing(
					store,
					ping({ first: true, classes: ['Algebra 1'], teachers: ['Mr. Smith'] }),
					new Date(NOW.getTime() - 86400000),
					() => i / 6
				);
			sums.push(await loadSummary(store, { now: NOW, enabled: true }));
		}
		expect(sums[1]).toEqual(sums[0]);
		expect(/** @type {any} */ (sums[0]).classes.shown).toEqual([{ name: 'algebra 1', count: 6 }]);
	});

	it('loadSummary asks D1 for everything in ONE query (258 keys), not one per key', async () => {
		const { fake, store: db } = d1({ budget: 50 });
		await recordPing(
			db,
			ping({ first: true, classes: ['Algebra 1'] }),
			new Date(NOW.getTime() - 86400000),
			first
		);
		fake.reset();
		const sum = await loadSummary(db, { now: NOW });
		expect(sum.installs).toBe(1);
		expect(fake.queries).toBe(1);
		expect(fake.batches).toBe(1);
	});

	it('recordPing leaves exactly the same counters in a folder of files and in D1', async () => {
		const [files, db] = await bothStores();
		/** @type {Record<string, unknown>[]} */
		const results = [];
		for (const store of [files, db]) {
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

describe('the D1 store when the migration was never applied', () => {
	/** A database that is bound but empty: the table is not in it. */
	function unmigrated() {
		const fake = createD1Fake();
		fake.raw('DROP TABLE stats_kv');
		return { fake, store: createD1Store(fake.db, { tries: 2, pause: async () => {} }) };
	}

	it.each([
		['get', (/** @type {any} */ s) => s.get('totals')],
		['getMany', (/** @type {any} */ s) => s.getMany(['totals', 'classes'])],
		['set', (/** @type {any} */ s) => s.set('totals', { n: 1 })],
		['list', (/** @type {any} */ s) => s.list('daily/')],
		['list (all)', (/** @type {any} */ s) => s.list('')],
		['delete', (/** @type {any} */ s) => s.delete('totals')],
		['update', (/** @type {any} */ s) => s.update('totals', () => ({ n: 1 }))]
	])('%s fails with StatsStoreNotMigrated, which the log names', async (_name, call) => {
		const { store } = unmigrated();
		/** @type {unknown} */ let failure;
		try {
			await call(store);
		} catch (e) {
			failure = e;
		}
		expect(failure).toBeInstanceOf(StatsStoreNotMigrated);
		expect(errorKind(failure)).toBe('StatsStoreNotMigrated');
		expect(errorKind(failure)).not.toBe('Error');
	});

	it('the hint says to run the d1 migrations, is fixed text, and exists for this error only', () => {
		const hint = errorHint(new StatsStoreNotMigrated());
		expect(hint).toMatch(/run the d1 migrations/);
		expect(hint).toContain('wrangler d1 migrations apply spartan-go-stats --remote');
		expect(errorHint(new StatsStoreNotMigrated('with a message that quotes 203.0.113.9'))).toBe(
			hint
		);
		for (const other of [
			new Error('x'),
			new StatsStoreBusy(),
			new StatsStoreUnavailable(),
			'no such table: stats_kv',
			null
		])
			expect(errorHint(other)).toBe('');
	});

	it('only OUR table counts: another missing table, or any other D1 failure, stays what it was', async () => {
		const other = createD1Store({
			prepare: () => ({
				bind: () => ({
					first: async () => {
						throw new Error('D1_ERROR: no such table: something_else: SQLITE_ERROR');
					}
				})
			}),
			batch: async () => {
				throw new Error('D1_ERROR: too many SQL variables');
			}
		});
		await expect(other.get('totals')).rejects.not.toBeInstanceOf(StatsStoreNotMigrated);
		await expect(other.getMany(['totals'])).rejects.toThrow('too many SQL variables');
		const plain = createD1Store({
			prepare: () => ({
				bind: () => ({
					first: async () => {
						throw new Error('D1_ERROR: no such table: stats_kv: SQLITE_ERROR');
					}
				})
			}),
			batch: async () => []
		});
		// the real message D1 gives for a missing table is the one that is recognised
		await expect(plain.get('totals')).rejects.toBeInstanceOf(StatsStoreNotMigrated);
	});

	it('a migrated database is unaffected', async () => {
		const fake = createD1Fake();
		const store = createD1Store(fake.db);
		await store.set('totals', { n: 1 });
		expect(await store.get('totals')).toEqual({ n: 1 });
		expect(await store.update('totals', (c) => ({ n: c.n + 1 }))).toEqual({ n: 2 });
	});
});

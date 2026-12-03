/**
 * The Netlify Blobs home of the counters (statsBlobsStore.js), run through the REAL @netlify/blobs client against the
 * package's own local BlobsServer: the same HTTP protocol, ETags and conditional writes as Netlify. It is NOT run on
 * Netlify itself, so what this cannot show is that the real site's environment hands the client its site id and token
 * (the draft-deploy check in docs/deploying-netlify.md does).
 *
 * The same contract is checked on the file store and on the Cloudflare D1 store in statsStore.spec.js; here the Blobs
 * store is held to it, and then the counters written through it (statsService.js) are compared with the file store's.
 */
import { describe, it, expect, afterEach, beforeAll, afterAll, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getStore } from '@netlify/blobs';
import { BlobsServer } from '@netlify/blobs/server';
import { createBlobsStore, STORE_NAME } from './statsBlobsStore.js';
import { createFileStore } from './statsFileStore.js';
import { recordPing, loadSummary, dailyKeys, totalsKeys } from './statsService.js';
import { validatePing } from './stats.js';

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

/** @type {string[]} */
const dirs = [];
async function tmp() {
	const d = await mkdtemp(path.join(tmpdir(), 'spartan-blobs-spec-'));
	dirs.push(d);
	return d;
}
afterEach(async () => {
	vi.unstubAllEnvs();
	while (dirs.length)
		await rm(/** @type {string} */ (dirs.pop()), { recursive: true, force: true });
});

/** @type {BlobsServer} */ let server;
let address = '';
let serverDir = '';
beforeAll(async () => {
	serverDir = await mkdtemp(path.join(tmpdir(), 'spartan-blobs-server-'));
	server = new BlobsServer({ directory: serverDir, token: 'test-token' });
	({ address } = await server.start());
});
afterAll(async () => {
	await server.stop();
	await rm(serverDir, { recursive: true, force: true });
});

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

/** The factory the Blobs store is given, pointed at the local server. @param {{ uncached?: boolean, hooks?: Parameters<typeof withReadEtags>[1] }} [o] */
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

/** A Blobs store of its own name on the shared local server, so tests do not see each other's keys. @param {Parameters<typeof createBlobsStore>[1]} [options] */
function fresh(options) {
	const { make } = localGetStore();
	const name = 'c' + Math.random().toString(36).slice(2);
	return createBlobsStore((o) => make({ ...o, name }), options);
}

describe('the Blobs store keeps the same contract as the file store', () => {
	it('returns null for a key that was never written', async () => {
		expect(await fresh().get('daily/2026-11-14')).toBeNull();
	});

	it('saves and reads back JSON, and replaces it', async () => {
		const s = fresh();
		await s.set('totals', { installs: 3, since: '2026-09-02' });
		expect(await s.get('totals')).toEqual({ installs: 3, since: '2026-09-02' });
		await s.set('totals', { installs: 4 });
		expect(await s.get('totals')).toEqual({ installs: 4 });
	});

	it('lists the keys under a prefix, sorted, and deletes one', async () => {
		const s = fresh();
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

	it('getMany reads many keys together, leaves out the ones with nothing, and never reads a key twice', async () => {
		const s = fresh();
		await s.set('classes', { a: 1 });
		await s.set('daily/2026-11-01/0', { pings: 2 });
		const got = await s.getMany(['classes', 'teachers', 'daily/2026-11-01/0', 'classes']);
		expect([...got.keys()].sort()).toEqual(['classes', 'daily/2026-11-01/0']);
		expect(got.get('daily/2026-11-01/0')).toEqual({ pings: 2 });
		expect((await s.getMany([])).size).toBe(0);
		// more than one batch of reads
		const many = Array.from({ length: 60 }, (_, i) => `daily/2026-11-01/${i}`);
		await s.set('daily/2026-11-01/59', { pings: 9 });
		expect([...(await s.getMany(many)).keys()].sort()).toEqual([
			'daily/2026-11-01/0',
			'daily/2026-11-01/59'
		]);
		// a key asked for twice is read once
		/** @type {string[]} */
		const read = [];
		const counting = createBlobsStore(() => ({
			get: async (/** @type {string} */ k) => (read.push(k), { n: 1 })
		}));
		await counting.getMany(['classes', 'teachers', 'classes']);
		expect(read.sort()).toEqual(['classes', 'teachers']);
	});

	it('getMany keeps at most 25 reads open at once (a function must not open hundreds of connections), and reads them all', async () => {
		let open = 0;
		let most = 0;
		let reads = 0;
		const s = createBlobsStore(() => ({
			get: async () => {
				reads++;
				most = Math.max(most, ++open);
				await sleep(2);
				open--;
				return { n: 1 };
			}
		}));
		const keys = Array.from({ length: 100 }, (_, i) => `daily/2026-11-01/${i}`);
		expect((await s.getMany(keys)).size).toBe(100);
		expect(reads).toBe(100);
		expect(most).toBeGreaterThan(1);
		expect(most).toBeLessThanOrEqual(25);
	});

	it('update creates a missing key, then changes it, one step at a time', async () => {
		const s = fresh();
		/** @type {(cur: any) => any} */
		const plusOne = (cur) => ({ n: (cur?.n ?? 0) + 1 });
		expect(await s.update('totals', plusOne)).toEqual({ n: 1 });
		for (let i = 0; i < 9; i++) await s.update('totals', plusOne);
		expect(await s.get('totals')).toEqual({ n: 10 });
	});

	it('refuses a key that is not a short lowercase path', async () => {
		const s = fresh();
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
			await expect(s.getMany([bad])).rejects.toThrow('bad key');
			await expect(s.set(bad, 1)).rejects.toThrow('bad key');
			await expect(s.update(bad, () => 1)).rejects.toThrow('bad key');
			await expect(s.delete(bad)).rejects.toThrow('bad key');
		}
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

	it('gives up with an error, not a silent loss, after too many lost races (and does not wait after the last)', async () => {
		let writes = 0;
		/** @type {number[]} */
		const pauses = [];
		const stub = {
			getWithMetadata: async () => ({ data: { n: 1 }, etag: 'e', metadata: {} }),
			setJSON: async () => (writes++, { modified: false })
		};
		const s = createBlobsStore(() => stub, { tries: 3, pause: async (ms) => void pauses.push(ms) });
		await expect(s.update('totals', (c) => c)).rejects.toThrow('stats store busy');
		expect(writes).toBe(3);
		expect(pauses).toHaveLength(2);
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

	it('shows any other error as it is (no quiet fallback to anything else)', async () => {
		const s = createBlobsStore(() => {
			throw new Error('MissingBlobsEnvironmentError');
		});
		await expect(s.get('totals')).rejects.toThrow('MissingBlobsEnvironmentError');
		await expect(s.getMany(['totals'])).rejects.toThrow('MissingBlobsEnvironmentError');
	});
});

describe('the counters written through Blobs', () => {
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
	const first = () => 0;

	it('recordPing leaves exactly the same counters in a folder of files and in Netlify Blobs', async () => {
		const files = createFileStore(path.join(await tmp(), 'stats'));
		const blobs = fresh();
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

	it('loadSummary reads the same numbers from Blobs as from files', async () => {
		const files = createFileStore(path.join(await tmp(), 'stats'));
		const blobs = fresh();
		/** @type {any[]} */
		const sums = [];
		for (const store of [files, blobs]) {
			for (let d = 1; d <= 3; d++)
				for (let i = 0; i < 6; i++)
					await recordPing(
						store,
						ping({ first: i < 2, band: i % 2 ? '78' : '912' }),
						new Date(Date.UTC(2026, 10, 10 + d, 20)),
						() => i / 6
					);
			sums.push(await loadSummary(store, { now: NOW, enabled: true }));
		}
		expect(sums[1]).toEqual(sums[0]);
		expect(sums[0].installs).toBeGreaterThan(0);
	});

	it('takes a burst of 40 pings at once without losing or refusing one (the bell), because they are spread out', async () => {
		/** @type {Map<string, { data: unknown, etag: string }>} */
		const m = new Map();
		let n = 0;
		// a Blobs-like store with a conditional write and a round trip on every call, run through the real createBlobsStore
		const stub = {
			async getWithMetadata(/** @type {string} */ k) {
				await sleep(2);
				const e = m.get(k);
				return e ? { data: JSON.parse(JSON.stringify(e.data)), etag: e.etag, metadata: {} } : null;
			},
			async get(/** @type {string} */ k) {
				await sleep(2);
				const e = m.get(k);
				return e ? JSON.parse(JSON.stringify(e.data)) : null;
			},
			async setJSON(/** @type {string} */ k, /** @type {unknown} */ v, /** @type {any} */ o = {}) {
				await sleep(2);
				const e = m.get(k);
				if ((o.onlyIfNew && e) || (o.onlyIfMatch !== undefined && e?.etag !== o.onlyIfMatch))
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
		const blobs = createBlobsStore(() => stub, { pause: async () => {} });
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

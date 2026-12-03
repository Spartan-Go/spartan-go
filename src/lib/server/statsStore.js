/**
 * Where the usage counters live. One tiny interface, three homes:
 *
 *  - on Cloudflare (the Worker that serves the app): D1, Cloudflare's SQLite database, one table in the database
 *    bound to the project as STATS_DB (migrations/0001_stats.sql);
 *  - on Netlify (the old address; a build made with DEPLOY_TARGET=netlify): Netlify Blobs, see statsBlobsStore.js. Only
 *    host/netlify.js loads it, so a Cloudflare build does not contain it;
 *  - everywhere else (vite dev, tests, vite preview): plain JSON files under .stats-dev/ (git-ignored), see
 *    statsFileStore.js. The Worker never loads that file.
 *
 * Only counters are ever stored here (stats.js decides what a counter is). Every home offers the same calls, and
 * `update` is a safe read-modify-write: two pings landing at the same moment cannot lose each other's count
 * (D1 and Blobs: a conditional write that retries when another write won; files: one writer at a time).
 *
 * The Free plan allows 50 D1 queries per request, and a db.batch() counts as ONE. So reading many keys is one
 * batch (getMany), and nothing here loops over keys with a query each.
 */

import { inWorkerd } from './runtime.js';
import { d1Binding as hostD1Binding, blobsStore } from '#host';

/**
 * @typedef {object} StatsStore
 * @property {(key: string) => Promise<any | null>} get the JSON saved under key, or null
 * @property {(keys: string[]) => Promise<Map<string, any>>} getMany the JSON saved under each key that has some
 *   (a key with nothing is left out), read together: one round trip, not one per key
 * @property {(key: string, value: unknown) => Promise<void>} set
 * @property {(prefix: string) => Promise<string[]>} list every key that starts with prefix, sorted
 * @property {(key: string) => Promise<void>} delete
 * @property {(key: string, change: (current: any | null) => unknown) => Promise<any>} update read, change and
 *   write in one step; resolves to what was written. `change` may run more than once, so it must be pure.
 */

/**
 * The part of a D1 database this file uses (the shape of the binding, so a test can stand in for it).
 * @typedef {object} D1Like
 * @property {(sql: string) => any} prepare
 * @property {(statements: any[]) => Promise<any[]>} batch
 */

/** The table the counters are kept in (migrations/0001_stats.sql creates it). */
export const TABLE = 'stats_kv';
/** The name of the D1 binding in wrangler.jsonc, and so in the Worker's environment. */
export const BINDING = 'STATS_DB';

/**
 * Counting is switched on but there is nowhere to keep the counts (the D1 binding is missing from the project).
 * The stats endpoints answer 503 and say so in the log; nothing is counted and nothing is written elsewhere.
 */
export class StatsStoreUnavailable extends Error {
	/** @param {string} [message] */
	constructor(message = 'the counters have no database') {
		super(message);
		this.name = 'StatsStoreUnavailable';
	}
}

/**
 * A counter could not be saved because other pings kept getting in first, every time it tried. This is contention on
 * one key (many pings at the same moment), not an outage: the phone asks again later. It has a name of its own so the
 * server log (which prints only the kind of an error) can tell the two apart.
 */
export class StatsStoreBusy extends Error {
	/** @param {string} [message] */
	constructor(message = 'stats store busy') {
		super(message);
		this.name = 'StatsStoreBusy';
	}
}

/**
 * The database is bound but the counters table is not in it: the migration (migrations/0001_stats.sql) was never applied
 * to it, which is easy to forget on the first deploy. Without a name of its own this logs like any D1 error ("Error"),
 * and nothing says what to do. The log line adds the hint (statsHttp.js, errorHint).
 */
export class StatsStoreNotMigrated extends Error {
	/** @param {string} [message] */
	constructor(message = 'the counters table is missing from the database') {
		super(message);
		this.name = 'StatsStoreNotMigrated';
	}
}

/** Whether D1 said that our table does not exist ("D1_ERROR: no such table: stats_kv: SQLITE_ERROR"). @param {unknown} e */
const isMissingTable = (e) =>
	e instanceof Error && /no such table/i.test(e.message) && e.message.includes(TABLE);

/**
 * One call to D1. A missing counters table becomes StatsStoreNotMigrated; every other failure passes through as it is.
 * @template T @param {() => T | Promise<T>} op @returns {Promise<T>}
 */
async function d1call(op) {
	try {
		return await op();
	} catch (e) {
		throw isMissingTable(e) ? new StatsStoreNotMigrated() : e;
	}
}

/** Keys are short paths such as daily/2026-11-14/3. No dots, so nothing can climb out of a folder. @param {string} key */
export function assertKey(key) {
	if (
		typeof key !== 'string' ||
		key.length > 80 ||
		!/^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_-]*)*$/.test(key)
	)
		throw new Error('bad key');
}

const wait = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

/** The most bound values one D1 query takes. */
const MAX_PARAMS = 100;

/** @param {string} text @returns {any | null} the JSON, or null for text that is not (a damaged row reads as empty, and the next write repairs it) */
function parse(text) {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

/**
 * The smallest string above every string that starts with `prefix`, so a key range can stand in for startsWith.
 * (Not LIKE: `_` is a key character, and in LIKE it matches any character.) @param {string} prefix
 */
function prefixEnd(prefix) {
	for (let i = prefix.length - 1; i >= 0; i--) {
		const c = prefix.charCodeAt(i);
		if (c < 0xffff) return prefix.slice(0, i) + String.fromCharCode(c + 1);
	}
	return null;
}

// ---------------------------------------------------------------------------------------------------------------
// D1 (production)
// ---------------------------------------------------------------------------------------------------------------

/**
 * The counters in a D1 table: stats_kv(key TEXT PRIMARY KEY, value TEXT, version INTEGER).
 *
 * `update` never takes a lock. It reads the row and its version, runs `change`, and writes back only if the version
 * is still the one it read (UPDATE ... WHERE key = ? AND version = ?, or INSERT ... ON CONFLICT DO NOTHING for a
 * row that was not there), then looks at meta.changes: 1 means this write won, 0 means another ping wrote first, so
 * it reads again and redoes the change on top of theirs. Each try is two queries and the Free plan allows 50
 * queries a request, so the number of tries is small.
 *
 * @param {D1Like} db
 * @param {{ tries?: number, pause?: (ms: number) => Promise<void> }} [options]
 * @returns {StatsStore}
 */
export function createD1Store(db, { tries = 8, pause = wait } = {}) {
	/** @param {string} sql @param {...unknown} values */
	const q = (sql, ...values) => db.prepare(sql).bind(...values);

	return {
		get: async (key) => {
			assertKey(key);
			const row = await d1call(() => q(`SELECT value FROM ${TABLE} WHERE key = ?1`, key).first());
			return row ? parse(row.value) : null;
		},
		async getMany(keys) {
			for (const k of keys) assertKey(k);
			/** @type {Map<string, any>} */
			const got = new Map();
			const unique = [...new Set(keys)];
			if (!unique.length) return got;
			// One batch, however many keys: a batch is a single query as far as the Free plan's 50 is concerned.
			/** @type {any[]} */
			const statements = [];
			for (let i = 0; i < unique.length; i += MAX_PARAMS) {
				const part = unique.slice(i, i + MAX_PARAMS);
				const marks = part.map((_, n) => `?${n + 1}`).join(', ');
				statements.push(q(`SELECT key, value FROM ${TABLE} WHERE key IN (${marks})`, ...part));
			}
			for (const result of await d1call(() => db.batch(statements)))
				for (const row of result.results ?? []) {
					const v = parse(row.value);
					if (v != null) got.set(row.key, v);
				}
			return got;
		},
		set: async (key, value) => {
			assertKey(key);
			// An upsert that also moves the version on, so an update that read the old value cannot write over this.
			await d1call(() =>
				q(
					`INSERT INTO ${TABLE} (key, value) VALUES (?1, ?2)
				 ON CONFLICT (key) DO UPDATE SET value = excluded.value, version = version + 1`,
					key,
					JSON.stringify(value)
				).run()
			);
		},
		list: async (prefix) => {
			// Every stored key passes assertKey, so a prefix outside its alphabet matches nothing.
			if (typeof prefix !== 'string' || !/^[a-z0-9_/-]*$/.test(prefix)) return [];
			const end = prefix ? prefixEnd(prefix) : null;
			const { results } = await d1call(() =>
				prefix === ''
					? q(`SELECT key FROM ${TABLE} ORDER BY key`).all()
					: end === null
						? q(`SELECT key FROM ${TABLE} WHERE key >= ?1 ORDER BY key`, prefix).all()
						: q(
								`SELECT key FROM ${TABLE} WHERE key >= ?1 AND key < ?2 ORDER BY key`,
								prefix,
								end
							).all()
			);
			return /** @type {{ key: string }[]} */ (results ?? []).map((r) => r.key);
		},
		delete: async (key) => {
			assertKey(key);
			await d1call(() => q(`DELETE FROM ${TABLE} WHERE key = ?1`, key).run());
		},
		async update(key, change) {
			assertKey(key);
			for (let attempt = 0; attempt < tries; attempt++) {
				const row = await d1call(() =>
					q(`SELECT value, version FROM ${TABLE} WHERE key = ?1`, key).first()
				);
				const next = change(row ? parse(row.value) : null);
				const json = JSON.stringify(next);
				const res = await d1call(() =>
					row
						? q(
								`UPDATE ${TABLE} SET value = ?2, version = version + 1 WHERE key = ?1 AND version = ?3`,
								key,
								json,
								row.version
							).run()
						: q(
								`INSERT INTO ${TABLE} (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO NOTHING`,
								key,
								json
							).run()
				);
				if (res?.meta?.changes === 1) return next;
				// Another ping wrote this key first. Full jitter: a random wait up to a ceiling that doubles, so
				// pings that collided do not collide again. No wait after the last try: nothing follows it.
				if (attempt < tries - 1)
					await pause(5 + Math.floor(Math.random() * Math.min(600, 30 * 2 ** attempt)));
			}
			throw new StatsStoreBusy();
		}
	};
}

// ---------------------------------------------------------------------------------------------------------------
// Choosing
// ---------------------------------------------------------------------------------------------------------------

/** @type {{ db: D1Like, store: StatsStore } | null} */ let d1 = null;
/** @type {StatsStore | null} */ let files = null;

/**
 * The D1 binding of this Worker, or null when the project has none (the host file reads it from the Worker's
 * environment, see host/cloudflare.js).
 * @returns {Promise<D1Like | null>}
 */
const d1Binding = () => hostD1Binding(BINDING);

/**
 * Whether a store exists to count into: always, outside Cloudflare (files), and on Cloudflare only if the D1
 * binding is there. Reads nothing and writes nothing, so it is safe to ask while counting is on.
 */
export async function hasStatsStore() {
	return !inWorkerd() || (await d1Binding()) !== null;
}

/**
 * The store for this request.
 *  - On Cloudflare: D1. With no STATS_DB binding it throws StatsStoreUnavailable. It never falls back to files:
 *    a Worker's disk is gone after the request, and counts that look saved but are not are worse than none.
 *  - On Netlify, for a request the adapter gave `platform.context` (a Netlify function): Netlify Blobs, never files,
 *    for the same reason: a function's disk is read-only and gone after the request.
 *  - Anywhere else: files under STATS_DEV_DIR, or .stats-dev/ in the working folder.
 * @param {unknown} [platform] the request's platform (only a Netlify build looks at it)
 * @returns {Promise<StatsStore>}
 * @throws {StatsStoreUnavailable}
 */
export async function getStatsStore(platform) {
	if (inWorkerd()) {
		const db = await d1Binding();
		if (!db) throw new StatsStoreUnavailable('the STATS_DB binding is missing');
		if (d1?.db !== db) d1 = { db, store: createD1Store(db) };
		return d1.store;
	}
	const blobs = await blobsStore(platform);
	if (blobs) return blobs;
	if (!files) {
		// Loaded only outside Cloudflare, so the deployed Worker never touches the file system.
		const { createFileStore } = await import('./statsFileStore.js');
		files = createFileStore(process.env.STATS_DEV_DIR || process.cwd() + '/.stats-dev');
	}
	return files;
}

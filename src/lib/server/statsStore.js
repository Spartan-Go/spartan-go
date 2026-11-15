/**
 * Where the usage counters live. One tiny interface, two homes:
 *
 *  - on Netlify: Netlify Blobs, a store named "stats" read with strong consistency;
 *  - everywhere else (vite dev, tests, vite preview): plain JSON files under .stats-dev/ (git-ignored).
 *
 * Only counters are ever stored here (stats.js decides what a counter is). Both homes offer the same five
 * calls, and `update` is a safe read-modify-write: two pings landing at the same moment cannot lose each
 * other's count (Blobs: a conditional write that retries when another write won; files: one writer at a time).
 */
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** The Netlify Blobs store the counters are kept in. */
export const STORE_NAME = 'stats';

/**
 * @typedef {object} StatsStore
 * @property {(key: string) => Promise<any | null>} get the JSON saved under key, or null
 * @property {(key: string, value: unknown) => Promise<void>} set
 * @property {(prefix: string) => Promise<string[]>} list every key that starts with prefix
 * @property {(key: string) => Promise<void>} delete
 * @property {(key: string, change: (current: any | null) => unknown) => Promise<any>} update read, change and
 *   write in one step; resolves to what was written. `change` may run more than once, so it must be pure.
 */

/** Keys are short paths such as daily/2026-11-14/3. No dots, so nothing can climb out of the folder. @param {string} key */
function assertKey(key) {
	if (
		typeof key !== 'string' ||
		key.length > 80 ||
		!/^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_-]*)*$/.test(key)
	)
		throw new Error('bad key');
}

const wait = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------------------------------------------
// Files (development, tests, preview)
// ---------------------------------------------------------------------------------------------------------------

/**
 * @param {string} dir the folder the files live in (created on the first write)
 * @returns {StatsStore}
 */
export function createFileStore(dir) {
	const root = path.resolve(dir);
	/** @param {string} key */
	const fileOf = (key) => {
		assertKey(key);
		return path.join(root, ...key.split('/')) + '.json';
	};
	/** @type {Map<string, Promise<unknown>>} the tail of each key's queue of writers */
	const queues = new Map();

	/** @param {string} key */
	async function read(key) {
		try {
			return JSON.parse(await readFile(fileOf(key), 'utf8'));
		} catch (e) {
			// A missing file is "nothing yet". A damaged one is treated the same, so the next write repairs it.
			if (/** @type {any} */ (e)?.code === 'ENOENT' || e instanceof SyntaxError) return null;
			throw e;
		}
	}
	/** @param {string} key @param {unknown} value */
	async function write(key, value) {
		const file = fileOf(key);
		await mkdir(path.dirname(file), { recursive: true });
		const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
		await writeFile(tmp, JSON.stringify(value));
		await rename(tmp, file);
	}
	/** One writer at a time per key. @template T @param {string} key @param {() => Promise<T>} job @returns {Promise<T>} */
	function serial(key, job) {
		const prev = queues.get(key) ?? Promise.resolve();
		const run = prev.then(job, job);
		const tail = run.catch(() => {});
		queues.set(key, tail);
		tail.then(() => {
			if (queues.get(key) === tail) queues.delete(key);
		});
		return run;
	}
	/** @param {string} from @param {string[]} out */
	async function walk(from, out) {
		let entries;
		try {
			entries = await readdir(from, { withFileTypes: true });
		} catch {
			return;
		}
		for (const e of entries) {
			const full = path.join(from, e.name);
			if (e.isDirectory()) await walk(full, out);
			else if (e.name.endsWith('.json'))
				out.push(path.relative(root, full).slice(0, -'.json'.length).split(path.sep).join('/'));
		}
	}

	return {
		get: (key) => read(key),
		set: (key, value) => serial(key, () => write(key, value)),
		async list(prefix) {
			/** @type {string[]} */
			const keys = [];
			await walk(root, keys);
			return keys.filter((k) => k.startsWith(prefix)).sort();
		},
		delete: (key) => serial(key, () => rm(fileOf(key), { force: true })),
		update: (key, change) =>
			serial(key, async () => {
				const next = change(await read(key));
				await write(key, next);
				return next;
			})
	};
}

// ---------------------------------------------------------------------------------------------------------------
// Netlify Blobs (production)
// ---------------------------------------------------------------------------------------------------------------

/**
 * @typedef {(options: { name: string, consistency: 'strong' | 'eventual' }) => any} GetStore
 *   getStore from @netlify/blobs. The Netlify runtime puts the site id and token in the environment, so
 *   the name and the consistency are all it needs.
 */

/**
 * @param {GetStore} getStoreFn
 * @param {{ tries?: number, pause?: (ms: number) => Promise<void> }} [options]
 * @returns {StatsStore}
 */
export function createBlobsStore(getStoreFn, { tries = 10, pause = wait } = {}) {
	/** @type {'strong' | 'eventual'} */
	let mode = 'strong';
	/** @type {{ mode: string, store: any } | null} */
	let opened = null;
	const open = () => {
		if (!opened || opened.mode !== mode)
			opened = { mode, store: getStoreFn({ name: STORE_NAME, consistency: mode }) };
		return opened.store;
	};
	/**
	 * Strong reads need an "uncached" address in the environment. If a deploy ever lacks it, Blobs says so with
	 * a BlobsConsistencyError; fall back to ordinary reads for good rather than failing every ping.
	 * @template T @param {(store: any) => Promise<T>} op @returns {Promise<T>}
	 */
	async function run(op) {
		try {
			return await op(open());
		} catch (e) {
			if (mode === 'strong' && /** @type {any} */ (e)?.name === 'BlobsConsistencyError') {
				mode = 'eventual';
				return op(open());
			}
			throw e;
		}
	}

	return {
		get: async (key) => {
			assertKey(key);
			return run((s) => s.get(key, { type: 'json' }));
		},
		set: async (key, value) => {
			assertKey(key);
			await run((s) => s.setJSON(key, value));
		},
		list: async (prefix) => {
			const { blobs } = await run((s) => s.list({ prefix }));
			return /** @type {{ key: string }[]} */ (blobs).map((b) => b.key).sort();
		},
		delete: async (key) => {
			assertKey(key);
			await run((s) => s.delete(key));
		},
		async update(key, change) {
			assertKey(key);
			for (let attempt = 0; attempt < tries; attempt++) {
				const got = await run((s) => s.getWithMetadata(key, { type: 'json' }));
				const next = change(got ? got.data : null);
				// Write only if nobody wrote since the read (onlyIfMatch with the read's etag, or onlyIfNew when there
				// was nothing). If another ping won, read again and redo the change on top of theirs.
				const condition = !got ? { onlyIfNew: true } : got.etag ? { onlyIfMatch: got.etag } : {};
				const res = await run((s) => s.setJSON(key, next, condition));
				if (res?.modified !== false) return next;
				// Full jitter: a random wait up to a ceiling that doubles, so pings that collided do not collide again.
				await pause(5 + Math.floor(Math.random() * Math.min(600, 30 * 2 ** attempt)));
			}
			throw new Error('stats store busy');
		}
	};
}

// ---------------------------------------------------------------------------------------------------------------
// Choosing
// ---------------------------------------------------------------------------------------------------------------

/** @type {StatsStore | null} */ let blobs = null;
/** @type {StatsStore | null} */ let files = null;

/**
 * The store for this request. On Netlify the adapter hands the request `platform.context` (the Netlify
 * Functions context), and that is what says "this is Netlify": Blobs is used then. Anywhere else, files under
 * .stats-dev/ (or STATS_DEV_DIR, for a dev server of your own).
 * @param {{ context?: unknown } | undefined} platform
 * @returns {Promise<StatsStore>}
 */
export async function getStatsStore(platform) {
	if (platform?.context) {
		if (!blobs) {
			// Loaded only on Netlify: development and tests never touch the Blobs client.
			const { getStore } = await import('@netlify/blobs');
			blobs = createBlobsStore(/** @type {GetStore} */ (getStore));
		}
		return blobs;
	}
	return (files ??= createFileStore(
		process.env.STATS_DEV_DIR || path.join(process.cwd(), '.stats-dev')
	));
}

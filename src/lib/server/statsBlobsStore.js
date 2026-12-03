/**
 * The counters in Netlify Blobs: the home of the counters on the Netlify host (the old address). The same calls as every
 * StatsStore (see statsStore.js). Never used on Cloudflare, which keeps them in D1: it is loaded only through
 * host/netlify.js, so a Cloudflare build does not contain it.
 *
 * It is the store the app used on Netlify before the move to Cloudflare (the code is the same; `getMany` is new, because
 * the dashboard reads its keys through it now). `update` is a safe read-modify-write: a conditional write that retries
 * when another ping won, so two pings landing at the same moment cannot lose each other's count.
 */
import { assertKey } from './statsStore.js';

/** The Netlify Blobs store the counters are kept in. */
export const STORE_NAME = 'stats';

const wait = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

/** How many keys are read at once by getMany (a Netlify function may open many connections, but not hundreds). */
const READ_AT_ONCE = 25;

/**
 * @typedef {(options: { name: string, consistency: 'strong' | 'eventual' }) => any} GetStore
 *   getStore from @netlify/blobs. The Netlify runtime puts the site id and token in the environment, so
 *   the name and the consistency are all it needs.
 */

/**
 * @param {GetStore} getStoreFn
 * @param {{ tries?: number, pause?: (ms: number) => Promise<void> }} [options]
 * @returns {import('./statsStore.js').StatsStore}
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
		async getMany(keys) {
			for (const k of keys) assertKey(k);
			/** @type {Map<string, any>} */
			const got = new Map();
			const unique = [...new Set(keys)];
			for (let i = 0; i < unique.length; i += READ_AT_ONCE)
				await Promise.all(
					unique.slice(i, i + READ_AT_ONCE).map(async (k) => {
						const v = await run((s) => s.get(k, { type: 'json' }));
						if (v != null) got.set(k, v);
					})
				);
			return got;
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
				if (attempt < tries - 1)
					await pause(5 + Math.floor(Math.random() * Math.min(600, 30 * 2 ** attempt)));
			}
			throw new Error('stats store busy');
		}
	};
}

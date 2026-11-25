/**
 * The counters as plain JSON files under a folder: the home of the counters in development, in tests and in
 * `vite preview` (and the only one scripts/seed-stats.mjs can write to). Never used on Cloudflare: that is D1
 * (statsStore.js). It lives in its own file so the deployed Worker never has to load it.
 *
 * Same five calls as every StatsStore (see statsStore.js), plus getMany. `update` is one writer at a time per key,
 * so two pings landing together cannot lose each other's count.
 */
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { assertKey } from './statsStore.js';

/**
 * @param {string} dir the folder the files live in (created on the first write)
 * @returns {import('./statsStore.js').StatsStore}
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
		async getMany(keys) {
			/** @type {Map<string, any>} */
			const got = new Map();
			// Small batches, so a burst of reads never opens hundreds of files at once.
			for (let i = 0; i < keys.length; i += 40)
				await Promise.all(
					keys.slice(i, i + 40).map(async (k) => {
						const v = await read(k);
						if (v != null) got.set(k, v);
					})
				);
			return got;
		},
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

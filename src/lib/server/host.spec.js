/**
 * The two host files (src/lib/server/host/cloudflare.js and netlify.js) and the rule that keeps them apart: every
 * piece of code that only one host can run lives in one of them, and `#host` is the one the build chose.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import * as cloudflare from './host/cloudflare.js';
import * as netlify from './host/netlify.js';

const root = path.resolve(import.meta.dirname, '../../..');
const read = (/** @type {string} */ rel) => readFileSync(path.join(root, rel), 'utf8');

afterEach(() => {
	vi.unstubAllGlobals();
	vi.doUnmock('cloudflare:workers');
	vi.doUnmock('@netlify/blobs');
	vi.resetModules();
});

/** The code of a file, without its comments (a comment may name anything). @param {string} t */
const code = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** @param {string} dir @returns {string[]} */
function sources(dir) {
	return readdirSync(dir).flatMap((f) => {
		const p = path.join(dir, f);
		return statSync(p).isDirectory() ? sources(p) : /\.(js|ts|svelte)$/.test(f) ? [p] : [];
	});
}

describe('the two host files', () => {
	it('export exactly the same names, so the app cannot ask one host for what only the other has', () => {
		expect(Object.keys(netlify).sort()).toEqual(Object.keys(cloudflare).sort());
		expect(Object.keys(cloudflare).sort()).toEqual(
			[
				'HOST',
				'STALE_WHEN_RENEWAL_FAILS',
				'afterResponse',
				'blobsStore',
				'd1Binding',
				'edgeCache'
			].sort()
		);
		expect([cloudflare.HOST, netlify.HOST]).toEqual(['cloudflare', 'netlify']);
		for (const name of ['afterResponse', 'blobsStore', 'd1Binding', 'edgeCache'])
			expect(typeof (/** @type {any} */ (cloudflare)[name]), name).toBe('function');
	});

	it('#host is the Cloudflare file in this (default) project, and the build picks the file by DEPLOY_TARGET', async () => {
		const host = await import('#host');
		expect(host.HOST).toBe('cloudflare');
		expect(JSON.parse(read('package.json')).imports['#host']).toBe(
			'./src/lib/server/host/cloudflare.js'
		);
		const config = read('vite.config.js');
		expect(config).toMatch(/process\.env\.VITEST \? 'cloudflare' : deployTarget\(\)/);
		expect(config).toMatch(/find: \/\^#host\$\/, replacement: hostFile\(TARGET\)/);
		expect(config).toMatch(/hostFile\('netlify'\)/); // the netlify test project
	});

	it('only the Netlify host can wait until after a response or keep an answer, and only when the request has a Netlify context', async () => {
		const later = vi.fn();
		const ctx = { context: { waitUntil: later } };
		expect(netlify.edgeCache(undefined)).toBeNull();
		expect(netlify.edgeCache({})).toBeNull();
		expect(netlify.edgeCache({ context: null })).toBeNull();
		expect(netlify.edgeCache({ context: 'not an object' })).toBeNull();
		const cache = netlify.edgeCache(ctx);
		expect(cache).not.toBeNull();
		expect(netlify.edgeCache({ context: {} })).toBe(cache); // one cache for the instance

		expect(await netlify.afterResponse(undefined)).toBeNull();
		expect(await netlify.afterResponse({ context: {} })).toBeNull(); // no waitUntil: looked up, never assumed
		expect(await netlify.afterResponse({ context: { waitUntil: 'nope' } })).toBeNull();
		const job = Promise.resolve();
		/** @type {(job: Promise<unknown>) => void} */ (await netlify.afterResponse(ctx))(job);
		expect(later).toHaveBeenCalledWith(job);
		expect(await netlify.d1Binding('STATS_DB')).toBeNull();
		expect(await netlify.blobsStore(undefined)).toBeNull();
		expect(await netlify.blobsStore({})).toBeNull();
	});

	it('the Netlify host keeps ONE Blobs store per instance, and a load that failed is tried again by the next request', async () => {
		vi.resetModules();
		let fail = true;
		let made = 0;
		// the client "loads" but its getStore cannot be read the first time: the load fails after the import, in the same module
		vi.doMock('@netlify/blobs', () => ({
			get getStore() {
				if (fail) throw new Error('the Blobs client could not be loaded');
				made++;
				return () => ({});
			}
		}));
		const host = await import('./host/netlify.js');
		const platform = { context: {} };
		await expect(host.blobsStore(platform)).rejects.toThrow(/could not be loaded/);
		fail = false;
		// four requests arrive together on the same instance: one store is made, and all of them get it
		const stores = await Promise.all([1, 2, 3, 4].map(() => host.blobsStore(platform)));
		expect(stores[0]).toBeTruthy();
		for (const st of stores) expect(st).toBe(stores[0]);
		expect(made).toBe(1);
		expect(await host.blobsStore(platform)).toBe(stores[0]);
		expect(made).toBe(1);
	});

	it('the Cloudflare host ignores a platform with a context (the adapter fakes one in dev): no Blobs, no Netlify cache', async () => {
		const platform = { context: { waitUntil() {} } };
		expect(await cloudflare.blobsStore(platform)).toBeNull();
		expect(cloudflare.edgeCache(platform)).toBeNull(); // not in the Worker: no cache
		expect(await cloudflare.afterResponse(platform)).toBeNull();
	});

	it('the Cloudflare host uses the Worker only when it is the Worker, and says the Worker never needs the stale fallback', async () => {
		const defaultCache = { match() {}, put() {} };
		vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
		vi.stubGlobal('caches', { default: defaultCache });
		expect(cloudflare.edgeCache()).toBe(defaultCache);
		vi.stubGlobal('navigator', { userAgent: 'Node.js/24' });
		expect(cloudflare.edgeCache()).toBeNull();
		expect(cloudflare.STALE_WHEN_RENEWAL_FAILS).toBe(false);
		expect(netlify.STALE_WHEN_RENEWAL_FAILS).toBe(true);
	});

	it('the Cloudflare host finds the D1 binding by name, and only a real one', async () => {
		const db = { prepare() {}, batch() {} };
		vi.resetModules();
		vi.doMock('cloudflare:workers', () => ({
			env: { STATS_DB: db, OTHER: {}, FAKE: { prepare() {} } }
		}));
		const host = await import('./host/cloudflare.js');
		expect(await host.d1Binding('STATS_DB')).toBe(db);
		expect(await host.d1Binding('OTHER')).toBeNull(); // not a database
		expect(await host.d1Binding('FAKE')).toBeNull(); // no batch
		expect(await host.d1Binding('NOPE')).toBeNull();
	});
});

describe('which host code may be where', () => {
	const files = sources(path.join(root, 'src')).filter((f) => !/\.spec\.js$|\.d\.ts$/.test(f)); // types only: src/cloudflare.d.ts
	const hostDir = path.join(root, 'src/lib/server/host') + path.sep;

	it('nothing outside src/lib/server/host/ imports cloudflare:workers, reads `caches`, or imports @netlify/blobs', () => {
		const offenders = files
			.filter((f) => !f.startsWith(hostDir))
			.filter((f) =>
				/cloudflare:workers|@netlify\/|\bcaches\b\s*[.[]|\(\s*caches\b|typeof caches/.test(
					code(readFileSync(f, 'utf8'))
				)
			)
			.map((f) => path.relative(root, f));
		expect(offenders).toEqual([]);
	});

	it('the Cloudflare host file knows nothing of Netlify, and the Netlify host file nothing of Cloudflare', () => {
		expect(code(read('src/lib/server/host/cloudflare.js'))).not.toMatch(/netlify/i);
		const nl = code(read('src/lib/server/host/netlify.js'));
		expect(nl).not.toMatch(/cloudflare:|caches|workerd|wrangler/i);
		expect(nl).toMatch(/import\('@netlify\/blobs'\)/); // and it is the only place that names the client
	});

	it('the Blobs store and the memory cache are reached only through the Netlify host file', () => {
		const importers = files
			.filter((f) => /statsBlobsStore|memoryCache/.test(code(readFileSync(f, 'utf8'))))
			.map((f) => path.relative(root, f))
			.filter((f) => !/memoryCache\.js$|statsBlobsStore\.js$/.test(f));
		expect(importers).toEqual(['src/lib/server/host/netlify.js']);
	});
});

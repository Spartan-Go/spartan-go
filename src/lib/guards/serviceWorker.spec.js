/**
 * What the service worker (static/serviceWorker.js) leaves alone, checked by running the file: it is loaded with a
 * stand-in `self`, `caches` and `fetch`, and fetch events are sent to it. Requests it must never touch (the live
 * /api answers, the owner's dashboard, Cloudflare's own /cdn-cgi/ pages) must reach the network untouched, which
 * is to say the worker never calls respondWith for them; everything else is answered network-first and kept.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const source = readFileSync(
	path.resolve(import.meta.dirname, '../../../static/serviceWorker.js'),
	'utf8'
);
const ORIGIN = 'https://spartan.test';

/**
 * Run the worker's file and hand back what it registered, and what it did to the stand-in cache.
 * @param {{ fetchImpl?: (req: any) => Promise<Response> }} [o]
 */
function loadWorker({ fetchImpl = async () => new Response('page') } = {}) {
	/** @type {Record<string, (e: any) => void>} */
	const listeners = {};
	/** @type {string[]} */
	const stored = [];
	const cache = {
		put: vi.fn(async (/** @type {string} */ key) => void stored.push(key)),
		addAll: async () => {},
		add: async () => {},
		match: async () => undefined
	};
	const stand = {
		self: {
			addEventListener: (/** @type {string} */ type, /** @type {(e: any) => void} */ fn) =>
				void (listeners[type] = fn),
			skipWaiting: () => {},
			clients: { claim: () => {} }
		},
		caches: {
			open: async () => cache,
			match: async () => undefined,
			keys: async () => [],
			delete: async () => true
		},
		location: { origin: ORIGIN },
		fetch: vi.fn(fetchImpl)
	};
	new Function('self', 'caches', 'location', 'fetch', source)(
		stand.self,
		stand.caches,
		stand.location,
		stand.fetch
	);
	return { listeners, stored, fetch: stand.fetch };
}

/**
 * Send a request through the worker's fetch handler. Resolves to whether the worker took it over.
 * @param {ReturnType<typeof loadWorker>} w
 * @param {string} url
 * @param {{ method?: string, mode?: string }} [req]
 */
async function visit(w, url, { method = 'GET', mode = 'cors' } = {}) {
	/** @type {Promise<unknown> | null} */
	let answer = null;
	const event = {
		request: { method, url, mode },
		respondWith: vi.fn((/** @type {Promise<unknown>} */ p) => void (answer = p))
	};
	w.listeners.fetch(event);
	if (answer) await answer;
	return { took: event.respondWith.mock.calls.length > 0 };
}

describe('the service worker leaves these requests to the network', () => {
	it('registers the handlers it should (the file ran)', () => {
		const w = loadWorker();
		expect(Object.keys(w.listeners).sort()).toEqual([
			'activate',
			'fetch',
			'install',
			'notificationclick'
		]);
	});

	it.each([
		['the live calendar', '/api/calendar?id=3'],
		['a stats count', '/api/stats/ping'],
		['Ask', '/api/ask'],
		['Cloudflare’s trace page', '/cdn-cgi/trace'],
		['Cloudflare’s challenge scripts', '/cdn-cgi/challenge-platform/h/b/scripts/jsd/main.js'],
		['the owner’s dashboard', '/admin'],
		['a page under the dashboard', '/admin/x']
	])('%s (%s)', async (_what, p) => {
		const w = loadWorker();
		expect((await visit(w, ORIGIN + p)).took).toBe(false);
		expect(w.fetch).not.toHaveBeenCalled(); // not even looked at
		expect(w.stored).toEqual([]);
	});

	it('anything that is not a GET to this site', async () => {
		const w = loadWorker();
		expect((await visit(w, ORIGIN + '/calendar', { method: 'POST' })).took).toBe(false);
		expect((await visit(w, 'https://elsewhere.example/calendar')).took).toBe(false);
	});
});

describe('the service worker answers everything else, network first, and keeps good answers', () => {
	it.each(['/', '/calendar', '/settings', '/_app/immutable/entry/app.AbC123.js', '/manifest.json'])(
		'%s',
		async (p) => {
			const w = loadWorker();
			const v = await visit(w, ORIGIN + p + '?import=abc');
			expect(v.took).toBe(true);
			expect(w.fetch).toHaveBeenCalledTimes(1);
			await vi.waitFor(() => expect(w.stored).toEqual([ORIGIN + p])); // one entry per path, never the query
		}
	);

	it('does not keep a failure', async () => {
		const w = loadWorker({ fetchImpl: async () => new Response('gone', { status: 404 }) });
		expect((await visit(w, ORIGIN + '/nope')).took).toBe(true);
		await new Promise((r) => setTimeout(r, 10));
		expect(w.stored).toEqual([]);
	});

	it.each(['/.well-known/security.txt', '/cdn-cgix', '/cdn-cg'])(
		'does not skip look-alikes: %s',
		async (p) => {
			// only "/cdn-cgi/" (with the slash) is left alone, not a name that starts like it
			const w = loadWorker();
			expect((await visit(w, ORIGIN + p)).took).toBe(true);
		}
	);
});

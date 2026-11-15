/**
 * The owner's sign-in and fetch (admin.svelte.js), against a stubbed sessionStorage, localStorage and fetch:
 * where the key goes (and where it never goes), what is sent, and every way the request can end.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { buildSummary } from '#lib/server/stats.js';

const SLOT = 'spartan.adminKey';
const KEY = 'devkey-123';

/** In-memory Web Storage that records every write. `fail` makes every call throw, like blocked site data. */
function memoryStorage(seed = {}, fail = false) {
	const m = new Map(Object.entries(seed));
	const guard = () => {
		if (fail) throw new DOMException('blocked', 'SecurityError');
	};
	/** @type {string[]} */ const writes = [];
	return {
		writes,
		/** @param {string} k */ getItem: (k) => (guard(), m.has(k) ? m.get(k) : null),
		/** @param {string} k @param {string} v */ setItem: (k, v) => (
			guard(),
			writes.push(k),
			m.set(k, String(v))
		),
		/** @param {string} k */ removeItem: (k) => (guard(), m.delete(k)),
		clear: () => m.clear(),
		keys: () => [...m.keys()],
		/** @param {string} k */ has: (k) => m.has(k),
		/** @param {string} k */ peek: (k) => m.get(k) ?? null
	};
}

const SUMMARY = JSON.parse(
	JSON.stringify(
		buildSummary({
			today: '2026-11-14',
			days: {},
			enabled: true,
			classes: { 'spanish 2': 6, 'ap psychology': 4 }
		})
	)
);

/**
 * A fake server. `answer(key)` decides the reply for each request. Every request is recorded.
 * @param {(key: string | undefined) => { status?: number, json?: () => Promise<unknown>, throws?: boolean }} [answer]
 */
function server(answer = (key) => (key === KEY ? { status: 200 } : { status: 401 })) {
	/** @type {{ url: string, init: any }[]} */
	const calls = [];
	const fn = vi.fn(async (/** @type {string} */ url, /** @type {any} */ init = {}) => {
		calls.push({ url, init });
		const r = answer(init.headers?.['x-stats-key']);
		if (r.throws) throw new TypeError('Failed to fetch');
		const status = r.status ?? 200;
		return { ok: status < 400, status, json: r.json ?? (async () => SUMMARY) };
	});
	return { fetch: /** @type {typeof fetch} */ (/** @type {unknown} */ (fn)), calls };
}

/** A cold start of the module, with these stubs in place. */
async function boot({ session = {}, sessionFails = false, srv = server() } = {}) {
	vi.resetModules();
	const ss = memoryStorage(session, sessionFails);
	const ls = memoryStorage();
	vi.stubGlobal('sessionStorage', ss);
	vi.stubGlobal('localStorage', ls);
	vi.stubGlobal('fetch', srv.fetch);
	const mod = await import('./admin.svelte.js');
	return { ...mod, ss, ls, srv };
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.resetModules();
});

describe('signing in', () => {
	it('sends the key only as the x-stats-key header, never in the address', async () => {
		const a = await boot();
		expect(await a.signIn(KEY)).toBe(true);
		expect(a.srv.calls).toHaveLength(1);
		const { url, init } = a.srv.calls[0];
		expect(url).toBe('/api/stats/summary');
		expect(url).not.toContain(KEY);
		expect(init.headers).toEqual({ 'x-stats-key': KEY });
		expect(init.method).toBe('GET');
		expect(init.body).toBeUndefined();
		// no cookies, no referrer, no cached copy
		expect(init.credentials).toBe('omit');
		expect(init.referrerPolicy).toBe('no-referrer');
		expect(init.cache).toBe('no-store');
	});

	it('keeps an accepted key in sessionStorage only, and writes nothing to localStorage', async () => {
		const a = await boot();
		await a.signIn(`  ${KEY}  `); // pasted with spaces
		expect(a.ss.peek(SLOT)).toBe(KEY);
		expect(a.ls.writes).toEqual([]);
		expect(a.ls.keys()).toEqual([]);
		expect(JSON.stringify(a.ls.keys())).not.toContain('admin');
		expect(a.admin.status).toBe('ready');
		expect(a.admin.summary?.today).toBe('2026-11-14');
		expect(a.admin.problem).toBe('');
	});

	it('does not store a key the server refuses, and says so calmly', async () => {
		const a = await boot();
		expect(await a.signIn('wrong')).toBe(false);
		expect(a.ss.has(SLOT)).toBe(false);
		expect(a.ls.keys()).toEqual([]);
		expect(a.admin.status).toBe('signedout');
		expect(a.admin.problem).toBe('badkey');
		expect(a.admin.summary).toBeNull();
	});

	it('does not ask the server at all for an empty key', async () => {
		const a = await boot();
		expect(await a.signIn('   ')).toBe(false);
		expect(a.srv.calls).toHaveLength(0);
		expect(a.admin.problem).toBe('empty');
	});

	it('tells the ways it can fail apart, and stores nothing for any of them', async () => {
		/** @type {[() => any, string][]} */
		const cases = [
			[() => ({ throws: true }), 'offline'],
			[() => ({ status: 500 }), 'unavailable'],
			[() => ({ status: 200, json: async () => ({ hello: 1 }) }), 'unexpected'],
			[
				() => ({
					status: 200,
					json: async () => {
						throw new SyntaxError('bad json');
					}
				}),
				'unexpected'
			]
		];
		for (const [reply, problem] of cases) {
			const a = await boot({ srv: server(reply) });
			expect(await a.signIn(KEY)).toBe(false);
			expect(a.admin.problem).toBe(problem);
			expect(a.admin.status).toBe('signedout');
			expect(a.ss.has(SLOT)).toBe(false);
		}
	});

	it('ignores a second submit while one is waiting', async () => {
		/** @type {() => void} */ let release = () => {};
		const gate = new Promise((r) => (release = () => r(undefined)));
		const srv = server();
		const slow = vi.fn(async (/** @type {string} */ url, /** @type {any} */ init) => {
			srv.calls.push({ url, init });
			await gate;
			return { ok: true, status: 200, json: async () => SUMMARY };
		});
		const a = await boot({ srv: { ...srv, fetch: /** @type {any} */ (slow) } });
		const first = a.signIn(KEY);
		expect(a.admin.busy).toBe(true);
		expect(await a.signIn(KEY)).toBe(false);
		release();
		expect(await first).toBe(true);
		expect(srv.calls).toHaveLength(1);
		expect(a.admin.busy).toBe(false);
	});

	it('still works with blocked storage: the key lives in memory for this page only', async () => {
		const a = await boot({ sessionFails: true });
		expect(await a.signIn(KEY)).toBe(true);
		expect(a.admin.status).toBe('ready');
		await a.refresh();
		expect(a.srv.calls.at(-1)?.init.headers['x-stats-key']).toBe(KEY);
	});
});

describe('opening the page with a key already kept for this tab', () => {
	it('tries it, and shows the dashboard', async () => {
		const a = await boot({ session: { [SLOT]: KEY } });
		await a.start();
		expect(a.srv.calls).toHaveLength(1);
		expect(a.admin.status).toBe('ready');
	});

	it('asks nothing and stays on the form when there is no key', async () => {
		const a = await boot();
		await a.start();
		expect(a.srv.calls).toHaveLength(0);
		expect(a.admin.status).toBe('signedout');
	});

	it('forgets a key the server no longer accepts', async () => {
		const a = await boot({ session: { [SLOT]: 'old-key' } });
		await a.start();
		expect(a.admin.status).toBe('signedout');
		expect(a.admin.problem).toBe('expired');
		expect(a.ss.has(SLOT)).toBe(false);
	});

	it('keeps the key when the server just cannot be reached, so Retry works', async () => {
		let up = false;
		const a = await boot({
			session: { [SLOT]: KEY },
			srv: server(() => (up ? { status: 200 } : { throws: true }))
		});
		await a.start();
		expect(a.admin.status).toBe('error');
		expect(a.admin.problem).toBe('offline');
		expect(a.ss.peek(SLOT)).toBe(KEY);
		up = true;
		await a.start();
		expect(a.admin.status).toBe('ready');
	});
});

describe('refreshing', () => {
	it('replaces the numbers', async () => {
		const a = await boot();
		await a.signIn(KEY);
		const first = a.admin.fetchedAt;
		await a.refresh();
		expect(a.srv.calls).toHaveLength(2);
		expect(a.srv.calls[1].init.headers['x-stats-key']).toBe(KEY);
		expect(a.admin.fetchedAt).toBeGreaterThanOrEqual(first);
	});

	it('keeps the last good numbers, marked out of date, when the refresh fails', async () => {
		let down = false;
		const a = await boot({ srv: server(() => (down ? { throws: true } : { status: 200 })) });
		await a.signIn(KEY);
		down = true;
		await a.refresh();
		expect(a.admin.status).toBe('ready');
		expect(a.admin.summary?.today).toBe('2026-11-14');
		expect(a.admin.problem).toBe('offline');
		down = false;
		await a.refresh();
		expect(a.admin.problem).toBe('');
	});

	it('goes back to the form, and forgets the key, if the key stops working', async () => {
		let ok = true;
		const a = await boot({ srv: server(() => ({ status: ok ? 200 : 401 })) });
		await a.signIn(KEY);
		ok = false;
		await a.refresh();
		expect(a.admin.status).toBe('signedout');
		expect(a.admin.problem).toBe('expired');
		expect(a.admin.summary).toBeNull();
		expect(a.ss.has(SLOT)).toBe(false);
	});
});

describe('signing out', () => {
	it('forgets the key everywhere, drops the numbers, and sends nothing more', async () => {
		const a = await boot();
		await a.signIn(KEY);
		a.signOut();
		expect(a.ss.has(SLOT)).toBe(false);
		expect(a.ls.keys()).toEqual([]);
		expect(a.admin.status).toBe('signedout');
		expect(a.admin.summary).toBeNull();
		expect(a.admin.problem).toBe('');
		const before = a.srv.calls.length;
		await a.refresh(); // no key any more: nothing to send
		expect(a.srv.calls).toHaveLength(before);
	});

	it('a reload after signing out does not sign in again', async () => {
		const a = await boot();
		await a.signIn(KEY);
		a.signOut();
		const b = await boot({ session: a.ss.keys().length ? { [SLOT]: 'x' } : {} });
		await b.start();
		expect(b.srv.calls).toHaveLength(0);
		expect(b.admin.status).toBe('signedout');
	});
});

describe('what the page can show', () => {
	it('is whatever readSummary makes of the answer: a hidden name never arrives', async () => {
		const a = await boot({
			srv: server(() => ({
				status: 200,
				json: async () => ({
					...SUMMARY,
					classes: { k: 5, someHidden: false, shown: [{ name: 'ap psychology', count: 4 }] }
				})
			}))
		});
		await a.signIn(KEY);
		expect(a.admin.summary?.classes.shown).toEqual([]);
		expect(a.admin.summary?.classes.someHidden).toBe(true);
	});
});

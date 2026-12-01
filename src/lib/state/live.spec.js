/**
 * The calendar feed is saved on the device, so a cold start offline still
 * knows about minimum days, assemblies and events.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';

const KEY = 'spartan.live';
/** Same shape as /api/calendar. 11/09/2026 is a plain Monday unless the feed says otherwise. */
const HS = {
	events: { '11/09/2026': [{ t: 'Fall Assembly' }] },
	overrides: { '11/09/2026': 'MINIMUM' },
	notes: { '11/09/2026': 'Early release 1:05 PM' },
	meta: { id: '3', calendar: 'LCHS 9-12', error: null }
};
const MS = {
	events: { '11/12/2026': [{ t: 'Science Night' }] },
	overrides: {},
	notes: {},
	meta: { id: '2', calendar: 'LCMS 7-8', error: null }
};

/** In-memory localStorage; `fail` makes every call throw, like a blocked store. */
function memoryStorage(seed = {}, fail = false) {
	const m = new Map(Object.entries(seed));
	const guard = () => {
		if (fail) throw new DOMException('blocked', 'SecurityError');
	};
	return {
		/** @param {string} k */ getItem: (k) => (guard(), m.has(k) ? m.get(k) : null),
		/** @param {string} k @param {string} v */ setItem: (k, v) => (guard(), m.set(k, String(v))),
		/** @param {string} k */ removeItem: (k) => (guard(), m.delete(k)),
		clear: () => m.clear(),
		/** @param {number} i */ key: (i) => [...m.keys()][i] ?? null,
		get length() {
			return m.size;
		},
		/** @param {string} k */ peek: (k) => JSON.parse(m.get(k) ?? 'null')
	};
}

/** A cold start: fresh modules, so live.svelte.js hydrates from this storage. */
async function boot(seed = {}, fail = false) {
	vi.resetModules();
	const store = memoryStorage(seed, fail);
	vi.stubGlobal('localStorage', store);
	const mod = await import('./live.svelte.js');
	const engine = await import('#lib/schedule/engine.js');
	return { ...mod, engine, store };
}

/** @param {object} body @param {number} [status] */
const feed = (body, status = 200) =>
	vi.fn(async () => ({ ok: status < 400, status, json: async () => body }));

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('saving the calendar', () => {
	it('saves the feed after a good sync, without the meta block', async () => {
		const { live, syncCalendar, store } = await boot();
		const fetch = feed(HS);
		vi.stubGlobal('fetch', fetch);
		expect(await syncCalendar('highSchool')).toBe(true);
		expect(fetch).toHaveBeenCalledWith('/api/calendar?id=3', {
			cache: 'no-store',
			signal: expect.any(AbortSignal)
		});
		expect(live.ok).toBe(true);
		const saved = store.peek(KEY);
		expect(saved).toMatchObject({
			grade: 'highSchool',
			events: HS.events,
			overrides: HS.overrides,
			notes: HS.notes
		});
		expect(saved.savedAt).toBeTypeOf('number');
		expect(saved.meta).toBeUndefined();
	});

	it('never overwrites the saved copy with a failed sync', async () => {
		const { live, syncCalendar, store } = await boot();
		vi.stubGlobal('fetch', feed(HS));
		await syncCalendar('highSchool');
		const before = store.getItem(KEY);
		vi.stubGlobal('fetch', feed({ events: {}, overrides: {}, notes: {} }, 502));
		expect(await syncCalendar('highSchool')).toBe(false);
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw new TypeError('Failed to fetch');
			})
		);
		expect(await syncCalendar('highSchool')).toBe(false);
		expect(store.getItem(KEY)).toBe(before);
		expect(live.overrides).toEqual(HS.overrides); // and memory keeps it too (BUG-CAL-05)
	});
});

describe('a cold start', () => {
	const saved = {
		[KEY]: JSON.stringify({
			grade: 'highSchool',
			events: HS.events,
			overrides: HS.overrides,
			notes: HS.notes,
			savedAt: 1
		})
	};

	it('restores the saved calendar, and does not call it a live sync', async () => {
		const { live, engine } = await boot(saved);
		expect(live.grade).toBe('highSchool');
		expect(live.events).toEqual(HS.events);
		expect(live.notes).toEqual(HS.notes);
		expect(live.ok).toBe(false);
		// The point of saving it: offline, the minimum day is still a minimum day.
		expect(engine.scheduleTypeFor(2026, 11, 9)).toBe('MINIMUM');
	});

	it('keeps the restored data when the first sync fails offline', async () => {
		const { live, syncCalendar, engine } = await boot(saved);
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw new TypeError('Failed to fetch');
			})
		);
		expect(await syncCalendar('highSchool')).toBe(false);
		expect(live.events).toEqual(HS.events);
		expect(engine.scheduleTypeFor(2026, 11, 9)).toBe('MINIMUM');
	});

	it.each([
		['bad JSON', '{not json'],
		['an unknown grade', JSON.stringify({ ...HS, grade: 'college' })],
		['a list instead of a map', JSON.stringify({ ...HS, grade: 'highSchool', events: [] })],
		['a missing part', JSON.stringify({ grade: 'highSchool', events: {}, overrides: {} })]
	])('ignores a saved copy with %s', async (_, raw) => {
		const { live, engine } = await boot({ [KEY]: raw });
		expect(live.grade).toBe(null);
		expect(live.events).toEqual({});
		expect(engine.scheduleTypeFor(2026, 11, 9)).toBe('REGULAR');
	});

	it('still works when storage is blocked (private mode)', async () => {
		const { live, syncCalendar } = await boot(saved, true);
		expect(live.grade).toBe(null);
		vi.stubGlobal('fetch', feed(HS));
		expect(await syncCalendar('highSchool')).toBe(true);
		expect(live.overrides).toEqual(HS.overrides);
	});

	it('still loads with no localStorage at all', async () => {
		vi.resetModules();
		vi.stubGlobal('localStorage', undefined);
		const { live } = await import('./live.svelte.js');
		expect(live.events).toEqual({});
	});
});

describe('changing grade band', () => {
	const saved = {
		[KEY]: JSON.stringify({
			grade: 'highSchool',
			events: HS.events,
			overrides: HS.overrides,
			notes: HS.notes,
			savedAt: 1
		})
	};

	it('drops the other band even when the sync fails', async () => {
		const { live, syncCalendar, store, engine } = await boot(saved);
		vi.stubGlobal('fetch', feed({}, 502));
		expect(await syncCalendar('middleSchool')).toBe(false);
		expect(live.grade).toBe('middleSchool');
		expect(live.events).toEqual({});
		expect(live.overrides).toEqual({});
		expect(live.notes).toEqual({});
		expect(engine.scheduleTypeFor(2026, 11, 9)).toBe('REGULAR');
		// The saved 9-12 copy stays, for switching back while still offline.
		expect(store.peek(KEY).grade).toBe('highSchool');
	});

	it('brings the saved band back when switching back while still offline', async () => {
		const { live, syncCalendar, engine } = await boot(saved);
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw new TypeError('Failed to fetch');
			})
		);
		expect(await syncCalendar('middleSchool')).toBe(false);
		expect(engine.scheduleTypeFor(2026, 11, 9)).toBe('REGULAR');
		// Before, memory stayed empty here until a reload or a good sync.
		expect(await syncCalendar('highSchool')).toBe(false);
		expect(live.grade).toBe('highSchool');
		expect(live.events).toEqual(HS.events);
		expect(live.notes).toEqual(HS.notes);
		expect(live.ok).toBe(false);
		expect(engine.scheduleTypeFor(2026, 11, 9)).toBe('MINIMUM');
	});

	it('saves the new band once its sync succeeds', async () => {
		const { live, syncCalendar, store } = await boot(saved);
		const fetch = feed(MS);
		vi.stubGlobal('fetch', fetch);
		expect(await syncCalendar('middleSchool')).toBe(true);
		expect(fetch).toHaveBeenCalledWith('/api/calendar?id=2', {
			cache: 'no-store',
			signal: expect.any(AbortSignal)
		});
		expect(live.grade).toBe('middleSchool');
		expect(live.overrides).toEqual({});
		expect(store.peek(KEY)).toMatchObject({ grade: 'middleSchool', events: MS.events });
	});
});

describe('two syncs at once', () => {
	/**
	 * The HS feed answers only when released (it can take seconds); MS answers at once.
	 * @param {{ok: boolean, json: () => Promise<object>}} hsAnswer
	 */
	function slowHighSchool(hsAnswer) {
		/** @type {() => void} */ let release = () => {};
		const fetch = vi.fn(async (/** @type {string} */ url) => {
			if (url.endsWith('id=2')) return { ok: true, status: 200, json: async () => MS };
			await new Promise((r) => (release = () => r(undefined)));
			return { status: 200, ...hsAnswer };
		});
		return { fetch, release: () => release() };
	}

	it('ignores a slow answer for the band the student just left', async () => {
		const { live, syncCalendar, store, engine } = await boot();
		const slow = slowHighSchool({ ok: true, json: async () => HS });
		vi.stubGlobal('fetch', slow.fetch);
		const first = syncCalendar('highSchool'); // the layout, on first open
		expect(await syncCalendar('middleSchool')).toBe(true); // a student on the 7/8 setting picks MS
		slow.release();
		expect(await first).toBe(true); // it reports how the newer sync went
		expect(live.grade).toBe('middleSchool');
		expect(live.ok).toBe(true);
		expect(live.events).toEqual(MS.events);
		expect(engine.scheduleTypeFor(2026, 11, 9)).toBe('REGULAR');
		expect(store.peek(KEY).grade).toBe('middleSchool'); // the offline copy too
	});

	it('does not let a slow failure for the old band undo a good sync', async () => {
		const { live, syncCalendar, store } = await boot();
		const slow = slowHighSchool({ ok: false, json: async () => ({}) });
		vi.stubGlobal('fetch', slow.fetch);
		const first = syncCalendar('highSchool');
		await syncCalendar('middleSchool');
		slow.release();
		await first;
		expect(live.ok).toBe(true);
		expect(live.syncing).toBe(false);
		expect(store.peek(KEY).grade).toBe('middleSchool');
	});

	it('stays syncing until the newest sync settles, even if an older one answers first', async () => {
		const { live, syncCalendar } = await boot();
		/** @type {(v: unknown) => void} */ let releaseMS = () => {};
		vi.stubGlobal(
			'fetch',
			vi.fn(async (/** @type {string} */ url) => {
				if (url.endsWith('id=3')) return { ok: true, status: 200, json: async () => HS };
				await new Promise((r) => (releaseMS = r));
				return { ok: true, status: 200, json: async () => MS };
			})
		);
		const first = syncCalendar('highSchool');
		const second = syncCalendar('middleSchool');
		let firstDone = false;
		first.then(() => (firstDone = true));
		await new Promise((r) => setTimeout(r, 0)); // let the HS answer arrive
		expect(firstDone).toBe(false);
		expect(live.syncing).toBe(true);
		expect(live.overrides).toEqual({}); // the 9-12 minimum day never showed up
		releaseMS(undefined);
		expect(await second).toBe(true);
		expect(await first).toBe(true);
		expect(live.grade).toBe('middleSchool');
		expect(live.syncing).toBe(false);
	});
});

describe('a server that goes quiet', () => {
	/** A fetch that never answers on its own, and rejects when its signal aborts (as a browser's does). */
	const quiet = () =>
		vi.fn(
			(/** @type {string} */ _url, /** @type {{ signal: AbortSignal }} */ init) =>
				new Promise((_, reject) =>
					init.signal.addEventListener('abort', () =>
						reject(new DOMException('aborted', 'AbortError'))
					)
				)
		);

	afterEach(() => {
		vi.useRealTimers();
	});

	it('gives up after SYNC_TIMEOUT_MS: syncing goes off, the saved copy and the data on screen stay, and the answer is false', async () => {
		const saved = JSON.stringify({
			grade: 'highSchool',
			events: HS.events,
			overrides: HS.overrides,
			notes: HS.notes,
			savedAt: 1
		});
		const { live, syncCalendar, store, engine, SYNC_TIMEOUT_MS } = await boot({ [KEY]: saved });
		// The size of the wait is pinned here (the fake clock below moves by whatever it is): longer than the server's
		// 8 s for the feed plus its 6 s for the optional AI pass, so a healthy answer is never cut off, and short
		// enough that a quiet connection does not leave the Update button busy for minutes.
		expect(SYNC_TIMEOUT_MS).toBeGreaterThan(14000);
		expect(SYNC_TIMEOUT_MS).toBeLessThanOrEqual(30000);
		vi.useFakeTimers();
		vi.stubGlobal('fetch', quiet());
		let result = /** @type {boolean | null} */ (null);
		const p = syncCalendar('highSchool').then((v) => (result = v));
		await vi.advanceTimersByTimeAsync(SYNC_TIMEOUT_MS - 1);
		expect(live.syncing).toBe(true); // not yet
		expect(result).toBeNull();
		await vi.advanceTimersByTimeAsync(2);
		await p;
		expect(result).toBe(false);
		expect(live.syncing).toBe(false);
		expect(live.ok).toBe(false);
		expect(live.events).toEqual(HS.events); // what the saved copy gave is still there, offline-style
		expect(store.getItem(KEY)).toBe(saved); // and the saved copy was not touched
		expect(engine.scheduleTypeFor(2026, 11, 9)).toBe('MINIMUM');
	});

	it('an answer that comes in time is not cut off, and its timer is let go', async () => {
		const { live, syncCalendar } = await boot();
		vi.useFakeTimers();
		vi.stubGlobal('fetch', feed(HS));
		expect(await syncCalendar('highSchool')).toBe(true);
		expect(vi.getTimerCount()).toBe(0);
		expect(live.syncing).toBe(false);
	});
});

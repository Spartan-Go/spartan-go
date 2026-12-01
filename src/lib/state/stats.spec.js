/**
 * The phone's side of the usage counts, against a stubbed localStorage and a stubbed fetch (like live.spec.js):
 * what is asked and sent in each state, once a day, the first-ping flag, the Ask counters, opt-in class names,
 * and that every failure is silent. Every ping the phone builds is also run through the SERVER's own
 * validator, so the two sides cannot drift apart.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { validatePing } from '#lib/server/stats.js';
import { APP_VERSION } from '#lib/updates/changelog.js';
import { ENUMS } from '#lib/stats/stats-shared.js';

const STATS = 'spartan.stats';

/** In-memory localStorage; `fail` makes every call throw, like blocked site data. */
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
		/** @param {string} k */ peek: (k) => (m.has(k) ? JSON.parse(String(m.get(k))) : null),
		/** @param {string} k */ has: (k) => m.has(k),
		keys: () => [...m.keys()]
	};
}

/**
 * A phone that has seen the one-time notice on an earlier day and whose server was collecting the last time it was
 * asked: it counts Ask answers and may send its first count. Most tests start here. `fresh` is a phone that has
 * never been through any of that (no spartan.stats at all).
 */
const READY = { [STATS]: JSON.stringify({ told: '2026-11-01', on: true }) };

/** A cold start: fresh modules, so everything hydrates from this storage. */
async function boot(seed = {}, fail = false, { fresh = false } = {}) {
	vi.resetModules();
	const store = memoryStorage(fresh || STATS in seed ? seed : { ...READY, ...seed }, fail);
	vi.stubGlobal('localStorage', store);
	const stats = await import('./stats.svelte.js');
	const set = await import('./settings.svelte.js');
	return { ...stats, ...set, store };
}

/**
 * A fake server. Every request is recorded, and a request to anything else fails the test.
 * @param {{ enabled?: unknown, configStatus?: number, configThrows?: boolean, configJson?: () => Promise<unknown>,
 *   pingStatus?: number, pingThrows?: boolean, onPing?: () => void }} [o]
 */
function server({
	enabled = true,
	configStatus = 200,
	configThrows = false,
	configJson,
	pingStatus = 204,
	pingThrows = false,
	onPing
} = {}) {
	/** @type {{ url: string, init: any, body: any }[]} */
	const calls = [];
	const fn = vi.fn(async (/** @type {string} */ url, /** @type {any} */ init = {}) => {
		calls.push({ url, init, body: init.body ? JSON.parse(init.body) : undefined });
		if (url === '/api/stats/config') {
			if (configThrows) throw new TypeError('Failed to fetch');
			return {
				ok: configStatus < 400,
				status: configStatus,
				json: configJson ?? (async () => ({ enabled }))
			};
		}
		if (url === '/api/stats/ping') {
			onPing?.();
			if (pingThrows) throw new TypeError('Failed to fetch');
			return { ok: pingStatus < 400, status: pingStatus, json: async () => ({}) };
		}
		throw new Error('unexpected request to ' + url);
	});
	return {
		fetch: /** @type {typeof fetch} */ (/** @type {unknown} */ (fn)),
		calls,
		/** "METHOD url" of every request, in order */
		log: () => calls.map((c) => `${c.init.method ?? 'GET'} ${c.url}`),
		pings: () => calls.filter((c) => c.url === '/api/stats/ping')
	};
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

const D1 = '2026-11-14';
const D2 = '2026-11-15';
const D3 = '2026-11-16';

describe('with collection off', () => {
	it('asks the server once and sends nothing', async () => {
		const { reportStats, store, statsUi } = await boot({}, false, { fresh: true });
		const srv = server({ enabled: false });
		expect(await reportStats({ fetch: srv.fetch, today: D1 })).toBe('disabled');
		expect(srv.log()).toEqual(['GET /api/stats/config']);
		expect(store.keys()).toEqual([]); // nothing remembered, nothing created (not even a test value left behind)
		expect(statsUi.collecting).toBe(false);
	});

	it('treats a server that cannot be asked, or answers oddly, the same: nothing is sent', async () => {
		for (const o of [
			{ configThrows: true },
			{ configStatus: 500 },
			{ configStatus: 404 },
			{ enabled: 'yes' },
			{ enabled: 1 },
			{ enabled: null },
			{ configJson: async () => null },
			{ configJson: async () => 'enabled' },
			{
				configJson: async () => {
					throw new SyntaxError('not json');
				}
			}
		]) {
			const { reportStats } = await boot();
			const srv = server(o);
			expect(await reportStats({ fetch: srv.fetch, today: D1 })).toBe('disabled');
			expect(srv.pings()).toEqual([]);
		}
	});

	it('asks again on the next open, so turning it on is noticed', async () => {
		const { reportStats } = await boot();
		const off = server({ enabled: false });
		await reportStats({ fetch: off.fetch, today: D1 });
		const on = server({ enabled: true });
		expect(await reportStats({ fetch: on.fetch, today: D1 })).toBe('sent');
		expect(on.log()).toEqual(['GET /api/stats/config', 'POST /api/stats/ping']);
	});
});

describe('when the student has opted out', () => {
	it('sends nothing, and does not even ask the server', async () => {
		const { reportStats, settings, store } = await boot(
			{ 'spartan.settings': JSON.stringify({ shareStats: false, shareClasses: true }) },
			false,
			{ fresh: true }
		);
		expect(settings.shareStats).toBe(false);
		const srv = server();
		expect(await reportStats({ fetch: srv.fetch, today: D1 })).toBe('off');
		expect(srv.fetch).not.toHaveBeenCalled();
		expect(store.has(STATS)).toBe(false);
	});

	it('counts nothing in Ask, and turning the switch off forgets what was counted', async () => {
		const { countAsk, clearAskCounts, settings, readStats, store } = await boot();
		countAsk('ai');
		countAsk('ai');
		expect(readStats().asks.ai).toBe(2);
		settings.shareStats = false;
		countAsk('instant');
		expect(readStats().asks.instant).toBe(0);
		clearAskCounts();
		expect(store.peek(STATS).asks).toEqual({ instant: 0, ai: 0, device: 0, offline: 0, none: 0 });
	});

	it('also stops the daily ping when the switch is turned off while the question to the server is on its way', async () => {
		const { reportStats, settings } = await boot();
		const srv = server({
			configJson: async () => {
				settings.shareStats = false;
				return { enabled: true };
			}
		});
		expect(await reportStats({ fetch: srv.fetch, today: D1 })).toBe('off');
		expect(srv.pings()).toEqual([]);
	});
});

describe('with collection on', () => {
	it('sends exactly one ping, to the right place, with nothing that names the phone', async () => {
		const { reportStats } = await boot();
		const srv = server();
		expect(await reportStats({ fetch: srv.fetch, today: D1 })).toBe('sent');
		expect(srv.log()).toEqual(['GET /api/stats/config', 'POST /api/stats/ping']);
		const [config, ping] = srv.calls;
		// Never a cookie, a referrer or a cached answer.
		for (const c of [config, ping]) {
			expect(c.init.credentials).toBe('omit');
			expect(c.init.cache).toBe('no-store');
			expect(c.init.referrerPolicy).toBe('no-referrer');
		}
		expect(config.init.headers).toBeUndefined();
		expect(config.init.body).toBeUndefined();
		expect(ping.init.headers).toEqual({ 'Content-Type': 'application/json' });
		expect(ping.body).toEqual({
			v: APP_VERSION,
			first: true,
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
			asks: { instant: 0, ai: 0, device: 0, offline: 0, none: 0 }
		});
		expect(validatePing(ping.body).ok).toBe(true); // the server accepts exactly what the phone builds
	});

	it('reports this phone’s settings: grade band, lunch, p0, 24-hour, nav, theme, accent, wallpaper, reminders', async () => {
		const wallpaper = 'data:image/jpeg;base64,/9j/4AAQ';
		const { reportStats } = await boot({
			'spartan.settings': JSON.stringify({
				grade: 'middleSchool',
				lunchSlot: 'late',
				showP0: true,
				h24: true,
				nav: 'side',
				appearance: 'dark',
				accent: 'spartan',
				notify: true
			}),
			'spartan.wallpaper': wallpaper
		});
		vi.stubGlobal('LanguageModel', { availability: async () => 'available' });
		const srv = server();
		await reportStats({ fetch: srv.fetch, today: D1 });
		expect(srv.pings()[0].body).toMatchObject({
			band: '78',
			lunch: 'late',
			p0: true,
			h24: true,
			nav: 'side',
			theme: 'dark',
			accent: 'spartan',
			wallpaper: true,
			notify: true,
			ondevice: true
		});
		expect(JSON.stringify(srv.calls)).not.toContain(wallpaper); // only THAT there is one, never the photo
		expect(validatePing(srv.pings()[0].body).ok).toBe(true);
	});

	it('falls back to safe values when saved settings hold something odd', async () => {
		const { reportStats } = await boot({
			'spartan.settings': JSON.stringify({
				grade: 'kindergarten',
				lunchSlot: 'noon',
				nav: 'bottom',
				appearance: 'sepia',
				accent: 'plaid',
				showP0: 'yes',
				notify: 1
			})
		});
		const srv = server();
		await reportStats({ fetch: srv.fetch, today: D1 });
		expect(srv.pings()[0].body).toMatchObject({
			band: '912',
			lunch: 'auto',
			nav: 'top',
			theme: 'system',
			accent: 'blue',
			p0: false,
			notify: false
		});
		expect(validatePing(srv.pings()[0].body).ok).toBe(true);
	});

	it('every setting the app offers produces a ping the server accepts', async () => {
		for (const accent of ENUMS.accent)
			for (const [appearance, nav, lunchSlot] of [
				['light', 'top', 'early'],
				['dark', 'side', 'late'],
				['system', 'top', 'auto']
			]) {
				const { reportStats } = await boot({
					'spartan.settings': JSON.stringify({ accent, appearance, nav, lunchSlot })
				});
				const srv = server();
				expect(await reportStats({ fetch: srv.fetch, today: D1 })).toBe('sent');
				expect(validatePing(srv.pings()[0].body).ok).toBe(true);
			}
	});

	it('is once a day: a second open the same day sends and asks nothing at all', async () => {
		const { reportStats, store } = await boot();
		const srv = server();
		expect(await reportStats({ fetch: srv.fetch, today: D1 })).toBe('sent');
		expect(store.peek(STATS).last).toBe(D1);
		expect(await reportStats({ fetch: srv.fetch, today: D1 })).toBe('done');
		expect(await reportStats({ fetch: srv.fetch, today: D1 })).toBe('done');
		expect(srv.log()).toEqual(['GET /api/stats/config', 'POST /api/stats/ping']);
		// Even after a reload: the date is remembered on the phone.
		const reloaded = await boot({ [STATS]: JSON.stringify(store.peek(STATS)) });
		expect(await reloaded.reportStats({ fetch: srv.fetch, today: D1 })).toBe('done');
		expect(srv.pings()).toHaveLength(1);
	});

	it('sends again the next day', async () => {
		const { reportStats, store } = await boot();
		const srv = server();
		await reportStats({ fetch: srv.fetch, today: D1 });
		expect(await reportStats({ fetch: srv.fetch, today: D2 })).toBe('sent');
		expect(srv.pings()).toHaveLength(2);
		expect(store.peek(STATS).last).toBe(D2);
	});

	it('does not run two pings at once in one tab', async () => {
		const { reportStats } = await boot();
		const srv = server();
		const [a, b] = await Promise.all([
			reportStats({ fetch: srv.fetch, today: D1 }),
			reportStats({ fetch: srv.fetch, today: D1 })
		]);
		expect([a, b].sort()).toEqual(['done', 'sent']);
		expect(srv.pings()).toHaveLength(1);
	});

	it('does nothing offline', async () => {
		const { reportStats } = await boot();
		vi.stubGlobal('navigator', { onLine: false });
		const srv = server();
		expect(await reportStats({ fetch: srv.fetch, today: D1 })).toBe('offline');
		expect(srv.fetch).not.toHaveBeenCalled();
	});
});

describe('the first-ping flag', () => {
	it('is true on the first ping and false on every later one', async () => {
		const { reportStats, store } = await boot();
		const srv = server();
		await reportStats({ fetch: srv.fetch, today: D1 });
		await reportStats({ fetch: srv.fetch, today: D2 });
		await reportStats({ fetch: srv.fetch, today: D3 });
		expect(srv.pings().map((p) => p.body.first)).toEqual([true, false, false]);
		expect(store.peek(STATS).first).toBe(true);
	});

	it('stays true until a ping actually gets through', async () => {
		const { reportStats, readStats } = await boot();
		const down = server({ pingStatus: 503 });
		expect(await reportStats({ fetch: down.fetch, today: D1 })).toBe('failed');
		expect(readStats()).toMatchObject({ last: '', first: false });
		const up = server();
		await reportStats({ fetch: up.fetch, today: D1 });
		expect(up.pings()[0].body.first).toBe(true);
		expect(down.pings()[0].body.first).toBe(true);
	});
});

describe('the Ask counters', () => {
	it('count outcomes only, and go out with the ping and then start again from zero', async () => {
		const { countAsk, reportStats, store } = await boot();
		for (const k of /** @type {const} */ ([
			'instant',
			'instant',
			'ai',
			'device',
			'offline',
			'none',
			'none',
			'none'
		]))
			countAsk(k);
		expect(store.peek(STATS).asks).toEqual({ instant: 2, ai: 1, device: 1, offline: 1, none: 3 });
		const srv = server();
		await reportStats({ fetch: srv.fetch, today: D1 });
		expect(srv.pings()[0].body.asks).toEqual({ instant: 2, ai: 1, device: 1, offline: 1, none: 3 });
		expect(store.peek(STATS).asks).toEqual({ instant: 0, ai: 0, device: 0, offline: 0, none: 0 });
		await reportStats({ fetch: srv.fetch, today: D2 });
		expect(srv.pings()[1].body.asks).toEqual({ instant: 0, ai: 0, device: 0, offline: 0, none: 0 });
	});

	it('are kept, not lost, when the ping fails, and are sent with the next one', async () => {
		const { countAsk, reportStats, store } = await boot();
		countAsk('ai');
		countAsk('ai');
		for (const bad of [
			server({ pingStatus: 500 }),
			server({ pingStatus: 400 }),
			server({ pingThrows: true }),
			server({ configThrows: true })
		])
			await reportStats({ fetch: bad.fetch, today: D1 });
		expect(store.peek(STATS)?.asks.ai ?? 2).toBe(2);
		const ok = server();
		await reportStats({ fetch: ok.fetch, today: D1 });
		expect(ok.pings()[0].body.asks.ai).toBe(2);
		expect(store.peek(STATS).asks.ai).toBe(0);
	});

	it('keep questions asked while the ping was on its way for the next one', async () => {
		const { countAsk, reportStats, store } = await boot();
		countAsk('instant');
		const srv = server({ onPing: () => countAsk('ai') });
		await reportStats({ fetch: srv.fetch, today: D1 });
		expect(srv.pings()[0].body.asks).toMatchObject({ instant: 1, ai: 0 });
		expect(store.peek(STATS).asks).toMatchObject({ instant: 0, ai: 1 });
	});

	it('never go past the cap, and never take anything but a known outcome', async () => {
		const { countAsk, readStats, reportStats } = await boot();
		for (let i = 0; i < 1100; i++) countAsk('none');
		// @ts-expect-error not an outcome
		countAsk('what the student typed');
		// @ts-expect-error not an outcome
		countAsk(undefined);
		expect(readStats().asks.none).toBe(999);
		expect(Object.keys(readStats().asks)).toEqual(['instant', 'ai', 'device', 'offline', 'none']);
		const srv = server();
		await reportStats({ fetch: srv.fetch, today: D1 });
		expect(srv.pings()[0].body.asks.none).toBe(999);
		expect(validatePing(srv.pings()[0].body).ok).toBe(true);
	});

	it('keep nothing but numbers in spartan.stats: no id, no text, no list of questions', async () => {
		const { countAsk, reportStats, store } = await boot();
		countAsk('instant');
		await reportStats({ fetch: server().fetch, today: D1 });
		expect(Object.keys(store.peek(STATS)).sort()).toEqual([
			'asks',
			'classesSent',
			'first',
			'last',
			'on',
			'sent',
			'told'
		]);
		expect(store.peek(STATS)).toEqual({
			last: D1,
			first: true,
			on: true,
			told: '2026-11-01',
			asks: { instant: 0, ai: 0, device: 0, offline: 0, none: 0 },
			classesSent: false,
			sent: { classes: [], teachers: [] }
		});
	});

	it('read a damaged spartan.stats as a clean slate', async () => {
		for (const junk of [
			'{not json',
			'null',
			'[]',
			'"x"',
			'{"asks":{"ai":-4,"none":"a"},"last":5,"first":"yes","sent":7}'
		]) {
			const { readStats } = await boot({ [STATS]: junk });
			expect(readStats()).toEqual({
				last: '',
				first: false,
				on: false,
				told: '',
				asks: { instant: 0, ai: 0, device: 0, offline: 0, none: 0 },
				classesSent: false,
				sent: { classes: [], teachers: [] }
			});
		}
	});
});

describe('class and teacher names (opt-in)', () => {
	const names = JSON.stringify({
		PERIOD_1: 'AP Chemistry',
		PERIOD_2: 'Algebra 2',
		PERIOD_3: 'Emma Johnson',
		PERIOD_4: 'me@school.org',
		PERIOD_0: 'Jazz Band'
	});
	const meta = JSON.stringify({
		PERIOD_1: { room: '204', teacher: 'Mr. Smith' },
		PERIOD_2: { room: 'B12', teacher: 'Ms. Garcia' },
		PERIOD_3: { teacher: 'John Smith' },
		PERIOD_5: { room: '301' }
	});
	/** @param {object} [s] */
	const withNames = (s = {}) => ({
		'spartan.names': names,
		'spartan.meta': meta,
		'spartan.settings': JSON.stringify(s)
	});

	it('sends none by default, and no class string appears anywhere in any request', async () => {
		const { reportStats, settings } = await boot(withNames());
		expect(settings.shareClasses).toBe(false);
		const srv = server();
		await reportStats({ fetch: srv.fetch, today: D1 });
		const wire = JSON.stringify(srv.calls);
		for (const needle of [
			'chemistry',
			'algebra',
			'smith',
			'garcia',
			'emma',
			'zero hour',
			'204',
			'B12',
			'classes',
			'teachers'
		])
			expect(wire.toLowerCase()).not.toContain(needle.toLowerCase());
		expect(srv.pings()[0].body).not.toHaveProperty('classes');
		expect(srv.pings()[0].body).not.toHaveProperty('teachers');
	});

	it('sends the cleaned names once when the student opts in, never rooms, and drops anything unsafe', async () => {
		const { reportStats, store } = await boot(withNames({ shareClasses: true }));
		const srv = server();
		await reportStats({ fetch: srv.fetch, today: D1 });
		const body = srv.pings()[0].body;
		expect(body.classes).toEqual(['ap chemistry', 'algebra 2']); // not Period 0 (hidden), not the full name or the email
		expect(body.teachers).toEqual(['mr smith', 'ms garcia']); // not "John Smith"
		const wire = JSON.stringify(srv.calls);
		for (const room of ['204', 'B12', '301']) expect(wire).not.toContain(room);
		expect(wire).not.toMatch(/emma|@|zero hour|john/i);
		expect(validatePing(body).ok).toBe(true);
		expect(store.peek(STATS).classesSent).toBe(true);
	});

	it('includes Period 0 only while Show Period 0 is on', async () => {
		const { reportStats } = await boot(withNames({ shareClasses: true, showP0: true }));
		const srv = server();
		await reportStats({ fetch: srv.fetch, today: D1 });
		expect(srv.pings()[0].body.classes).toContain('jazz band');
	});

	it('does not send them again, and sends only new ones after the student edits', async () => {
		const { reportStats, setClassName, setClassMeta, store } = await boot(
			withNames({ shareClasses: true })
		);
		const srv = server();
		await reportStats({ fetch: srv.fetch, today: D1 });
		await reportStats({ fetch: srv.fetch, today: D2 });
		expect(srv.pings()[1].body).not.toHaveProperty('classes');
		expect(srv.pings()[1].body).not.toHaveProperty('teachers');

		setClassName('PERIOD_5', 'World History');
		setClassName('PERIOD_1', 'AP Chemistry'); // unchanged
		setClassMeta('PERIOD_5', 'teacher', 'Mrs. Diaz');
		await reportStats({ fetch: srv.fetch, today: D3 });
		expect(srv.pings()[2].body.classes).toEqual(['world history']);
		expect(srv.pings()[2].body.teachers).toEqual(['mrs diaz']);
		expect(store.peek(STATS).sent.classes).toEqual(['ap chemistry', 'algebra 2', 'world history']);
	});

	it('does not count half-typed names: they only go with the daily ping, as they stand then', async () => {
		const { reportStats, setClassName } = await boot({
			'spartan.settings': JSON.stringify({ shareClasses: true })
		});
		const srv = server();
		for (const typed of ['A', 'Al', 'Alg', 'Algebra', 'Algebra 1']) setClassName('PERIOD_1', typed);
		await reportStats({ fetch: srv.fetch, today: D1 });
		expect(srv.pings()[0].body.classes).toEqual(['algebra 1']);
		expect(srv.calls).toHaveLength(2); // the config question and the one ping: nothing was sent while typing
	});

	it('keeps names for the next ping when this one fails, and does not mark them sent', async () => {
		const { reportStats, readStats } = await boot(withNames({ shareClasses: true }));
		await reportStats({ fetch: server({ pingStatus: 500 }).fetch, today: D1 });
		expect(readStats()).toMatchObject({
			last: '',
			classesSent: false,
			sent: { classes: [], teachers: [] }
		});
		const srv = server();
		await reportStats({ fetch: srv.fetch, today: D1 });
		expect(srv.pings()[0].body.classes).toEqual(['ap chemistry', 'algebra 2']);
	});

	it('stops when the student turns it off, and does not send the old ones again when it is turned back on', async () => {
		const { reportStats, settings, setClassName } = await boot(withNames({ shareClasses: true }));
		const srv = server();
		await reportStats({ fetch: srv.fetch, today: D1 });
		settings.shareClasses = false;
		setClassName('PERIOD_5', 'World History');
		await reportStats({ fetch: srv.fetch, today: D2 });
		expect(srv.pings()[1].body).not.toHaveProperty('classes');
		settings.shareClasses = true;
		await reportStats({ fetch: srv.fetch, today: D3 });
		expect(srv.pings()[2].body.classes).toEqual(['world history']); // only the one it has not counted
	});

	it('sends nothing at all, names included, while the first switch is off', async () => {
		const { reportStats } = await boot(withNames({ shareClasses: true, shareStats: false }));
		const srv = server();
		expect(await reportStats({ fetch: srv.fetch, today: D1 })).toBe('off');
		expect(srv.fetch).not.toHaveBeenCalled();
	});

	it('picks the same names the pure helper does, and never reads a room', async () => {
		const { pendingNames } = await boot();
		const out = pendingNames(
			{ PERIOD_1: 'Algebra 1', PERIOD_2: 'algebra 1', PERIOD_6: 'Band' },
			{ PERIOD_1: { room: 'Algebra 9', teacher: 'Mr. Lee' }, PERIOD_6: { room: 'Gym' } },
			false,
			{ classes: ['band'], teachers: [] }
		);
		expect(out).toEqual({ classes: ['algebra 1'], teachers: ['mr lee'] });
		expect(JSON.stringify(out)).not.toMatch(/gym|9/);
	});

	it('is safe when names and teachers are junk', async () => {
		const { pendingNames } = await boot();
		expect(
			pendingNames(
				{ PERIOD_1: 5, PERIOD_2: null, PERIOD_3: { a: 1 } },
				{ PERIOD_1: null, PERIOD_2: 'x', PERIOD_3: { teacher: 7 } },
				true,
				{
					classes: [],
					teachers: []
				}
			)
		).toEqual({ classes: [], teachers: [] });
	});
});

describe('failures are silent', () => {
	it('never throws, whatever the network or the server does', async () => {
		const { reportStats } = await boot();
		for (const o of [
			{ configThrows: true },
			{ pingThrows: true },
			{ pingStatus: 500 },
			{ configStatus: 503 }
		]) {
			const srv = server(o);
			await expect(reportStats({ fetch: srv.fetch, today: D1 })).resolves.toMatch(
				/^(failed|disabled)$/
			);
		}
		await expect(
			reportStats({
				fetch: /** @type {any} */ (
					() => {
						throw new Error('sync boom');
					}
				),
				today: D1
			})
		).resolves.toBe('disabled');
	});

	it('sends nothing when the phone cannot remember (blocked storage, private mode), instead of pinging on every open', async () => {
		const { reportStats, countAsk, clearAskCounts } = await boot({}, true);
		const srv = server();
		expect(await reportStats({ fetch: srv.fetch, today: D1 })).toBe('nostorage');
		expect(srv.pings()).toEqual([]);
		expect(() => countAsk('ai')).not.toThrow();
		expect(() => clearAskCounts()).not.toThrow();
	});
});

describe('the Privacy card line', () => {
	it('checkCollecting records what the server says, and nothing when it cannot be asked', async () => {
		const { checkCollecting, statsUi } = await boot();
		vi.stubGlobal('fetch', server({ enabled: false }).fetch);
		await checkCollecting();
		expect(statsUi.collecting).toBe(false);
		vi.stubGlobal('fetch', server({ enabled: true }).fetch);
		await checkCollecting();
		expect(statsUi.collecting).toBe(true);
		vi.stubGlobal('fetch', server({ configThrows: true }).fetch);
		await checkCollecting();
		expect(statsUi.collecting).toBeNull();
	});
});

describe('starting from the app shell', () => {
	/** @param {{ hidden?: boolean, path?: string, idle?: boolean }} [o] */
	function stubPage({ hidden = false, path = '/', idle = true } = {}) {
		/** @type {Record<string, () => void>} */
		const listeners = {};
		const doc = {
			hidden,
			addEventListener: (/** @type {string} */ e, /** @type {() => void} */ fn) =>
				(listeners[e] = fn),
			removeEventListener: (/** @type {string} */ e) => delete listeners[e]
		};
		const win = {
			...(idle ? { requestIdleCallback: (/** @type {() => void} */ fn) => setTimeout(fn, 0) } : {})
		};
		vi.stubGlobal('window', win);
		vi.stubGlobal('document', doc);
		vi.stubGlobal('location', { pathname: path });
		return { doc, listeners };
	}

	it('waits about 5 seconds, then runs the daily ping once', async () => {
		vi.useFakeTimers();
		const { startStats, IDLE_MS } = await boot();
		stubPage();
		const srv = server();
		vi.stubGlobal('fetch', srv.fetch);
		startStats();
		await vi.advanceTimersByTimeAsync(IDLE_MS - 1);
		expect(srv.fetch).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(50);
		expect(srv.log()).toEqual(['GET /api/stats/config', 'POST /api/stats/ping']);
		expect(IDLE_MS).toBe(5000);
	});

	it('works in a browser with no requestIdleCallback', async () => {
		vi.useFakeTimers();
		const { startStats, IDLE_MS } = await boot();
		stubPage({ idle: false });
		const srv = server();
		vi.stubGlobal('fetch', srv.fetch);
		startStats();
		await vi.advanceTimersByTimeAsync(IDLE_MS + 50);
		expect(srv.pings()).toHaveLength(1);
	});

	it('never runs on the /admin page', async () => {
		vi.useFakeTimers();
		const { startStats, IDLE_MS } = await boot();
		stubPage({ path: '/admin' });
		const srv = server();
		vi.stubGlobal('fetch', srv.fetch);
		startStats();
		await vi.advanceTimersByTimeAsync(IDLE_MS * 3);
		expect(srv.fetch).not.toHaveBeenCalled();
	});

	it('waits for the page to be on screen, then waits again', async () => {
		vi.useFakeTimers();
		const { startStats, IDLE_MS } = await boot();
		const { doc, listeners } = stubPage({ hidden: true });
		const srv = server();
		vi.stubGlobal('fetch', srv.fetch);
		startStats();
		await vi.advanceTimersByTimeAsync(IDLE_MS * 4);
		expect(srv.fetch).not.toHaveBeenCalled();
		doc.hidden = false;
		listeners.visibilitychange();
		await vi.advanceTimersByTimeAsync(IDLE_MS - 1);
		expect(srv.fetch).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(50);
		expect(srv.pings()).toHaveLength(1);
	});

	it('can be cancelled before it fires', async () => {
		vi.useFakeTimers();
		const { startStats, IDLE_MS } = await boot();
		stubPage();
		const srv = server();
		vi.stubGlobal('fetch', srv.fetch);
		const stop = startStats();
		stop();
		await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
		expect(srv.fetch).not.toHaveBeenCalled();
	});

	it('does nothing where there is no window (server rendering)', async () => {
		const { startStats } = await boot();
		expect(typeof startStats()).toBe('function');
	});
});

describe('the two privacy settings', () => {
	it('default to share counts ON and class names OFF', async () => {
		const { settings } = await boot();
		expect(settings.shareStats).toBe(true);
		expect(settings.shareClasses).toBe(false);
	});

	it('are added to settings saved before 2.2 without touching the rest', async () => {
		const { settings } = await boot({
			'spartan.settings': JSON.stringify({ grade: 'middleSchool', accent: 'teal', nav: 'side' })
		});
		expect(settings).toMatchObject({
			grade: 'middleSchool',
			accent: 'teal',
			nav: 'side',
			shareStats: true,
			shareClasses: false
		});
	});

	it('keep what the student chose', async () => {
		const { settings } = await boot({
			'spartan.settings': JSON.stringify({ shareStats: true, shareClasses: true })
		});
		expect(settings.shareStats).toBe(true);
		expect(settings.shareClasses).toBe(true);
		const off = await boot({
			'spartan.settings': JSON.stringify({ shareStats: false, shareClasses: false })
		});
		expect(off.settings.shareStats).toBe(false);
		expect(off.settings.shareClasses).toBe(false);
	});

	it('never leave class sharing on while counting is off, whatever an older save says', async () => {
		const { settings } = await boot({
			'spartan.settings': JSON.stringify({ shareStats: false, shareClasses: true })
		});
		expect(settings.shareStats).toBe(false);
		expect(settings.shareClasses).toBe(false);
	});

	it('turning counting off turns class sharing off too, and turning it back on does not turn it on again', async () => {
		const { settings, setShareStats, setSetting, store } = await boot();
		setSetting('shareClasses', true);
		setShareStats(false);
		expect(settings.shareStats).toBe(false);
		expect(settings.shareClasses).toBe(false);
		expect(store.peek('spartan.settings')).toMatchObject({
			shareStats: false,
			shareClasses: false
		});
		setShareStats(true);
		expect(settings.shareStats).toBe(true);
		expect(settings.shareClasses).toBe(false); // a fresh choice about names, never a silent resume
		expect(store.peek('spartan.settings')).toMatchObject({ shareStats: true, shareClasses: false });
		// and after a reload the same
		const again = await boot({
			'spartan.settings': JSON.stringify(store.peek('spartan.settings'))
		});
		expect(again.settings.shareClasses).toBe(false);
	});

	it('are saved with the other settings', async () => {
		const { setSetting, store } = await boot();
		setSetting('shareClasses', true);
		setSetting('shareStats', false);
		expect(store.peek('spartan.settings')).toMatchObject({ shareClasses: true, shareStats: false });
	});

	it('never travel in a share link: a friend’s link cannot change what this phone shares, and yours leaves yours behind', async () => {
		const { buildShareLink, importShared, settings, setSetting } = await boot();
		setSetting('shareClasses', true);
		const link = buildShareLink('https://example.test', '/');
		const code = decodeURIComponent(link.split('#import=')[1]);
		const sent = JSON.parse(decodeURIComponent(escape(atob(code))));
		expect(sent.s).not.toHaveProperty('shareStats');
		expect(sent.s).not.toHaveProperty('shareClasses');

		// A link that tries to turn sharing ON (or off) is ignored for those two fields, and the rest applies.
		setSetting('shareClasses', false);
		setSetting('shareStats', false);
		const evil = btoa(
			unescape(
				encodeURIComponent(
					JSON.stringify({ s: { shareClasses: true, shareStats: true, accent: 'pink' } })
				)
			)
		);
		importShared(evil);
		expect(settings.accent).toBe('pink');
		expect(settings.shareClasses).toBe(false);
		expect(settings.shareStats).toBe(false);
	});
});

// ---------------------------------------------------------------------------------------------------------------
// Fixes from the second review: what the phone does before it has told the student, while the server is dormant,
// when it cannot save anything, and when the app stays open.
// ---------------------------------------------------------------------------------------------------------------

describe('a phone that has never been counted (the one-time notice)', () => {
	it('shows the notice once, counts nothing that day, and sends its first count on a later day', async () => {
		const { reportStats, store } = await boot({}, false, { fresh: true });
		const srv = server();
		const notice = vi.fn();
		expect(await reportStats({ fetch: srv.fetch, today: D1, notice })).toBe('notified');
		expect(notice).toHaveBeenCalledTimes(1);
		expect(srv.pings()).toEqual([]); // the first count is NOT sent on the very first open
		expect(store.peek(STATS)).toMatchObject({ told: D1, on: true, first: false, last: '' });

		// Later the same day (a resume): no request at all, no second notice.
		const before = srv.calls.length;
		expect(await reportStats({ fetch: srv.fetch, today: D1, notice })).toBe('waiting');
		expect(srv.calls).toHaveLength(before);
		expect(notice).toHaveBeenCalledTimes(1);

		// The next day it sends, as the first count.
		expect(await reportStats({ fetch: srv.fetch, today: D2, notice })).toBe('sent');
		expect(srv.pings()).toHaveLength(1);
		expect(srv.pings()[0].body.first).toBe(true);
		expect(notice).toHaveBeenCalledTimes(1);
	});

	it('shows the words the Settings screen explains, with a way to turn it off', async () => {
		const { PRIVACY } = await import('#lib/stats/privacy.js');
		expect(PRIVACY.firstOpen).toBe(
			'Anonymous usage counts are on. You can turn them off in Settings, under Privacy.'
		);
	});

	it('does not tell a student who has counting off, and sends nothing if they turn it off before the next day', async () => {
		const off = await boot({ 'spartan.settings': JSON.stringify({ shareStats: false }) }, false, {
			fresh: true
		});
		const notice = vi.fn();
		expect(await off.reportStats({ fetch: server().fetch, today: D1, notice })).toBe('off');
		expect(notice).not.toHaveBeenCalled();

		const { reportStats, settings } = await boot({}, false, { fresh: true });
		const srv = server();
		await reportStats({ fetch: srv.fetch, today: D1, notice });
		settings.shareStats = false; // they read the note and switched it off
		expect(await reportStats({ fetch: srv.fetch, today: D2, notice })).toBe('off');
		expect(srv.pings()).toEqual([]);
	});

	it('does not tell a student while the server is not collecting, so a dormant server costs a phone nothing', async () => {
		const { reportStats, store } = await boot({}, false, { fresh: true });
		const notice = vi.fn();
		expect(await reportStats({ fetch: server({ enabled: false }).fetch, today: D1, notice })).toBe(
			'disabled'
		);
		expect(notice).not.toHaveBeenCalled();
		expect(store.keys()).toEqual([]);
	});

	it('waits for an open dialog to close: a note behind a dialog would never be seen', async () => {
		const { reportStats, store } = await boot({}, false, { fresh: true });
		vi.stubGlobal('document', { querySelector: () => ({}) }); // a dialog[open] is on screen
		const notice = vi.fn();
		const srv = server();
		expect(await reportStats({ fetch: srv.fetch, today: D1, notice })).toBe('busy');
		expect(notice).not.toHaveBeenCalled();
		expect(store.peek(STATS)).toMatchObject({ told: '' });
		vi.stubGlobal('document', { querySelector: () => null });
		expect(await reportStats({ fetch: srv.fetch, today: D1, notice })).toBe('notified');
		expect(notice).toHaveBeenCalledTimes(1);
	});

	it('is not shown to a phone that has already been counted', async () => {
		const { reportStats } = await boot({
			[STATS]: JSON.stringify({ first: true, last: D1, on: true })
		});
		const notice = vi.fn();
		expect(await reportStats({ fetch: server().fetch, today: D2, notice })).toBe('sent');
		expect(notice).not.toHaveBeenCalled();
	});

	it('a notice that cannot be shown (no screen) is not an error', async () => {
		const { reportStats } = await boot({}, false, { fresh: true });
		// The real default notice runs a toast, which needs a window; none here. It must not throw.
		expect(await reportStats({ fetch: server().fetch, today: D1 })).toBe('notified');
	});
});

describe('Ask tallies while the server is not collecting', () => {
	it('piles up nothing on a phone until the server has said it is collecting', async () => {
		const { countAsk, reportStats, readStats, store } = await boot({}, false, { fresh: true });
		for (let i = 0; i < 5; i++) countAsk('ai');
		expect(store.keys()).toEqual([]); // nothing was written: not even a spartan.stats
		await reportStats({ fetch: server({ enabled: false }).fetch, today: D1 });
		countAsk('instant');
		expect(store.keys()).toEqual([]);
		expect(readStats().asks.ai).toBe(0);
	});

	it('so the first count after the server is switched on holds only what was asked since', async () => {
		const { countAsk, reportStats } = await boot({}, false, { fresh: true });
		for (let i = 0; i < 40; i++) countAsk('ai'); // weeks of questions while counting was off
		const srv = server();
		await reportStats({ fetch: srv.fetch, today: D1, notice: () => {} }); // server on: the notice day
		countAsk('instant');
		countAsk('instant');
		await reportStats({ fetch: srv.fetch, today: D2 });
		expect(srv.pings()[0].body.asks).toEqual({ instant: 2, ai: 0, device: 0, offline: 0, none: 0 });
	});

	it('starts tallying once the server answers enabled, and forgets the tallies when it later says not', async () => {
		const { countAsk, reportStats, readStats } = await boot({}, false, { fresh: true });
		await reportStats({ fetch: server().fetch, today: D1, notice: () => {} });
		countAsk('ai');
		countAsk('none');
		expect(readStats().asks).toMatchObject({ ai: 1, none: 1 });
		expect(readStats().on).toBe(true);
		// The maker turns counting off; the next daily check hears it, and the phone forgets and stops tallying.
		await reportStats({ fetch: server({ enabled: false }).fetch, today: D2 });
		expect(readStats().asks).toEqual({ instant: 0, ai: 0, device: 0, offline: 0, none: 0 });
		expect(readStats().on).toBe(false);
		countAsk('ai');
		expect(readStats().asks.ai).toBe(0);
	});

	it('keeps the tallies when the server simply cannot be reached', async () => {
		const { countAsk, reportStats, readStats } = await boot();
		countAsk('ai');
		await reportStats({ fetch: server({ configThrows: true }).fetch, today: D1 });
		expect(readStats().asks.ai).toBe(1);
		expect(readStats().on).toBe(true);
	});

	it('turning the switch off forgets the tallies without creating a record that was not there', async () => {
		const { clearAskCounts, store } = await boot({}, false, { fresh: true });
		clearAskCounts();
		expect(store.keys()).toEqual([]);
	});
});

describe('a phone that cannot save anything', () => {
	it('asks nothing and sends nothing at all, not even the question to the server', async () => {
		for (const failing of [true, false]) {
			const { reportStats } = await boot({}, failing, { fresh: true });
			const srv = server();
			if (!failing) {
				// Reads work and writes fail (a full store): the throwaway value cannot be saved either.
				vi.stubGlobal('localStorage', {
					getItem: () => null,
					setItem: () => {
						throw new DOMException('full', 'QuotaExceededError');
					},
					removeItem: () => {}
				});
			}
			expect(await reportStats({ fetch: srv.fetch, today: D1 })).toBe('nostorage');
			expect(srv.fetch).not.toHaveBeenCalled(); // not even GET /api/stats/config
		}
	});

	it('tests storage with a throwaway value that is gone straight away, and never creates spartan.stats', async () => {
		const { reportStats, store, PROBE_KEY } = await boot({}, false, { fresh: true });
		const writes = /** @type {string[]} */ ([]);
		const real = store.setItem;
		store.setItem = (/** @type {string} */ k, /** @type {string} */ v) => (
			writes.push(k),
			real(k, v)
		);
		await reportStats({ fetch: server({ enabled: false }).fetch, today: D1 });
		expect(writes).toEqual([PROBE_KEY]);
		expect(PROBE_KEY).not.toBe(STATS);
		expect(store.keys()).toEqual([]);
	});
});

describe('coming back to the app', () => {
	/** A page that can be hidden and shown, with its listeners kept so a test can fire them. */
	function page({ hidden = false } = {}) {
		/** @type {Record<string, () => void>} */
		const listeners = {};
		const doc = {
			hidden,
			querySelector: () => null,
			addEventListener: (/** @type {string} */ e, /** @type {() => void} */ fn) =>
				(listeners[e] = fn),
			removeEventListener: (/** @type {string} */ e) => delete listeners[e]
		};
		vi.stubGlobal('window', {
			requestIdleCallback: (/** @type {() => void} */ fn) => setTimeout(fn, 0)
		});
		vi.stubGlobal('document', doc);
		vi.stubGlobal('location', { pathname: '/' });
		return { doc, listeners };
	}
	const MIN = 60 * 1000;

	it('counts a new day when the app was open across midnight and the student comes back to it', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-11-14T20:00:00Z'));
		const { startStats, IDLE_MS, RESUME_GAP_MS } = await boot({
			[STATS]: JSON.stringify({ told: '2026-11-01', on: true, first: true, last: '2026-11-13' })
		});
		const { listeners } = page();
		const srv = server();
		vi.stubGlobal('fetch', srv.fetch);
		startStats();
		await vi.advanceTimersByTimeAsync(IDLE_MS + 50);
		expect(srv.pings()).toHaveLength(1); // today's count

		// Open all night, resumed at 8 am next day (LA): the same tab, never reloaded.
		vi.setSystemTime(new Date('2026-11-15T16:00:00Z'));
		listeners.visibilitychange();
		await vi.advanceTimersByTimeAsync(IDLE_MS + 50);
		expect(srv.pings()).toHaveLength(2);
		expect(RESUME_GAP_MS).toBe(30 * MIN);
	});

	it('looks at most once every 30 minutes, and a look after the count has gone makes no request at all', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-11-14T20:00:00Z'));
		const { startStats, IDLE_MS } = await boot({
			[STATS]: JSON.stringify({ told: '2026-11-01', on: true, first: true })
		});
		const { listeners } = page();
		const srv = server();
		vi.stubGlobal('fetch', srv.fetch);
		startStats();
		await vi.advanceTimersByTimeAsync(IDLE_MS + 50);
		expect(srv.log()).toEqual(['GET /api/stats/config', 'POST /api/stats/ping']);

		// Back after 10 minutes: too soon. After 40: a look, and it finds today's count already gone: nothing is asked.
		vi.setSystemTime(new Date('2026-11-14T20:10:00Z'));
		await vi.advanceTimersByTimeAsync(10 * MIN);
		listeners.visibilitychange();
		await vi.advanceTimersByTimeAsync(IDLE_MS + 50);
		vi.setSystemTime(new Date('2026-11-14T20:50:00Z'));
		await vi.advanceTimersByTimeAsync(40 * MIN);
		listeners.visibilitychange();
		await vi.advanceTimersByTimeAsync(IDLE_MS + 50);
		expect(srv.log()).toEqual(['GET /api/stats/config', 'POST /api/stats/ping']);
	});

	it('does not ask a server that is switched off more than once in 30 minutes', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-11-14T20:00:00Z'));
		const { startStats, IDLE_MS } = await boot({}, false, { fresh: true });
		const { listeners } = page();
		const srv = server({ enabled: false });
		vi.stubGlobal('fetch', srv.fetch);
		startStats();
		await vi.advanceTimersByTimeAsync(IDLE_MS + 50);
		for (let i = 0; i < 5; i++) {
			vi.setSystemTime(new Date(Date.now() + 5 * MIN));
			listeners.visibilitychange();
			await vi.advanceTimersByTimeAsync(IDLE_MS + 50);
		}
		expect(srv.log()).toEqual(['GET /api/stats/config']);
	});

	it('does not start from a hidden page until it is on screen, even for a retry', async () => {
		vi.useFakeTimers();
		const { startStats, IDLE_MS } = await boot();
		const { doc, listeners } = page({ hidden: true });
		const srv = server();
		vi.stubGlobal('fetch', srv.fetch);
		startStats();
		await vi.advanceTimersByTimeAsync(IDLE_MS * 3);
		expect(srv.fetch).not.toHaveBeenCalled();
		doc.hidden = false;
		listeners.visibilitychange();
		await vi.advanceTimersByTimeAsync(IDLE_MS + 50);
		expect(srv.pings()).toHaveLength(1);
	});

	it('stops listening when it is cancelled', async () => {
		vi.useFakeTimers();
		const { startStats } = await boot();
		const { listeners } = page();
		const stop = startStats();
		expect(Object.keys(listeners)).toEqual(['visibilitychange']);
		stop();
		expect(Object.keys(listeners)).toEqual([]);
	});
});

describe('a count that did not get through', () => {
	function page() {
		vi.stubGlobal('window', {
			requestIdleCallback: (/** @type {() => void} */ fn) => setTimeout(fn, 0)
		});
		vi.stubGlobal('document', {
			hidden: false,
			querySelector: () => null,
			addEventListener() {},
			removeEventListener() {}
		});
		vi.stubGlobal('location', { pathname: '/' });
	}

	it('is tried again a few minutes later (spread out, so a busy moment does not repeat), up to 3 times', async () => {
		vi.useFakeTimers();
		vi.spyOn(Math, 'random').mockReturnValue(0.5); // the wait is 3 minutes plus a random 0 to 3: here 4.5
		const { startStats, IDLE_MS, RETRY_MS, RETRIES } = await boot();
		page();
		const srv = server({ pingStatus: 500 });
		vi.stubGlobal('fetch', srv.fetch);
		const started = Date.now();
		startStats();
		await vi.advanceTimersByTimeAsync(IDLE_MS + 50);
		expect(srv.pings()).toHaveLength(1);
		expect(RETRIES).toBe(3);
		const wait = RETRY_MS * 1.5;
		// The first try failed at about IDLE_MS; each later one comes one `wait` after the one before.
		for (let k = 1; k <= 3; k++) {
			await vi.advanceTimersByTimeAsync(started + IDLE_MS + k * wait - 500 - Date.now());
			expect(srv.pings()).toHaveLength(k); // not yet
			await vi.advanceTimersByTimeAsync(1000);
			expect(srv.pings()).toHaveLength(k + 1); // and then again
		}
		await vi.advanceTimersByTimeAsync(10 * RETRY_MS);
		expect(srv.pings()).toHaveLength(4); // 1 try and 3 more, then it stops for this open
	});

	it.each([
		[0, 3],
		[0.999, 6]
	])(
		'waits between 3 and 6 minutes before trying again (random %s: about %s minutes)',
		async (random, minutes) => {
			vi.useFakeTimers();
			vi.spyOn(Math, 'random').mockReturnValue(random);
			const { startStats, IDLE_MS, RETRY_MS } = await boot();
			page();
			const srv = server({ pingStatus: 500 });
			vi.stubGlobal('fetch', srv.fetch);
			const started = Date.now();
			startStats();
			await vi.advanceTimersByTimeAsync(IDLE_MS + 50);
			expect(srv.pings()).toHaveLength(1);
			await vi.advanceTimersByTimeAsync(started + IDLE_MS + minutes * 60000 - 500 - Date.now());
			expect(srv.pings()).toHaveLength(1);
			await vi.advanceTimersByTimeAsync(1000);
			expect(srv.pings()).toHaveLength(2);
			expect(RETRY_MS).toBe(3 * 60 * 1000);
		}
	);

	it('goes through the first time it can, and then stops trying', async () => {
		vi.useFakeTimers();
		const { startStats, IDLE_MS, RETRY_MS, readStats } = await boot();
		page();
		let status = 500;
		const srv = server();
		vi.stubGlobal(
			'fetch',
			vi.fn(async (/** @type {string} */ url, /** @type {any} */ init) =>
				url === '/api/stats/ping' && status !== 204
					? (srv.calls.push({ url, init, body: JSON.parse(init.body) }),
						{ ok: false, status, json: async () => ({}) })
					: srv.fetch(url, init)
			)
		);
		startStats();
		await vi.advanceTimersByTimeAsync(IDLE_MS + 50);
		expect(readStats().last).toBe('');
		status = 204;
		await vi.advanceTimersByTimeAsync(2 * RETRY_MS + 1000);
		expect(readStats().last).not.toBe('');
		const pings = srv.pings().length;
		await vi.advanceTimersByTimeAsync(10 * RETRY_MS);
		expect(srv.pings()).toHaveLength(pings);
	});

	it('waits for a dialog to close before it shows the one-time notice, checking every 10 seconds, for about two minutes', async () => {
		vi.useFakeTimers();
		const { startStats, IDLE_MS, BUSY_MS } = await boot({}, false, { fresh: true });
		let open = true;
		vi.stubGlobal('window', {
			requestIdleCallback: (/** @type {() => void} */ fn) => setTimeout(fn, 0)
		});
		vi.stubGlobal('document', {
			hidden: false,
			querySelector: () => (open ? {} : null),
			addEventListener() {},
			removeEventListener() {}
		});
		vi.stubGlobal('location', { pathname: '/' });
		const srv = server();
		vi.stubGlobal('fetch', srv.fetch);
		startStats();
		await vi.advanceTimersByTimeAsync(IDLE_MS + 50);
		const asked = srv.calls.length;
		expect(asked).toBeGreaterThan(0); // it asked the server, then held back the notice
		open = false;
		await vi.advanceTimersByTimeAsync(BUSY_MS + 50);
		expect(srv.pings()).toEqual([]); // the notice day: still no count
		expect(BUSY_MS).toBe(10000);
	});
});

describe('Chrome leaving the on-device AI question unanswered', () => {
	it('does not stop the daily count: it waits two seconds for the answer and sends without it', async () => {
		vi.useFakeTimers();
		const { reportStats, ONDEVICE_WAIT_MS } = await boot();
		// availability() never settles, as it can in a fresh Chrome profile.
		vi.stubGlobal('LanguageModel', { availability: () => new Promise(() => {}) });
		const srv = server();
		const done = reportStats({ fetch: srv.fetch, today: D1 });
		await vi.advanceTimersByTimeAsync(ONDEVICE_WAIT_MS - 100);
		expect(srv.pings()).toEqual([]); // still waiting for Chrome
		await vi.advanceTimersByTimeAsync(200);
		expect(await done).toBe('sent');
		expect(srv.pings()[0].body.ondevice).toBe(false); // not known to be ready, so not claimed
		expect(ONDEVICE_WAIT_MS).toBe(2000);
	});

	it('lets the next look run: the tab is not left "busy" forever', async () => {
		vi.useFakeTimers();
		const { reportStats } = await boot();
		vi.stubGlobal('LanguageModel', { availability: () => new Promise(() => {}) });
		const first = reportStats({ fetch: server({ pingStatus: 500 }).fetch, today: D1 });
		await vi.advanceTimersByTimeAsync(3000);
		expect(await first).toBe('failed');
		const srv = server();
		const second = reportStats({ fetch: srv.fetch, today: D1 });
		await vi.advanceTimersByTimeAsync(3000);
		expect(await second).toBe('sent');
	});
});

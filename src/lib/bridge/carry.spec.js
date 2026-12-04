/**
 * The bridge's payload builder (bridge/carry.js): what the old address carries to the new one, and the new address it
 * builds. These specs live under src/ only because vitest collects specs from there (vite.config.js is the hosting
 * agent's file and is left alone).
 *
 * The promises, each pinned by at least one test below:
 *  - an explicit allowlist: only spartan.settings, spartan.names and spartan.meta are ever read, and nothing is written;
 *  - a missing, blank or corrupt part is skipped, and storage that throws means nothing is carried;
 *  - a too-long code loses its rooms and teachers first, then its class names, never the move;
 *  - a normal share link is forwarded untouched, and carries nothing else;
 *  - the app's own pages keep their path, everything else goes to "/", the query always survives, and nothing is added
 *    after "#" when nothing is saved;
 *  - the code is built exactly like the app's buildShareLink builds it, so the two can never drift apart.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
	CARRY_KEYS,
	MAX_CODE_CHARS,
	hasShareCode,
	readPayload,
	encodeCode,
	movedHash,
	destination,
	targetPath,
	APP_PAGES
} from '../../../bridge/carry.js';

const NEW = 'https://new.example';

/** A localStorage that records every call and refuses anything but reading. @param {Record<string, string>} [seed] */
function spyStorage(seed = {}) {
	/** @type {string[]} */
	const read = [];
	const target = {
		/** @param {string} k */ getItem: (k) => (read.push(k), k in seed ? seed[k] : null)
	};
	const storage = new Proxy(target, {
		get(t, prop) {
			if (prop === 'getItem') return t.getItem;
			throw new Error(`the bridge touched storage.${String(prop)}`);
		},
		set() {
			throw new Error('the bridge wrote to storage');
		}
	});
	return { storage, read };
}

/** @param {Record<string, string>} [seed] */
const plainStorage = (seed = {}) => ({
	/** @param {string} k */ getItem: (k) => (k in seed ? seed[k] : null)
});

/** @param {string} path @param {string} [search] @param {string} [hash] */
const at = (path, search = '', hash = '') => ({ pathname: path, search, hash });

/** The payload inside a `#moved=` fragment. @param {string} hash */
const decode = (hash) =>
	JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(hash.replace('#moved=', ''))))));

const SETTINGS = {
	grade: 'middleSchool',
	showP0: false,
	h24: true,
	appearance: 'dark',
	lunchSlot: 'early',
	nav: 'side',
	accent: 'teal',
	notify: false,
	notifyMin: '10',
	shareStats: false,
	shareClasses: false
};
const NAMES = { PERIOD_1: 'Spanish 3', PERIOD_2: 'AP Chemistry' };
const META = { PERIOD_1: { room: 'B204', teacher: 'Sra. Lopez' }, PERIOD_2: { room: 'C12' } };

/** What a student has: the three keys the app saved, and the rest of what it keeps. */
const FULL = {
	'spartan.settings': JSON.stringify(SETTINGS),
	'spartan.names': JSON.stringify(NAMES),
	'spartan.meta': JSON.stringify(META),
	'spartan.wallpaper': 'data:image/jpeg;base64,/9j/WALLPAPER-BYTES',
	'spartan.live': JSON.stringify({ events: [{ title: 'FORGED EVENT' }] }),
	'spartan.seen': '2.3',
	'spartan.stats': '{"last":"2026-11-20","first":true}',
	'spartan.brief.2026-11-24': '{"text":"BRIEFING"}',
	'spartan.adminKey': 'fake-owner-key-1234567890'
};

describe('the allowlist', () => {
	it('names exactly three keys', () => {
		expect(Object.values(CARRY_KEYS).sort()).toEqual([
			'spartan.meta',
			'spartan.names',
			'spartan.settings'
		]);
		expect(Object.keys(CARRY_KEYS).sort()).toEqual(['m', 'n', 's']);
	});

	it('reads only those three keys, and calls nothing but getItem', () => {
		const { storage, read } = spyStorage(FULL);
		const url = destination(NEW, at('/'), storage);
		expect(read.sort()).toEqual(['spartan.meta', 'spartan.names', 'spartan.settings']);
		expect(url.startsWith(NEW + '/#moved=')).toBe(true);
	});

	it('carries exactly {s, n, m}: nothing from the other keys is in the address, encoded or not', () => {
		const url = destination(NEW, at('/'), plainStorage(FULL));
		const payload = decode(url.slice(url.indexOf('#')));
		expect(Object.keys(payload).sort()).toEqual(['m', 'n', 's']);
		expect(payload.n).toEqual(NAMES);
		expect(payload.m).toEqual(META);
		const everything = url + decodeURIComponent(url) + JSON.stringify(payload);
		for (const never of [
			'WALLPAPER',
			'FORGED EVENT',
			'BRIEFING',
			'fake-owner-key',
			'adminKey',
			'2026-11-20',
			'data:image'
		])
			expect(everything).not.toContain(never);
	});

	it('keeps the two privacy choices in the settings it carries (the receiver honours only a false)', () => {
		const url = destination(NEW, at('/'), plainStorage(FULL));
		const { s } = decode(url.slice(url.indexOf('#')));
		expect(s.shareStats).toBe(false);
		expect(s.shareClasses).toBe(false);
	});

	it('a key added to the app later is never carried by accident', () => {
		const url = destination(
			NEW,
			at('/'),
			plainStorage({ ...FULL, 'spartan.newThing': 'SECRET-NEW-KEY', 'spartan.settings.extra': 'X' })
		);
		expect(decodeURIComponent(url)).not.toContain('SECRET-NEW-KEY');
	});
});

describe('a part that is not usable is skipped', () => {
	it('corrupt JSON, blank, a list, null, a string, a number and the empty object are all skipped', () => {
		for (const bad of ['{not json', '', '   ', '[1,2]', 'null', '"text"', '7', 'true', '{}']) {
			const p = readPayload(
				plainStorage({ 'spartan.settings': bad, 'spartan.names': JSON.stringify(NAMES) })
			);
			expect(p.s).toBeUndefined();
			expect(p.n).toEqual(NAMES); // the good one still goes
		}
	});

	it('one corrupt part does not stop the others', () => {
		const p = readPayload(
			plainStorage({
				'spartan.settings': '{{{',
				'spartan.names': '',
				'spartan.meta': JSON.stringify(META)
			})
		);
		expect(p).toEqual({ m: META });
	});

	it('nothing usable at all: no hash', () => {
		const url = destination(
			NEW,
			at('/calendar'),
			plainStorage({ 'spartan.settings': '{{{', 'spartan.names': ' ', 'spartan.meta': '[]' })
		);
		expect(url).toBe(NEW + '/calendar');
	});
});

describe('storage that throws', () => {
	it('carries nothing and does not throw (a blocked or missing localStorage)', () => {
		const boom = {
			getItem() {
				throw new Error('SecurityError');
			}
		};
		expect(readPayload(boom)).toEqual({});
		expect(destination(NEW, at('/settings', '?a=1'), boom)).toBe(NEW + '/settings?a=1');
		expect(readPayload(null)).toEqual({});
		expect(readPayload(undefined)).toEqual({});
		expect(destination(NEW, at('/'), null)).toBe(NEW + '/');
	});

	it('throwing half way carries nothing, not half', () => {
		let calls = 0;
		const flaky = {
			/** @param {string} k */ getItem(k) {
				if (++calls === 2) throw new Error('quota');
				return k === 'spartan.settings' ? JSON.stringify(SETTINGS) : JSON.stringify(NAMES);
			}
		};
		expect(readPayload(flaky)).toEqual({});
	});
});

describe('the size cap', () => {
	/** A meta whose size is set by one long value. @param {number} n */
	const bigMeta = (n) => ({ PERIOD_1: { room: 'B204', teacher: 'T'.repeat(n) } });
	/** @param {object} payload */
	const codeLength = (payload) => encodeURIComponent(encodeCode(payload)).length;

	it('under the cap keeps all three parts', () => {
		const hash = movedHash({ s: SETTINGS, n: NAMES, m: META });
		expect(Object.keys(decode(hash)).sort()).toEqual(['m', 'n', 's']);
	});

	it('over the cap drops the rooms and teachers first', () => {
		const payload = { s: SETTINGS, n: NAMES, m: bigMeta(6000) };
		expect(codeLength(payload)).toBeGreaterThan(MAX_CODE_CHARS);
		const got = decode(movedHash(payload));
		expect(Object.keys(got).sort()).toEqual(['n', 's']);
		expect(got.n).toEqual(NAMES);
	});

	it('still over after that drops the class names too, and keeps the settings', () => {
		const payload = { s: SETTINGS, n: { PERIOD_1: 'N'.repeat(5000) }, m: bigMeta(5000) };
		const got = decode(movedHash(payload));
		expect(Object.keys(got)).toEqual(['s']);
		expect(got.s).toEqual(SETTINGS);
	});

	it('only the rooms are too long: the names stay (the order is m, then n)', () => {
		const payload = { s: SETTINGS, n: { PERIOD_1: 'N'.repeat(3000) }, m: bigMeta(3000) };
		expect(codeLength(payload)).toBeGreaterThan(MAX_CODE_CHARS);
		expect(Object.keys(decode(movedHash(payload))).sort()).toEqual(['n', 's']);
	});

	it('if even the settings are too long, nothing is carried and the move still happens', () => {
		const url = destination(
			NEW,
			at('/'),
			plainStorage({ 'spartan.settings': JSON.stringify({ accent: 'x'.repeat(9000) }) })
		);
		expect(url).toBe(NEW + '/');
	});

	it('the finished fragment is never longer than the cap, and the cap is exact', () => {
		/** The longest meta that still keeps its part, found by halving the range. */
		let lo = 1;
		let hi = 20000;
		while (lo < hi) {
			const mid = Math.ceil((lo + hi) / 2);
			if (codeLength({ s: SETTINGS, n: NAMES, m: bigMeta(mid) }) <= MAX_CODE_CHARS) lo = mid;
			else hi = mid - 1;
		}
		const n = lo;
		const kept = movedHash({ s: SETTINGS, n: NAMES, m: bigMeta(n) });
		const dropped = movedHash({ s: SETTINGS, n: NAMES, m: bigMeta(n + 1) });
		expect(decode(kept).m).toBeDefined();
		expect(decode(dropped).m).toBeUndefined();
		expect(kept.length - '#moved='.length).toBeLessThanOrEqual(MAX_CODE_CHARS);
		expect(codeLength({ s: SETTINGS, n: NAMES, m: bigMeta(n + 1) })).toBeGreaterThan(
			MAX_CODE_CHARS
		);
	});

	it('a code of EXACTLY MAX_CODE_CHARS is carried whole, and the next size up is not', () => {
		// The URL-encoded code is always an even number of characters (base64 is a multiple of four, and each escape
		// adds two), so there is no code of MAX_CODE_CHARS + 1: the smallest one over the cap is MAX_CODE_CHARS + 2.
		/** @param {number} want @returns {{ s: { pad: string } }} */
		const payloadOfLength = (want) => {
			for (let k = 1; k < 20000; k++) {
				const payload = { s: { pad: 'a'.repeat(k) } };
				if (codeLength(payload) === want) return payload;
			}
			throw new Error('no payload of length ' + want);
		};
		const exact = payloadOfLength(MAX_CODE_CHARS);
		expect(codeLength(exact)).toBe(MAX_CODE_CHARS);
		const kept = movedHash(exact);
		expect(kept.length).toBe('#moved='.length + MAX_CODE_CHARS);
		expect(decode(kept).s.pad).toBe(exact.s.pad);
		expect(
			destination(NEW, at('/'), plainStorage({ 'spartan.settings': JSON.stringify(exact.s) }))
		).toBe(NEW + '/' + kept);

		const over = payloadOfLength(MAX_CODE_CHARS + 2);
		expect(codeLength(over)).toBe(MAX_CODE_CHARS + 2);
		expect(movedHash(over)).toBe(''); // settings alone, one step over: nothing is carried
		// and with the other parts, only the over-long one goes (rooms first)
		const withNames = { s: { a: 1 }, n: NAMES, m: bigMeta(6000) };
		expect(Object.keys(decode(movedHash(withNames))).sort()).toEqual(['n', 's']);
		for (const length of [MAX_CODE_CHARS - 2, MAX_CODE_CHARS + 4])
			expect(codeLength(payloadOfLength(length))).toBe(length);
	});

	it('an empty payload has no hash', () => {
		expect(movedHash({})).toBe('');
	});
});

describe('a share link is forwarded untouched', () => {
	const stored = plainStorage(FULL);

	it('#import= is kept exactly, and nothing of the student is added', () => {
		const hash = '#import=eyJzIjp7fX0%3D&x=1';
		const url = destination(NEW, at('/', '', hash), stored);
		expect(url).toBe(NEW + '/' + hash);
		expect(url).not.toContain('moved');
	});

	it('?import= (links made before 2.2) is kept exactly, with no hash added', () => {
		const url = destination(NEW, at('/', '?import=abc%2B%2Fdef%3D'), stored);
		expect(url).toBe(NEW + '/?import=abc%2B%2Fdef%3D');
	});

	it('a share link does not even read the storage', () => {
		const { storage, read } = spyStorage(FULL);
		destination(NEW, at('/', '', '#import=abc'), storage);
		destination(NEW, at('/', '?import=abc', ''), storage);
		expect(read).toEqual([]);
	});

	it('finds the code in either place, as the app does', () => {
		expect(hasShareCode('', '#import=abc')).toBe(true);
		expect(hasShareCode('?import=abc', '')).toBe(true);
		expect(hasShareCode('?settings&import=abc', '')).toBe(true);
		expect(hasShareCode('', '')).toBe(false);
		expect(hasShareCode('?calendar', '#privacy')).toBe(false);
		expect(hasShareCode('?moved=abc', '#moved=abc')).toBe(false);
	});

	it('an EMPTY share code is not a share: the app rejects it and changes nothing, so the student is still carried', () => {
		for (const [search, hash] of [
			['', '#import='],
			['?import=', ''],
			['', '#a=1&import=&b=2']
		]) {
			expect(hasShareCode(search, hash), search + hash).toBe(false);
			const url = destination(NEW, at('/calendar', search, hash), stored);
			// The query is kept as it came (the path and the query always are); the empty hash is dropped; the data is carried.
			expect(url.startsWith(NEW + '/calendar' + search + '#moved='), url).toBe(true);
			expect(decode(url.slice(url.indexOf('#'))).n).toEqual(NAMES);
		}
		// A code with anything in it, even one character, is still a share.
		expect(hasShareCode('', '#import=a')).toBe(true);
		expect(hasShareCode('?import=+', '')).toBe(true);
	});

	it('an incoming #moved= is never forwarded: only what this browser really has saved goes', () => {
		const forged = '#moved=' + encodeURIComponent(encodeCode({ s: { shareStats: true } }));
		expect(destination(NEW, at('/', '', forged), plainStorage({}))).toBe(NEW + '/');
		const withData = destination(NEW, at('/', '', forged), stored);
		expect(withData).not.toContain(encodeURIComponent(encodeCode({ s: { shareStats: true } })));
		expect(decode(withData.slice(withData.indexOf('#'))).s).toEqual(SETTINGS);
	});
});

describe('the address it builds', () => {
	const stored = plainStorage(FULL);

	it("keeps the app's own pages (and one trailing slash is tolerated), and the query", () => {
		for (const [path, search, goes] of [
			['/', '', '/'],
			['/calendar', '', '/calendar'],
			['/calendar', '?x=1', '/calendar'],
			['/settings', '?a=1&b=two%20words', '/settings'],
			['/admin', '', '/admin'],
			['/admin/', '?k=1', '/admin'],
			['/calendar/', '?x=1', '/calendar'],
			['/settings/', '', '/settings']
		]) {
			const url = new URL(destination(NEW, at(path, search), stored));
			expect(url.origin).toBe(NEW);
			expect(url.pathname, path).toBe(goes);
			expect(url.search).toBe(search);
			expect(url.hash.startsWith('#moved=')).toBe(true);
		}
	});

	it('is exactly four pages: the home page, the calendar, the settings and the owner dashboard', () => {
		expect([...APP_PAGES]).toEqual(['/', '/calendar', '/settings', '/admin']);
		expect(Object.isFrozen(APP_PAGES)).toBe(true);
	});

	it('EVERYTHING else goes to the home page, with the query kept: file names, made-up paths, the old site API, double slashes', () => {
		// (measured on the real Pages runtime: such a path answers "not found", /api/* never starts the app, and a path that
		// starts with two slashes leaves the "#moved=" code in the address bar and history)
		for (const [path, search] of [
			['/index.html', ''],
			['/calendar.html', '?x=1'],
			['/settings.html', ''],
			['/admin.html', ''],
			['/a/b', '?x=1'],
			['/a/b/c.html', '?q=%E2%9C%93'],
			['/caf%C3%A9', ''],
			['/%E2%9C%93', ''],
			['/x%20y/', ''],
			['/api/calendar', '?id=3'],
			['/api/stats/ping', ''],
			['//evil.example', ''],
			['//evil.example', '?x=1'],
			['/calendar//', ''],
			['/calendar/x', ''],
			['/Calendar', ''],
			['/CALENDAR/', ''],
			['/calendar.', ''],
			['/calendar%2F', ''],
			['/serviceWorker.js', ''],
			['/_app/version.json', ''],
			['/nope', '?a=1&b=2'],
			['', '']
		]) {
			const url = destination(NEW, at(path, search), stored);
			expect(
				url.startsWith(NEW + '/' + search + '#moved='),
				`${path}${search} -> ${url.slice(0, 60)}`
			).toBe(true);
			expect(new URL(url).pathname).toBe('/');
		}
	});

	it('targetPath on its own: a page maps to itself, a trailing slash is tolerated once, anything else is "/"', () => {
		expect(targetPath('/')).toBe('/');
		expect(targetPath('//')).toBe('/');
		expect(targetPath('/calendar')).toBe('/calendar');
		expect(targetPath('/calendar/')).toBe('/calendar');
		expect(targetPath('/calendar//')).toBe('/');
		expect(targetPath('/calendar.html')).toBe('/');
		expect(targetPath('/admin/')).toBe('/admin');
		expect(targetPath('/administrator')).toBe('/');
		expect(targetPath('//evil.example')).toBe('/');
		expect(targetPath('')).toBe('/');
	});

	it('a share link on any path also goes to the page it names, or to "/", with its code untouched', () => {
		const hash = '#import=eyJzIjp7fX0%3D';
		expect(destination(NEW, at('/settings', '', hash), stored)).toBe(NEW + '/settings' + hash);
		expect(destination(NEW, at('/settings/', '', hash), stored)).toBe(NEW + '/settings' + hash);
		expect(destination(NEW, at('/a/b', '', hash), stored)).toBe(NEW + '/' + hash);
		expect(destination(NEW, at('/index.html', '', hash), stored)).toBe(NEW + '/' + hash);
		expect(destination(NEW, at('//evil.example', '?import=abc', ''), stored)).toBe(
			NEW + '/?import=abc'
		);
		expect(destination(NEW, at('/api/calendar', '?x=1&import=abc', ''), stored)).toBe(
			NEW + '/?x=1&import=abc'
		);
	});

	it('the data is only ever after the "#": the path and query are what the old address was asked for', () => {
		const url = destination(NEW, at('/calendar', '?x=1'), stored);
		const beforeHash = url.slice(0, url.indexOf('#'));
		expect(beforeHash).toBe(NEW + '/calendar?x=1');
		for (const secret of ['Spanish', 'B204', 'Lopez', 'teal'])
			expect(beforeHash).not.toContain(secret);
	});

	it('cannot be turned into a link to another website: the origin is always the new one', () => {
		// What a browser makes of "https://old.example//evil.example" and "https://old.example/\\evil.example".
		for (const odd of [
			'https://old.example//evil.example/x',
			'https://old.example/\\evil.example'
		]) {
			const u = new URL(odd);
			const url = new URL(destination(NEW, u, stored));
			expect(url.origin).toBe(NEW);
			expect(url.hostname).toBe('new.example');
		}
	});

	it('nothing saved: no hash at all, not even an empty "#"', () => {
		for (const empty of /** @type {Record<string, string>[]} */ ([
			{},
			{ 'spartan.seen': '2.3' },
			{ 'spartan.wallpaper': 'x', 'spartan.live': '{}' }
		])) {
			const url = destination(NEW, at('/calendar', '?x=1'), plainStorage(empty));
			expect(url).toBe(NEW + '/calendar?x=1');
			expect(url).not.toContain('#');
		}
	});

	it('an incoming harmless hash (#main, #privacy) is not forwarded when nothing is carried', () => {
		expect(destination(NEW, at('/', '', '#privacy'), plainStorage({}))).toBe(NEW + '/');
	});
});

describe('the code is built exactly like the app builds a share link', () => {
	afterEach(() => vi.unstubAllGlobals());

	/** The app, cold-started on this storage. @param {Record<string, string>} seed */
	async function app(seed) {
		vi.resetModules();
		const m = new Map(Object.entries(seed));
		vi.stubGlobal('localStorage', {
			/** @param {string} k */ getItem: (k) => (m.has(k) ? m.get(k) : null),
			/** @param {string} k @param {string} v */ setItem: (k, v) => void m.set(k, String(v)),
			/** @param {string} k */ removeItem: (k) => void m.delete(k)
		});
		return import('../state/settings.svelte.js');
	}

	// What the app writes: every setting, in its own order, privacy keys last. Without them (older saves, or what a
	// share link carries) the two builders must agree to the character.
	const { shareStats: _a, shareClasses: _b, ...APP_SETTINGS } = SETTINGS;
	void _a;
	void _b;
	const SAVED = {
		'spartan.settings': JSON.stringify(APP_SETTINGS),
		'spartan.names': JSON.stringify({ ...NAMES, PERIOD_3: 'Música 🎵 y Español' }),
		'spartan.meta': JSON.stringify(META)
	};

	it('produces the same code as buildShareLink for the same data, character for character', async () => {
		const { buildShareLink } = await app(SAVED);
		const link = buildShareLink('https://x.example', '/');
		const appCode = link.slice(link.indexOf('#import=') + '#import='.length);

		const mine = movedHash(readPayload(plainStorage(SAVED)));
		expect(mine.slice('#moved='.length)).toBe(appCode);
		expect(mine).toBe('#moved=' + appCode);
	});

	it('and the same payload decodes to the same object, accents and emoji included', async () => {
		const { buildShareLink } = await app(SAVED);
		const link = buildShareLink('https://x.example', '/');
		const appPayload = JSON.parse(
			decodeURIComponent(escape(atob(decodeURIComponent(link.split('#import=')[1]))))
		);
		const mine = decode(movedHash(readPayload(plainStorage(SAVED))));
		expect(mine).toEqual(appPayload);
		expect(mine.n.PERIOD_3).toBe('Música 🎵 y Español');
	});

	it('with the privacy keys in the save, the only difference is those two keys', async () => {
		const withPrivacy = { ...SAVED, 'spartan.settings': JSON.stringify(SETTINGS) };
		const { buildShareLink } = await app(withPrivacy);
		const link = buildShareLink('https://x.example', '/');
		const appCode = link.split('#import=')[1];

		const payload = readPayload(plainStorage(withPrivacy));
		expect(payload.s).toMatchObject({ shareStats: false, shareClasses: false });
		const {
			shareStats: _c,
			shareClasses: _d,
			...rest
		} = /** @type {Record<string, unknown>} */ (payload.s);
		void _c;
		void _d;
		expect(encodeURIComponent(encodeCode({ ...payload, s: rest }))).toBe(appCode);
	});

	it('a first name typed for the Home greeting stays out of both: it has a saved item of its own, so neither a share link nor the bridge code ever reads it', async () => {
		const named = { ...SAVED, 'spartan.name': 'Maya' };
		const { buildShareLink } = await app(named);
		const link = buildShareLink('https://x.example', '/');
		const appCode = link.split('#import=')[1];
		const payload = readPayload(plainStorage(named));
		expect(Object.keys(/** @type {object} */ (payload.s))).not.toContain('name');
		const code = movedHash(payload);
		expect(code).toBe('#moved=' + appCode); // still character for character the share link's
		for (const form of ['Maya', btoa('Maya')]) {
			expect(code).not.toContain(form);
			expect(decodeURIComponent(code)).not.toContain(form);
			expect(JSON.stringify(payload)).not.toContain(form);
		}
	});

	it('a phone whose only saved item is the name carries nothing at all', () => {
		const payload = readPayload(plainStorage({ 'spartan.name': 'Maya' }));
		expect(payload).toEqual({});
		expect(movedHash(payload)).toBe('');
	});

	it('encodeCode is the app formula', () => {
		const p = { s: { a: 'é' }, n: { b: '🎵' }, m: {} };
		expect(encodeCode(p)).toBe(btoa(unescape(encodeURIComponent(JSON.stringify(p)))));
	});
});

describe('the source of the module itself', () => {
	const source = readFileSync(new URL('../../../bridge/carry.js', import.meta.url), 'utf8')
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.replace(/^\s*\/\/.*$/gm, '');

	it('has no DOM, no network, no cookie, and never writes or deletes storage', () => {
		for (const word of [
			'window',
			'document',
			'localStorage',
			'sessionStorage',
			'setItem',
			'removeItem',
			'.clear(',
			'.key(',
			'cookie',
			'fetch',
			'XMLHttpRequest',
			'sendBeacon',
			'WebSocket',
			'indexedDB',
			'navigator',
			'location.'
		])
			expect(source).not.toContain(word);
	});

	it('names only the three allowed keys', () => {
		expect([...source.matchAll(/spartan\.[a-zA-Z.]+/g)].map((m) => m[0]).sort()).toEqual([
			'spartan.meta',
			'spartan.names',
			'spartan.settings'
		]);
	});

	it('only reads: getItem is the one storage call', () => {
		expect([...source.matchAll(/\bstorage\.(\w+)/g)].map((m) => m[1])).toEqual(['getItem']);
	});
});

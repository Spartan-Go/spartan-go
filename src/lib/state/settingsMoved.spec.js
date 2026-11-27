/**
 * A student arriving from the old address (docs/moving-hosts.md, bridge/). The old address sends them to
 * `NEW/path?query#moved=CODE`, where CODE has exactly the share link's format. These rules decide what the app does
 * with it; each one is a promise made to a student or to the owner:
 *  - the code is read from the part after the "#" ONLY (a query string is sent to the website; the class names never may be);
 *  - a normal share link in the same address wins;
 *  - a browser where the student already has their OWN settings, class names or rooms here is never overwritten (a calendar
 *    copy, a seen record, a briefing or a wallpaper is not their own: a plain visit writes them);
 *  - a bad code changes nothing and throws nothing into the page;
 *  - the two privacy choices come along ONLY as a `false` (a student who turned sharing off stays off), never as a `true`;
 *  - nothing goes over the network.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { DATA_KEYS, OWN_DATA_KEYS } from './storage.js';
import { destination, encodeCode, CARRY_KEYS, MAX_CODE_CHARS } from '../../../bridge/carry.js';

/** In-memory localStorage. @param {Record<string, string>} [seed] */
function memoryStorage(seed = {}) {
	const m = new Map(Object.entries(seed));
	return {
		/** @param {string} k */ getItem: (k) => m.get(k) ?? null,
		/** @param {string} k @param {string} v */ setItem: (k, v) => void m.set(k, String(v)),
		/** @param {string} k */ removeItem: (k) => void m.delete(k),
		/** @param {string} k */ peek: (k) => JSON.parse(m.get(k) ?? 'null'),
		keys: () => [...m.keys()].sort()
	};
}

/** A cold start with this storage. @param {Record<string, string>} [seed] */
async function boot(seed = {}) {
	vi.resetModules();
	const store = memoryStorage(seed);
	vi.stubGlobal('localStorage', store);
	return { ...(await import('./settings.svelte.js')), store };
}

afterEach(() => vi.unstubAllGlobals());

/** A code the way the app and the bridge make it, URL-encoded, from any object. @param {unknown} payload */
const codeOf = (payload) => encodeURIComponent(encodeCode(/** @type {object} */ (payload)));
/** @param {unknown} payload */
const movedHash = (payload) => '#moved=' + codeOf(payload);

const NAMES = { PERIOD_1: 'Spanish 3', PERIOD_2: 'AP Chemistry' };
const META = {
	PERIOD_1: { room: 'B204', teacher: 'Sra. Lopez' },
	PERIOD_2: { room: 'C12', teacher: 'Mr. Smith' }
};

describe('reading the address', () => {
	it('finds the code after a "#" and nowhere else', async () => {
		const { movedCodeFromUrl } = await boot();
		expect(movedCodeFromUrl('#moved=abc%3D')).toBe('abc=');
		expect(movedCodeFromUrl('#a=1&moved=xyz')).toBe('xyz');
		expect(movedCodeFromUrl('#moved=')).toBe('');
		expect(movedCodeFromUrl('')).toBeNull();
		expect(movedCodeFromUrl('#privacy')).toBeNull();
		expect(movedCodeFromUrl('#x=1')).toBeNull(); // another name in the hash is not a moved code
		expect(movedCodeFromUrl('#import=abc')).toBeNull(); // a share code is not a moved code
		// A query string is not a "#": handed one by mistake, it finds nothing (the function takes location.hash only).
		expect(movedCodeFromUrl('?moved=abc')).toBeNull();
		expect(movedCodeFromUrl('moved%3Dabc')).toBeNull();
	});

	it('puts back a "+" that arrived as a space, as share links do', async () => {
		const { movedCodeFromUrl } = await boot();
		expect(movedCodeFromUrl('#moved=a+b/c=')).toBe('a+b/c=');
	});

	it('the layout reads it from location.hash and never from the query string (source check)', () => {
		const layout = readFileSync(new URL('../../routes/+layout.svelte', import.meta.url), 'utf8');
		expect(layout).toContain('takeMoved(location.hash, shareCode)');
		// Nothing that reads or applies a moved code looks at the query string or its parsed params.
		const reads = layout
			.split('\n')
			.filter((l) => /takeMoved|movedCodeFromUrl|importMoved/.test(l));
		expect(reads.length).toBeGreaterThan(0);
		for (const line of reads) expect(line).not.toMatch(/location\.search|params\./);
		// The address bar is cleaned whether or not the code was applied, and the student is told only when it was.
		expect(layout).toContain('moved.present');
		// And when the router leaves the address alone (a path that is not one of the app's pages), it is cleaned by hand.
		expect(layout).toContain('hasCodeInUrl(location.search, location.hash)');
		expect(layout).toContain("history.replaceState(history.state, '', location.pathname)");
		expect(layout).toContain('if (moved.applied)');
		expect(layout).toContain("'Your settings came over from the old address.'");
	});
});

describe('importing what a student brought', () => {
	const bring = {
		s: {
			grade: 'middleSchool',
			showP0: true,
			h24: true,
			appearance: 'dark',
			lunchSlot: 'late',
			nav: 'side',
			accent: 'teal',
			notify: false,
			notifyMin: '10'
		},
		n: NAMES,
		m: META
	};

	it('applies settings, names and meta like a share link does, and saves them', async () => {
		const b = await boot();
		const r = b.takeMoved(movedHash(bring), null);
		expect(r).toMatchObject({ present: true, applied: true });
		expect(b.settings.grade).toBe('middleSchool');
		expect(b.settings.accent).toBe('teal');
		expect(b.settings.nav).toBe('side');
		expect(b.settings.notifyMin).toBe('10');
		expect(b.customNames.PERIOD_2).toBe('AP Chemistry');
		expect(b.customMeta.PERIOD_1).toEqual({ room: 'B204', teacher: 'Sra. Lopez' });
		// Saved, so a reload keeps it.
		expect(b.store.peek('spartan.settings').accent).toBe('teal');
		expect(b.store.peek('spartan.names')).toEqual(NAMES);
		expect(b.store.peek('spartan.meta')).toEqual(META);
	});

	it('starts from the defaults, as a share link does: a setting the code lacks is the default, not left over', async () => {
		const b = await boot();
		b.importMoved(encodeCode({ s: { accent: 'teal' } })); // importMoved takes the plain code, not the URL-encoded one
		expect(b.settings.accent).toBe('teal');
		expect(b.settings.grade).toBe('highSchool');
		expect(b.settings.notifyMin).toBe('5');
	});

	it('a part the code does not have is left alone', async () => {
		const b = await boot();
		expect(b.takeMoved(movedHash({ n: NAMES }), null).applied).toBe(true);
		expect(b.customNames.PERIOD_1).toBe('Spanish 3');
		expect(b.settings.accent).toBe('blue');
		expect(b.store.peek('spartan.meta')).toEqual({}); // saved as the empty object it is
	});
});

describe('the two privacy choices come along in one direction only', () => {
	/** @param {unknown} s */
	async function arrive(s) {
		const b = await boot();
		b.takeMoved(movedHash({ s }), null);
		return b;
	}

	it('a student who switched counting off stays off, and so does sharing class names', async () => {
		const b = await arrive({ shareStats: false, shareClasses: false, accent: 'teal' });
		expect(b.settings.shareStats).toBe(false);
		expect(b.settings.shareClasses).toBe(false);
		expect(b.store.peek('spartan.settings').shareStats).toBe(false); // and it is SAVED, so it survives a reload
		expect(b.settings.accent).toBe('teal');
	});

	it('switching class sharing off alone is honoured too', async () => {
		const b = await arrive({ shareClasses: false });
		expect(b.settings.shareClasses).toBe(false);
		expect(b.settings.shareStats).toBe(true); // the default, untouched
	});

	it('counting off takes class sharing off with it, as the app does at start', async () => {
		const b = await arrive({ shareStats: false, shareClasses: true });
		expect(b.settings.shareStats).toBe(false);
		expect(b.settings.shareClasses).toBe(false);
	});

	it('counting off also takes class sharing off when the browser had both on (importMoved called directly)', async () => {
		const b = await boot({
			'spartan.settings': JSON.stringify({ shareStats: true, shareClasses: true })
		});
		b.importMoved(encodeCode({ s: { shareStats: false } }));
		expect(b.settings.shareStats).toBe(false);
		expect(b.settings.shareClasses).toBe(false);
		expect(b.store.peek('spartan.settings')).toMatchObject({
			shareStats: false,
			shareClasses: false
		});
	});

	it('a `true` is ignored: a forged link can never turn sharing on', async () => {
		const b = await arrive({ shareStats: true, shareClasses: true });
		expect(b.settings.shareStats).toBe(true); // the default it already had
		expect(b.settings.shareClasses).toBe(false); // the default: NOT turned on
		expect(b.store.peek('spartan.settings').shareClasses).toBe(false);
	});

	it('only the boolean false counts: 0, "false", null, an object or a missing value change nothing', async () => {
		for (const v of [0, '', 'false', null, [], {}, 'off', undefined]) {
			const b = await arrive({ shareStats: v, shareClasses: v });
			expect(b.settings.shareStats).toBe(true);
			expect(b.settings.shareClasses).toBe(false);
		}
	});

	it('a code can never switch sharing ON for a browser that has it off (importMoved called directly)', async () => {
		const b = await boot({ 'spartan.settings': JSON.stringify({ shareStats: false }) });
		b.importMoved(encodeCode({ s: { shareStats: true, shareClasses: true, accent: 'teal' } }));
		expect(b.settings.shareStats).toBe(false);
		expect(b.settings.shareClasses).toBe(false);
		expect(b.settings.accent).toBe('teal');
	});

	it('share links keep ignoring both, entirely, in both directions', async () => {
		const off = await boot();
		off.importShared(encodeCode({ s: { shareStats: false, shareClasses: false, accent: 'teal' } }));
		expect(off.settings.shareStats).toBe(true); // the friend's `false` did not reach this phone
		expect(off.settings.accent).toBe('teal');

		const on = await boot({ 'spartan.settings': JSON.stringify({ shareStats: false }) });
		on.importShared(encodeCode({ s: { shareStats: true, shareClasses: true } }));
		expect(on.settings.shareStats).toBe(false);
		expect(on.settings.shareClasses).toBe(false);
	});
});

describe('when the code is not applied', () => {
	const bring = { s: { accent: 'teal', nav: 'side' }, n: NAMES, m: META };

	it('a normal share link in the same address wins, and moved is ignored (but still cleaned from the bar)', async () => {
		const b = await boot();
		// What the layout does: the share link first, then moved.
		const shared = encodeCode({ s: { accent: 'pink' }, n: { PERIOD_3: 'Art' } });
		const hash = '#import=' + encodeURIComponent(shared) + '&moved=' + codeOf(bring);
		const shareCode = b.shareCodeFromUrl('', hash);
		expect(shareCode).not.toBeNull();
		b.importShared(/** @type {string} */ (shareCode));
		const r = b.takeMoved(hash, shareCode);
		expect(r).toMatchObject({ present: true, applied: false });
		expect(b.settings.accent).toBe('pink'); // the share link's, not moved's teal
		expect(b.settings.nav).toBe('top');
		expect(b.customNames).toEqual({ PERIOD_3: 'Art' });
	});

	it('a share code in the query string wins as well (links made before 2.2)', async () => {
		const b = await boot();
		const r = b.takeMoved(movedHash(bring), 'a-share-code-found-in-the-query');
		expect(r).toMatchObject({ present: true, applied: false });
		expect(b.store.keys()).toEqual([]); // nothing was written
	});

	it("the saved data that stops a move is exactly the student's own three keys", () => {
		expect([...OWN_DATA_KEYS].sort()).toEqual(
			['spartan.meta', 'spartan.names', 'spartan.settings'].sort()
		);
		// The "What's new" card still counts the calendar copy and the wallpaper (DATA_KEYS is unchanged).
		expect(DATA_KEYS).toContain('spartan.live');
		expect(DATA_KEYS).toContain('spartan.wallpaper');
	});

	for (const key of OWN_DATA_KEYS) {
		it(`a browser that already has ${key} is never overwritten`, async () => {
			const own = JSON.stringify(
				key === 'spartan.settings' ? { accent: 'pink' } : { PERIOD_1: 'Mine' }
			);
			const b = await boot({ [key]: own });
			const before = b.store.keys();
			const r = b.takeMoved(movedHash(bring), null);
			expect(r).toMatchObject({ present: true, applied: false });
			expect(b.store.keys()).toEqual(before);
			expect(b.store.getItem(key)).toBe(own);
			expect(b.settings.accent).toBe(key === 'spartan.settings' ? 'pink' : 'blue');
			expect(b.customNames.PERIOD_2).toBeUndefined();
		});
	}

	// What a plain visit leaves behind is not the student's own data. A student who only opened this address first (the
	// announcement link, then the old bookmark) must still be moved.
	const appsOwn = /** @type {[string, Record<string, string>][]} */ ([
		[
			'a calendar copy (the app downloads it itself, seconds after any visit)',
			{ 'spartan.live': '{"events":{}}' }
		],
		[
			'a wallpaper (never moved, never counted)',
			{ 'spartan.wallpaper': 'data:image/jpeg;base64,/9j/X' }
		],
		[
			'both, with a seen record and a briefing',
			{
				'spartan.live': '{"events":{}}',
				'spartan.wallpaper': 'data:image/jpeg;base64,/9j/X',
				'spartan.seen': '2.3',
				'spartan.brief.2026-11-24': '{"text":"x"}'
			}
		]
	]);
	for (const [label, seed] of appsOwn) {
		it(`${label} does not stop the move, and is left exactly as it was`, async () => {
			const b = await boot(seed);
			expect(b.takeMoved(movedHash(bring), null)).toMatchObject({ present: true, applied: true });
			expect(b.settings.accent).toBe('teal');
			expect(b.store.peek('spartan.names')).toEqual(NAMES);
			expect(b.store.peek('spartan.meta')).toEqual(META);
			for (const [k, v] of Object.entries(seed)) expect(b.store.getItem(k), k).toBe(v);
		});
	}

	it('an empty share code (`#import=` and nothing after it) is not a share: the moved code still applies', async () => {
		const b = await boot();
		expect(b.takeMoved(movedHash(bring), '')).toMatchObject({ present: true, applied: true });
		expect(b.settings.accent).toBe('teal');
	});

	it('the usage record does not count either (counting has never written it in production)', async () => {
		const b = await boot({ 'spartan.stats': '{"last":"2026-11-20"}' });
		expect(b.takeMoved(movedHash(bring), null).applied).toBe(true);
	});

	it('a malformed code keeps what is there, throws nothing and changes nothing', async () => {
		const bads = [
			'not a code',
			'!!!',
			'',
			btoa('not json'),
			btoa('null'),
			btoa('7'),
			btoa('[]'),
			btoa('{}'), // an object, but none of the three parts
			btoa('{"x":1}'),
			btoa('{"s":null,"n":"text","m":[]}'),
			// all three parts, and all three empty: the bridge never sends this (it leaves an empty part out), and applying it
			// would only reset the settings to their defaults and say they came over
			btoa('{"s":{},"n":{},"m":{}}'),
			btoa('{"s":{}}'),
			btoa('{"n":{},"m":{}}'),
			'%E0%A4%A', // a broken percent escape
			'a'.repeat(50)
		];
		for (const bad of bads) {
			const b = await boot();
			/** @type {{ present: boolean, applied: boolean } | undefined} */
			let r;
			expect(() => (r = b.takeMoved('#moved=' + bad, null))).not.toThrow();
			expect(r).toMatchObject({ present: true, applied: false });
			expect(b.store.keys()).toEqual([]); // nothing was written
			expect(b.settings.accent).toBe('blue');
			expect(b.customNames).toEqual({});
		}
		// importMoved itself throws on a bad code, BEFORE it touches anything (as importShared does).
		const b = await boot();
		expect(() => b.importMoved('not a code')).toThrow();
		expect(b.store.keys()).toEqual([]);
	});

	it('a code with ONE part that holds something still applies, whatever the other parts are', async () => {
		for (const code of [
			{ s: {}, n: { PERIOD_1: 'Only A Name' }, m: {} },
			{ s: { accent: 'teal' }, n: {}, m: {} },
			{ s: {}, n: {}, m: { PERIOD_1: { room: 'Q42' } } }
		]) {
			const b = await boot();
			expect(b.takeMoved('#moved=' + codeOf(code), null)).toMatchObject({
				present: true,
				applied: true
			});
			expect(b.store.keys().length).toBeGreaterThan(0);
		}
	});

	it('an address without a moved code does nothing at all', async () => {
		const b = await boot();
		expect(b.takeMoved('', null)).toMatchObject({ present: false, applied: false });
		expect(b.takeMoved('#privacy', null)).toMatchObject({ present: false, applied: false });
		expect(b.store.keys()).toEqual([]);
	});

	it('the code is read from the hash only: one in a query string is never applied', async () => {
		const b = await boot();
		// The layout passes location.hash; here is what location looks like for ?moved=CODE with no hash.
		const url = new URL('https://new.example/?moved=' + codeOf(bring));
		expect(b.takeMoved(url.hash, null)).toMatchObject({ present: false, applied: false });
		expect(b.customNames).toEqual({});
		expect(b.store.keys()).toEqual([]);
	});
});

describe('class reminders come over honest', () => {
	// A browser's permission to send notifications belongs to one address. The new address has none unless it says so, so a
	// switch that arrived "on" would show on and never fire (notify.js returns early without the permission).
	const on = { s: { accent: 'teal', notify: true, notifyMin: '10' }, n: NAMES };

	/** @param {unknown} permission @param {boolean} [stub] */
	async function arriveWith(permission, stub = true) {
		if (stub) vi.stubGlobal('Notification', { permission });
		const b = await boot();
		expect(b.takeMoved(movedHash(on), null)).toMatchObject({ present: true, applied: true });
		return b;
	}

	for (const permission of ['default', 'denied']) {
		it(`with the permission "${permission}" the switch comes over off, saved off, and the rest comes over`, async () => {
			const b = await arriveWith(permission);
			expect(b.settings.notify).toBe(false);
			expect(b.store.peek('spartan.settings').notify).toBe(false);
			expect(b.settings.notifyMin).toBe('10'); // the lead time is still the student's
			expect(b.settings.accent).toBe('teal');
			expect(b.customNames.PERIOD_1).toBe('Spanish 3');
		});
	}

	it('in a browser with no notifications at all it comes over off', async () => {
		vi.stubGlobal('Notification', undefined);
		const b = await arriveWith(undefined, false);
		expect(b.settings.notify).toBe(false);
		expect(b.store.peek('spartan.settings').notify).toBe(false);
	});

	// R10: the student is told. takeMoved says remindersOff so the toast can add one sentence, and only when it is true.
	it('says so (remindersOff) when reminders were on and came over off', async () => {
		vi.stubGlobal('Notification', { permission: 'default' });
		const b = await boot();
		expect(b.takeMoved(movedHash(on), null)).toEqual({
			present: true,
			applied: true,
			remindersOff: true
		});
	});

	it('does not say so when they were off already, when the permission is granted, or when the code brought no settings', async () => {
		vi.stubGlobal('Notification', { permission: 'default' });
		let b = await boot();
		const off = movedHash({ s: { accent: 'teal', notify: false } });
		expect(b.takeMoved(off, null).remindersOff).toBe(false);
		vi.stubGlobal('Notification', { permission: 'granted' });
		b = await boot();
		expect(b.takeMoved(movedHash(on), null).remindersOff).toBe(false);
		vi.stubGlobal('Notification', { permission: 'default' });
		b = await boot();
		expect(b.takeMoved(movedHash({ n: NAMES }), null).remindersOff).toBe(false);
	});

	it('a forged notify that is not exactly true (a string, 1) is not reported either', async () => {
		vi.stubGlobal('Notification', { permission: 'default' });
		for (const notify of ['true', 1, {}, null]) {
			const b = await boot();
			const forged = movedHash({ s: { accent: 'teal', notify } });
			expect(b.takeMoved(forged, null).remindersOff).toBe(false);
		}
	});

	it('the layout adds the sentence only when remindersOff is true, after the pinned first sentence', () => {
		const layout = readFileSync(new URL('../../routes/+layout.svelte', import.meta.url), 'utf8');
		expect(layout).toContain("'Your settings came over from the old address.'");
		expect(layout).toMatch(
			/moved\.remindersOff\s*\?\s*' Class reminders are off here: turn them on in Settings\.'\s*:\s*''/
		);
	});

	it('with the permission already granted at this address it stays on', async () => {
		const b = await arriveWith('granted');
		expect(b.settings.notify).toBe(true);
		expect(b.store.peek('spartan.settings').notify).toBe(true);
	});

	it('a student who had it off still has it off', async () => {
		vi.stubGlobal('Notification', { permission: 'granted' });
		const b = await boot();
		b.takeMoved(movedHash({ s: { notify: false, accent: 'teal' } }), null);
		expect(b.settings.notify).toBe(false);
	});

	it('a code with no settings in it leaves the reminder switch alone', async () => {
		vi.stubGlobal('Notification', { permission: 'default' });
		const b = await boot({ 'spartan.live': '{"events":{}}' });
		b.settings.notify = true; // as if the browser had it on already (importMoved called directly)
		b.importMoved(encodeCode({ n: NAMES }));
		expect(b.settings.notify).toBe(true);
	});

	it('a share link is unchanged: it still brings the switch as it came', async () => {
		vi.stubGlobal('Notification', { permission: 'default' });
		const b = await boot();
		b.importShared(encodeCode(on));
		expect(b.settings.notify).toBe(true);
	});
});

describe('a code that did not come from the bridge is not trusted further than a share link is', () => {
	it('only the settings the app has are kept: any other name is dropped, and nothing else is written', async () => {
		const b = await boot();
		const r = b.takeMoved(
			movedHash({
				s: {
					accent: 'teal',
					evil: '<img src=x onerror=alert(1)>',
					adminKey: 'fake-owner-key-0000',
					__proto__: { polluted: true },
					constructor: { prototype: { polluted: true } }
				},
				n: NAMES
			}),
			null
		);
		expect(r.applied).toBe(true);
		const saved = b.store.peek('spartan.settings');
		expect(saved.accent).toBe('teal');
		expect(Object.keys(saved).sort()).toEqual(
			[
				'accent',
				'appearance',
				'grade',
				'h24',
				'lunchSlot',
				'nav',
				'notify',
				'notifyMin',
				'shareClasses',
				'shareStats',
				'showP0'
			].sort()
		);
		expect(JSON.stringify(b.store.keys())).not.toContain('adminKey');
		expect(/** @type {any} */ ({}).polluted).toBeUndefined();
	});

	it('a code longer than the bridge ever makes is not applied, and changes nothing', async () => {
		const many = Object.fromEntries(
			Array.from({ length: 4000 }, (_, i) => ['K' + i, 'Class ' + i])
		);
		const big = movedHash({ s: { accent: 'teal' }, n: many });
		expect(big.length).toBeGreaterThan(20000);
		const b = await boot();
		expect(b.takeMoved(big, null)).toMatchObject({ present: true, applied: false });
		expect(b.store.keys()).toEqual([]);
		expect(b.settings.accent).toBe('blue');
		expect(b.customNames).toEqual({});
	});

	it('the receiver accepts exactly what the bridge makes: the same cap, to the character', async () => {
		const { MAX_MOVED_CODE_CHARS } = await boot();
		expect(MAX_MOVED_CODE_CHARS).toBe(MAX_CODE_CHARS);
		// A code of exactly the cap is applied, one character more is not.
		const b = await boot();
		const make = (/** @type {number} */ n) => {
			const text = 'A'.repeat(n);
			return encodeCode({ n: { PERIOD_1: text } });
		};
		let n = 1;
		while (make(n).length < MAX_MOVED_CODE_CHARS - 3) n += 1000;
		while (make(n).length < MAX_MOVED_CODE_CHARS) n++;
		let exact = make(n);
		while (exact.length > MAX_MOVED_CODE_CHARS) exact = make(--n);
		expect(exact.length).toBe(MAX_MOVED_CODE_CHARS);
		expect(() => b.importMoved(exact)).not.toThrow();
		const b2 = await boot();
		expect(() => b2.importMoved(make(n + 3))).toThrow();
		expect(b2.store.keys()).toEqual([]);
	});
});

describe('an address that still holds a code', () => {
	it('is recognised in every place the app reads a code from, and only there', async () => {
		const { hasCodeInUrl } = await boot();
		expect(hasCodeInUrl('', '#moved=abc')).toBe(true);
		expect(hasCodeInUrl('', '#import=abc')).toBe(true);
		expect(hasCodeInUrl('?import=abc', '')).toBe(true);
		expect(hasCodeInUrl('?settings&import=abc', '')).toBe(true);
		expect(hasCodeInUrl('', '#import=')).toBe(true); // an empty code is still in the address
		expect(hasCodeInUrl('', '')).toBe(false);
		expect(hasCodeInUrl('?calendar', '#privacy')).toBe(false);
		expect(hasCodeInUrl('?moved=abc', '')).toBe(false); // read nowhere, so nothing to clean (the router drops the query)
	});
});

describe('the whole way, as the bridge builds it', () => {
	it('a full old profile arrives with the settings, names and meta and with the privacy choices, and nothing else', async () => {
		const old = memoryStorage({
			'spartan.settings': JSON.stringify({
				grade: 'middleSchool',
				showP0: false,
				h24: true,
				appearance: 'dark',
				lunchSlot: 'early',
				nav: 'side',
				accent: 'orange',
				notify: false,
				notifyMin: '2',
				shareStats: false,
				shareClasses: false
			}),
			'spartan.names': JSON.stringify(NAMES),
			'spartan.meta': JSON.stringify(META),
			'spartan.wallpaper': 'data:image/jpeg;base64,/9j/FAKE',
			'spartan.live': JSON.stringify({ events: [{ title: 'Fake event' }] }),
			'spartan.seen': '2.2',
			'spartan.stats': '{"last":"2026-11-20"}',
			'spartan.brief.2026-11-24': '{"text":"x"}',
			'spartan.adminKey': 'fake-owner-key-0000'
		});
		const to = new URL(
			destination('https://new.example', { pathname: '/calendar', search: '?x=1', hash: '' }, old)
		);
		expect(to.origin + to.pathname + to.search).toBe('https://new.example/calendar?x=1');
		expect(to.hash.startsWith('#moved=')).toBe(true);

		const b = await boot();
		expect(b.takeMoved(to.hash, null)).toMatchObject({ present: true, applied: true });
		expect(b.store.peek('spartan.settings')).toMatchObject({
			grade: 'middleSchool',
			appearance: 'dark',
			nav: 'side',
			accent: 'orange',
			h24: true,
			lunchSlot: 'early',
			notifyMin: '2',
			shareStats: false,
			shareClasses: false
		});
		expect(b.store.peek('spartan.names')).toEqual(NAMES);
		expect(b.store.peek('spartan.meta')).toEqual(META);
		// Exactly these three keys are in the new storage. The wallpaper, the feed, the secret and the rest stayed behind.
		expect(b.store.keys()).toEqual(Object.values(CARRY_KEYS).sort());
		expect(JSON.stringify(to)).not.toContain('fake-owner-key');
		expect(decodeURIComponent(to.hash)).not.toContain('FAKE');
	});

	it('a student who never touched the privacy switches arrives with the defaults (counting on, class names off)', async () => {
		const old = memoryStorage({
			'spartan.settings': JSON.stringify({ accent: 'teal' }), // an older save: no privacy keys at all
			'spartan.names': JSON.stringify(NAMES)
		});
		const to = new URL(
			destination('https://new.example', { pathname: '/', search: '', hash: '' }, old)
		);
		const b = await boot();
		b.takeMoved(to.hash, null);
		expect(b.settings.shareStats).toBe(true);
		expect(b.settings.shareClasses).toBe(false);
		expect(b.settings.accent).toBe('teal');
	});
});

describe('nothing goes over the network', () => {
	it('importing a moved code never calls fetch, XMLHttpRequest, a beacon or a socket', async () => {
		const spies = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource'].map((n) => {
			const spy = vi.fn();
			vi.stubGlobal(n, spy);
			return spy;
		});
		const beacon = vi.fn();
		vi.stubGlobal('navigator', { sendBeacon: beacon, onLine: true });
		const b = await boot();
		b.takeMoved(movedHash({ s: { accent: 'teal', shareStats: false }, n: NAMES, m: META }), null);
		b.takeMoved('#moved=garbage', null);
		for (const s of spies) expect(s).not.toHaveBeenCalled();
		expect(beacon).not.toHaveBeenCalled();
		expect(b.settings.accent).toBe('teal');
	});
});

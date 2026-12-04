/**
 * The saved-data contract for the first name a student can type for the Home greeting (docs/contracts.md). The name is ONE
 * plain string in a saved item of its own, `spartan.name`, and not a field of `spartan.settings`: everything that copies or
 * shares the settings (a share link, a moved code, a build from before the name) then cannot carry it, whatever it does.
 * Phones that already have saved data must load exactly as before and save exactly what they saved before, the name must
 * survive a restart, a saved value of any shape must come out clean or not at all, and nothing outside the Settings field
 * may set or clear it. Invented names only.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';

/** In-memory localStorage. @param {Record<string, string>} [seed] */
function memoryStorage(seed = {}) {
	const m = new Map(Object.entries(seed));
	return {
		/** @param {string} k */ getItem: (k) => (m.has(k) ? m.get(k) : null),
		/** @param {string} k @param {string} v */ setItem: (k, v) => void m.set(k, String(v)),
		/** @param {string} k */ removeItem: (k) => void m.delete(k),
		/** @param {string} k */ peek: (k) => JSON.parse(m.get(k) ?? 'null'),
		/** @param {string} k */ raw: (k) => m.get(k) ?? null,
		keys: () => [...m.keys()].sort()
	};
}

/** A cold start with this storage: the name, the settings, and the saved-key list. @param {Record<string, string>} [seed] */
async function boot(seed = {}) {
	vi.resetModules();
	const store = memoryStorage(seed);
	vi.stubGlobal('localStorage', store);
	return {
		...(await import('./yourName.svelte.js')),
		...(await import('./settings.svelte.js')),
		...(await import('./storage.js')),
		store
	};
}

afterEach(() => vi.unstubAllGlobals());

const NAMES = JSON.stringify({ PERIOD_1: 'Spanish 3' });
const META = JSON.stringify({ PERIOD_1: { room: 'B204', teacher: 'Sra. Lopez' } });

/** What a phone running 2.4 or earlier has saved: no name anywhere. */
const OLD_SAVE = {
	grade: 'middleSchool',
	showP0: true,
	h24: true,
	appearance: 'dark',
	lunchSlot: 'late',
	nav: 'side',
	accent: 'green',
	notify: false,
	notifyMin: '10',
	shareStats: false,
	shareClasses: false
};

/** The decoded payload of a share link. @param {string} link */
const payloadOf = (link) =>
	JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(link.split('#import=')[1])))));
/** A share code, as a friend (or somebody hand-making one) would write it. @param {unknown} payload */
const codeOf = (payload) => btoa(unescape(encodeURIComponent(JSON.stringify(payload))));

describe('the saved keys that were there before are untouched', () => {
	it('every key a phone already has is still spelled the way it was, and the name has a key of its own', async () => {
		const { KEYS } = await boot();
		expect(KEYS).toMatchObject({
			settings: 'spartan.settings',
			names: 'spartan.names',
			meta: 'spartan.meta',
			briefPrefix: 'spartan.brief.',
			live: 'spartan.live',
			wallpaper: 'spartan.wallpaper',
			seen: 'spartan.seen',
			stats: 'spartan.stats'
		});
		expect(KEYS.name).toBe('spartan.name');
	});

	it('a name is not "data" that says the phone was used before, and a move from the old address never counts it', async () => {
		const { DATA_KEYS, OWN_DATA_KEYS, KEYS } = await boot();
		expect(DATA_KEYS).not.toContain(KEYS.name);
		expect(OWN_DATA_KEYS).not.toContain(KEYS.name);
		expect(DATA_KEYS).toEqual([
			'spartan.settings',
			'spartan.names',
			'spartan.meta',
			'spartan.live',
			'spartan.wallpaper'
		]);
	});

	it('the settings have no `name` in them, and none in their defaults, for a share link to set or clear', async () => {
		const { settings } = await boot({ 'spartan.settings': JSON.stringify(OLD_SAVE) });
		expect(Object.hasOwn(settings, 'name')).toBe(false);
		const { DEFAULT_SETTINGS } = await import('#lib/schedule/data.js');
		expect(Object.keys(DEFAULT_SETTINGS)).not.toContain('name');
	});
});

describe('an older phone loads and saves exactly as before', () => {
	it('has no name, and its settings are exactly what was saved', async () => {
		const { yourName, settings } = await boot({ 'spartan.settings': JSON.stringify(OLD_SAVE) });
		expect(yourName.value).toBe('');
		for (const [k, v] of Object.entries(OLD_SAVE))
			expect(/** @type {Record<string, unknown>} */ (settings)[k], k).toBe(v);
	});

	it('a phone with nothing saved has no name either, and opening the app writes no name', async () => {
		const { yourName, store } = await boot();
		expect(yourName.value).toBe('');
		expect(store.keys()).toEqual([]);
	});

	it('changing another setting saves what an older build saves: no name, no new key', async () => {
		const { setSetting, store } = await boot({
			'spartan.settings': JSON.stringify(OLD_SAVE),
			'spartan.names': NAMES
		});
		setSetting('nav', 'top');
		expect(store.peek('spartan.settings')).toEqual({ ...OLD_SAVE, nav: 'top' });
		expect(store.keys()).toEqual(['spartan.names', 'spartan.settings']);
	});

	it('typing no name (an empty field, spaces) saves nothing at all', async () => {
		const { setYourName, store } = await boot({ 'spartan.settings': JSON.stringify(OLD_SAVE) });
		setYourName('');
		setYourName('   ');
		expect(store.keys()).toEqual(['spartan.settings']);
		expect(store.peek('spartan.settings')).toEqual(OLD_SAVE);
	});
});

describe('the name is saved on its own and survives a restart', () => {
	it('round-trips as one plain string', async () => {
		const first = await boot({ 'spartan.settings': JSON.stringify(OLD_SAVE) });
		first.setYourName('Maya');
		expect(first.yourName.value).toBe('Maya');
		expect(first.store.raw('spartan.name')).toBe('Maya'); // plain text, not JSON
		// a cold start with what the first run saved
		const second = await boot({
			'spartan.settings': /** @type {string} */ (first.store.raw('spartan.settings')),
			'spartan.name': /** @type {string} */ (first.store.raw('spartan.name'))
		});
		expect(second.yourName.value).toBe('Maya');
		expect(second.settings.nav).toBe('side');
	});

	it('saving the name leaves `spartan.settings` and every other saved item byte for byte as it was', async () => {
		const seed = {
			'spartan.settings': JSON.stringify(OLD_SAVE),
			'spartan.names': NAMES,
			'spartan.meta': META,
			'spartan.seen': '2.4'
		};
		const { setYourName, store } = await boot(seed);
		setYourName('Maya');
		for (const [k, v] of Object.entries(seed)) expect(store.raw(k), k).toBe(v);
		expect(store.keys()).toEqual([...Object.keys(seed), 'spartan.name'].sort());
	});

	it('is cleaned on the way in: spaces tidied, hidden characters gone, at most 20 characters', async () => {
		const { setYourName, yourName, store } = await boot();
		setYourName('  Maya \u{200B}  Jones  ');
		expect(yourName.value).toBe('Maya Jones');
		expect(store.raw('spartan.name')).toBe('Maya Jones');
		setYourName('Q'.repeat(60));
		expect(yourName.value).toBe('Q'.repeat(20));
		expect(store.raw('spartan.name')).toBe('Q'.repeat(20));
	});

	it('emptying it takes the saved item away, so the phone is what it was before there was a name', async () => {
		const seed = { 'spartan.settings': JSON.stringify(OLD_SAVE), 'spartan.names': NAMES };
		const { setYourName, yourName, store } = await boot(seed);
		setYourName('Maya');
		setYourName('');
		expect(yourName.value).toBe('');
		expect(store.raw('spartan.name')).toBeNull();
		expect(store.keys()).toEqual(Object.keys(seed).sort());
		// spaces, hidden characters and a name that draws as nothing count as empty too
		for (const nothing of [' \u{200B}\u{202E} ', '\u{2800}', '...']) {
			setYourName('Maya');
			setYourName(nothing);
			expect(store.raw('spartan.name'), JSON.stringify(nothing)).toBeNull();
		}
	});

	it('a value that is not text (a number, an object, a list, null) is no name, and clears the one that was there', async () => {
		const { setYourName, yourName, store } = await boot();
		for (const junk of [12345, 0, true, null, undefined, { first: 'Maya' }, ['Maya', 'Zoe']]) {
			setYourName('Maya');
			setYourName(junk);
			expect(yourName.value, JSON.stringify(junk)).toBe('');
			expect(store.raw('spartan.name'), JSON.stringify(junk)).toBeNull();
		}
	});

	it('the privacy choices and the name are independent', async () => {
		const { setYourName, setShareStats, yourName, settings } = await boot({
			'spartan.settings': JSON.stringify(OLD_SAVE)
		});
		setYourName('Maya');
		setShareStats(true);
		expect(yourName.value).toBe('Maya');
		setShareStats(false);
		expect(yourName.value).toBe('Maya');
		expect(settings.shareStats).toBe(false);
	});

	it('a phone that cannot save anything (private mode, storage full) still works: the name shows for this visit', async () => {
		vi.resetModules();
		vi.stubGlobal('localStorage', {
			getItem() {
				throw new Error('blocked');
			},
			setItem() {
				throw new Error('blocked');
			},
			removeItem() {
				throw new Error('blocked');
			}
		});
		const { yourName, setYourName } = await import('./yourName.svelte.js');
		expect(yourName.value).toBe('');
		setYourName('Maya');
		expect(yourName.value).toBe('Maya');
		setYourName('');
		expect(yourName.value).toBe('');
	});
});

describe('a saved value of any shape comes out clean or not at all', () => {
	it.each([
		['an empty string', ''],
		['only spaces', '    '],
		['only line breaks', '\n\n\t'],
		['only hidden characters', '\u{200B}\u{200D}\u{202E}'],
		['a blank braille cell', '\u{2800}'],
		['only punctuation', '?!?']
	])('%s is dropped: there is no name', async (_label, raw) => {
		const { yourName } = await boot({ 'spartan.name': raw });
		expect(yourName.value).toBe('');
	});

	it('a huge string is cut to 20 characters', async () => {
		const { yourName } = await boot({ 'spartan.name': 'x'.repeat(2_000_000) });
		expect(yourName.value).toBe('x'.repeat(20));
	});

	it('control, zero-width and direction-changing characters are removed, and spaces are tidied', async () => {
		const { yourName } = await boot({
			'spartan.name': '\u0007  Ma\u{200B}ya\u{202E}   Jones\u0000 '
		});
		expect(yourName.value).toBe('Maya Jones');
	});

	it('text that only looks like a number, a list or an object is text, shown as text and never as anything else', async () => {
		for (const raw of ['12345', '["Maya"]', '{"first":"Maya"}', 'null', '<b>Maya</b>']) {
			const { yourName } = await boot({ 'spartan.name': raw });
			expect(yourName.value, raw).toBe(raw);
		}
	});

	it('a clean name is kept as it is', async () => {
		const { yourName } = await boot({ 'spartan.name': 'Zoë' });
		expect(yourName.value).toBe('Zoë');
	});

	it('a bad saved value is not written back by merely opening the app, and the next name replaces it', async () => {
		const { setYourName, yourName, store } = await boot({ 'spartan.name': '  Maya \u{200B} ' });
		expect(yourName.value).toBe('Maya');
		expect(store.raw('spartan.name')).toBe('  Maya \u{200B} '); // loading never rewrites
		setYourName('Zoe');
		expect(store.raw('spartan.name')).toBe('Zoe');
	});
});

describe('the settings and the name do not know each other', () => {
	it('a `name` inside spartan.settings (written by something else) is not the greeting name', async () => {
		const { yourName } = await boot({
			'spartan.settings': JSON.stringify({ ...OLD_SAVE, name: 'Zoe' })
		});
		expect(yourName.value).toBe('');
	});

	it('the greeting name is not in the saved settings: it is the same file with a name and without one', async () => {
		const withName = await boot({ 'spartan.settings': JSON.stringify(OLD_SAVE) });
		withName.setYourName('Maya');
		withName.setSetting('accent', 'blue');
		const without = await boot({ 'spartan.settings': JSON.stringify(OLD_SAVE) });
		without.setSetting('accent', 'blue');
		expect(withName.store.raw('spartan.settings')).toBe(without.store.raw('spartan.settings'));
		expect(withName.store.raw('spartan.settings')).not.toContain('Maya');
	});

	it('a build from before the name never reads `spartan.name`: it loads its settings from the other key only, so it cannot share what it does not read', async () => {
		// What an older build does: spreads the saved settings over its defaults (loadJSON) and shares that. With a name on the
		// phone, that file is exactly the one an older phone has, so a rollback to such a build puts no name in a link.
		const { setYourName, store, loadJSON, KEYS } = await boot({
			'spartan.settings': JSON.stringify(OLD_SAVE)
		});
		setYourName('Maya');
		const { DEFAULT_SETTINGS } = await import('#lib/schedule/data.js');
		/** @type {Record<string, unknown>} */
		const old = loadJSON(KEYS.settings, DEFAULT_SETTINGS);
		expect(JSON.stringify(old)).not.toContain('Maya');
		expect(Object.keys(old)).not.toContain('name');
		for (const [k, v] of Object.entries(OLD_SAVE)) expect(old[k], k).toBe(v);
		expect(store.raw('spartan.name')).toBe('Maya'); // still there, in an item that build has no code to read
	});
});

describe('the name never goes in a share link', () => {
	it('a link made on a phone with a name has settings, class names and rooms and no name', async () => {
		const { buildShareLink } = await boot({
			'spartan.settings': JSON.stringify(OLD_SAVE),
			'spartan.names': NAMES,
			'spartan.meta': META,
			'spartan.name': 'Maya'
		});
		const link = buildShareLink('https://spartan.example', '/');
		const payload = payloadOf(link);
		expect(Object.keys(payload).sort()).toEqual(['m', 'n', 's']);
		expect(Object.keys(payload.s)).not.toContain('name');
		expect(payload.s.nav).toBe('side'); // the settings still go
		expect(payload.n.PERIOD_1).toBe('Spanish 3');
		const whole = [link, decodeURIComponent(link), JSON.stringify(payload)].join('\n');
		for (const form of ['Maya', btoa('Maya'), encodeURIComponent('Maya')])
			expect(whole).not.toContain(form);
	});

	it('the link is exactly the same with a name and without one', async () => {
		const withName = await boot({
			'spartan.settings': JSON.stringify(OLD_SAVE),
			'spartan.names': NAMES,
			'spartan.name': 'Maya'
		});
		const without = await boot({
			'spartan.settings': JSON.stringify(OLD_SAVE),
			'spartan.names': NAMES
		});
		expect(withName.buildShareLink('https://spartan.example', '/')).toBe(
			without.buildShareLink('https://spartan.example', '/')
		);
	});
});

describe('a link, or a moved code, can neither set nor clear the name', () => {
	/** Every kind of code a hostile or hand-made link could be: a name in the settings, as a top-level field, hidden in a prototype key. */
	const CODES = [
		{ s: { nav: 'top', name: 'Zoe' }, n: {}, m: {} },
		{ name: 'Zoe', s: { nav: 'top' }, n: {}, m: {} },
		{ s: { nav: 'top', name: '' }, n: {}, m: {} },
		{ s: { nav: 'top', name: null }, n: {}, m: {} },
		{ s: { nav: 'top' }, n: { name: 'Zoe' }, m: {} },
		{ s: { nav: 'top' }, n: {}, m: { name: 'Zoe' } },
		JSON.parse('{"s":{"nav":"top","__proto__":{"name":"Zoe"}},"n":{},"m":{}}'),
		JSON.parse('{"s":{"nav":"top","constructor":{"prototype":{"name":"Zoe"}}},"n":{},"m":{}}'),
		JSON.parse('{"__proto__":{"name":"Zoe"},"s":{"nav":"top"},"n":{},"m":{}}')
	];

	// A moved code only lands on a phone with none of its own settings, class names or rooms (docs/moving-hosts.md), so that
	// phone has none; a share link lands on any phone, so that phone has settings. The code is read in both, and the rest of it
	// is applied (the navigation changes to 'top'), so "nothing happened" is not "nothing was read".
	/** @param {string} fn @param {string} [name] */
	const phoneFor = (fn, name) => ({
		...(fn === 'importShared' ? { 'spartan.settings': JSON.stringify(OLD_SAVE) } : {}),
		...(name ? { 'spartan.name': name } : {})
	});

	it.each(['importShared', 'importMoved'])(
		'%s does not set the name on a phone that has none',
		async (fn) => {
			for (const payload of CODES) {
				const phone = await boot(phoneFor(fn));
				const apply = /** @type {(code: string) => unknown} */ (
					/** @type {Record<string, unknown>} */ (phone)[fn]
				);
				apply(codeOf(payload));
				expect(phone.settings.nav, JSON.stringify(payload)).toBe('top'); // the code was read
				expect(phone.yourName.value, JSON.stringify(payload)).toBe('');
				expect(phone.store.raw('spartan.name'), JSON.stringify(payload)).toBeNull();
			}
		}
	);

	it.each(['importShared', 'importMoved'])(
		'%s does not replace or clear the name that is already there',
		async (fn) => {
			for (const payload of CODES) {
				const phone = await boot(phoneFor(fn, 'Maya'));
				const apply = /** @type {(code: string) => unknown} */ (
					/** @type {Record<string, unknown>} */ (phone)[fn]
				);
				apply(codeOf(payload));
				expect(phone.settings.nav, JSON.stringify(payload)).toBe('top'); // the code was read
				expect(phone.yourName.value, JSON.stringify(payload)).toBe('Maya');
				expect(phone.store.raw('spartan.name'), JSON.stringify(payload)).toBe('Maya');
			}
		}
	);

	it('a link that resets the other settings to their defaults leaves the name alone', async () => {
		const { importShared, settings, yourName } = await boot({
			'spartan.settings': JSON.stringify(OLD_SAVE),
			'spartan.name': 'Maya'
		});
		importShared(codeOf({ s: { nav: 'top' }, n: {}, m: {} }));
		expect(yourName.value).toBe('Maya');
		expect(settings.accent).toBe('blue'); // back to the default: it did reset
	});
});

describe('typing a name makes no network request', () => {
	it('setYourName, a restart with a name and a link made from it never call fetch, a beacon, XHR or a socket', async () => {
		const calls = /** @type {string[]} */ ([]);
		const spy = (/** @type {string} */ what) => () => {
			calls.push(what);
			throw new Error(what);
		};
		vi.stubGlobal('fetch', vi.fn(spy('fetch')));
		vi.stubGlobal('XMLHttpRequest', vi.fn(spy('XMLHttpRequest')));
		vi.stubGlobal('WebSocket', vi.fn(spy('WebSocket')));
		vi.stubGlobal('EventSource', vi.fn(spy('EventSource')));
		vi.stubGlobal('navigator', { sendBeacon: vi.fn(spy('sendBeacon')) });
		const { setYourName, buildShareLink } = await boot();
		setYourName('Maya');
		setYourName('');
		setYourName(12345);
		const again = await boot({ 'spartan.name': 'Maya' });
		again.buildShareLink('https://spartan.example', '/');
		buildShareLink('https://spartan.example', '/');
		expect(calls).toEqual([]);
	});
});

/**
 * The 2.4 release note: the second address, what a share link brings over and what it leaves behind, and the Home
 * countdown that is plain again. A note like this is a set of promises to students and their parents, so every one is
 * pinned: to the text (it cannot be reworded into something softer by accident), and to the code (a sentence that says
 * "this comes over" is true only while a share link really carries it). The generic rules for every card (a headline,
 * 2 to 4 plain highlights, real icons) are in whatsnew.spec.js; these are the ones that belong to this entry.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { APP_VERSION, CHANGELOG } from './changelog.js';
import { hasCard, decideWhatsNew, compareVersions } from './whatsnew.js';
import { chooseClockStyle } from '../clock/clock-style.js';
import { parseColor } from '../ui/tokens.js';
import { PRIVACY } from '../stats/privacy.js';
import { allDocsText, readRepo } from '../guards/docs.js';

const NEW_ADDRESS = 'spartan-go.pages.dev';
const OLD_ADDRESS = 'spartan-go.netlify.app';

const read = (/** @type {string} */ rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
/** Collapse every run of whitespace, so line breaks in the docs do not matter. @param {string} s */
const flat = (s) => s.replace(/\s+/g, ' ');

const note = CHANGELOG.find((e) => e.v === '2.4');
const items = note?.items ?? [];
const highlights = note?.highlights ?? [];
/** Everything the note says, markup included, as one string. */
const everything = [
	note?.title,
	note?.headline,
	...highlights.flatMap((h) => [h.title, h.text]),
	...items
].join('\n');
/** The same with the tags taken out: what a student reads. */
const spoken = everything.replace(/<[^>]*>/g, ' ');

/** The bullets of the list that follows `<b>lead`, as the text after each <li>. @param {string} lead */
function bullets(lead) {
	const html = items.find((i) => i.startsWith(`<b>${lead}`));
	expect(html, `an item that starts <b>${lead}`).toBeDefined();
	return [...String(html).matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1]);
}
/** The first sentence of a bullet, without its full stop. @param {string} li */
const first = (li) => li.split(/\.(?:\s|$)/)[0];

describe('the 2.4 entry', () => {
	it('is the running version: medium, dated, with a headline and 2 to 4 highlights', () => {
		expect(note).toBeDefined();
		expect(APP_VERSION).toBe('2.4');
		expect(CHANGELOG[0]).toBe(note);
		expect(note?.size).toBe('medium');
		expect(note?.date).toBe('November 30, 2026');
		expect(note?.headline).toBe('Spartan Go 2.4');
		expect(hasCard(note)).toBe(true);
		expect(highlights.length).toBeGreaterThanOrEqual(2);
		expect(highlights.length).toBeLessThanOrEqual(4);
	});

	it('leaves the 2.3 entry exactly as it shipped: it is the record of that day', () => {
		const e23 = CHANGELOG.find((e) => e.v === '2.3');
		const sha = createHash('sha256').update(JSON.stringify(e23)).digest('hex');
		expect(sha).toBe('a4470f989ee3302b366e604dc0c06c4103125aae741b9b8d5eb19bcedd2a9d75');
	});
});

describe('the new address', () => {
	it('is named once as a link: the right address, a new tab, noopener, in the app’s own link style', () => {
		const joined = items.join('\n');
		// Exactly one anchor in the whole note, and it is the first item.
		expect(joined.match(/<a[\s>]/g)?.length).toBe(1);
		const a = [...joined.matchAll(/<a\b([^>]*)>(.*?)<\/a>/g)];
		expect(a.length).toBe(1);
		const [, attrs, text] = a[0];
		expect(items[0]).toContain(a[0][0]);
		expect(/\bhref="([^"]*)"/.exec(attrs)?.[1]).toBe(`https://${NEW_ADDRESS}`);
		expect(/\btarget="([^"]*)"/.exec(attrs)?.[1]).toBe('_blank');
		expect(/\brel="([^"]*)"/.exec(attrs)?.[1].split(/\s+/)).toContain('noopener');
		// app.css gives a.link the underline and --link, and a dialog over a wallpaper the primary ink.
		expect(/\bclass="([^"]*)"/.exec(attrs)?.[1].split(/\s+/)).toContain('link');
		expect(text).toBe(NEW_ADDRESS);
		// No other web address is a link, and nothing is written as a full address anywhere else.
		expect(joined.replace(a[0][0], '')).not.toMatch(/https?:|www\./i);
	});

	it('is also said in a highlight, as plain text: no https, no markup', () => {
		const withAddress = highlights.filter((h) => h.text.includes(NEW_ADDRESS));
		expect(withAddress.length).toBe(1);
		for (const h of highlights) expect(`${h.title} ${h.text}`).not.toMatch(/https?:|<|>/);
	});

	it('names the old address only as the thing to change in the link, and not as a link', () => {
		expect(items.filter((i) => i.includes(OLD_ADDRESS)).length).toBe(1);
		expect(everything.match(new RegExp(OLD_ADDRESS.replaceAll('.', '\\.'), 'g'))?.length).toBe(1);
	});
});

describe('an address in the log does not break across two lines', () => {
	it('every address in an item is in an element marked addr, and addr is one line in the log', () => {
		const joined = items.join('\n');
		const shown = joined.replace(/href="[^"]*"/g, ''); // the link's own href is not text a student reads
		const all = shown.match(/spartan-go\.[a-z.]+/g) ?? [];
		const marked =
			joined.match(
				/<(?:a|b)\b[^>]*\bclass="[^"]*\baddr\b[^"]*"[^>]*>spartan-go\.[a-z.]+<\/(?:a|b)>/g
			) ?? [];
		expect(all.length).toBe(3); // the link, the old address and the new one in the steps
		expect(marked.length).toBe(all.length);
		const log = read('../components/LogModal.svelte');
		expect(log).toMatch(/\.log-items li :global\(\.addr\) \{\s*white-space: nowrap;/);
	});
});

describe('both addresses stay up', () => {
	it('says it the way the owner said it, and promises no date', () => {
		expect(items).toContain(
			'<b>Both addresses stay up.</b> The old address and the new address will both stay up and both keep getting updates for the next few months.'
		);
		const h = highlights.find((x) => x.title === 'Both addresses stay up');
		expect(h?.text).toBe(
			'The old and the new address will both stay up and keep getting updates for the next few months.'
		);
		// "the next few months" is the whole promise: no year, no month name, no weekday, no "until", "forever" or "always".
		expect(spoken).not.toMatch(/\b20\d\d\b/);
		expect(spoken).not.toMatch(
			/\b(January|February|March|April|May|June|July|August|September|October|November|December|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/
		);
		expect(spoken).not.toMatch(/\b(until|forever|always|permanent\w*)\b/i);
	});
});

describe('what comes over and what stays behind', () => {
	it('lists exactly what a share link brings', () => {
		expect(bullets('What comes over').map(first)).toEqual([
			'Your settings, such as grade level, lunch, Period 0, 24-hour time, navigation, theme and accent color',
			'The Class reminders switch and how early to remind you',
			'Your class names',
			'Your rooms and teachers'
		]);
	});

	it('lists exactly what stays behind, each with what to do', () => {
		expect(bullets('What stays behind').map(first)).toEqual([
			'Your wallpaper',
			'The saved copy of the school calendar and of today’s briefing',
			'Your privacy choices',
			'The permission for Class reminders',
			'The record of which What’s new cards you have seen, so you may see one twice'
		]);
		const stays = bullets('What stays behind').join(' ');
		expect(stays).toContain('Check them in Settings, under Privacy');
		expect(stays).toContain('already on, so turn it off and on again');
	});

	it('names the privacy choices a fresh address starts with, as the Settings switches call them, and they are the real defaults', async () => {
		const stays = bullets('What stays behind').find((b) => b.startsWith('Your privacy choices'));
		expect(stays).toContain(`${PRIVACY.stats.label} on`);
		expect(stays).toContain(`${PRIVACY.classes.label} off`);
		expect(stays).not.toMatch(/\bthe usual ones\b/);
		// A brand-new address, with nothing saved: counting on, class names off. If a default changes, this sentence is wrong.
		const fresh = await boot({});
		expect(fresh.settings.shareStats).toBe(true);
		expect(fresh.settings.shareClasses).toBe(false);
	});

	/** A phone at one address, with everything the note talks about saved on it. */
	const phone = {
		'spartan.settings': JSON.stringify({
			grade: 'middleSchool',
			lunchSlot: 'early',
			showP0: true,
			h24: true,
			nav: 'side',
			appearance: 'dark',
			accent: 'teal',
			notify: true,
			notifyMin: '10',
			shareStats: false,
			shareClasses: false
		}),
		'spartan.names': JSON.stringify({ PERIOD_1: 'Spanish 3' }),
		'spartan.meta': JSON.stringify({ PERIOD_1: { room: 'B204', teacher: 'Sra. Lopez' } }),
		'spartan.wallpaper': 'data:image/jpeg;base64,WALLPAPER',
		'spartan.live': JSON.stringify({ events: [{ title: 'SAVED-CALENDAR-EVENT' }] }),
		'spartan.brief.11/29/2026.highSchool.early': JSON.stringify({ text: 'SAVED-BRIEFING' }),
		'spartan.seen': '2.3'
	};

	/** In-memory localStorage. @param {Record<string, string>} seed */
	function memoryStorage(seed) {
		const m = new Map(Object.entries(seed));
		return {
			/** @param {string} k */ getItem: (k) => (m.has(k) ? m.get(k) : null),
			/** @param {string} k @param {string} v */ setItem: (k, v) => void m.set(k, String(v)),
			/** @param {string} k */ removeItem: (k) => void m.delete(k),
			/** @param {string} k */ has: (k) => m.has(k),
			/** @param {string} k */ peek: (k) => JSON.parse(m.get(k) ?? 'null')
		};
	}
	/** A cold start of the app at one address, with this storage. @param {Record<string, string>} seed */
	async function boot(seed) {
		vi.resetModules();
		const store = memoryStorage(seed);
		vi.stubGlobal('localStorage', store);
		return { ...(await import('../state/settings.svelte.js')), store };
	}
	afterEach(() => vi.unstubAllGlobals());

	it('a link carries the settings, the class names and the rooms and teachers, and nothing else', async () => {
		const old = await boot(phone);
		const link = old.buildShareLink(`https://${OLD_ADDRESS}`, '/');
		const code = String(old.shareCodeFromUrl('', new URL(link).hash));
		const payload = JSON.parse(decodeURIComponent(escape(atob(code))));
		expect(Object.keys(payload).sort()).toEqual(['m', 'n', 's']);
		// The settings the note names are in it...
		for (const k of ['grade', 'lunchSlot', 'showP0', 'h24', 'nav', 'appearance', 'accent'])
			expect(payload.s, k).toHaveProperty(k);
		// ...and so is the Class reminders switch with its lead time (the note lists them under what comes over).
		expect(payload.s.notify).toBe(true);
		expect(payload.s.notifyMin).toBe('10');
		expect(payload.n).toEqual({ PERIOD_1: 'Spanish 3' });
		expect(payload.m).toEqual({ PERIOD_1: { room: 'B204', teacher: 'Sra. Lopez' } });
		// ...and the things the note says stay behind are not: not the privacy choices, not a photo, not a calendar.
		expect(payload.s).not.toHaveProperty('shareStats');
		expect(payload.s).not.toHaveProperty('shareClasses');
		for (const stays of ['WALLPAPER', 'SAVED-CALENDAR-EVENT', 'SAVED-BRIEFING', '2.3'])
			expect(JSON.stringify(payload)).not.toContain(stays);
	});

	it('opening it at the new address brings those over, and leaves the rest of that address alone', async () => {
		const old = await boot(phone);
		const link = old.buildShareLink(`https://${OLD_ADDRESS}`, '/');
		// The steps: the link starts with the old address; the student swaps that start for the new address and keeps the rest.
		expect(link.startsWith(`https://${OLD_ADDRESS}/#import=`)).toBe(true);
		const swapped = link.replace(OLD_ADDRESS, NEW_ADDRESS);
		expect(swapped.startsWith(`https://${NEW_ADDRESS}/#import=`)).toBe(true);
		expect(swapped.slice(swapped.indexOf('#'))).toBe(link.slice(link.indexOf('#')));

		// The new address: its own privacy choices and its own calendar copy, nothing else saved yet.
		const fresh = await boot({
			'spartan.settings': JSON.stringify({ shareStats: true, shareClasses: true }),
			'spartan.live': JSON.stringify({ events: [] })
		});
		const url = new URL(swapped);
		fresh.importShared(String(fresh.shareCodeFromUrl(url.search, url.hash)));
		expect(fresh.settings.grade).toBe('middleSchool');
		expect(fresh.settings.nav).toBe('side');
		expect(fresh.settings.accent).toBe('teal');
		expect(fresh.customNames.PERIOD_1).toBe('Spanish 3');
		expect(fresh.customMeta.PERIOD_1).toEqual({ room: 'B204', teacher: 'Sra. Lopez' });
		// Behind: the new address keeps its own privacy choices and its own records; no photo, calendar or briefing came.
		expect(fresh.settings.shareStats).toBe(true);
		expect(fresh.settings.shareClasses).toBe(true);
		expect(fresh.store.has('spartan.wallpaper')).toBe(false);
		expect(fresh.store.peek('spartan.live')).toEqual({ events: [] });
		expect(fresh.store.has('spartan.seen')).toBe(false);
		expect(fresh.store.has('spartan.brief.11/29/2026.highSchool.early')).toBe(false);
	});

	it('comes over with Class reminders still on and no permission, which is why the note says to turn it off and on', async () => {
		const old = await boot(phone);
		const link = old.buildShareLink(`https://${OLD_ADDRESS}`, '/');
		const fresh = await boot({});
		fresh.importShared(String(fresh.shareCodeFromUrl('', new URL(link).hash)));
		// A switch that says on, and no browser permission behind it (a share link never asks for one).
		expect(fresh.settings.notify).toBe(true);
		expect(typeof Notification === 'undefined' || Notification.permission !== 'granted').toBe(true);
	});

	it('replaces what the new address already has, which is why the note says to do it first', async () => {
		const old = await boot(phone);
		const link = old.buildShareLink(`https://${OLD_ADDRESS}`, '/');
		const typed = await boot({
			'spartan.settings': JSON.stringify({ accent: 'red', h24: false, grade: 'highSchool' }),
			'spartan.names': JSON.stringify({ PERIOD_3: 'Art', PERIOD_4: 'Band' }),
			'spartan.meta': JSON.stringify({ PERIOD_3: { room: 'Gym' } })
		});
		typed.importShared(String(typed.shareCodeFromUrl('', new URL(link).hash)));
		expect(typed.customNames).toEqual({ PERIOD_1: 'Spanish 3' }); // Art and Band are gone
		expect(typed.customMeta).toEqual({ PERIOD_1: { room: 'B204', teacher: 'Sra. Lopez' } });
		expect(typed.settings.accent).toBe('teal');
		expect(typed.settings.h24).toBe(true);
	});
});

describe('nothing pops up, and the settings screen says what the note says', () => {
	it('shows no message when a share link is applied (the note says nothing pops up)', () => {
		const layout = read('../../routes/+layout.svelte');
		const shareBlock = layout.slice(
			layout.indexOf('const shareCode = shareCodeFromUrl'),
			layout.indexOf('const moved = takeMoved')
		);
		expect(shareBlock).toContain('importShared(shareCode)');
		expect(shareBlock).not.toMatch(/toast/i);
	});

	it('has the button the steps name, in the Share card of Settings', () => {
		const page = read('../../routes/settings/+page.svelte');
		expect(page).toContain('Copy share link');
		expect(page).toContain("caption('Share')");
		expect(items.find((i) => i.startsWith('<b>How to bring'))).toContain('press Copy share link');
		expect(page).toContain('Class reminders');
		expect(page).toContain("caption('Privacy')");
	});
});

describe('the link stays private', () => {
	it('says the code is after the # and that the two websites send nothing to each other', () => {
		const html = items.find((i) => i.startsWith('<b>The link stays private.</b>')) ?? '';
		expect(html).toContain('comes after the #');
		expect(html).toContain('your browser never sends that part to a website');
		expect(html).toContain('the two websites do not send anything to each other');
		expect(html).toContain('Anyone who has the link can read what is in it.');
	});

	it('claims only what is true: opening the link sends no class names, but Ask and the briefing still do, and it says so', () => {
		const html = items.find((i) => i.startsWith('<b>The link stays private.</b>')) ?? '';
		// The claim is about the link, not about every website forever: the class names a student saved are sent on by Ask and
		// the daily briefing (docs/privacy.md, section 2), so "no website sees your class names" is false and is not said.
		expect(html).toContain('opening the link does not send your class names to either website');
		expect(html).toContain('Ask and the daily briefing still send your class names');
		expect(html).toContain('as Settings says under Privacy');
		expect(spoken).not.toMatch(/\bno (web)?site\b[^.]*\bclass names\b/i);
		expect(spoken).not.toMatch(/\b(no one|nobody|never anyone)\b[^.]*\bclass names\b/i);
	});

	it('is true: the daily briefing sends the saved class names to the app’s server, and the screen and docs say so', async () => {
		vi.resetModules();
		const { customNames } = await import('../state/settings.svelte.js');
		const { briefContext } = await import('../schedule/brief.js');
		customNames.PERIOD_1 = 'Español 3 – Año ñ';
		try {
			// Tue Dec 8 2026 is a regular school day: the first period's saved name is in what the briefing sends.
			const body = briefContext({ y: 2026, m: 12, d: 8 });
			expect(body.periods.join('\n')).toContain('Español 3 – Año ñ');
		} finally {
			delete customNames.PERIOD_1;
		}
		expect(read('../state/brief.svelte.js')).toMatch(
			/fetch\('\/api\/summary',[\s\S]*?body: JSON\.stringify\(briefContext\(today\)\)/
		);
		// The words the Settings screen shows (and docs/privacy.md repeats) say the same.
		const said = "The daily briefing sends the day's schedule and your class names.";
		expect(PRIVACY.separate.text).toContain(said);
		expect(flat(read('../../../docs/privacy.md'))).toContain(said);
	});

	it('is true: the code is built after a "#", so a browser never sends it', async () => {
		vi.resetModules();
		vi.stubGlobal(
			'localStorage',
			memoryStorage({ 'spartan.names': JSON.stringify({ P: 'Spanish 3' }) })
		);
		const { buildShareLink } = await import('../state/settings.svelte.js');
		const link = buildShareLink(`https://${OLD_ADDRESS}`, '/');
		expect(new URL(link).search).toBe('');
		expect(link.split('#')[0]).toBe(`https://${OLD_ADDRESS}/`);
		vi.unstubAllGlobals();
	});

	/** @param {Record<string, string>} seed */
	function memoryStorage(seed) {
		const m = new Map(Object.entries(seed));
		return {
			/** @param {string} k */ getItem: (k) => (m.has(k) ? m.get(k) : null),
			/** @param {string} k @param {string} v */ setItem: (k, v) => void m.set(k, String(v)),
			/** @param {string} k */ removeItem: (k) => void m.delete(k)
		};
	}

	it('the app has no code that sends a share link, or one address’s data, to the other address', () => {
		const files = [
			'../state/settings.svelte.js',
			'../state/stats.svelte.js',
			'../state/live.svelte.js',
			'../../routes/+layout.svelte',
			'../../routes/settings/+page.svelte'
		];
		for (const f of files) expect(read(f), f).not.toContain(OLD_ADDRESS);
	});
});

describe('the Home change is said plainly', () => {
	it('says the numbers are plain, not glass, the same size, in the colors each theme really has, and a frosted capsule over a wallpaper', () => {
		const html = items.find((i) => i.startsWith('<b>A plain countdown again.</b>')) ?? '';
		expect(html).toContain('The numbers in the big countdown are plain, not glass.');
		expect(html).toContain('both the same size');
		expect(html).toContain('black and grey in the light theme, white and grey in the dark one');
		expect(html).toContain('both parts take the same color and sit on a frosted capsule');
		// "no glass" next to "frosted capsule" read as a contradiction: the numbers are plain, the capsule behind them is the glass.
		expect(html).not.toMatch(/\bno glass\b/);
		expect(html).not.toMatch(/first number is black/);
	});

	/** One token of the first rule with this selector in app.css. @param {string} selector @param {string} name */
	function token(selector, name) {
		const css = read('../../app.css').replace(/\/\*[\s\S]*?\*\//g, '');
		const at = css.indexOf(selector + ' {');
		expect(at, selector).toBeGreaterThanOrEqual(0);
		const body = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
		const v = new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(body)?.[1];
		return /** @type {any} */ (parseColor(String(v).trim()));
	}

	it('is true: the first part is the main text color (near black in light, white in dark) and the next is a grey in both', () => {
		const light = ':root';
		const dark = ":root[data-theme$='dark']";
		const first = { light: token(light, '--text-primary'), dark: token(dark, '--text-primary') };
		const next = { light: token(light, '--text-secondary'), dark: token(dark, '--text-secondary') };
		// near black on the light ground, white on the dark one
		expect(Math.max(first.light.r, first.light.g, first.light.b)).toBeLessThan(20);
		expect(Math.min(first.dark.r, first.dark.g, first.dark.b)).toBeGreaterThan(235);
		// a grey: the three channels are close, and it is not the main color
		for (const g of [next.light, next.dark]) {
			expect(Math.max(g.r, g.g, g.b) - Math.min(g.r, g.g, g.b)).toBeLessThanOrEqual(12);
			expect(g.r).toBeGreaterThan(60);
			expect(g.r).toBeLessThan(200);
		}
	});

	it('the card’s highlight is true in both themes and with a wallpaper, and does not call Home “one column”', () => {
		const h = highlights.find((x) => x.title === 'A plain countdown again');
		expect(h?.text).toBe(
			'The big countdown has plain numbers again, and on a big screen it sits under the title.'
		);
		// The page has a second column (Today and Coming up) on a big screen; only the top of Home is one column.
		expect(spoken).not.toMatch(/(?<!top of )Home is one column/);
		expect(items.some((i) => i.startsWith('<b>The top of Home is one column again.</b>'))).toBe(
			true
		);
		expect(items.some((i) => i.startsWith('<b>Home is one column'))).toBe(false);
	});

	it('says the top of Home is one column again, and that this replaces the 2.3 look without editing the 2.3 note', () => {
		const top =
			items.find((i) => i.startsWith('<b>The top of Home is one column again.</b>')) ?? '';
		expect(top).toContain('the title, the countdown and the day bar stack in one column');
		const html = items.find((i) => i.startsWith('<b>This replaces the 2.3 look.</b>')) ?? '';
		expect(html).toContain('tinted glass digits');
		expect(html).toContain('beside it');
		expect(html).toContain('That note stays as it is');
	});

	it('says a long class name no longer pushes the page sideways', () => {
		const html = items.find((i) => i.startsWith('<b>A long class name')) ?? '';
		expect(html).toContain('pushes the page sideways');
		expect(html).toContain('breaks onto the next line');
	});

	it('is true: the title may break inside a word, and a wallpaper gets the capsule, never glass digits', () => {
		const stage = read('../components/Stage.svelte');
		expect(stage).toMatch(/\.stage-title \{[^}]*overflow-wrap: anywhere;/);
		// The countdown's look depends on one fact: is a wallpaper on. Plain ink, or plain ink on a capsule. Never a third.
		expect(chooseClockStyle({ hasWallpaper: false })).toBe('solid');
		expect(chooseClockStyle({ hasWallpaper: true })).toBe('plate');
	});
});

describe('the way it is written', () => {
	it('uses only the markup the log can show: bold, one link, and lists', () => {
		const tags = new Set(
			[...everything.matchAll(/<\/?([a-z0-9]+)/gi)].map((m) => m[1].toLowerCase())
		);
		expect([...tags].sort()).toEqual(['a', 'b', 'li', 'ol', 'ul']);
		for (const i of items) expect(i).toMatch(/^<b>[^<]+<\/b>/); // every item opens with its bold lead
	});

	it('has no em dash, no raw colour or pixel size, and no address or e-mail but the two', () => {
		expect(everything).not.toContain('—');
		expect(everything).not.toMatch(/#[0-9a-f]{3,8}\b/i);
		expect(everything).not.toMatch(/\d\s?px\b/i);
		expect(everything).not.toMatch(/@/);
	});

	it('says no internal word: no host, product or tool names, and none of the programmer’s words', () => {
		const plain = spoken.replaceAll(OLD_ADDRESS, '');
		expect(plain).not.toMatch(
			/netlify|cloudflare|\bworker\b|wrangler|svelte|\bvite\b|github|localStorage|\bcache\b|\bserver\b|\bAPI\b|\bJSON\b|base64|\bURL\b|\bhash\b|\bcookie/i
		);
	});

	it('the header of changelog.js lists every tag the update log uses, so the next author is told the truth', () => {
		const header = read('./changelog.js').split('export const APP_VERSION')[0];
		const used = new Set(
			CHANGELOG.flatMap((e) => e.items ?? [])
				.join('\n')
				.match(/<[a-z0-9]+/gi)
				?.map((t) => t.slice(1).toLowerCase())
		);
		for (const t of used) expect(header, `<${t}>`).toContain(`<${t}>`);
		expect(header).toContain('addr');
	});

	it('keeps the sentences short enough for a 12 year old to read', () => {
		for (const sentence of spoken.split(/(?<=[.!?:])\s+/))
			expect(sentence.trim().split(/\s+/).length, sentence).toBeLessThanOrEqual(45);
	});
});

describe('the docs say the same thing', () => {
	const privacy = flat(read('../../../docs/privacy.md'));
	const readme = flat(read('../../../README.md'));
	const moving = read('../../../docs/moving-hosts.md');

	it('docs/privacy.md names the version it was written for, and it is the running version', () => {
		expect(/app version (\d+(?:\.\d+)*)\./.exec(privacy)?.[1]).toBe(APP_VERSION);
	});

	it('docs/privacy.md says there are two addresses, both stay up, and the link’s code stays in the browser', () => {
		expect(privacy).toContain('two addresses, and both stay up');
		expect(privacy).toContain(`https://${NEW_ADDRESS}`);
		expect(privacy).toContain(`https://${OLD_ADDRESS}`);
		expect(privacy).toContain('for the next few months');
		expect(privacy).toContain('The code in a share link stays in the browser');
		expect(privacy).toContain('nothing is copied from one host to the other');
	});

	it('the README says both addresses stay up, and that the bridge is on hold', () => {
		expect(readme).toContain('two addresses, and both stay up');
		expect(readme).toContain(`https://${NEW_ADDRESS}`);
		expect(readme).toContain(`https://${OLD_ADDRESS}`);
		expect(readme).toContain('is **on hold**');
		// (it used to say "builds only for Cloudflare": the same code now also builds for the old address, and the README points at how)
		expect(readme.replace(/\s+/g, ' ')).toContain(
			'The same code also builds for the old address (`DEPLOY_TARGET=netlify`)'
		);
		expect(readme).toContain('docs/deploying-netlify.md');
		expect(readme).not.toContain('builds only for Cloudflare');
	});

	it('the deploy guide says one condition for turning counting on, not two', () => {
		expect(flat(readRepo('docs/deploying-cloudflare.md'))).toContain(
			'Turn counting on only after the checks (step 9) pass, and only when you mean to count students.'
		);
		const family = flat(allDocsText());
		expect(family).not.toContain('only after move day is done');
		expect(family).not.toContain('until it happens');
	});

	it('docs/moving-hosts.md says it in its first lines: both stay up, the bridge is a plan on hold', () => {
		const top = flat(moving.split('\n').slice(0, 14).join('\n'));
		expect(top).toContain('ON HOLD');
		expect(top).toContain('keep **both addresses up**');
		expect(top).toContain('plan for later');
	});
});

// =====================================================================================================================
// The 2.4 card is how people learn about the new address. A later change (the optional first name for the Home greeting
// shipped without a version of its own) must not take it away from a phone that has not seen it yet. A phone is shown ONE
// card, the newest medium or large update it has not been through, so a newer card would hide this one, and a version
// bump of any size would make a phone that has data but never recorded a version (last opened before 2.2) skip it. Both
// are tested here against the real changelog and the real saved-version code.
describe('a phone that has not seen 2.4 still gets the 2.4 announcement', () => {
	/** A phone with saved settings and a first name for the Home greeting (its own saved item, never part of the settings). */
	const named = {
		'spartan.settings': JSON.stringify({ grade: 'highSchool', nav: 'top' }),
		'spartan.name': 'Maya'
	};
	/** In-memory localStorage. @param {Record<string, string>} seed */
	function memoryStorage(seed) {
		const m = new Map(Object.entries(seed));
		return {
			/** @param {string} k */ getItem: (k) => (m.has(k) ? m.get(k) : null),
			/** @param {string} k @param {string} v */ setItem: (k, v) => void m.set(k, String(v)),
			/** @param {string} k */ removeItem: (k) => void m.delete(k),
			/** @param {string} k */ peek: (k) => m.get(k) ?? null
		};
	}
	/** A cold start with the real saved-version code. @param {Record<string, string>} seed */
	async function boot(seed) {
		vi.resetModules();
		const store = memoryStorage(seed);
		vi.stubGlobal('localStorage', store);
		return { ...(await import('../state/whatsnew.svelte.js')), store };
	}
	afterEach(() => vi.unstubAllGlobals());

	it('the running version is still 2.4, and nothing newer than 2.4 has a card that would hide it', () => {
		expect(APP_VERSION).toBe('2.4');
		const newer = CHANGELOG.filter((e) => compareVersions(e.v, '2.4') > 0);
		expect(
			newer.filter((e) => hasCard(e)).map((e) => e.v),
			'A newer medium or large entry would be the only card a phone is shown, and the new-address card in 2.4 would never appear on a phone that last saw 2.3 or earlier. Read docs/release-notes.md first.'
		).toEqual([]);
		expect(
			newer,
			'Nothing newer than 2.4 may be added until the 2.4 card has done its job (docs/release-notes.md says when); then delete or relax this test.'
		).toEqual([]);
	});

	it('2.4 is the newest card, and it is the one that names the new address', () => {
		const cards = CHANGELOG.filter((e) => hasCard(e));
		expect(cards[0]).toBe(note);
		const said = flat(
			[note?.headline, ...highlights.flatMap((h) => [h.title, h.text]), ...items].join(' ')
		);
		expect(said).toContain(NEW_ADDRESS);
	});

	it.each(['2.3', '2.2', '2.1', '2.0', '1.4'])(
		'a phone whose last seen version is %s is shown the 2.4 card, by the pure rule',
		(seen) => {
			const d = decideWhatsNew({
				seen,
				hasData: true,
				current: APP_VERSION,
				changelog: CHANGELOG
			});
			expect(d.entry?.v).toBe('2.4');
			expect(d.record).toBeNull(); // the old record stays until the card is dismissed
		}
	);

	it('and by the real code at startup, with a saved first name on the phone: the card is the 2.4 one, it is due, and dismissing it records 2.4', async () => {
		const { planWhatsNew, isWhatsNewDue, markWhatsNewSeen, whatsNew, store } = await boot({
			...named,
			'spartan.seen': '2.3'
		});
		planWhatsNew();
		expect(whatsNew.entry?.v).toBe('2.4');
		expect(whatsNew.entry?.headline).toBe('Spartan Go 2.4');
		expect(flat(JSON.stringify(whatsNew.entry))).toContain(NEW_ADDRESS);
		expect(store.peek('spartan.seen')).toBe('2.3'); // still the old record: not skipped
		expect(isWhatsNewDue()).toBe(true);
		markWhatsNewSeen();
		expect(store.peek('spartan.seen')).toBe(APP_VERSION);
		expect(whatsNew.entry).toBeNull();
	});

	it('the same for a phone with data that never recorded a version (last opened before 2.2): it gets the 2.4 card, not a silent skip', async () => {
		const { planWhatsNew, whatsNew, store } = await boot({ ...named });
		planWhatsNew();
		expect(whatsNew.entry?.v).toBe('2.4');
		expect(store.peek('spartan.seen')).toBeNull();
	});

	it('a phone that already saw 2.4 is not shown it again, and a brand-new phone is not shown it at all', async () => {
		const seen = await boot({ ...named, 'spartan.seen': '2.4' });
		seen.planWhatsNew();
		expect(seen.whatsNew.entry).toBeNull();
		expect(seen.store.peek('spartan.seen')).toBe('2.4');
		const fresh = await boot({});
		fresh.planWhatsNew();
		expect(fresh.whatsNew.entry).toBeNull();
		expect(fresh.store.peek('spartan.seen')).toBe(APP_VERSION);
	});

	it('the 2.4 note says nothing about the first name: it is a setting a student finds in Settings, and the note is the record of the day it shipped', () => {
		expect(spoken.toLowerCase()).not.toMatch(/\bgreeting\b|your name|first name/);
	});

	it('a share link made on a phone with a name carries what the 2.4 note says and no name', async () => {
		vi.resetModules();
		vi.stubGlobal(
			'localStorage',
			memoryStorage({
				'spartan.settings': JSON.stringify({ grade: 'middleSchool', nav: 'side' }),
				'spartan.name': 'Maya',
				'spartan.names': JSON.stringify({ PERIOD_1: 'Spanish 3' })
			})
		);
		const { buildShareLink } = await import('../state/settings.svelte.js');
		const link = buildShareLink(`https://${OLD_ADDRESS}`, '/');
		const code = decodeURIComponent(link.split('#import=')[1]);
		const payload = JSON.parse(decodeURIComponent(escape(atob(code))));
		expect(Object.keys(payload).sort()).toEqual(['m', 'n', 's']);
		expect(payload.s).toMatchObject({ grade: 'middleSchool', nav: 'side' });
		expect(payload.s).not.toHaveProperty('name');
		expect(payload.s).not.toHaveProperty('shareStats');
		expect(JSON.stringify(payload)).not.toContain('Maya');
	});
});

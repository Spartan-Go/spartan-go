/**
 * The Home greeting: a student who typed a first name in Settings is greeted by it ("Good morning, Maya"), and every
 * other student's Home is exactly what it was. The real Stage is server-rendered here (svelte/server, no DOM) and the
 * markup is read back, so what is pinned is what a browser and a screen reader are given. The stylesheet is read as text
 * for the rules that keep the line quiet and in place. Real-Chrome measurements (the hero does not move, long names,
 * both navs, dark, a wallpaper) are in scripts/layout-smoke.mjs.
 * Invented names only.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { render } from 'svelte/server';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import Stage from '../components/Stage.svelte';
import { setYourName, yourName } from '../state/yourName.svelte.js';
import { partsInTZ } from '../schedule/time.js';
import { stageModel, greeting } from '../schedule/home.js';

const root = path.resolve(import.meta.dirname, '../../..');
const read = (/** @type {string} */ rel) => readFileSync(path.join(root, rel), 'utf8');
const stageSource = read('src/lib/components/Stage.svelte');
const stageCss = (/<style>([\s\S]*)<\/style>/.exec(stageSource)?.[1] ?? '').replace(
	/\/\*[\s\S]*?\*\//g,
	''
);

/** Home at an instant, rendered. @param {string} iso */
function home(iso) {
	const p = partsInTZ(new Date(iso));
	const body = render(Stage, {
		props: { M: stageModel(p), today: { y: p.y, m: p.m, d: p.d } }
	}).body;
	return body;
}
/** The text a person reads, with the tags gone. @param {string} html */
const text = (html) =>
	html
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<[^>]*>/g, ' ')
		.replace(/&nbsp;/g, '\u{a0}')
		.replace(/&middot;/g, '·')
		.replace(/[ \t\n\r]+/g, ' ');
const count = (/** @type {string} */ hay, /** @type {string} */ needle) =>
	hay.split(needle).length - 1;
/** The caption line (greeting, date, day type) and the hello line, as markup. @param {string} html */
const eyebrow = (html) =>
	/<div class="stage-eyebrow[^"]*">([\s\S]*?)<span class="stage-type/.exec(html)?.[1] ?? '';

const MORNING = '2026-11-16T10:50:00-08:00'; // a Monday, Period 3, school time

// StageClock reads the page's theme when it starts, and there is no page here.
vi.stubGlobal('document', { documentElement: { dataset: {} } });

afterAll(() => vi.unstubAllGlobals());
beforeEach(() => setYourName(''));
afterEach(() => {
	setYourName('');
	vi.unstubAllEnvs();
});

describe('with no name, Home is what it was', () => {
	it('has no hello line, and the caption is the greeting, the date and the day type, as before', () => {
		const html = home(MORNING);
		expect(html).not.toContain('stage-hello');
		const caption = text(eyebrow(html));
		expect(caption.trim()).toBe('Good morning\u{a0}· Monday, November 16');
		expect(text(html)).toContain('Good morning\u{a0}· Monday, November 16 Regular');
		expect(count(html, 'Good morning')).toBe(1);
	});

	it('is the same markup whatever empty or broken value is saved: nothing, spaces, hidden characters, a number, an object', () => {
		const plain = home(MORNING);
		for (const raw of [
			undefined,
			'',
			'   ',
			'\u{200b}\u{202e}',
			12345,
			{ first: 'Maya' },
			['Maya'],
			null,
			true
		]) {
			setYourName('');
			// a value that could only come from a saved file written by something else
			if (raw !== undefined) /** @type {Record<string, unknown>} */ (yourName).value = raw;
			expect(home(MORNING), JSON.stringify(raw)).toBe(plain);
		}
	});

	it('the caption keeps its balanced first span, with the greeting still before the date', () => {
		expect(stageSource).toContain('{greeting(M.p.hour)}&nbsp;&middot;');
		expect(stageCss).toMatch(/\.stage-eyebrow > span:first-child\s*\{\s*text-wrap: balance;/);
	});
});

describe('with a name', () => {
	it('says hello once, by the name, on its own line above the caption', () => {
		setYourName('Maya');
		const html = home(MORNING);
		expect(html).toMatch(/<p class="stage-hello[^"]*">Good morning, <bdi>Maya<\/bdi><\/p>/);
		expect(text(html)).toContain('Good morning, Maya');
		// the hello comes first inside the caption, then the date, then the day type
		const caption = html.slice(html.indexOf('<div class="stage-eyebrow'));
		expect(caption.indexOf('stage-hello')).toBeLessThan(caption.indexOf('Monday, November 16'));
		expect(caption.indexOf('Monday, November 16')).toBeLessThan(caption.indexOf('stage-type'));
	});

	it('says the greeting once and not twice: the caption keeps only the date and the day type, so a screen reader reads one', () => {
		setYourName('Maya');
		const html = home(MORNING);
		expect(count(html, 'Good morning')).toBe(1);
		expect(count(html, 'Good afternoon') + count(html, 'Good evening')).toBe(0);
		expect(text(eyebrow(html))).toContain('Monday, November 16');
		expect(text(html)).not.toMatch(/Good morning ·|Good morning\u{a0}·/u);
		expect(html).not.toContain('aria-live');
	});

	it('is real text (not an image, not a background) and nothing hides it from a screen reader', () => {
		setYourName('Maya');
		const hello = /<p class="stage-hello[^"]*">[\s\S]*?<\/p>/.exec(home(MORNING))?.[0] ?? '';
		expect(hello).not.toMatch(/<img|<svg|<canvas|aria-hidden|role="presentation"/);
		expect(stageCss).not.toMatch(/\.stage-hello[^{]*\{[^}]*(background|content:|url\()/);
	});

	it('the name is shown as text and never as markup', () => {
		setYourName('<b>Maya</b>');
		const html = home(MORNING);
		expect(html).toContain('&lt;b>Maya&lt;/b>'); // a "<" is escaped, so it cannot open a tag
		expect(html).not.toContain('<b>Maya</b>');
		expect(stageSource).not.toMatch(/\{@html/);
	});

	it('shows the name cleaned and cut at 20 characters, even if what is saved is not', () => {
		/** @type {Record<string, unknown>} */ (yourName).value =
			'  Maya\u{200b} \u{202e} Jones  '.padEnd(80, 'x');
		const hello = /<bdi>([^<]*)<\/bdi>/.exec(home(MORNING))?.[1] ?? '';
		expect(Array.from(hello).length).toBeLessThanOrEqual(20);
		expect(hello.startsWith('Maya Jones')).toBe(true);
		expect(hello).not.toMatch(/[\u{200b}\u{202e}]/u);
	});

	it('an emoji and a right-to-left name are drawn as they are, each isolated from the greeting around it', () => {
		for (const n of ['Maya \u{1F600}', 'نور', 'דנה']) {
			setYourName(n);
			expect(home(MORNING)).toContain(`<bdi>${n}</bdi>`);
		}
	});

	it('is also there when the day is over or off, and is never part of the model Ask and the briefing read', () => {
		setYourName('Maya');
		for (const iso of ['2026-11-16T20:10:00-08:00', '2026-11-14T10:00:00-08:00']) {
			expect(text(home(iso))).toContain(`${greeting(partsInTZ(new Date(iso)).hour)}, Maya`);
		}
		const M = stageModel(partsInTZ(new Date(MORNING)));
		expect(JSON.stringify(M)).not.toContain('Maya');
	});
});

describe("the greeting follows the SCHOOL's clock, not the phone's", () => {
	// School time is America/Los_Angeles (data.js, time.js partsInTZ). November is Pacific Standard Time (UTC-8).
	const CASES = [
		['2026-11-16T00:00:00-08:00', 'Good morning'],
		['2026-11-16T05:00:00-08:00', 'Good morning'],
		['2026-11-16T11:59:59-08:00', 'Good morning'],
		['2026-11-16T12:00:00-08:00', 'Good afternoon'],
		['2026-11-16T17:59:59-08:00', 'Good afternoon'],
		['2026-11-16T18:00:00-08:00', 'Good evening'],
		['2026-11-16T23:59:00-08:00', 'Good evening']
	];
	it.each(CASES)('at %s school time it says %s', (iso, word) => {
		setYourName('Maya');
		expect(text(home(iso))).toContain(`${word}, Maya`);
	});

	it('whatever the zone of the phone: 7:30 PM at school is evening although it is already the next morning in UTC and Tokyo', () => {
		const instant = '2026-11-17T03:30:00Z'; // 19:30 on Monday in Los Angeles, 12:30 in Tokyo, 03:30 in UTC
		for (const zone of ['UTC', 'Asia/Tokyo', 'America/New_York', 'Pacific/Auckland']) {
			vi.stubEnv('TZ', zone);
			setYourName('Maya');
			expect(text(home(instant)), zone).toContain('Good evening, Maya');
		}
	});

	it('and 11:00 AM at school is morning although it is evening in UTC', () => {
		vi.stubEnv('TZ', 'UTC');
		setYourName('Maya');
		expect(text(home('2026-11-16T19:00:00Z'))).toContain('Good morning, Maya'); // 11:00 in Los Angeles
	});

	it('uses the same greeting() the caption always used, with the hour of the school clock', () => {
		expect(stageSource).toMatch(/\{greeting\(M\.p\.hour\)\}, <bdi>\{name\}<\/bdi>/);
		expect(stageSource).not.toMatch(/getHours|toLocale(Time)?String|Intl\.DateTimeFormat/);
	});
});

describe('the line is quiet, one line high and in place (the numbers are measured in a real Chrome by layout-smoke)', () => {
	/** @param {string} sel */
	const rule = (sel) => {
		const m = new RegExp(`(?:^|\\})\\s*${sel.replace(/[.+]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm').exec(
			stageCss
		);
		return m?.[1] ?? '';
	};

	it('never wraps, and a name too wide for the card ends in an ellipsis', () => {
		const r = rule('.stage-hello');
		expect(r).toMatch(/white-space:\s*nowrap;/);
		expect(r).toMatch(/overflow:\s*hidden;/);
		expect(r).toMatch(/text-overflow:\s*ellipsis;/);
	});

	it('takes the whole row at the top of the caption, so the date and the day type wrap under it', () => {
		expect(rule('.stage-hello')).toMatch(/flex:\s*0 0 100%;/);
	});

	it('is sentence case, lighter than the caption, in the primary ink the caption has', () => {
		const r = rule('.stage-hello');
		expect(r).toMatch(/text-transform:\s*none;/);
		expect(r).toMatch(/letter-spacing:\s*normal;/);
		expect(r).toMatch(/font-weight:\s*var\(--fw-small\);/);
		expect(r).toMatch(/font-size:\s*var\(--type-secondary\);/);
		expect(r).not.toMatch(/color:/); // inherits the caption's --text-primary (4.34:1 for secondary under the capsule)
	});

	it('has no animation or transition of its own, so reduced motion has nothing to turn off', () => {
		expect(rule('.stage-hello')).not.toMatch(
			/\banimation\b|\btransition\b|(?<!text-)\btransform\b/
		);
		expect(stageCss).not.toMatch(/\.stage-hello[^{]*\{[^}]*(animation|transition)/);
	});

	it('the date, now second, still splits into two even lines', () => {
		expect(rule('.stage-hello + span')).toMatch(/text-wrap:\s*balance;/);
	});

	it('keeps the order eyebrow, state, title, meta and the three-block wallpaper markup (pinned in layout.spec.js)', () => {
		const head = stageSource.slice(
			stageSource.indexOf('{#snippet head()}'),
			stageSource.indexOf('{/snippet}')
		);
		expect(head.indexOf('stage-eyebrow')).toBeLessThan(head.indexOf('stage-state'));
		expect(head.indexOf('stage-hello')).toBeGreaterThan(head.indexOf('stage-eyebrow'));
		expect(head.indexOf('stage-hello')).toBeLessThan(head.indexOf('stage-state'));
	});
});

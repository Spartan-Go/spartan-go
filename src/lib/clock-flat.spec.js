/**
 * The flat-ground glass digits (the Home clock with no wallpaper) are tokens, and the tokens are the design: this reads
 * the real src/app.css, so a token that goes missing from one theme, or a value that drops under the contrast the
 * recipe was chosen for, fails here and not on the owner's phone. The pixel-level proof (the digits as drawn, measured
 * against the ground in a real Chrome, light and dark) is scripts/clock-smoke.mjs.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseColor } from './tokens.js';
import { relLum, contrastOf } from './legibility.js';
import { GLASS_MIN_PX, GLASS_MAX_PX } from './clock-style.js';

const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8')
	// comments hold braces and token names in prose
	.replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * The declarations of one rule, by its exact selector text (the first match). Rules in this file do not nest except
 * for @media, which is handled by asking for the block inside it.
 * @param {string} source @param {string} selector
 * @returns {Record<string, string>}
 */
function block(source, selector) {
	const at = source.indexOf(selector + ' {');
	if (at < 0) throw new Error('no rule ' + selector);
	let depth = 0;
	let i = source.indexOf('{', at);
	const start = i + 1;
	for (; i < source.length; i++) {
		if (source[i] === '{') depth++;
		else if (source[i] === '}' && --depth === 0) break;
	}
	/** @type {Record<string, string>} */
	const d = {};
	for (const m of source.slice(start, i).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g))
		d[m[1]] = m[2].trim();
	return d;
}

const light = block(css, ':root');
const dark = block(css, ":root[data-theme$='dark']");
// the same dark tokens, mirrored under the media query for the no-script case
const media = block(
	css.slice(css.indexOf('@media (prefers-color-scheme: dark) {\n\t:root:not')),
	":root:not([data-theme='light'])"
);

/** Tokens whose value changes with the theme: each must be set in the light block AND in both dark blocks. */
const THEMED = [
	'--clock-flat-wash',
	'--clock-flat-wash-tail',
	'--clock-flat-hi',
	'--clock-flat-lo',
	'--clock-flat-rim',
	'--clock-flat-shadow'
];
/** Tokens that are the same in both themes: set once in :root, so both themes have them. */
const SHARED = [
	'--clock-flat-bevel',
	'--clock-flat-lift',
	'--clock-flat-lift-blur',
	'--clock-glass-min',
	'--glass-chip-pad'
];

describe('the flat-ground clock tokens exist in both themes', () => {
	it('every themed token is set in the light block, the dark block and the no-script dark block', () => {
		for (const t of THEMED) {
			expect(light[t], 'light ' + t).toBeTruthy();
			expect(dark[t], 'dark ' + t).toBeTruthy();
			expect(media[t], 'no-script dark ' + t).toBeTruthy();
		}
	});
	it('the two dark blocks agree (the media copy is kept identical)', () => {
		for (const t of THEMED) expect(media[t]).toBe(dark[t]);
	});
	it('the themes really differ where they should: smoke over the light ground, milk over the dark', () => {
		for (const t of THEMED) expect(dark[t]).not.toBe(light[t]);
		expect(parseColor(light['--clock-flat-wash'])).toMatchObject({ r: 0, g: 0, b: 0 });
		expect(parseColor(dark['--clock-flat-wash'])).toMatchObject({ r: 255, g: 255, b: 255 });
	});
	it('the shared tokens are set once in :root', () => {
		for (const t of SHARED) {
			expect(light[t], t).toBeTruthy();
			expect(dark[t], 'not redefined in dark: ' + t).toBeUndefined();
		}
	});
	it('every --clock-flat-* the rules use is a token that is declared', () => {
		const used = new Set([...css.matchAll(/var\((--clock-flat-[\w-]+)/g)].map((m) => m[1]));
		expect(used.size).toBeGreaterThan(5);
		for (const t of used) expect(light[t] ?? dark[t], 'declared: ' + t).toBeTruthy();
	});
	it('the flat rules hold no raw colour and no raw size: every value is a token', () => {
		const rules = [...css.matchAll(/([^{}]*data-clock-ground='flat'[^{}]*)\{([^}]*)\}/g)];
		expect(rules.length).toBeGreaterThanOrEqual(3);
		for (const [, sel, body] of rules) {
			expect(body, sel).not.toMatch(/#[0-9a-f]{3,8}\b/i);
			expect(body, sel).not.toMatch(/rgba?\(/i);
			// lengths: 0 and calc() of tokens only
			expect(body.replace(/var\([^)]*\)/g, ''), sel).not.toMatch(/\b\d+(\.\d+)?px\b/);
		}
	});
});

/** Source-over: `top` (r, g, b, a) on an opaque `bottom`. @param {{ r: number, g: number, b: number, a: number }} top @param {{ r: number, g: number, b: number }} bottom */
const over = (top, bottom) => ({
	r: top.r * top.a + bottom.r * (1 - top.a),
	g: top.g * top.a + bottom.g * (1 - top.a),
	b: top.b * top.a + bottom.b * (1 - top.a)
});
const lum = (/** @type {{ r: number, g: number, b: number }} */ c) => relLum(c.r, c.g, c.b);

/**
 * What the eye sees as the body of a digit: its wash (a translucent text colour) over the HIGHLIGHT copy behind it
 * (a text-shadow, opaque). That composite, against the ground, is the contrast of the digit.
 * @param {Record<string, string>} theme
 */
function body(theme) {
	const ground = /** @type {any} */ (parseColor(theme['--bg']));
	const hi = /** @type {any} */ (parseColor(theme['--clock-flat-hi']));
	const w = /** @type {any} */ (parseColor(theme['--clock-flat-wash']));
	return {
		ground,
		hi,
		main: over(w, hi),
		tailBody: over(/** @type {any} */ (parseColor(theme['--clock-flat-wash-tail'])), hi)
	};
}

describe('the flat-ground digits reach their contrast, from the tokens', () => {
	for (const [name, theme] of /** @type {[string, Record<string, string>][]} */ ([
		['light', { ...light }],
		['dark', { ...light, ...dark }]
	])) {
		it(`${name}: the main digits hold at least 4.5:1 on the ground, the tail at least 3:1`, () => {
			const b = body(theme);
			expect(contrastOf(lum(b.main), lum(b.ground))).toBeGreaterThanOrEqual(4.5);
			expect(contrastOf(lum(b.tailBody), lum(b.ground))).toBeGreaterThanOrEqual(3);
		});
		it(`${name}: the tail is lighter than the main digits, never the other way`, () => {
			const b = body(theme);
			const m = contrastOf(lum(b.main), lum(b.ground));
			const t = contrastOf(lum(b.tailBody), lum(b.ground));
			expect(t).toBeLessThan(m);
		});
		it(`${name}: the lit edge, the shade and the rim each differ from the ground and from each other (it reads as glass)`, () => {
			const ground = /** @type {any} */ (parseColor(theme['--bg']));
			const hi = /** @type {any} */ (parseColor(theme['--clock-flat-hi']));
			const lo = /** @type {any} */ (parseColor(theme['--clock-flat-lo']));
			const rim = /** @type {any} */ (parseColor(theme['--clock-flat-rim']));
			const cr = (/** @type {any} */ a, /** @type {any} */ b) => contrastOf(lum(a), lum(b));
			// each copy is opaque: a translucent one would show the other copies through it
			for (const c of [hi, lo, rim]) expect(c.a).toBe(1);
			expect(cr(hi, ground)).toBeGreaterThan(1.3);
			// the shade is the dark line just outside the lower edge: in dark it is darker than a dark ground, so its
			// ratio to the ground is small by nature, but it is a visible step
			expect(cr(lo, ground)).toBeGreaterThan(1.1);
			expect(cr(hi, lo)).toBeGreaterThan(1.3);
		});
	}
	it('the ground the numbers are for is the page ground (a changed ground needs new numbers)', () => {
		expect(parseColor(light['--bg'])).toEqual({ r: 245, g: 245, b: 247, a: 1 });
		expect(parseColor(dark['--bg'])).toEqual({ r: 28, g: 28, b: 30, a: 1 });
	});
});

// ---- the rules, read as text (whitespace collapsed, so the formatter may wrap a selector)
const flat = css.replace(/\s+/g, ' ');
/** The declarations of one rule, by its exact selector text (the first match), as one string. @param {string} selector */
function ruleBody(selector) {
	const at = flat.indexOf(selector + ' {');
	if (at < 0) throw new Error('no rule ' + selector);
	return flat.slice(flat.indexOf('{', at) + 1, flat.indexOf('}', at)).trim();
}
const FLAT_GLASS = ".stage-clock[data-clock-style='glass'][data-clock-ground='flat']";

describe('the last minute never takes the flat-ground tail under 3:1', () => {
	// glass/text: "Large text needs 3:1". The tail is lighter than the digits (3.62 and 3.97 at rest), and the last minute's
	// breathing (stageBreathe, 1 to 0.72) took it to 2.65 and 2.63 as drawn. Whatever the keyframes do, the lowest the tail
	// reaches while it runs must hold 3:1; today the answer is that it does not run on this look.
	const tailRule = ruleBody(FLAT_GLASS + ".urgent [data-part='tail']");
	const animates = !/\banimation:\s*none\b/.test(tailRule);
	const trough = Number(
		/** @type {RegExpMatchArray} */ (
			flat.match(/@keyframes stageBreathe \{[^@]*?50% \{ opacity: ([\d.]+)/)
		)[1]
	);
	for (const [name, theme] of /** @type {[string, Record<string, string>][]} */ ([
		['light', { ...light }],
		['dark', { ...light, ...dark }]
	])) {
		it(`${name}: at the lowest point of whatever animates the tail, it holds at least 3:1`, () => {
			const b = body(theme);
			const lowest = animates ? over({ ...b.tailBody, a: trough }, b.ground) : b.tailBody;
			expect(contrastOf(lum(lowest), lum(b.ground))).toBeGreaterThanOrEqual(3);
		});
	}
	it('the breathing keyframe is still the one this guards (a trough, so a change to it is seen here)', () => {
		expect(trough).toBeGreaterThan(0);
		expect(trough).toBeLessThan(1);
	});
	it('the still tail is scoped to the flat glass look, so the other looks keep their breathing', () => {
		expect(tailRule).toMatch(/animation:\s*none/);
		expect(ruleBody(".stage-clock.urgent [data-part='tail']")).toMatch(/stageBreathe/);
	});
});

describe("the flat-ground clock is the size the solid digits had, at least the design system's 96px", () => {
	/** The --font-size-clock hero for a viewport width: clamp(min, vw, max), read from the token. @param {number} vw */
	const hero = (vw) => {
		const m = /** @type {RegExpMatchArray} */ (
			(light['--font-size-clock'] ?? '').match(/clamp\((\d+)px, ([\d.]+)vw, (\d+)px\)/)
		);
		return Math.min(Number(m[3]), Math.max(Number(m[1]), (Number(m[2]) / 100) * vw));
	};
	/** The used size for a column that fits `fit` px: the rule's min(fit, max(--clock-glass-min, hero)). */
	const used = (/** @type {number} */ fit, /** @type {number} */ vw) =>
		Math.min(fit, Math.max(GLASS_MIN_PX, hero(vw)));
	it('the rule is min(the column fit, max(the glass minimum, the hero))', () => {
		const r = ruleBody(FLAT_GLASS);
		expect(r).toContain('font-size: min(');
		expect(r).toContain('var(--clock-fit-glass, var(--clock-glass-min))');
		expect(r).toContain('max(var(--clock-glass-min), var(--font-size-clock))');
	});
	it('--clock-glass-min is the GLASS_MIN_PX the script chooses the look with', () => {
		expect(light['--clock-glass-min']).toBe(GLASS_MIN_PX + 'px');
		expect(css).not.toMatch(/var\(--clock-fit-glass, \d+px\)/);
	});
	it('a phone and a tablet get the 96px minimum, not the full-column hero a photo gets', () => {
		expect(used(115, 390)).toBe(96); // a 390 phone fits 115px; the solid hero was 64px
		expect(used(150, 768)).toBe(96); // a tablet fits 150px; the solid hero was 84.5px
		expect(used(104, 360)).toBe(96);
	});
	it('a desktop is the size the solid digits had', () => {
		expect(used(GLASS_MAX_PX, 1440)).toBe(136);
		expect(used(GLASS_MAX_PX, 1280)).toBe(136);
		expect(used(GLASS_MAX_PX, 1024)).toBeCloseTo(112.64, 2);
	});
	it('never more than the column fits, and never under 96px when glass is chosen at all', () => {
		for (const vw of [320, 360, 390, 430, 768, 1024, 1280, 1440, 1920])
			for (const fit of [GLASS_MIN_PX, 100, 115, 130, GLASS_MAX_PX]) {
				const px = used(fit, vw);
				expect(px).toBeLessThanOrEqual(fit);
				expect(px).toBeGreaterThanOrEqual(GLASS_MIN_PX);
			}
	});
	it('the photo ground keeps the full-column size (its rule is not the flat one)', () => {
		expect(ruleBody(".stage-clock[data-clock-style='glass']")).toContain(
			'font-size: var(--clock-fit-glass, var(--clock-glass-min))'
		);
	});
});

describe('a Regular glass label chip follows glass/chips, wherever it is', () => {
	it('.glass.plate-chip is 7px 14px with no shadow of its own (the Home label and the Settings captions)', () => {
		const r = ruleBody('.glass.plate-chip');
		expect(r).toContain('padding: var(--glass-chip-pad)');
		expect(r).toMatch(/box-shadow:\s*none/);
		expect(light['--glass-chip-pad']).toBe('7px 14px');
	});
	it('the clock label adds only its type, so there is one source for the chip padding and shadow', () => {
		const r = ruleBody('.stage-clock-label.glass.plate-chip');
		expect(r).not.toMatch(/padding|box-shadow/);
		expect(r).toContain('font-size: var(--font-size-xs)');
		expect(r).toContain('font-weight: var(--fw-tap)');
	});
	it('the old clock-only chip token is gone', () => {
		expect(css).not.toContain('--clock-label-pad');
	});
});

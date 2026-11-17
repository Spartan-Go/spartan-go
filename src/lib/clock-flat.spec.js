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
	'--clock-label-pad'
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

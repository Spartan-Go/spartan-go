/**
 * The Home countdown with no wallpaper is PLAIN TWO-TONE INK, as it was on Nov 16 (c9c1260): the first unit ("1d", "27",
 * "1h") in the primary ink and the unit after it ("19h", "min", "05m") in the secondary ink, both the same size, with no
 * glass, gradient, rim or shadow. These are the numbers and the rules that make it so. It reads the real src/app.css, so
 * a token that goes missing, a grey that drops under the contrast it was chosen for, or a gradient, rim or shadow that
 * creeps back onto the flat ground fails here and not on the owner's phone. (It replaces the pins of the tinted flat
 * glass the owner called grey and broken: docs/design-deviations.md, D4.) The pixel-level proof (the inks as drawn in a
 * real Chrome, light and dark, every size, and that they are plain) is scripts/clock-smoke.mjs; the sizes at every width
 * are there too.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseColor } from './tokens.js';
import { relLum, contrastOf } from './legibility.js';
import { GLASS_MIN_PX, GLASS_MAX_PX } from './clock-style.js';

const raw = readFileSync(new URL('../app.css', import.meta.url), 'utf8');
// comments hold braces and token names in prose
const css = raw.replace(/\/\*[\s\S]*?\*\//g, '');
const flat = css.replace(/\s+/g, ' ');

/**
 * The custom properties of one rule, by its exact selector text (the first match).
 * @param {string} source @param {string} selector
 * @returns {Record<string, string>}
 */
function tokensOf(source, selector) {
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
const light = tokensOf(css, ':root');
const dark = tokensOf(css, ":root[data-theme$='dark']");
// the same dark tokens, mirrored under the media query for the no-script case
const media = tokensOf(
	css.slice(css.indexOf('@media (prefers-color-scheme: dark) {\n\t:root:not')),
	":root:not([data-theme='light'])"
);

/** The declarations of one rule as one string (whitespace collapsed), by its exact selector text (the first match). @param {string} selector */
function ruleBody(selector) {
	const at = flat.indexOf(selector + ' {');
	if (at < 0) throw new Error('no rule ' + selector);
	return flat.slice(flat.indexOf('{', at) + 1, flat.indexOf('}', at)).trim();
}

/** Every top-level and nested rule of the file as { sel, body }, whatever at-rule it sits in. */
const rules = [...flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
	sel: m[1].trim(),
	body: m[2].trim()
}));

/** The colour of a token over an opaque ground, at an opacity (the text tokens may be translucent: rgba(0, 0, 0, 0.92)). */
function over(
	/** @type {string} */ token,
	/** @type {Record<string, string>} */ theme,
	/** @type {number} */ opacity = 1
) {
	const c = /** @type {any} */ (parseColor(theme[token]));
	const g = /** @type {any} */ (parseColor(theme['--bg']));
	const a = c.a * opacity;
	const mix = (/** @type {number} */ x, /** @type {number} */ y) => x * a + y * (1 - a);
	return relLum(mix(c.r, g.r), mix(c.g, g.g), mix(c.b, g.b));
}
const groundLum = (/** @type {Record<string, string>} */ theme) => {
	const g = /** @type {any} */ (parseColor(theme['--bg']));
	return relLum(g.r, g.g, g.b);
};
/** The lowest opacity of the last-minute breathing (stageBreathe's trough). */
const TROUGH = Number(
	/** @type {RegExpMatchArray} */ (
		flat.match(/@keyframes stageBreathe \{[^@]*?50% \{ opacity: ([\d.]+)/)
	)[1]
);

describe('the tinted glass of the flat ground is gone', () => {
	it('no --clock-flat-* token, in any theme', () => {
		expect(css).not.toMatch(/--clock-flat-/);
		for (const t of [light, dark, media])
			expect(Object.keys(t).filter((k) => k.startsWith('--clock-flat'))).toEqual([]);
	});
	it('no rule for a glass digit on the flat ground, and none for a glass digit anywhere but over a photo', () => {
		expect(css).not.toContain("[data-clock-style='glass'][data-clock-ground='flat']");
		for (const r of rules)
			if (/data-clock-style='glass'\]/.test(r.sel) && /\.stage-clock/.test(r.sel))
				expect(r.sel, 'a glass rule that is not for the photo or for every glass look').toMatch(
					/data-clock-ground='photo'|^\.stage-clock\[data-clock-style='glass'\]( \.glyph\[data-rolling\]( \.g)?)?$/
				);
	});
	it('the flat ground has one look: the script chooses solid for it (clock-style.js) whatever it knows', () => {
		const src = readFileSync(new URL('./clock-style.js', import.meta.url), 'utf8');
		expect(src).toMatch(/if \(!hasWallpaper\) return 'solid';/);
	});
});

describe('the two inks are legible, from the tokens', () => {
	for (const [name, theme] of /** @type {[string, Record<string, string>][]} */ ([
		['light', light],
		['dark', dark]
	])) {
		it(`${name}: the first unit (--text-primary) holds at least 7:1 on the ground`, () => {
			expect(contrastOf(over('--text-primary', theme), groundLum(theme))).toBeGreaterThanOrEqual(7);
		});
		it(`${name}: the next unit (--text-secondary) holds at least 4.5:1 on the ground at rest (the lighter grey is still body-text legible)`, () => {
			expect(contrastOf(over('--text-secondary', theme), groundLum(theme))).toBeGreaterThanOrEqual(
				4.5
			);
		});
		it(`${name}: the lighter ink is lighter than the first, never the other way`, () => {
			expect(over('--text-secondary', theme)).not.toBe(over('--text-primary', theme));
			expect(contrastOf(over('--text-primary', theme), groundLum(theme))).toBeGreaterThan(
				contrastOf(over('--text-secondary', theme), groundLum(theme))
			);
		});
		it(`${name}: at the lowest point of the last minute's breathing the tail still holds 3:1 (large text)`, () => {
			expect(
				contrastOf(over('--text-secondary', theme, TROUGH), groundLum(theme))
			).toBeGreaterThanOrEqual(3);
		});
		it(`${name}: the last minute's digits (the accent text) hold at least 3:1, large text`, () => {
			// the default accent; a picked one is clamped by app.css (the oklch rules under --accent-text)
			const accent = /** @type {any} */ (parseColor(theme['--accent']));
			expect(
				contrastOf(relLum(accent.r, accent.g, accent.b), groundLum(theme))
			).toBeGreaterThanOrEqual(3);
		});
	}
	it('the breathing keyframe is still the one this guards (a trough, so a change to it is seen here)', () => {
		expect(TROUGH).toBeGreaterThan(0);
		expect(TROUGH).toBeLessThan(1);
	});
	it('the ground the numbers are for is the page ground (a changed ground needs new numbers)', () => {
		expect(parseColor(light['--bg'])).toEqual({ r: 245, g: 245, b: 247, a: 1 });
		expect(parseColor(dark['--bg'])).toEqual({ r: 28, g: 28, b: 30, a: 1 });
	});
});

describe('the flat ground is plain ink: no gradient, rim, shadow, glass or raw value', () => {
	// every rule that styles the clock on the flat ground: the clock's own rules for no look in particular, and the solid look
	const flatRules = rules.filter(
		(r) =>
			/\.stage-clock(?![-\w])|\.stage-time/.test(r.sel) &&
			!/'glass'|'plate'|'photo'|clock-probe|plate-chip/.test(r.sel)
	);
	it('there are rules for it', () => {
		expect(flatRules.length).toBeGreaterThanOrEqual(10);
		expect(flatRules.map((r) => r.sel)).toContain(".stage-clock[data-clock-style='solid']");
	});
	it('no rule fills text with a gradient or a clip, makes it transparent, strokes it, or shadows it; the only gradient is the roll window mask', () => {
		for (const { sel, body } of flatRules) {
			expect(body, sel).not.toMatch(
				/background-clip|text-stroke|drop-shadow|text-shadow|box-shadow|-webkit-text-fill/
			);
			expect(body, sel).not.toMatch(/color:\s*transparent/);
			expect(body, sel).not.toMatch(/\bfilter:|backdrop-filter/);
			if (/linear-gradient/.test(body)) expect(body, sel).toMatch(/mask-image/);
		}
	});
	it('every value is a token: no raw colour, no raw size, no bare font-weight', () => {
		for (const { sel, body } of flatRules) {
			expect(body, sel).not.toMatch(/#[0-9a-f]{3,8}\b/i);
			expect(body, sel).not.toMatch(/rgba?\(/i);
			expect(body.replace(/var\([^)]*\)/g, ''), sel).not.toMatch(/\b[1-9]\d*(\.\d+)?px\b/);
			expect(body, sel).not.toMatch(/font-weight:\s*(\d|bold|normal)/);
		}
	});
});

describe('the first unit is the primary ink and the unit after it the secondary ink, the same size', () => {
	it('the numerals are the hero weight in Nunito, tabular, with no colour of their own: the first unit inherits the primary ink', () => {
		const base = ruleBody('.stage-clock');
		expect(base).toContain('font-family: var(--font-display)');
		expect(base).toContain('font-weight: var(--fw-hero)');
		expect(base).toContain('font-variant-numeric: tabular-nums');
		expect(base).not.toMatch(/(^|;|\s)color:/);
		expect(ruleBody(".stage-clock[data-clock-style='solid']")).not.toMatch(/color:/);
		expect(ruleBody('body')).toContain('color: var(--text-primary)');
	});
	it('the unit after it is the secondary ink: the tail is, the gap between is not coloured, and nothing else resizes it', () => {
		expect(ruleBody(".stage-clock [data-part='tail']")).toBe('color: var(--text-secondary);');
		for (const { sel, body } of rules)
			if (/data-part='(tail|main|sep)'\]/.test(sel) && /\.stage-clock/.test(sel)) {
				expect(body, sel).not.toMatch(/font-size|font-weight|transform|scale|zoom/);
				expect(sel, 'only the tail has a rule of its own, besides the last minute').toMatch(
					/data-part='tail'\]/
				);
			}
	});
	it('both units are the same size and weight: no rule sizes a glyph by its kind or its part', () => {
		for (const { sel, body } of rules)
			if (/\.stage-clock .*(\.glyph|\.g)\b/.test(sel) && !/'glass'/.test(sel))
				expect(body, sel).not.toMatch(/font-size|font-weight|letter-spacing/);
	});
	it('the last minute turns the first unit to the accent and the tail breathes, as it always did', () => {
		expect(ruleBody('.stage-clock.urgent')).toContain('color: var(--accent-text)');
		expect(ruleBody(".stage-clock.urgent [data-part='tail']")).toContain('animation: stageBreathe');
	});
});

describe('the numerals are the size Nov 16 had: the token, never wider than the column', () => {
	/** The --font-size-clock hero for a viewport width: clamp(min, vw, max), read from the token. @param {number} vw */
	const hero = (vw) => {
		const tier =
			vw >= 1680
				? tokensOf(css.slice(css.indexOf('@media (min-width: 1680px) {')), ':root')
				: light;
		const m = /** @type {RegExpMatchArray} */ (
			(tier['--font-size-clock'] ?? '').match(/clamp\((\d+)px, ([\d.]+)vw, (\d+)px\)/)
		);
		return Math.min(Number(m[3]), Math.max(Number(m[1]), (Number(m[2]) / 100) * vw));
	};
	/** The used size for a column that fits `fit` px: the rule's min(token, fit). */
	const used = (/** @type {number} */ fit, /** @type {number} */ vw) => Math.min(fit, hero(vw));
	it('the rule is min(the token, the column fit), at every width', () => {
		expect(ruleBody(".stage-clock[data-clock-style='solid']")).toBe(
			'font-size: min(var(--font-size-clock), var(--clock-fit-glass, var(--font-size-clock)));'
		);
	});
	it('the token is the one Nov 16 had: 64px on a phone, 11vw between, 136px, and 150px from 1680', () => {
		expect(light['--font-size-clock']).toBe('clamp(64px, 11vw, 136px)');
		expect(hero(320)).toBe(64);
		expect(hero(390)).toBe(64);
		expect(hero(430)).toBe(64);
		expect(hero(768)).toBeCloseTo(84.48, 2);
		expect(hero(1280)).toBe(136);
		expect(hero(1440)).toBe(136);
		expect(hero(1920)).toBe(GLASS_MAX_PX);
		expect(hero(2560)).toBe(GLASS_MAX_PX);
	});
	it('a roomy column gives the token; a narrow one gives what it fits and never more than the token', () => {
		expect(used(GLASS_MAX_PX, 390)).toBe(64);
		expect(used(GLASS_MAX_PX, 1440)).toBe(136);
		expect(used(100, 1440)).toBe(100);
		for (const vw of [320, 360, 390, 430, 768, 1024, 1280, 1440, 1920, 2560])
			for (const fit of [40, 64, 90, 136, GLASS_MAX_PX]) {
				expect(used(fit, vw)).toBeLessThanOrEqual(fit);
				expect(used(fit, vw)).toBeLessThanOrEqual(hero(vw));
			}
	});
	it('the glass floor is not the ink numerals: they are the 64px token on a phone, which is under the 96px glass floor', () => {
		expect(hero(390)).toBeLessThan(GLASS_MIN_PX);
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
	it('--clock-glass-min is the GLASS_MIN_PX the script chooses the photo look with, set once in :root', () => {
		expect(light['--clock-glass-min']).toBe(GLASS_MIN_PX + 'px');
		expect(dark['--clock-glass-min']).toBeUndefined();
		expect(css).not.toMatch(/var\(--clock-fit-glass, \d+px\)/);
	});
});

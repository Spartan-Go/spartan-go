/**
 * The token readers (src/lib/ui/tokens.js). The cases are the exact strings the production CSS minifier writes for
 * this app's clock tokens (checked in a real `vite build`): the dev server shows `rgba(245, 245, 247, 0.14)` and
 * `780ms`, the built app shows `#f5f5f724` and `.78s`, and a reader that only knew the first spelling left every
 * wallpaper on the plate and made every digit change last under a millisecond, in production only.
 */
import { describe, it, expect } from 'vitest';
import { parseColor, parseDuration, parsePx } from './tokens.js';

describe('parseColor', () => {
	it('reads the spelling the dev server shows', () => {
		expect(parseColor('rgba(245, 245, 247, 0.14)')).toEqual({ r: 245, g: 245, b: 247, a: 0.14 });
		expect(parseColor('rgb(0 0 0 / 38%)')).toEqual({ r: 0, g: 0, b: 0, a: 0.38 });
		expect(parseColor('rgb(10, 20, 30)')).toEqual({ r: 10, g: 20, b: 30, a: 1 });
	});
	it('reads what the production minifier writes for the clock tokens', () => {
		// --wallpaper-wash (light), a 26% white (it was --clock-glass-tint), --wallpaper-wash (dark): the spellings found in build/_app/immutable/assets/*.css
		const wash = parseColor('#f5f5f724');
		expect(wash).toMatchObject({ r: 245, g: 245, b: 247 });
		expect(wash?.a).toBeCloseTo(0.14, 2);
		const tint = parseColor('#ffffff42');
		expect(tint).toMatchObject({ r: 255, g: 255, b: 255 });
		expect(tint?.a).toBeCloseTo(0.26, 2);
		const dark = parseColor('#00000061');
		expect(dark).toMatchObject({ r: 0, g: 0, b: 0 });
		expect(dark?.a).toBeCloseTo(0.38, 2);
	});
	it('reads the short and the opaque hex forms', () => {
		expect(parseColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
		expect(parseColor('#1c1c1e')).toEqual({ r: 28, g: 28, b: 30, a: 1 });
		const half = parseColor('#0008');
		expect(half).toMatchObject({ r: 0, g: 0, b: 0 });
		expect(half?.a).toBeCloseTo(0.533, 2);
	});
	it('reads color(srgb ...), which a browser can report for a computed colour', () => {
		const c = parseColor('color(srgb 0.96 0.96 0.97 / 0.14)');
		expect(c?.r).toBeCloseTo(244.8, 1);
		expect(c?.a).toBeCloseTo(0.14, 6);
		expect(parseColor('color(srgb 1 0 0)')).toEqual({ r: 255, g: 0, b: 0, a: 1 });
	});
	it('says null for anything it cannot read, so the caller takes the safe look', () => {
		for (const bad of [
			'nonsense',
			'',
			null,
			undefined,
			'transparent',
			'red',
			'oklch(0.5 0.1 200)',
			'#12',
			'#12345',
			'rgb(1 2)',
			'rgb(a b c)',
			'color(display-p3 1 0 0)'
		])
			expect(parseColor(/** @type {any} */ (bad))).toBeNull();
	});
});

describe('parseDuration', () => {
	it('reads seconds and milliseconds, in every spelling', () => {
		expect(parseDuration('780ms')).toBe(780);
		expect(parseDuration('.78s')).toBeCloseTo(780, 6); // what the minifier writes for --clock-roll-ms
		expect(parseDuration('0.78s')).toBeCloseTo(780, 6);
		expect(parseDuration('3s')).toBe(3000);
		expect(parseDuration(' 150MS ')).toBe(150);
		expect(parseDuration('1e3ms')).toBe(1000);
	});
	it('says null for anything that is not a time', () => {
		for (const bad of ['', '780', 'ms', '.78', 'fast', '12px', null, undefined])
			expect(parseDuration(/** @type {any} */ (bad))).toBeNull();
	});
	it('a roll duration read from the minified token is hundreds of ms, never under one', () => {
		expect(parseDuration('.78s') ?? 0).toBeGreaterThan(100);
	});
});

describe('parsePx', () => {
	it('reads a computed length', () => {
		expect(parsePx('24px')).toBe(24);
		expect(parsePx('.5px')).toBe(0.5);
		expect(parsePx('1.5rem')).toBeNull();
		expect(parsePx('')).toBeNull();
	});
});

/**
 * The pure parts of the Home countdown's look: its glyph cells, the sizes and style it picks, and the plate capsule's
 * width. (The minutes-only text itself is in src/lib/schedule/countdown.spec.js.)
 */
import { describe, it, expect } from 'vitest';
import { glyphCells, mainDigits, isShortCount, sizingTails, widestEm } from './clock-glyphs.js';
import {
	chooseClockStyle,
	clockGround,
	clockSizes,
	plateMinWidth,
	CLOCK_MAX_PX
} from './clock-style.js';

describe('glyph cells', () => {
	it('is one keyed cell per character, with the gap in its own slot', () => {
		expect(glyphCells('12', 'min')).toEqual([
			{ key: 'm1', ch: '1', part: 'main' },
			{ key: 'm0', ch: '2', part: 'main' },
			{ key: 'sep', ch: ' ', part: 'sep' },
			{ key: 't0', ch: 'm', part: 'tail' },
			{ key: 't1', ch: 'i', part: 'tail' },
			{ key: 't2', ch: 'n', part: 'tail' }
		]);
	});
	it('keeps the same key for the same place when a digit comes or goes', () => {
		const keys = (/** @type {string} */ m) => glyphCells(m, 'min').map((c) => c.key);
		// "10" -> "9": the units slot is still m0, the tens slot m1 simply goes away
		expect(keys('10')).toContain('m1');
		expect(keys('9')).not.toContain('m1');
		expect(glyphCells('9', 'min')[0].key).toBe('m0');
		expect(glyphCells('10', 'min')[1].key).toBe('m0');
		// "1h" -> "10h": the h stays m0
		expect(glyphCells('1h', '05m').at(1)?.key).toBe('m0');
		expect(glyphCells('10h', '05m').at(2)?.key).toBe('m0');
	});
	it('has unique keys, and is pure (the same value gives the same cells)', () => {
		const a = glyphCells('23h', '59m');
		expect(new Set(a.map((c) => c.key)).size).toBe(a.length);
		expect(glyphCells('23h', '59m')).toEqual(a);
	});
	it('only changed characters differ between two minutes', () => {
		const a = glyphCells('12', 'min');
		const b = glyphCells('11', 'min');
		const changed = a.filter((c, i) => c.ch !== b[i].ch).map((c) => c.key);
		expect(changed).toEqual(['m0']);
	});
	it('counts the digits of the main part', () => {
		expect(mainDigits('12')).toBe(2);
		expect(mainDigits('1h')).toBe(1);
		expect(mainDigits('16d')).toBe(2);
	});
	it('a second count has the same keys as a minute count, so a step between them touches only what differs', () => {
		const a = glyphCells('2', 'min');
		const b = glyphCells('59', 'sec');
		expect(b.map((c) => c.key)).toEqual(['m1', 'm0', 'sep', 't0', 't1', 't2']);
		expect(a.map((c) => c.key)).toEqual(['m0', 'sep', 't0', 't1', 't2']);
		// "10 sec" to "9 sec": the units slot stays m0, the tens slot goes; the tail is untouched
		const keys = (/** @type {string} */ m) => glyphCells(m, 'sec').map((c) => c.key);
		expect(keys('9')).toEqual(['m0', 'sep', 't0', 't1', 't2']);
		expect(keys('10')).toEqual(['m1', 'm0', 'sep', 't0', 't1', 't2']);
		// "45 sec" to "44 sec": one glyph changes
		const x = glyphCells('45', 'sec');
		const y = glyphCells('44', 'sec');
		expect(x.filter((c, i) => c.ch !== y[i].ch).map((c) => c.key)).toEqual(['m0']);
	});
});

describe('the count forms: minutes and seconds share one size and one capsule width', () => {
	it('a minute or a second count is a short count; hours and days are not', () => {
		expect(isShortCount('min')).toBe(true);
		expect(isShortCount('sec')).toBe(true);
		for (const t of ['05m', '16h', '00h', '', 'mins', 'seconds', 'MIN'])
			expect(isShortCount(t)).toBe(false);
	});
	it('the size is measured with BOTH tails for either, so the digits never change size at "2 min" to "59 sec"', () => {
		expect(sizingTails('min')).toEqual(['min', 'sec']);
		expect(sizingTails('sec')).toEqual(['min', 'sec']);
		expect(sizingTails('05m')).toEqual(['05m']);
		expect(sizingTails('16h')).toEqual(['16h']);
	});
	it('the wider tail decides, so the size is the same at "2 min" and at "59 sec"', () => {
		// A run is its digits (tabular: all one width) plus the gap plus the tail: measured per font in the browser.
		// These are Nunito 800's, in em: "min" is wider than "sec".
		const digit = 0.62;
		const gap = 0.26;
		const tailW = { min: 1.78, sec: 1.52 };
		const run = (/** @type {number} */ digits, /** @type {'min' | 'sec'} */ tail) =>
			digits * digit + gap + tailW[tail];
		/** the em width the countdown is sized from (StageClock): the widest probe, a one-digit count as two */
		const sizedFrom = (
			/** @type {number} */ digits,
			/** @type {'min' | 'sec'} */ tail,
			/** @type {boolean} */ both
		) =>
			(both ? widestEm([run(digits, 'min'), run(digits, 'sec')]) : run(digits, tail)) +
			(digits < 2 ? digit : 0);
		const px = (/** @type {number} */ em, /** @type {number} */ zoneW) =>
			clockSizes({ zoneW, emW: em, platePad: 24 }).inkPx;
		for (const zoneW of [300, 330, 350, 358, 400, 600]) {
			// both tails measured: "2 min" (one digit, held as two) and "59 sec" (two digits) are the same size
			expect(px(sizedFrom(1, 'min', true), zoneW)).toBe(px(sizedFrom(2, 'sec', true), zoneW));
			expect(px(sizedFrom(1, 'sec', true), zoneW)).toBe(px(sizedFrom(2, 'min', true), zoneW));
		}
		// measured from the tail on screen alone it is NOT: at 350 px the numerals would change size at the step
		expect(px(sizedFrom(1, 'min', false), 350)).not.toBe(px(sizedFrom(2, 'sec', false), 350));
	});
	it('widestEm: the widest, in any order, ignoring a run with no width yet', () => {
		expect(widestEm([3.4, 3.62])).toBe(3.62);
		expect(widestEm([3.62, 3.4])).toBe(3.62);
		expect(widestEm([0, 3.4])).toBe(3.4);
		expect(widestEm([NaN, 3.4, Infinity])).toBe(3.4);
		expect(widestEm([])).toBe(0);
		expect(widestEm([0, 0])).toBe(0);
	});
});

describe('sizes and style', () => {
	it('fits the digits to the zone, capped at the reference size', () => {
		expect(clockSizes({ zoneW: 700, emW: 3.5, platePad: 24 })).toEqual({
			inkPx: CLOCK_MAX_PX,
			platePx: 186
		});
		expect(clockSizes({ zoneW: 350, emW: 3.45, platePad: 24 })).toEqual({
			inkPx: 101,
			platePx: 87
		});
		expect(clockSizes({ zoneW: 0, emW: 3.5, platePad: 24 })).toEqual({ inkPx: 0, platePx: 0 });
		expect(clockSizes({ zoneW: 300, emW: 0, platePad: 24 })).toEqual({ inkPx: 0, platePx: 0 });
	});
	it('pins the biggest size the digits grow to: 150', () => {
		expect(CLOCK_MAX_PX).toBe(150);
	});
	it('with no wallpaper the digits are plain ink: the flat ground has one look', () => {
		// the owner called the tinted flat glass grey and broken and chose Nov 16's plain two-tone numerals
		expect(chooseClockStyle({ hasWallpaper: false })).toBe('solid');
	});
	it('with a wallpaper the digits are ink on the plate, whatever the photo is (no glass digits cut from it)', () => {
		// A calm photo used to get digits cut out of a copy of itself, which read at 1.8:1 to 2.1:1 on the owner's test
		// photos: grey and broken again. The look no longer depends on what is in the photo, so it can no longer be glass:
		// the function takes nothing about the photo, and extra inputs from an older caller change nothing.
		expect(chooseClockStyle({ hasWallpaper: true })).toBe('plate');
		const old = { ready: true, legible: true, glassPx: 120, noGlass: false };
		expect(chooseClockStyle({ hasWallpaper: true, ...old })).toBe('plate');
		expect(chooseClockStyle({ hasWallpaper: false, ...old })).toBe('solid');
	});
	it('the look is only ever solid or plate', () => {
		const seen = new Set([
			chooseClockStyle({ hasWallpaper: true }),
			chooseClockStyle({ hasWallpaper: false })
		]);
		expect([...seen].sort()).toEqual(['plate', 'solid']);
	});
	it('knows the ground: the owner’s photo or the flat page', () => {
		expect(clockGround(true)).toBe('photo');
		expect(clockGround(false)).toBe('flat');
	});
});

describe('the plate capsule width', () => {
	const q = { plate: true, minutes: true, digits: 1, runW: 300, digitW: 60, frameW: 50 };
	it('at 9 min holds the width of a two-digit minute, frame included', () => {
		expect(plateMinWidth(q)).toBe(300 + 60 + 50);
	});
	it('at 10 min it is the width the capsule already has (so it is no constraint)', () => {
		expect(plateMinWidth({ ...q, digits: 2, runW: 360 })).toBe(360 + 50);
	});
	it('9 min and 10 min give the same width: the capsule does not change when a digit leaves', () => {
		expect(plateMinWidth(q)).toBe(plateMinWidth({ ...q, digits: 2, runW: q.runW + q.digitW }));
	});
	it('a second count holds the same way: 10 sec to 9 sec does not snap the capsule narrower', () => {
		// StageClock passes isShortCount(tail) as `minutes`: true for "min" and for "sec"
		const sec = { ...q, minutes: isShortCount('sec') };
		expect(plateMinWidth(sec)).toBe(300 + 60 + 50);
		expect(plateMinWidth(sec)).toBe(
			plateMinWidth({ ...sec, digits: 2, runW: sec.runW + sec.digitW })
		);
		expect(plateMinWidth({ ...q, minutes: isShortCount('16h') })).toBeNull();
	});
	it('holds nothing for hours and days, for the other looks, or with nothing measured', () => {
		expect(plateMinWidth({ ...q, minutes: false })).toBeNull();
		expect(plateMinWidth({ ...q, plate: false })).toBeNull();
		expect(plateMinWidth({ ...q, runW: 0 })).toBeNull();
	});
});

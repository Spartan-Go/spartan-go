/**
 * The pure parts of the Home countdown's look: its glyph cells, the sizes and style it picks, the cover
 * geometry of the photo inside the glass digits, and the legibility test over a photo's grid. (The
 * minutes-only text itself is in src/lib/schedule/countdown.spec.js.)
 */
import { describe, it, expect } from 'vitest';
import { glyphCells, mainDigits, isShortCount, sizingTails, widestEm } from './clock-glyphs.js';
import {
	chooseClockStyle,
	clockGround,
	clockSizes,
	plateMinWidth,
	GLASS_MIN_PX,
	GLASS_MAX_PX
} from './clock-style.js';
import { coverBox, groundBox, createWriter, GLASS_MAG } from './glass-ground.js';
import { blobUrlOf } from './state/wallpaper-photo.js';
import {
	gridFromRgba,
	photoRegion,
	photoPoint,
	regionStats,
	scrollOffsets,
	worstOf,
	legible,
	relLum,
	contrastOf,
	DEAD_RATIO,
	MAX_DEAD,
	MAX_TEX
} from './legibility.js';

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
			clockSizes({ zoneW, emW: em, platePad: 24 }).glassPx;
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
			glassPx: GLASS_MAX_PX,
			platePx: 186
		});
		expect(clockSizes({ zoneW: 350, emW: 3.45, platePad: 24 })).toEqual({
			glassPx: 101,
			platePx: 87
		});
		expect(clockSizes({ zoneW: 0, emW: 3.5, platePad: 24 })).toEqual({ glassPx: 0, platePx: 0 });
		expect(clockSizes({ zoneW: 300, emW: 0, platePad: 24 })).toEqual({ glassPx: 0, platePx: 0 });
	});
	it('pins the sizes the design system gives the digits: 96 px or larger, 150 at most', () => {
		expect(GLASS_MIN_PX).toBe(96);
		expect(GLASS_MAX_PX).toBe(150);
	});
	it('uses glass only when everything allows it', () => {
		const ok = { hasWallpaper: true, ready: true, legible: true, glassPx: 120, noGlass: false };
		expect(chooseClockStyle(ok)).toBe('glass');
		expect(chooseClockStyle({ ...ok, glassPx: GLASS_MIN_PX })).toBe('glass');
		expect(chooseClockStyle({ ...ok, glassPx: GLASS_MIN_PX - 1 })).toBe('plate'); // under 96 px
		expect(chooseClockStyle({ ...ok, legible: false })).toBe('plate'); // a busy or bright ground
		expect(chooseClockStyle({ ...ok, noGlass: true })).toBe('plate'); // reduced transparency, contrast, forced colors
		expect(chooseClockStyle({ ...ok, ready: false })).toBe('plate'); // not measured yet
	});
	it('with no wallpaper the digits are glass too: smoked or milky glass on the flat ground', () => {
		const flat = { hasWallpaper: false, ready: true, legible: false, glassPx: 150, noGlass: false };
		expect(chooseClockStyle(flat)).toBe('glass');
		expect(chooseClockStyle({ ...flat, glassPx: GLASS_MIN_PX })).toBe('glass');
		// a flat ground has no photo to test: `legible` and the photo being measured never matter to it
		expect(chooseClockStyle({ ...flat, legible: true })).toBe('glass');
	});
	it('with no wallpaper, under 96 px the digits sit on a plate', () => {
		const flat = { hasWallpaper: false, ready: true, legible: false, glassPx: 150, noGlass: false };
		expect(chooseClockStyle({ ...flat, glassPx: GLASS_MIN_PX - 1 })).toBe('plate');
		expect(chooseClockStyle({ ...flat, glassPx: 60 })).toBe('plate');
	});
	it('with no wallpaper, reduced transparency, more contrast, forced colors or no background-clip is solid ink', () => {
		const flat = { hasWallpaper: false, ready: true, legible: false, glassPx: 150, noGlass: false };
		expect(chooseClockStyle({ ...flat, noGlass: true })).toBe('solid');
		expect(chooseClockStyle({ ...flat, noGlass: true, glassPx: 40 })).toBe('solid'); // not a capsule either
	});
	it('with no wallpaper, before the digits are measured it is solid ink (never a capsule that turns to glass)', () => {
		const flat = { hasWallpaper: false, ready: false, legible: false, glassPx: 0, noGlass: false };
		expect(chooseClockStyle(flat)).toBe('solid');
		expect(chooseClockStyle({ ...flat, noGlass: true })).toBe('solid');
	});
	it('the wallpaper path is exactly what it was: plate until ready, then by legibility and size', () => {
		const photo = { hasWallpaper: true, ready: true, legible: true, glassPx: 120, noGlass: false };
		expect(chooseClockStyle(photo)).toBe('glass');
		expect(chooseClockStyle({ ...photo, legible: false })).toBe('plate');
		expect(chooseClockStyle({ ...photo, ready: false })).toBe('plate');
		expect(chooseClockStyle({ ...photo, noGlass: true })).toBe('plate'); // a photo falls back to the plate, never solid
		expect(chooseClockStyle({ ...photo, glassPx: GLASS_MIN_PX - 1 })).toBe('plate');
	});
	it('knows the ground: the owner’s photo or the flat page', () => {
		expect(clockGround(true)).toBe('photo');
		expect(clockGround(false)).toBe('flat');
	});
});

describe('the writer of the photo registration', () => {
	const fake = () => {
		/** @type {string[]} */
		const log = [];
		return {
			log,
			style: {
				setProperty: (/** @type {string} */ n, /** @type {string} */ v) => log.push(n + '=' + v)
			}
		};
	};
	it('writes a value once and never again while it is the same: a steady clock costs no style work', () => {
		const w = createWriter();
		const el = fake();
		expect(w.put(el, '--ground-x', '10px')).toBe(true);
		expect(w.put(el, '--ground-x', '10px')).toBe(false);
		expect(w.put(el, '--ground-x', '10px')).toBe(false);
		expect(el.log).toEqual(['--ground-x=10px']);
	});
	it('writes again when the value changes, and tracks each name and each element on its own', () => {
		const w = createWriter();
		const a = fake();
		const b = fake();
		w.put(a, '--ground-x', '10px');
		expect(w.put(a, '--ground-x', '11px')).toBe(true);
		expect(w.put(a, '--ground-y', '11px')).toBe(true);
		expect(w.put(b, '--ground-x', '11px')).toBe(true);
		expect(a.log).toEqual(['--ground-x=10px', '--ground-x=11px', '--ground-y=11px']);
	});
	it('after forget the same value is written again (the property was removed from the element)', () => {
		const w = createWriter();
		const el = fake();
		w.put(el, '--ground-x', '10px');
		w.forget(el);
		expect(w.put(el, '--ground-x', '10px')).toBe(true);
	});
});

describe('the blob: URL of the photo inside the digits', () => {
	const png = 'data:image/png;base64,iVBORw0KGgo=';
	it('is made from a raster data URL with a plain base64 body', () => {
		expect(blobUrlOf(png)).toMatch(/^blob:/);
		expect(blobUrlOf('data:image/jpeg;base64,/9j/4AAQSkZJRg==')).toMatch(/^blob:/);
	});
	it('is never made from an svg (markup that can carry script), another type, or a body that is not base64', () => {
		expect(blobUrlOf('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toBe('');
		expect(blobUrlOf('data:image/svg;base64,PHN2Zz48L3N2Zz4=')).toBe('');
		expect(blobUrlOf('data:text/html;base64,PGI+aGk8L2I+')).toBe('');
		expect(blobUrlOf('data:image/png;base64,iVBOR"onerror=alert(1)')).toBe('');
		expect(blobUrlOf('data:image/png;utf8,<svg/>')).toBe('');
		expect(blobUrlOf('https://example.com/a.png')).toBe('');
		expect(blobUrlOf('')).toBe('');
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

describe('the photo inside the glass digits', () => {
	it('covers the box like object-fit: cover, centred', () => {
		// a 2:1 photo in a 1:1 box: scaled to the height, cropped left and right
		expect(coverBox({ x: 0, y: 0, w: 100, h: 100 }, { w: 200, h: 100 })).toEqual({
			x: -50,
			y: 0,
			w: 200,
			h: 100
		});
		// a 1:2 photo in a 1:1 box: scaled to the width, cropped top and bottom
		expect(coverBox({ x: 10, y: 20, w: 100, h: 100 }, { w: 100, h: 200 })).toEqual({
			x: 10,
			y: -30,
			w: 100,
			h: 200
		});
	});
	it('magnifies the copy about the element centre, in the element’s own coordinates', () => {
		const box = { x: 0, y: 0, w: 1000, h: 600 };
		const photo = { w: 2000, h: 1200 }; // exactly the box: cover is the box
		const el = { x: 300, y: 200, w: 200, h: 100 };
		const g = groundBox({ box, photo, el, mag: 2 });
		expect(g.w).toBe(2000);
		expect(g.h).toBe(1200);
		// a photo point p maps to the copy at c + (p - c) * mag; in element coordinates that is
		// (cx - el.x) + (p.x - cx) * mag. For the photo's top-left (0, 0) it is the copy's own origin:
		expect(g.x).toBeCloseTo(el.w / 2 + (0 - 400) * 2, 6);
		expect(g.y).toBeCloseTo(el.h / 2 + (0 - 250) * 2, 6);
	});
	it('the centre of the element sees the same point of the photo, magnified or not', () => {
		const box = { x: 0, y: 0, w: 390, h: 844 };
		const photo = { w: 1600, h: 1067 };
		const el = { x: 40, y: 330, w: 300, h: 120 };
		const cover = coverBox(box, photo);
		const g = groundBox({ box, photo, el });
		const cx = el.x + el.w / 2;
		const cy = el.y + el.h / 2;
		// photo coordinates (0..1) under the element's centre, from the real photo and from the copy
		const real = { u: (cx - cover.x) / cover.w, v: (cy - cover.y) / cover.h };
		const copy = { u: (el.w / 2 - g.x) / g.w, v: (el.h / 2 - g.y) / g.h };
		expect(copy.u).toBeCloseTo(real.u, 9);
		expect(copy.v).toBeCloseTo(real.v, 9);
		expect(g.w).toBeCloseTo(cover.w * GLASS_MAG, 9);
	});
	it('a copy at mag 1 is the real photo exactly', () => {
		const box = { x: 0, y: 0, w: 800, h: 600 };
		const photo = { w: 1000, h: 1000 };
		const el = { x: 123, y: 77, w: 300, h: 90 };
		const g = groundBox({ box, photo, el, mag: 1 });
		const cover = coverBox(box, photo);
		expect(g.x).toBeCloseTo(cover.x - el.x, 9);
		expect(g.y).toBeCloseTo(cover.y - el.y, 9);
	});
});

/** RGBA pixels filled by a function of (x, y). @param {number} w @param {number} h @param {(x: number, y: number) => number[]} f */
function pixels(w, h, f) {
	const px = new Uint8ClampedArray(w * h * 4);
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) px.set([...f(x, y), 255], (y * w + x) * 4);
	return px;
}
/**
 * A grid filled by a function of (col, row), with a finer copy filled by a function of its own pixel
 * (default: the same colour as the cell it sits in, so the texture is flat).
 */
function grid(
	cols = 64,
	rows = 40,
	f = /** @type {(c: number, r: number) => number[]} */ (() => [128, 128, 128]),
	fine = /** @type {((x: number, y: number) => number[]) | null | undefined} */ (undefined)
) {
	const FW = cols * 4;
	const FH = rows * 4;
	const finer =
		fine === null
			? null
			: {
					w: FW,
					h: FH,
					data: pixels(FW, FH, fine ?? ((x, y) => f(Math.floor(x / 4), Math.floor(y / 4))))
				};
	return gridFromRgba(pixels(cols, rows, f), cols, rows, finer);
}
const LIGHT = {
	wash: { r: 245, g: 245, b: 247, a: 0.14 },
	tint: { r: 255, g: 255, b: 255, a: 0.26 }
};
const DARK = { wash: { r: 0, g: 0, b: 0, a: 0.38 }, tint: { r: 255, g: 255, b: 255, a: 0.18 } };
const ALL = { x0: 0, y0: 0, x1: 1, y1: 1 };

describe('legibility', () => {
	it('has the WCAG endpoints right', () => {
		expect(relLum(255, 255, 255)).toBeCloseTo(1, 6);
		expect(relLum(0, 0, 0)).toBe(0);
		expect(contrastOf(1, 0)).toBeCloseTo(21, 6);
	});
	it('maps the clock rectangle back into the photo through the cover geometry', () => {
		// a 2:1 photo cropped to a square box: the box shows the middle half of the photo's width
		const r = photoRegion({
			box: { x: 0, y: 0, w: 100, h: 100 },
			photo: { w: 200, h: 100 },
			rect: { x: 0, y: 0, w: 100, h: 50 },
			margin: 0
		});
		expect(r.x0).toBeCloseTo(0.25, 9);
		expect(r.x1).toBeCloseTo(0.75, 9);
		expect(r.y0).toBeCloseTo(0, 9);
		expect(r.y1).toBeCloseTo(0.5, 9);
		// the margin grows it, and it is clamped to the photo
		const g = photoRegion({
			box: { x: 0, y: 0, w: 100, h: 100 },
			photo: { w: 200, h: 100 },
			rect: { x: 0, y: 0, w: 100, h: 50 },
			margin: 0.2
		});
		expect(g.x0).toBeLessThan(0.25);
		expect(g.y0).toBe(0);
	});
	it('maps a viewport point into the photo, not clamped', () => {
		const q = { box: { x: 0, y: 0, w: 100, h: 100 }, photo: { w: 200, h: 100 } };
		expect(photoPoint({ ...q, x: 50, y: 50 })).toEqual({ x: 0.5, y: 0.5 });
		expect(photoPoint({ ...q, x: 0, y: 0 }).x).toBeCloseTo(0.25, 9);
		expect(photoPoint({ ...q, x: -50, y: -10 }).y).toBeLessThan(0);
	});
	it('takes a calm dark photo in light mode as glass', () => {
		const s = regionStats(
			grid(64, 40, () => [40, 40, 60]),
			ALL,
			LIGHT
		);
		expect(s.tex).toBe(0);
		expect(s.dead).toBe(0);
		expect(legible(s)).toBe(true);
	});
	it('sends a bright photo to the plate, in either theme', () => {
		const white = grid(64, 40, () => [245, 245, 245]);
		expect(regionStats(white, ALL, LIGHT).dead).toBe(1); // the tint cannot lift a pale ground off itself
		expect(legible(regionStats(white, ALL, LIGHT))).toBe(false);
		expect(legible(regionStats(white, ALL, DARK))).toBe(false); // dimmed to 62%, still a pale ground
	});
	it('sends a textured photo to the plate even when it is dark, which the coarse grid cannot see', () => {
		// every grid cell is the same dark grey, but the 256 px copy alternates pixel by pixel (grain, foam)
		const noisy = grid(
			64,
			40,
			() => [40, 40, 50],
			(x, y) => ((x + y) % 2 ? [10, 10, 14] : [90, 90, 100])
		);
		const s = regionStats(noisy, ALL, LIGHT);
		expect(s.tex).toBeGreaterThan(MAX_TEX);
		expect(legible(s)).toBe(false);
	});
	it('lets a soft gradient through: texture is about steps, not about level', () => {
		const ramp = grid(
			64,
			40,
			(c) => [30 + c, 30 + c, 40 + c],
			(x) => [30 + x / 4, 30 + x / 4, 40 + x / 4]
		);
		const s = regionStats(ramp, ALL, LIGHT);
		expect(s.tex).toBeLessThan(MAX_TEX);
		expect(legible(s)).toBe(true);
	});
	it('works without the finer copy: the coarse grid is read instead', () => {
		const calm = regionStats(
			grid(64, 40, () => [40, 40, 60], null),
			ALL,
			LIGHT
		);
		expect(calm.tex).toBe(0);
		expect(calm.dead).toBe(0);
		expect(legible(calm)).toBe(true);
		expect(
			legible(
				regionStats(
					grid(64, 40, () => [245, 245, 245], null),
					ALL,
					LIGHT
				)
			)
		).toBe(false);
	});
	it('looks at the brightest part: one bright patch under the clock is enough to refuse glass', () => {
		const half = grid(64, 40, (c) => (c < 32 ? [20, 20, 30] : [250, 250, 250]));
		expect(legible(regionStats(half, { x0: 0, y0: 0, x1: 0.45, y1: 1 }, LIGHT))).toBe(true); // only the dark side
		expect(legible(regionStats(half, { x0: 0.3, y0: 0, x1: 0.7, y1: 1 }, LIGHT))).toBe(false); // straddling the split
	});
	it('only reads the part of the photo under the clock', () => {
		const g = grid(64, 40, (c, r) => (r < 20 ? [30, 30, 40] : [250, 250, 250]));
		expect(legible(regionStats(g, { x0: 0, y0: 0, x1: 1, y1: 0.45 }, LIGHT))).toBe(true);
		expect(legible(regionStats(g, { x0: 0, y0: 0.55, x1: 1, y1: 1 }, LIGHT))).toBe(false);
	});
	it('the dark theme’s dimming helps a mid-grey photo that light mode takes less well', () => {
		// not a rule of the design, only proof that the wash is applied: a darker ground leaves more room for the tint
		const g = grid(64, 40, () => [180, 180, 180]);
		expect(regionStats(g, ALL, DARK).dead).toBeLessThan(regionStats(g, ALL, LIGHT).dead);
	});
	it('survives a one-cell grid and a region on the far edge', () => {
		expect(regionStats(grid(1, 1), { x0: 0.4, y0: 0.4, x1: 0.6, y1: 0.6 }, LIGHT).cells).toBe(1);
		expect(regionStats(grid(8, 8), { x0: 1, y0: 1, x1: 1, y1: 1 }, LIGHT).cells).toBe(1);
	});

	// ---- structure: the copy is the photo magnified about the run's centre, so a ground with big structure under
	// the digits (a face behind "min") shows the digit a different piece of picture from the one around it
	it('sends a ground with large structure to the plate when its flat average would pass', () => {
		// stripes 20 fine-pixels wide, dark and mid grey: the magnified copy, shifted by up to 13% of the distance
		// from the centre, lands on the other stripe, where the dark copy under its tint equals the mid ground beside it
		const stripe = (/** @type {number} */ x) =>
			Math.floor(x / 20) % 2 ? [95, 95, 105] : [20, 20, 28];
		const striped = grid(
			64,
			40,
			(c) => stripe(c * 4),
			(x) => stripe(x)
		);
		const flatAverage = grid(64, 40, () => [57, 57, 66]);
		const region = { x0: 0.05, y0: 0.4, x1: 0.95, y1: 0.6 };
		const centre = { x: 0.5, y: 0.5 };
		expect(legible(regionStats(flatAverage, region, LIGHT, { ink: region, centre }))).toBe(true);
		const s = regionStats(striped, region, LIGHT, { ink: region, centre });
		expect(s.tex).toBeLessThan(MAX_TEX); // not texture: the steps are few and far apart
		expect(s.dead).toBeGreaterThan(MAX_DEAD);
		expect(legible(s)).toBe(false);
	});
	it('the middle of the run is where the copy lines up with the ground', () => {
		const stripe = (/** @type {number} */ x) =>
			Math.floor(x / 20) % 2 ? [95, 95, 105] : [20, 20, 28];
		const striped = grid(
			64,
			40,
			(c) => stripe(c * 4),
			(x) => stripe(x)
		);
		// a narrow ink right at the magnification centre has almost no displacement: the stripes do not matter
		const mid = { x0: 0.49, y0: 0.4, x1: 0.51, y1: 0.6 };
		expect(regionStats(striped, mid, LIGHT, { ink: mid, centre: { x: 0.5, y: 0.5 } }).dead).toBe(0);
	});

	// ---- the thresholds are the calibration (src/lib/legibility.js), so they are pinned
	it('pins the thresholds and their edges', () => {
		expect(DEAD_RATIO).toBe(1.25);
		expect(MAX_DEAD).toBe(0.08);
		expect(MAX_TEX).toBe(0.15);
		expect(legible({ dead: 0.08, tex: 0.15 })).toBe(true); // at the line is in
		expect(legible({ dead: 0.0801, tex: 0.1 })).toBe(false);
		expect(legible({ dead: 0, tex: 0.1501 })).toBe(false);
	});

	// ---- the photo is fixed and the page scrolls: the verdict is the worst over where the clock can be seen
	it('samples the scroll offsets from rest to the last one that shows the clock', () => {
		const o = scrollOffsets({ top: 300, height: 100, maxScroll: 1000 });
		expect(o[0]).toBe(0);
		expect(o.at(-1)).toBe(350); // the clock's middle reaches the top of the screen
		expect([...o].sort((a, b) => a - b)).toEqual(o);
		// a page that cannot scroll that far is only read where it can
		expect(scrollOffsets({ top: 300, height: 100, maxScroll: 120 }).at(-1)).toBe(120);
		expect(scrollOffsets({ top: 300, height: 100, maxScroll: 0 })).toEqual([0, 0, 0, 0, 0, 0, 0]);
	});
	it('refuses glass for a clock that rests on a calm band but scrolls over a bright sky', () => {
		// the top half of the photo is bright sky, the bottom half calm dark ground; the viewport is the photo
		const g = grid(64, 40, (c, r) => (r < 20 ? [240, 240, 245] : [30, 30, 40]));
		const box = { x: 0, y: 0, w: 640, h: 400 };
		const photo = { w: 640, h: 400 };
		const restY = 260; // in the dark half
		const read = (/** @type {number} */ sy) => {
			const rect = { x: 120, y: restY - sy, w: 400, h: 60 };
			const ink = photoRegion({ box, photo, rect, margin: 0 });
			return regionStats(g, photoRegion({ box, photo, rect }), LIGHT, {
				ink,
				centre: photoPoint({ box, photo, x: 320, y: restY - sy + 30 })
			});
		};
		const offsets = scrollOffsets({ top: restY, height: 60, maxScroll: 400 });
		const reads = offsets.map(read);
		expect(legible(reads[0])).toBe(true); // at rest it reads
		expect(legible(worstOf(reads))).toBe(false); // over the sky it would not
	});
});

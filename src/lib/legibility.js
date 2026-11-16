/**
 * Will glass digits read over this photo, where the clock sits? Pure functions over a small grid of the photo
 * (about 64 cells on its long side) and a finer copy of it (256 px), both made once per photo in
 * src/lib/state/wallpaper-photo.js and kept in memory only.
 *
 * THE QUESTION. The digits are a magnified copy of the photo under a light tint (src/lib/glass-ground.js), so a
 * digit is only ever "the ground, a little lighter, with an edge and a shadow". It stands out from the ground
 * beside it by that tint alone, which shrinks as the ground gets brighter; and the copy only lines up with the
 * ground at the middle of the run (it is magnified about it), so where the ground has structure the digit shows
 * a different piece of picture from the one around it and its outline is lost. The design system says it in two
 * lines: use glass text "on a ground that is calm", and "check the digits over the brightest part of the ground;
 * switch to the plate style on busy grounds". So the test has two numbers, taken over the part of the photo behind
 * the clock, at every scroll offset where the clock can be seen (the photo is fixed and the page scrolls, so a
 * look chosen at the top of the page must hold wherever the clock goes; the worst reading decides):
 *
 *   dead  The share of the digits' ink where the outline is lost: per sample of the ink, the contrast between the
 *         glass fill there (the copy's colour at c + (p - c) / 1.15, under the wash and the tint) and the ground
 *         at p (under the wash), counted when it is under DEAD_RATIO (1.25). It is the old "does the tint lift
 *         the digit off the ground" and "does the displaced copy still match" in one number: a bright ground
 *         has every sample dead, a face behind "min" has a share of them dead where the copy happens to equal
 *         the ground. The theme's wash is applied first: in the dark themes the photo is dimmed to 62% (38%
 *         black) before it is magnified, in light a 14% light wash is laid over it.
 *   tex   How textured the ground is, at the scale where it hides an outline: the mean absolute step of
 *         ln(luminance + 0.05) between neighbouring pixels of the 256 px copy, wash applied. (The 64 cell grid
 *         is too coarse for this: grain, foam, brick and a checkerboard all average to calm cells.)
 *
 *   glass when dead <= MAX_DEAD (0.08) and tex <= MAX_TEX (0.15), else the plate.
 *
 * THE 3:1 EXCEPTION (a decision for the owner, recorded here and in the README; nothing claims otherwise).
 * The design system's accessibility line for glass digits is "Large text needs 3:1: check the digits over the
 * brightest part of the ground". Glass digits cannot meet it, by construction: the fill is the ground plus a 26%
 * (light) or 18% (dark) white tint, so fill against ground is at most about 2.4:1 on any ground, and measured
 * from the pixels of real renders (digit fill against its surroundings as drawn, edge and shadow included) glass
 * digits come out at 1.6 to 2.5:1, median about 1.75. The plate (ink on a Regular glass capsule) measures at
 * least 6.75:1 everywhere. So glass digits are a documented exception to that line, kept to where the outline
 * demonstrably reads (the rule above) and to digits of 96 px or more, with the plate everywhere else, and the
 * time is always also text for assistive tech. The alternatives, if the owner prefers them, are to make glass
 * opt-in with the plate as the default, or to strengthen the edge or shadow beyond the reference's recipe.
 *
 * CALIBRATION. Measured, not guessed: the real glass digits ("12 min", minutes form) were rendered over 24 photos
 * (11 reference images, two of them faces, plus plaster, pasta, bowls, halftone prints, a beach aerial and a gradient;
 * 3 macOS wallpapers; 7 drawn grounds: flat grey, grain, overcast, dusk, foliage, saturated red and orange; and 3 drawn
 * tests: a bright patch, a half split, a night lamp), each in
 * light and dark, at 1440, 768, 390 and 320 px wide (192 renders), with the glass look FORCED so the truth is known
 * even where the app would have chosen the plate, and three screenshots per render: the digits as drawn, the same
 * page with the digits hidden (the ground), and the digits as solid magenta (their exact shape). From the pixels,
 * per render: the digit fill's contrast against its immediate surroundings as drawn, tile by tile along the
 * outline; the pixel truth is "the digits read": median tile contrast >= 1.60 and at most 10% of the tiles under
 * 1.3:1. By eye on contact sheets, four renders the pixel numbers pass do not read: a woman against a teal wall
 * (768, 390 and 320 dark: "min" dissolves into hair and sunglasses) and a man against a blue wall (320 light).
 * Over that truth (115 of the 192 renders read once those four are counted as not reading, 77 do not):
 *
 *   the old rule (the 10th-percentile contrast of 64 grid cells, no displacement, no scroll) at rest:
 *       77 right, 7 wrong (it chose the teal-wall faces), 38 over-cautious
 *   this rule at rest:                          80 glass, 6 wrong, 41 over-cautious
 *   this rule over the whole scroll travel:    63 glass (17 of 96 light, 46 of 96 dark), 0 wrong, 52 over-cautious
 *
 * The "wrong" six at rest are uniform overcast and plaster grounds in the dark theme whose median tile contrast is
 * 1.53 to 1.60 (a hair under the cut) with none of the outline under 1.3:1: faint and even, not lost. The over-
 * cautious ones are what the plate is for. Glass is chosen in a minority of light renders (17 of 96) on purpose:
 * a light tint on a light ground cannot lift a digit off it, so a calm ground that is not dark falls to the plate.
 * The thresholds, over the whole scroll travel: MAX_TEX anywhere from 0.12 to 0.20 changes the result by at most one
 * render (62 to 63 glass at MAX_DEAD 0.08); MAX_DEAD 0.05 gives 55 glass, 0.08 gives 63 and 0.10 gives 66 with the
 * first wrong one (the teal wall at 768 dark), so 0.08 is the largest value with none wrong. The four faces are
 * rejected at rest by dead 0.086, 0.110 and 0.128 (the teal wall at 768, 390 and 320 dark) and 0.140 (the blue wall
 * at 320 light).
 */
import { GLASS_MAG } from './glass-ground.js';

/** The grid's long side, in cells. */
export const GRID_LONG_SIDE = 64;
/** The finer copy's long side, in pixels (for the texture number). */
export const FINE_LONG_SIDE = 256;

/**
 * @typedef {{ w: number, h: number, rgb: Uint8ClampedArray }} Fine  the 256 px copy, colour per pixel
 * @typedef {{ cols: number, rows: number, rgb: Uint8ClampedArray, fine: Fine | null }} Grid
 *   mean colour per cell, 0 to 255, and the finer copy
 * @typedef {import('#lib/tokens.js').Rgba} Rgba
 */

/** sRGB 0..255 to linear 0..1. @param {number} c */
const lin = (c) => {
	const v = c / 255;
	return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
/** WCAG relative luminance of an sRGB colour. @param {number} r @param {number} g @param {number} b */
export const relLum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
/** WCAG contrast ratio of two relative luminances. @param {number} a @param {number} b */
export const contrastOf = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/**
 * The colours of a canvas read back as RGBA (row by row), without the alpha.
 * @param {ArrayLike<number>} rgba @param {number} n pixels
 */
function rgbOf(rgba, n) {
	const rgb = new Uint8ClampedArray(n * 3);
	for (let i = 0; i < n; i++) {
		rgb[i * 3] = rgba[i * 4];
		rgb[i * 3 + 1] = rgba[i * 4 + 1];
		rgb[i * 3 + 2] = rgba[i * 4 + 2];
	}
	return rgb;
}

/**
 * A grid from canvas pixels (RGBA, row by row), with the finer copy when there is one.
 * @param {ArrayLike<number>} rgba @param {number} cols @param {number} rows
 * @param {{ data: ArrayLike<number>, w: number, h: number } | null} [fine]
 * @returns {Grid}
 */
export function gridFromRgba(rgba, cols, rows, fine = null) {
	return {
		cols,
		rows,
		rgb: rgbOf(rgba, cols * rows),
		fine: fine ? { w: fine.w, h: fine.h, rgb: rgbOf(fine.data, fine.w * fine.h) } : null
	};
}

/**
 * Where the clock sits, as a rectangle of the PHOTO (0 to 1 on each axis): the viewport rectangle the digits'
 * ink covers, grown by `margin` of its own size on every side (the copy is shifted by up to 15% of the distance
 * from the centre, which is 7.5% of the size at the ends; the ring the eye compares the digits with is a few
 * px wide), mapped back through the cover geometry and clamped to the photo.
 * @param {{ box: {x:number,y:number,w:number,h:number}, photo: {w:number,h:number},
 *   rect: {x:number,y:number,w:number,h:number}, margin?: number }} q
 *   box: where the photo's cover box is in the viewport; rect: the clock's ink rectangle in the viewport
 * @returns {{ x0: number, y0: number, x1: number, y1: number }}
 */
export function photoRegion({ box, photo, rect, margin = 0.1 }) {
	const s = Math.max(box.w / photo.w, box.h / photo.h);
	const dw = photo.w * s;
	const dh = photo.h * s;
	const ix = box.x + (box.w - dw) / 2;
	const iy = box.y + (box.h - dh) / 2;
	const mx = rect.w * margin;
	const my = rect.h * margin;
	const clamp = (/** @type {number} */ v) => Math.min(1, Math.max(0, v));
	return {
		x0: clamp((rect.x - mx - ix) / dw),
		y0: clamp((rect.y - my - iy) / dh),
		x1: clamp((rect.x + rect.w + mx - ix) / dw),
		y1: clamp((rect.y + rect.h + my - iy) / dh)
	};
}

/**
 * A viewport point as a point of the PHOTO (0 to 1 on each axis, not clamped), through the same cover geometry.
 * @param {{ box: {x:number,y:number,w:number,h:number}, photo: {w:number,h:number}, x: number, y: number }} q
 * @returns {{ x: number, y: number }}
 */
export function photoPoint({ box, photo, x, y }) {
	const s = Math.max(box.w / photo.w, box.h / photo.h);
	const dw = photo.w * s;
	const dh = photo.h * s;
	return { x: (x - (box.x + (box.w - dw) / 2)) / dw, y: (y - (box.y + (box.h - dh) / 2)) / dh };
}

/**
 * The cells a span of the photo covers by at least a quarter, as [first, last]; the cell under the span's
 * middle when none does.
 * @param {number} a start, 0..1  @param {number} b end, 0..1  @param {number} n cells
 * @returns {[number, number]}
 */
function cellSpan(a, b, n) {
	let first = -1;
	let last = -1;
	for (let i = Math.max(0, Math.floor(a * n)); i < Math.min(n, Math.ceil(b * n)); i++) {
		const cover = Math.min(b, (i + 1) / n) - Math.max(a, i / n);
		if (cover * n >= 0.25) {
			if (first < 0) first = i;
			last = i;
		}
	}
	if (first < 0) first = last = Math.min(n - 1, Math.max(0, Math.floor(((a + b) / 2) * n)));
	return [first, last];
}

/**
 * The numbers over a region of the photo.
 * @param {Grid} grid
 * @param {{ x0: number, y0: number, x1: number, y1: number }} region  0 to 1 on each axis: the ink grown by a margin
 * @param {{ wash: Rgba, tint: Rgba }} theme  the theme's wallpaper wash and the glass tint
 * @param {{ ink: { x0: number, y0: number, x1: number, y1: number }, centre: { x: number, y: number } } | null} [drift]
 *   where the digits' ink is, and the point the copy is magnified about, both in photo coordinates (0 to 1);
 *   without it the region itself and its middle are used
 * @returns {{ cells: number, dead: number, tex: number }}
 */
export function regionStats(grid, region, { wash, tint }, drift = null) {
	const ink = drift?.ink ?? region;
	const centre = drift?.centre ?? {
		x: (region.x0 + region.x1) / 2,
		y: (region.y0 + region.y1) / 2
	};
	// The finer copy when there is one, else the coarse grid itself (a grid is a small picture too).
	const picture = grid.fine ?? { w: grid.cols, h: grid.rows, rgb: grid.rgb };
	const [c0, c1] = cellSpan(region.x0, region.x1, grid.cols);
	const [r0, r1] = cellSpan(region.y0, region.y1, grid.rows);
	return {
		cells: (c1 - c0 + 1) * (r1 - r0 + 1),
		dead: deadShare(picture, ink, centre, { wash, tint }),
		tex: texture(grid.fine, region, wash)
	};
}

/**
 * The share of the digits' ink where the outline is lost, with the magnified copy DISPLACED the way it really is.
 * The copy is the photo scaled 1.15x about the run's centre, so at a point p the digit shows what lies at
 * c + (p - c) / 1.15, up to 45 px away at the ends of the run. On a calm ground that is the same colour and
 * nothing changes; where the ground has large structure under the digits (a face, a horizon, a doorframe) the
 * digit shows a different piece of picture from the one around it, so at some places the fill happens to equal the
 * ground and the outline disappears, and the digits fall apart into the picture ("min" lost in hair and
 * sunglasses). Per sample p of the ink: the contrast between the fill there (the copy's colour at q, under the
 * wash and the tint) and the ground at p (under the wash). `dead` is the share of samples under DEAD_RATIO. It also
 * answers the older question "does the tint lift the digit off a bright ground?", because on a ground that is
 * too bright for the tint to lift every sample is dead.
 *
 * @param {{ w: number, h: number, rgb: Uint8ClampedArray }} picture  the finer copy (or the grid)
 * @param {{ x0: number, y0: number, x1: number, y1: number }} ink  0 to 1 on each axis
 * @param {{ x: number, y: number }} centre  the magnification centre, 0 to 1 on each axis (not clamped)
 * @param {{ wash: Rgba, tint: Rgba }} theme
 * @param {number} [mag]
 * @returns {number} 0 to 1
 */
export function deadShare(picture, ink, centre, { wash, tint }, mag = GLASS_MAG) {
	const { w, h, rgb } = picture;
	const x0 = Math.min(w - 1, Math.max(0, Math.floor(ink.x0 * w)));
	const x1 = Math.min(w, Math.max(x0 + 1, Math.ceil(ink.x1 * w)));
	const y0 = Math.min(h - 1, Math.max(0, Math.floor(ink.y0 * h)));
	const y1 = Math.min(h, Math.max(y0 + 1, Math.ceil(ink.y1 * h)));
	/** The offset of the pixel under a photo point. */
	const at = (/** @type {number} */ u, /** @type {number} */ v) => {
		const x = Math.min(w - 1, Math.max(0, Math.floor(u * w)));
		const y = Math.min(h - 1, Math.max(0, Math.floor(v * h)));
		return (y * w + x) * 3;
	};
	/** The photo's colour at an offset, under the wash. */
	const under = (/** @type {number} */ i) => [
		rgb[i] * (1 - wash.a) + wash.r * wash.a,
		rgb[i + 1] * (1 - wash.a) + wash.g * wash.a,
		rgb[i + 2] * (1 - wash.a) + wash.b * wash.a
	];
	let n = 0;
	let dead = 0;
	for (let y = y0; y < y1; y++)
		for (let x = x0; x < x1; x++) {
			const g = under((y * w + x) * 3);
			const c = under(
				at(centre.x + ((x + 0.5) / w - centre.x) / mag, centre.y + ((y + 0.5) / h - centre.y) / mag)
			);
			const f = c.map((k, j) => k * (1 - tint.a) + [tint.r, tint.g, tint.b][j] * tint.a);
			n++;
			if (contrastOf(relLum(f[0], f[1], f[2]), relLum(g[0], g[1], g[2])) < DEAD_RATIO) dead++;
		}
	return n ? dead / n : 0;
}

/**
 * The texture number over a region of the finer copy (see tex above). 0 when there is no finer copy.
 * @param {Fine | null} fine
 * @param {{ x0: number, y0: number, x1: number, y1: number }} region
 * @param {Rgba} wash
 */
function texture(fine, region, wash) {
	if (!fine) return 0;
	const { w, h, rgb } = fine;
	const x0 = Math.min(w - 1, Math.floor(region.x0 * w));
	const x1 = Math.min(w, Math.max(x0 + 1, Math.ceil(region.x1 * w)));
	const y0 = Math.min(h - 1, Math.floor(region.y0 * h));
	const y1 = Math.min(h, Math.max(y0 + 1, Math.ceil(region.y1 * h)));
	const rw = x1 - x0;
	const rh = y1 - y0;
	const ln = new Float32Array(rw * rh);
	for (let y = 0; y < rh; y++)
		for (let x = 0; x < rw; x++) {
			const i = ((y0 + y) * w + x0 + x) * 3;
			ln[y * rw + x] = Math.log(
				relLum(
					rgb[i] * (1 - wash.a) + wash.r * wash.a,
					rgb[i + 1] * (1 - wash.a) + wash.g * wash.a,
					rgb[i + 2] * (1 - wash.a) + wash.b * wash.a
				) + 0.05
			);
		}
	let sum = 0;
	let n = 0;
	for (let y = 0; y < rh; y++)
		for (let x = 0; x < rw; x++) {
			if (x + 1 < rw) ((sum += Math.abs(ln[y * rw + x] - ln[y * rw + x + 1])), n++);
			if (y + 1 < rh) ((sum += Math.abs(ln[y * rw + x] - ln[(y + 1) * rw + x])), n++);
		}
	return n ? sum / n : 0;
}

/**
 * The scroll offsets at which the digits are on screen, sampled from the rest position to the last one that shows
 * them: the photo is fixed and the page scrolls, so the clock slides over a different part of the photo while the
 * look stays whatever it was at rest. The digits are on screen while their middle is (the page can scroll no
 * further than `maxScroll`, and a clock that has left the top of the screen is not read).
 * @param {{ top: number, height: number, maxScroll: number, steps?: number }} q
 *   top, height: the digits' box in the document at rest
 * @returns {number[]} ascending, starts at 0
 */
export function scrollOffsets({ top, height, maxScroll, steps = 6 }) {
	const reach = Math.max(0, Math.min(maxScroll, top + height / 2));
	return Array.from({ length: steps + 1 }, (_, i) => Math.round((reach * i) / steps));
}

/**
 * The worst of several readings: the most lost outline and the most texture.
 * @param {{ cells: number, dead: number, tex: number }[]} list  at least one
 * @returns {{ cells: number, dead: number, tex: number }}
 */
export function worstOf(list) {
	return {
		cells: Math.min(...list.map((s) => s.cells)),
		dead: Math.max(...list.map((s) => s.dead)),
		tex: Math.max(...list.map((s) => s.tex))
	};
}

/**
 * Under this contrast between a digit's fill and the ground beside it the outline is lost. The measured pixel
 * test (see CALIBRATION) counts an outline tile as lost under 1.3:1 AS DRAWN, which includes the soft shadow's
 * lift of the ground beside the digit; the prediction has no shadow, so its line sits a little lower.
 */
export const DEAD_RATIO = 1.25;
/** Glass digits need at most this share of their ink lost (the pixel test's "at most 10% of the outline under 1.3:1", with margin). */
export const MAX_DEAD = 0.08;
/** ... and the ground may be at most this textured (mean ln-luminance step between 256 px neighbours). */
export const MAX_TEX = 0.15;

/**
 * @param {{ dead: number, tex: number }} s
 * @returns {boolean} whether glass digits are legible over this ground
 */
export const legible = (s) => s.dead <= MAX_DEAD && s.tex <= MAX_TEX;

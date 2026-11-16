/**
 * What the Home clock needs to know about the wallpaper, worked out once per photo and kept in memory only
 * (no new storage key: the key set is a contract with students' phones, and this is cheap to redo each load).
 *
 *   - its natural size, so the glass digits can draw the same cover geometry as the real photo;
 *   - a small grid of its colours (about 64 cells on the long side) and a 256 px copy, for the legibility
 *     test (src/lib/legibility.js);
 *   - a blob: URL of the photo for the digits' background. The stored string is a data URL and is only ever an
 *     <img> source (here, and in Wallpaper.svelte): it never becomes CSS text. The digits get a short blob:
 *     URL made from the same bytes, set through the CSSOM after the photo decoded.
 */
import { isWallpaperData } from './wallpaper.svelte.js';
import { FINE_LONG_SIDE, GRID_LONG_SIDE, gridFromRgba } from '#lib/legibility.js';

/**
 * @typedef {object} PhotoInfo
 * @property {number} w   natural width
 * @property {number} h   natural height
 * @property {import('#lib/legibility.js').Grid} grid
 * @property {string} url  blob: URL of the photo, or '' when one could not be made
 */

/** @type {{ src: string, promise: Promise<PhotoInfo | null> } | null} */
let current = null;

/**
 * The bytes of a base64 data URL as a blob: URL. Only a raster data URL that passed isWallpaperData is
 * accepted, and its body must be plain base64.
 * @param {string} src
 * @returns {string} '' when it is not a clean data URL
 */
export function blobUrlOf(src) {
	const m = /^data:(image\/(?!svg)[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(src);
	if (!m) return '';
	try {
		const bin = atob(m[2]);
		const bytes = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
		return URL.createObjectURL(new Blob([bytes], { type: m[1] }));
	} catch {
		return '';
	}
}

/**
 * The photo (or a canvas) drawn no larger than `long` on its long side, by halving step by step: a single big
 * drawImage downscale aliases on browsers without good resampling, and aliasing would read as texture.
 * @param {CanvasImageSource} source @param {number} sw @param {number} sh its size
 * @param {number} long
 * @returns {{ canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, w: number, h: number } | null}
 */
function reduce(source, sw, sh, long) {
	const s = Math.min(1, long / Math.max(sw, sh));
	const w = Math.max(1, Math.round(sw * s));
	const h = Math.max(1, Math.round(sh * s));
	/** @type {CanvasImageSource} */ let src = source;
	let cw = sw;
	let ch = sh;
	while (cw / 2 > w * 2 || ch / 2 > h * 2) {
		const nw = Math.max(w, Math.ceil(cw / 2));
		const nh = Math.max(h, Math.ceil(ch / 2));
		const c = document.createElement('canvas');
		c.width = nw;
		c.height = nh;
		const g = c.getContext('2d');
		if (!g) return null;
		g.imageSmoothingQuality = 'high';
		g.drawImage(src, 0, 0, nw, nh);
		src = c;
		cw = nw;
		ch = nh;
	}
	const canvas = document.createElement('canvas');
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	if (!ctx) return null;
	ctx.imageSmoothingQuality = 'high';
	ctx.drawImage(src, 0, 0, w, h);
	return { canvas, ctx, w, h };
}

/**
 * The grid for the legibility test: about GRID_LONG_SIDE cells on the long side, and the FINE_LONG_SIDE px copy
 * it is made from (the texture number reads that one).
 * @param {HTMLImageElement} img
 * @returns {import('#lib/legibility.js').Grid | null}
 */
function gridOf(img) {
	const fine = reduce(img, img.naturalWidth, img.naturalHeight, FINE_LONG_SIDE);
	if (!fine) return null;
	const grid = reduce(fine.canvas, fine.w, fine.h, GRID_LONG_SIDE);
	if (!grid) return null;
	return gridFromRgba(grid.ctx.getImageData(0, 0, grid.w, grid.h).data, grid.w, grid.h, {
		data: fine.ctx.getImageData(0, 0, fine.w, fine.h).data,
		w: fine.w,
		h: fine.h
	});
}

/** @param {string} src @returns {Promise<PhotoInfo | null>} */
async function measure(src) {
	if (!isWallpaperData(src)) return null;
	try {
		const img = new Image();
		img.decoding = 'async';
		img.src = src; // an image source, nothing more
		await img.decode();
		if (!img.naturalWidth || !img.naturalHeight) return null;
		const grid = gridOf(img);
		if (!grid) return null;
		return { w: img.naturalWidth, h: img.naturalHeight, grid, url: blobUrlOf(src) };
	} catch {
		return null; // it will not decode: the clock takes the plate
	}
}

/**
 * The info for a wallpaper, measured once and remembered (in memory) for as long as it is the current one.
 * Choosing another photo drops the old one and frees its blob: URL.
 * @param {string} src a data URL that passed isWallpaperData
 * @returns {Promise<PhotoInfo | null>}
 */
export function wallpaperInfo(src) {
	if (current && current.src === src) return current.promise;
	const old = current;
	current = { src, promise: measure(src) };
	old?.promise.then((i) => i?.url && URL.revokeObjectURL(i.url));
	return current.promise;
}

/**
 * Forget the current photo and free its blob: URL: the student removed the wallpaper, so nothing is showing it and
 * its bytes (a whole photo) and the analysis grid should not stay in memory until the tab closes.
 */
export function releaseWallpaperInfo() {
	const old = current;
	current = null;
	old?.promise.then((i) => i?.url && URL.revokeObjectURL(i.url));
}

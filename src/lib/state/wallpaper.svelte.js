/**
 * The wallpaper: an opt-in photo behind the whole app, chosen in Settings → Appearance.
 *
 * THE STORAGE FORMAT IS A CONTRACT. Version 1.4 removed the feature but never deleted the key, so students
 * who set a wallpaper before still have `spartan.wallpaper` in their browser, and this module must show it
 * with no action from them. The value is a single string (not JSON): a data URL of a JPEG, resized so its
 * long side is at most 1600 px, at quality 0.82. The pipeline below writes exactly that, so a wallpaper set
 * today and one set in 1.3 are the same bytes in the same key.
 *
 * Read ONCE, at module load (one localStorage read per page load, a few hundred KB), and written only when
 * the student picks or removes a photo. Nothing else in the app touches it, and the service worker cannot.
 */
import { KEYS } from './storage.js';
import { showToast } from '#lib/ui/toast.svelte.js';

/** The old pipeline's numbers. */
const MAX_SIDE = 1600;
const QUALITY = 0.82;

const TOO_BIG = 'That image is too large to save. Try a smaller one.';
const UNREADABLE = "That photo couldn't be opened. Try a JPEG or PNG.";

/**
 * Only a raster data URL is ever shown. Anything else in the key (a stray string, an SVG, markup) is
 * ignored, never rendered. The check is the prefix only: the image is decoded before it is shown, so a
 * truncated or corrupt body is dropped there (see Wallpaper.svelte).
 * @param {unknown} v
 * @returns {v is string}
 */
export function isWallpaperData(v) {
	return typeof v === 'string' && /^data:image\/(?!svg)[a-z0-9.+-]+;base64,./i.test(v);
}

/** @returns {string} the stored wallpaper, or '' when there is none or the value is not an image */
function readStored() {
	try {
		const v = localStorage.getItem(KEYS.wallpaper);
		return isWallpaperData(v) ? v : '';
	} catch {
		return ''; // blocked site data: the app works, it just has no wallpaper
	}
}

/** The one reactive value: the data URL, or '' for the flat ground. */
export const wallpaper = $state({ src: readStored() });

/**
 * <html data-wallpaper> lets the CSS adapt (the glass plates, the tint of the floating chrome). It is set
 * here, synchronously, before the first component renders, so there is never a frame with the photo and no
 * plates, or plates and no photo.
 */
function sync() {
	if (typeof document !== 'undefined')
		document.documentElement.toggleAttribute('data-wallpaper', !!wallpaper.src);
}
sync();

/**
 * Drop a wallpaper that turned out not to decode, for this session only. The stored value is left alone:
 * it is the student's data, and choosing a new photo replaces it.
 * @param {string} src
 */
export function rejectWallpaper(src) {
	if (wallpaper.src !== src) return;
	wallpaper.src = '';
	sync();
}

/**
 * Decode a picked file and draw it no larger than MAX_SIDE on its long side.
 * createImageBitmap decodes off the main thread; the <img> path covers older Safari.
 * @param {Blob} file
 * @returns {Promise<{ src: CanvasImageSource, w: number, h: number, done: () => void }>}
 */
async function decode(file) {
	if (typeof createImageBitmap === 'function') {
		try {
			const bmp = await createImageBitmap(file);
			return { src: bmp, w: bmp.width, h: bmp.height, done: () => bmp.close() };
		} catch {
			/* fall through to <img>: some formats only decode there */
		}
	}
	const url = URL.createObjectURL(file);
	try {
		const img = new Image();
		img.src = url;
		await img.decode();
		return { src: img, w: img.naturalWidth, h: img.naturalHeight, done: () => {} };
	} finally {
		URL.revokeObjectURL(url);
	}
}

/**
 * The old pipeline, unchanged: scale to at most 1600 px on the long side, draw on a canvas, JPEG at 0.82,
 * as a data URL. (A white backing first, so a transparent PNG is not black.)
 * @param {Blob} file
 * @returns {Promise<string>}
 */
export async function toWallpaperDataUrl(file) {
	const img = await decode(file);
	try {
		let { w, h } = img;
		if (!w || !h) throw new Error('empty image');
		if (w > MAX_SIDE || h > MAX_SIDE) {
			const s = Math.min(MAX_SIDE / w, MAX_SIDE / h);
			w = Math.round(w * s);
			h = Math.round(h * s);
		}
		const c = document.createElement('canvas');
		c.width = w;
		c.height = h;
		const g = c.getContext('2d');
		if (!g) throw new Error('no canvas');
		g.fillStyle = '#fff';
		g.fillRect(0, 0, w, h);
		g.drawImage(img.src, 0, 0, w, h);
		const data = await new Promise((resolve, reject) => {
			if (!c.toBlob) return resolve(c.toDataURL('image/jpeg', QUALITY));
			c.toBlob(
				(b) => {
					if (!b) return reject(new Error('encode failed'));
					const r = new FileReader();
					r.onload = () => resolve(String(r.result));
					r.onerror = () => reject(r.error);
					r.readAsDataURL(b);
				},
				'image/jpeg',
				QUALITY
			);
		});
		if (!isWallpaperData(data)) throw new Error('not an image');
		return data;
	} finally {
		img.done();
	}
}

/**
 * Set the wallpaper from a picked file. On any failure the previous wallpaper stays exactly as it was:
 * storage is written first and the state only changes once it has taken the new value.
 * @param {Blob | null | undefined} file
 * @returns {Promise<boolean>} whether the wallpaper changed
 */
export async function setWallpaperFromFile(file) {
	if (!file) return false;
	let data;
	try {
		data = await toWallpaperDataUrl(file);
	} catch {
		// HEIC in a browser that cannot decode it, a PDF, a broken file.
		showToast(UNREADABLE, { icon: 'warn', alert: true });
		return false;
	}
	try {
		localStorage.setItem(KEYS.wallpaper, data);
	} catch {
		// Quota, or blocked storage. The old key (if any) is untouched: setItem throws before it writes.
		showToast(TOO_BIG, { icon: 'warn', alert: true });
		return false;
	}
	wallpaper.src = data;
	sync();
	showToast('Wallpaper set', { icon: 'check' });
	return true;
}

/** Back to the flat ground. */
export function clearWallpaper() {
	try {
		localStorage.removeItem(KEYS.wallpaper);
	} catch {
		/* blocked storage: still clear it for this session */
	}
	wallpaper.src = '';
	sync();
	showToast('Wallpaper removed', { icon: 'check' });
}

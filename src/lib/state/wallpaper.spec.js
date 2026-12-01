/**
 * The wallpaper's storage is a CONTRACT: version 1.4 removed the feature but never deleted `spartan.wallpaper`,
 * so students who set one before still have it, and it must come back by itself. These tests pin the format
 * that is read, what is ignored, and that nothing else in storage is ever touched.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';

const KEY = 'spartan.wallpaper';
// The first bytes of the JPEG the old pipeline wrote (canvas.toDataURL('image/jpeg', 0.82)).
const OLD =
	'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/';

vi.mock('#lib/ui/toast.svelte.js', () => ({ showToast: vi.fn() }));

/** In-memory localStorage; `fail` makes every call throw, like blocked site data. */
function memoryStorage(seed = {}, fail = false) {
	const m = new Map(Object.entries(seed));
	const guard = () => {
		if (fail) throw new DOMException('blocked', 'SecurityError');
	};
	return {
		/** @param {string} k */ getItem: (k) => (guard(), m.has(k) ? m.get(k) : null),
		/** @param {string} k @param {string} v */ setItem: (k, v) => (guard(), m.set(k, String(v))),
		/** @param {string} k */ removeItem: (k) => (guard(), m.delete(k)),
		keys: () => [...m.keys()],
		/** @param {string} k */ peek: (k) => m.get(k)
	};
}

/** Load a fresh copy of the module against a given store, as a page load does. */
async function load(seed = {}, fail = false) {
	vi.resetModules();
	const store = memoryStorage(seed, fail);
	vi.stubGlobal('localStorage', store);
	const mod = await import('./wallpaper.svelte.js');
	return { store, ...mod };
}

afterEach(() => vi.unstubAllGlobals());

describe('isWallpaperData', () => {
	it('accepts a raster data URL', async () => {
		const { isWallpaperData } = await load();
		expect(isWallpaperData(OLD)).toBe(true);
		expect(isWallpaperData('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
		expect(isWallpaperData('data:image/webp;base64,UklGRg==')).toBe(true);
	});
	it('ignores everything else', async () => {
		const { isWallpaperData } = await load();
		for (const v of [
			'',
			null,
			undefined,
			42,
			{},
			'hello',
			'https://example.com/a.jpg',
			'javascript:alert(1)',
			'data:text/html;base64,PGgxPg==',
			'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', // SVG is never shown: the app only writes JPEG
			'data:image/jpeg;base64,', // no body
			'data:image/jpeg,not-base64',
			'url("data:image/jpeg;base64,AAAA")', // CSS-shaped
			' data:image/jpeg;base64,AAAA'
		])
			expect(isWallpaperData(v), String(v)).toBe(false);
	});
});

describe('reading the saved wallpaper', () => {
	it('shows a wallpaper saved by the old app, with no action', async () => {
		const { wallpaper } = await load({ [KEY]: OLD });
		expect(wallpaper.src).toBe(OLD);
	});
	it('starts with the flat ground when nothing is saved', async () => {
		const { wallpaper } = await load();
		expect(wallpaper.src).toBe('');
	});
	it('ignores a corrupt value and leaves it alone', async () => {
		const { wallpaper, store } = await load({ [KEY]: 'not an image' });
		expect(wallpaper.src).toBe('');
		expect(store.peek(KEY)).toBe('not an image'); // never deleted: it is the student's data
	});
	it('survives blocked storage', async () => {
		const { wallpaper } = await load({ [KEY]: OLD }, true);
		expect(wallpaper.src).toBe('');
	});
	it('reads the key exactly once per load', async () => {
		vi.resetModules();
		const store = memoryStorage({ [KEY]: OLD });
		const get = vi.spyOn(store, 'getItem');
		vi.stubGlobal('localStorage', store);
		await import('./wallpaper.svelte.js');
		expect(get).toHaveBeenCalledTimes(1);
		expect(get).toHaveBeenCalledWith(KEY);
	});
});

describe('removing it', () => {
	it('removes only its own key', async () => {
		const other = { 'spartan.settings': '{"grade":"highSchool"}', 'spartan.names': '{}' };
		const { wallpaper, clearWallpaper, store } = await load({ [KEY]: OLD, ...other });
		clearWallpaper();
		expect(wallpaper.src).toBe('');
		expect(store.keys().sort()).toEqual(Object.keys(other).sort());
		expect(store.peek('spartan.settings')).toBe(other['spartan.settings']);
	});
	it('still clears for the session when storage is blocked', async () => {
		const { wallpaper, clearWallpaper } = await load({ [KEY]: OLD });
		vi.stubGlobal('localStorage', memoryStorage({}, true));
		clearWallpaper();
		expect(wallpaper.src).toBe('');
	});
});

describe('rejecting an image that will not decode', () => {
	it('drops it for this session and keeps the stored value', async () => {
		const { wallpaper, rejectWallpaper, store } = await load({ [KEY]: OLD });
		rejectWallpaper(OLD);
		expect(wallpaper.src).toBe('');
		expect(store.peek(KEY)).toBe(OLD);
	});
	it('ignores a stale rejection for a wallpaper that has been replaced', async () => {
		const { wallpaper, rejectWallpaper } = await load({ [KEY]: OLD });
		rejectWallpaper('data:image/jpeg;base64,SOMETHINGELSE');
		expect(wallpaper.src).toBe(OLD);
	});
});

describe('setting one', () => {
	it('keeps the previous wallpaper when the file cannot be read', async () => {
		const { wallpaper, setWallpaperFromFile, store } = await load({ [KEY]: OLD });
		// No canvas or createImageBitmap in node: decoding fails, as it does for a HEIC file in a browser that cannot open it.
		const changed = await setWallpaperFromFile(new Blob(['not a photo'], { type: 'image/heic' }));
		expect(changed).toBe(false);
		expect(wallpaper.src).toBe(OLD);
		expect(store.peek(KEY)).toBe(OLD);
	});
	it('does nothing without a file', async () => {
		const { setWallpaperFromFile } = await load();
		expect(await setWallpaperFromFile(undefined)).toBe(false);
	});
});

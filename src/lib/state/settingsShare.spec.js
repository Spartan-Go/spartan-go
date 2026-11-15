/**
 * Share links. A link holds a student's settings, class names, rooms and teachers, so where it keeps them matters:
 * after a "?" a browser sends them to the website with the page request (and the host can log them); after a "#"
 * it never does. New links use the "#"; links made before 2.2 used the "?" and still import.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';

/** In-memory localStorage. @param {Record<string, string>} [seed] */
function memoryStorage(seed = {}) {
	const m = new Map(Object.entries(seed));
	return {
		/** @param {string} k */ getItem: (k) => (m.has(k) ? m.get(k) : null),
		/** @param {string} k @param {string} v */ setItem: (k, v) => void m.set(k, String(v)),
		/** @param {string} k */ removeItem: (k) => void m.delete(k),
		/** @param {string} k */ peek: (k) => JSON.parse(m.get(k) ?? 'null')
	};
}

/** A cold start with this storage. @param {Record<string, string>} [seed] */
async function boot(seed = {}) {
	vi.resetModules();
	const store = memoryStorage(seed);
	vi.stubGlobal('localStorage', store);
	return { ...(await import('./settings.svelte.js')), store };
}

afterEach(() => vi.unstubAllGlobals());

const NAMES = JSON.stringify({ PERIOD_1: 'Spanish 3', PERIOD_2: 'AP Chemistry' });
const META = JSON.stringify({
	PERIOD_1: { room: 'B204', teacher: 'Sra. Lopez' },
	PERIOD_2: { room: 'C12', teacher: 'Mr. Smith' }
});

describe('building a link', () => {
	it('keeps everything after a "#", and puts nothing in the query string the website would receive', async () => {
		const { buildShareLink } = await boot({ 'spartan.names': NAMES, 'spartan.meta': META });
		const link = buildShareLink('https://spartan.example', '/');
		const url = new URL(link);
		expect(url.search).toBe(''); // what a browser sends to the website: the address and nothing more
		expect(url.pathname).toBe('/');
		expect(url.hash.startsWith('#import=')).toBe(true);
		expect(link).not.toContain('?');
		// The sentence in the finding: the class names, rooms and teachers are in there, after the "#" only.
		const [beforeHash, afterHash] = link.split('#');
		expect(beforeHash).toBe('https://spartan.example/');
		expect(decodeURIComponent(afterHash)).toContain('import=');
		const code = decodeURIComponent(afterHash.replace('import=', ''));
		const payload = JSON.parse(decodeURIComponent(escape(atob(code))));
		expect(payload.n.PERIOD_1).toBe('Spanish 3');
		expect(payload.m.PERIOD_1).toEqual({ room: 'B204', teacher: 'Sra. Lopez' });
		for (const secret of ['Spanish', 'B204', 'Lopez', 'Smith', btoa('Spanish 3')])
			expect(beforeHash).not.toContain(secret);
	});

	it('works from a page that is not the home page', async () => {
		const { buildShareLink } = await boot();
		const link = buildShareLink('https://spartan.example', '/app/');
		expect(new URL(link).pathname).toBe('/app/');
		expect(new URL(link).search).toBe('');
	});
});

describe('reading a link', () => {
	it('finds the code after a "#", and after a "?" for links made before 2.2', async () => {
		const { shareCodeFromUrl } = await boot();
		expect(shareCodeFromUrl('', '#import=abc%3D')).toBe('abc=');
		expect(shareCodeFromUrl('?import=abc%3D', '')).toBe('abc=');
		expect(shareCodeFromUrl('?import=abc', '#import=xyz')).toBe('xyz'); // the new place wins
		expect(shareCodeFromUrl('?calendar', '')).toBeNull();
		expect(shareCodeFromUrl('', '')).toBeNull();
		expect(shareCodeFromUrl('', '#privacy')).toBeNull();
		expect(shareCodeFromUrl('?settings&import=abc', '')).toBe('abc');
	});

	it('puts back a "+" that arrived as a space, as the very oldest links need', async () => {
		const { shareCodeFromUrl } = await boot();
		expect(shareCodeFromUrl('?import=a+b/c=', '')).toBe('a+b/c=');
		expect(shareCodeFromUrl('', '#import=a+b/c=')).toBe('a+b/c=');
	});
});

describe('a link from one phone imports on another', () => {
	it('carries settings, class names, rooms and teachers, but never what the other phone shares', async () => {
		const a = await boot({
			'spartan.settings': JSON.stringify({ accent: 'teal', nav: 'side', shareStats: false }),
			'spartan.names': NAMES,
			'spartan.meta': META
		});
		const link = a.buildShareLink('https://spartan.example', '/');
		const url = new URL(link);

		const b = await boot({
			'spartan.settings': JSON.stringify({ shareStats: true, shareClasses: true })
		});
		const code = b.shareCodeFromUrl(url.search, url.hash);
		expect(code).not.toBeNull();
		b.importShared(/** @type {string} */ (code));
		expect(b.settings.accent).toBe('teal');
		expect(b.settings.nav).toBe('side');
		expect(b.customNames.PERIOD_1).toBe('Spanish 3');
		expect(b.customMeta.PERIOD_2).toEqual({ room: 'C12', teacher: 'Mr. Smith' });
		// The friend's own privacy choices are untouched by the link.
		expect(b.settings.shareStats).toBe(true);
		expect(b.settings.shareClasses).toBe(true);
	});

	it('still imports a link made the old way, with the code after a "?"', async () => {
		const a = await boot({ 'spartan.names': NAMES, 'spartan.meta': META });
		const fresh = new URL(a.buildShareLink('https://spartan.example', '/'));
		const code = a.shareCodeFromUrl('', fresh.hash);
		const old = `https://spartan.example/?import=${encodeURIComponent(/** @type {string} */ (code))}`;
		const u = new URL(old);

		const b = await boot();
		b.importShared(/** @type {string} */ (b.shareCodeFromUrl(u.search, u.hash)));
		expect(b.customNames.PERIOD_2).toBe('AP Chemistry');
	});

	it('refuses garbage without touching what is already saved', async () => {
		const b = await boot({ 'spartan.names': NAMES });
		expect(() => b.importShared('not a code')).toThrow();
		expect(b.customNames.PERIOD_1).toBe('Spanish 3');
	});
});

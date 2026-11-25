/**
 * What the bridge carries from the old address to the new one, and how it builds the new address. Pure: no DOM, no
 * globals beyond `btoa`, `unescape`, `encodeURIComponent` and `URLSearchParams`, so the page inlines this file at build
 * time (scripts/build-bridge.mjs strips the word `export`) and vitest imports it directly (src/lib/bridge/carry.spec.js).
 *
 * THE PRIVACY RULES, in the order they matter:
 *  1. An explicit ALLOWLIST of three storage keys is read: the settings, the class names, the rooms and teachers.
 *     Nothing else is ever read, so a key that is added to the app later can never be carried by accident. In particular
 *     the wallpaper (too big), the cached calendar (the new address downloads its own, and carrying it would let a forged
 *     link plant fake events), the briefing cache, the "What's new" record, the usage record and the owner's dashboard key
 *     (a secret that must never be in any address) are not read.
 *  2. The data travels after a "#", which a browser never sends to any website, and never in the path or the query.
 *  3. Nothing is written or deleted in the old address's storage: this file only ever calls `getItem`.
 *
 * The code has exactly the share link's format (src/lib/state/settings.svelte.js, buildShareLink): the same JSON
 * `{ s, n, m }`, base64 of its UTF-8, URL-encoded. The receiver is `importMoved` in the same file. One difference on
 * purpose: the two privacy choices (`shareStats`, `shareClasses`) stay inside `s` here, because a student who switched
 * sharing OFF must stay off at the new address. The receiver honours only a `false`, never a `true`.
 */

/** The three storage keys the bridge reads, by the part of the code they fill. The ONLY keys it ever reads. */
export const CARRY_KEYS = Object.freeze({
	s: 'spartan.settings',
	n: 'spartan.names',
	m: 'spartan.meta'
});

/**
 * The most characters the finished, URL-encoded code may have. A class list is a few hundred characters, but a browser,
 * a school filter or a messaging app can refuse a very long address, and a student must never be stranded by one. Over
 * this the rooms and teachers (`m`) are dropped first, then the class names (`n`), and if even the settings alone are too
 * long nothing is carried. Dropping a part loses that part, never the move.
 */
export const MAX_CODE_CHARS = 6000;

/**
 * Whether the address already holds a normal share code (`#import=` or `?import=`), the same test the app uses
 * (shareCodeFromUrl in src/lib/state/settings.svelte.js): such a link is forwarded untouched. An EMPTY code (`#import=`
 * and nothing after it) is not a share: the app rejects it and changes nothing, so the student's own data is carried
 * instead of being lost to it.
 * @param {string} search location.search @param {string} hash location.hash
 * @returns {boolean}
 */
export function hasShareCode(search, hash) {
	for (const part of [hash.replace(/^#/, ''), search.replace(/^\?/, '')]) {
		if (new URLSearchParams(part).get('import')) return true;
	}
	return false;
}

/**
 * One saved value as a non-empty object, or null: a missing, blank or corrupt value, or one that is not an object, is
 * skipped. A `getItem` that throws is NOT caught here.
 * @param {{ getItem(key: string): string | null }} storage @param {string} key
 * @returns {Record<string, unknown> | null}
 */
function readObject(storage, key) {
	const raw = storage.getItem(key);
	if (typeof raw !== 'string' || raw.trim() === '') return null;
	let value;
	try {
		value = JSON.parse(raw);
	} catch {
		return null;
	}
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	return Object.keys(value).length ? value : null;
}

/**
 * What this browser has saved, from the three allowed keys only. A missing, blank or corrupt one is skipped. Storage that
 * throws (blocked site data) means nothing is carried at all, not half of it.
 * @param {{ getItem(key: string): string | null } | null | undefined} storage
 * @returns {{ s?: Record<string, unknown>, n?: Record<string, unknown>, m?: Record<string, unknown> }}
 */
export function readPayload(storage) {
	/** @type {{ s?: Record<string, unknown>, n?: Record<string, unknown>, m?: Record<string, unknown> }} */
	const out = {};
	if (!storage) return out;
	try {
		for (const part of /** @type {const} */ (['s', 'n', 'm'])) {
			const value = readObject(storage, CARRY_KEYS[part]);
			if (value) out[part] = value;
		}
	} catch {
		return {};
	}
	return out;
}

/**
 * The code, built exactly like buildShareLink builds it (do not "tidy" this: src/lib/bridge/carry.spec.js compares the
 * two, so they can never drift apart): base64 of the JSON's UTF-8 bytes. Not yet URL-encoded.
 * @param {object} payload
 * @returns {string}
 */
export function encodeCode(payload) {
	return btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
}

/**
 * The `#moved=CODE` for a payload, or '' when there is nothing to carry. Too long (see MAX_CODE_CHARS): the rooms and
 * teachers go first, then the class names, then, if even the settings alone are too long, everything.
 * @param {{ s?: object, n?: object, m?: object }} payload
 * @returns {string}
 */
export function movedHash(payload) {
	const p = { ...payload };
	/** @returns {string} */
	const encoded = () => encodeURIComponent(encodeCode(p));
	for (const drop of /** @type {const} */ (['m', 'n', null])) {
		if (!p.s && !p.n && !p.m) return '';
		const code = encoded();
		if (code.length <= MAX_CODE_CHARS) return '#moved=' + code;
		if (drop) delete p[drop];
	}
	return '';
}

/**
 * The app's own pages, the only addresses on the new site that answer with the app and then apply a code
 * (src/routes: the home page, the calendar, the settings, the owner's dashboard).
 */
export const APP_PAGES = Object.freeze(['/', '/calendar', '/settings', '/admin']);

/**
 * The path a visit is sent to on the new address. One of the app's own pages goes to that same page (one trailing slash
 * is tolerated: "/calendar/" is "/calendar"). EVERYTHING else goes to "/": an old bookmark of a file name
 * ("/index.html", "/calendar.html"), a path that was never a page, an address of the old site's API, or an odd
 * double-slash path. Measured on the real Cloudflare Pages runtime (docs/moving-hosts.md, "What the new address does
 * with each path"): such a path is answered with a "not found" status, an address under /api never starts the app at all
 * (so the code would never be applied), and a path that starts with two slashes leaves the "#moved=" code in the
 * address bar and the history. Sending them to "/" costs nothing: the student lands on the home page with their settings.
 * @param {string} pathname location.pathname
 * @returns {string}
 */
export function targetPath(pathname) {
	const bare = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
	return APP_PAGES.includes(bare) ? bare : '/';
}

/**
 * Where to send this visit: the new address, on the same page if it is one of the app's own (see targetPath), with the
 * same query, and either the share code left exactly as it came, or the student's own data after a "#moved=". Never the
 * incoming hash otherwise: a "#moved=" that arrives at the old address is not forwarded, only what this browser really
 * has saved.
 * @param {string} newOrigin e.g. https://spartan-go.pages.dev, no trailing slash
 * @param {{ pathname: string, search: string, hash: string }} loc location
 * @param {{ getItem(key: string): string | null } | null | undefined} storage
 * @returns {string}
 */
export function destination(newOrigin, loc, storage) {
	const base = newOrigin + targetPath(loc.pathname) + loc.search;
	if (hasShareCode(loc.search, loc.hash)) return base + loc.hash;
	return base + movedHash(readPayload(storage));
}

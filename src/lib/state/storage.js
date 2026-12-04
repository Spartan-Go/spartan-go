/**
 * localStorage access. The keys are a CONTRACT with every student's browser:
 * renaming one silently wipes their class names. They match the pre-SvelteKit app.
 */
export const KEYS = {
	settings: 'spartan.settings',
	names: 'spartan.names',
	meta: 'spartan.meta',
	briefPrefix: 'spartan.brief.',
	// The last good calendar feed. Without it a cold start offline forgot every
	// minimum day, assembly and event until the next successful sync.
	live: 'spartan.live',
	// The wallpaper: ONE data URL string (not JSON), a JPEG at most 1600 px on the long side.
	// Version 1.4 removed the feature but never deleted the key, so students who set a
	// wallpaper before still have it here. Never rename or reshape it.
	wallpaper: 'spartan.wallpaper',
	// The last version whose "What's new" card this phone has been through: one plain string such as
	// "2.2" (not JSON). Added in 2.2, so a phone that has never run 2.2 simply has no such key.
	seen: 'spartan.seen',
	// Usage counts (added in 2.2): { last: 'YYYY-MM-DD' of the last ping, first: boolean, asks: {instant, ai,
	// device, offline, none} counted since the last ping, classesSent: boolean, sent: { classes, teachers } }.
	// NO identifier anywhere in it. A phone that has never run 2.2 simply has no such key.
	stats: 'spartan.stats',
	// The first name a student may type in Settings for the Home greeting (added after the first 2.4 release, with no version of its own): ONE plain string (not JSON), at most
	// 20 characters, cleaned on the way in and on the way out (yourName.js). A key of its own, on purpose, and not a field of
	// spartan.settings: everything that copies or shares the settings (a share link, a moved code, a build from before the
	// name) then cannot carry it, whatever it does with the settings. A phone that never typed one has no such key.
	name: 'spartan.name'
};

/**
 * The saved keys that mean "this phone has used the app before". A brand-new visitor has none of them.
 * (The briefing cache is left out on purpose: it is written by the app itself on the very first visit.)
 */
export const DATA_KEYS = [KEYS.settings, KEYS.names, KEYS.meta, KEYS.live, KEYS.wallpaper];

/**
 * The saved keys a student writes with their own hands: their settings, their class names, their rooms and teachers.
 * A move from the old address (docs/moving-hosts.md) never overwrites these. The rest of DATA_KEYS does not mean "this
 * student has set things up here": the calendar copy is the app's own download, written a second or two after any plain
 * visit, and a wallpaper is never moved at all. Counting them would stop a student who merely opened the new address
 * first from ever being moved.
 */
export const OWN_DATA_KEYS = [KEYS.settings, KEYS.names, KEYS.meta];

/**
 * One saved string, or null when there is none or storage is blocked.
 * @param {string} key @returns {string | null}
 */
export function loadText(key) {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

/**
 * @param {string} key @param {string} value
 * @returns {boolean} whether it was saved
 */
export function saveText(key, value) {
	try {
		localStorage.setItem(key, value);
		return true;
	} catch {
		return false; /* private mode or storage full: the app still works, it just won't remember */
	}
}

/**
 * Takes a saved key away. Nothing happens when storage is blocked.
 * @param {string} key
 */
export function removeText(key) {
	try {
		localStorage.removeItem(key);
	} catch {
		/* blocked storage: there is nothing saved to take away */
	}
}

/**
 * Whether any of these keys holds a value. Blocked storage counts as "no".
 * @param {readonly string[]} keys @returns {boolean}
 */
export function hasAnyStored(keys) {
	return keys.some((k) => loadText(k) !== null);
}

/**
 * @template {Record<string, any>} T
 * @param {string} key @param {T} fallback @returns {T}
 */
export function loadJSON(key, fallback) {
	try {
		const v = JSON.parse(localStorage.getItem(key) ?? 'null');
		return v && typeof v === 'object' ? { ...fallback, ...v } : { ...fallback };
	} catch {
		return { ...fallback };
	}
}

/** @param {string} key @param {unknown} value */
export function saveJSON(key, value) {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {
		/* private mode or storage full — the app still works, it just won't remember */
	}
}

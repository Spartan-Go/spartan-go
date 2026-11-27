import { DEFAULT_SETTINGS, ACCENTS } from '#lib/schedule/data.js';
import { KEYS, OWN_DATA_KEYS, loadJSON, saveJSON, hasAnyStored } from './storage.js';

/**
 * @typedef {{grade:'highSchool'|'middleSchool', showP0:boolean, h24:boolean,
 *   appearance:'system'|'light'|'dark', lunchSlot:'auto'|'early'|'late',
 *   nav:'top'|'side', accent:string, notify:boolean, notifyMin:string,
 *   shareStats:boolean, shareClasses:boolean}} Settings
 */

/**
 * The defaults, plus the two privacy choices (2.2). They live here and not in DEFAULT_SETTINGS because a
 * share link resets everything to DEFAULT_SETTINGS, and a friend's link must never change what YOUR phone shares.
 * Saved settings from before 2.2 simply gain these two with their defaults.
 */
const DEFAULTS = { ...DEFAULT_SETTINGS, shareStats: true, shareClasses: false };
const PRIVATE_KEYS = ['shareStats', 'shareClasses'];

/**
 * The values each choice in Settings can have (the same lists the Settings page offers). A code from outside (a share
 * link, a moved code) is only a string of text anybody can write, so a value that is not in its list is dropped and the
 * default stays. Without this a hand-made link could save a grade that does not exist, and every later visit to Home
 * failed to draw (there is no schedule for it).
 * @type {Record<string, string[]>}
 */
const CHOICES = {
	grade: ['highSchool', 'middleSchool'],
	appearance: ['system', 'light', 'dark'],
	lunchSlot: ['auto', 'early', 'late'],
	nav: ['top', 'side'],
	accent: Object.keys(ACCENTS),
	notifyMin: ['2', '5', '10']
};

/**
 * The settings of a code with every choice that is not one of the app's own dropped. A reminder lead may arrive as a
 * number (5 for '5'): it is kept as it came, as it always was.
 * @param {Record<string, unknown>} s
 * @returns {Record<string, unknown>}
 */
function knownChoices(s) {
	const out = { ...s };
	for (const [k, list] of Object.entries(CHOICES)) {
		if (!Object.hasOwn(out, k)) continue;
		const v = out[k];
		const fine =
			typeof v === 'string'
				? list.includes(v)
				: k === 'notifyMin' && typeof v === 'number' && list.includes(String(v));
		if (!fine) delete out[k];
	}
	return out;
}

/** @type {Settings} */
export const settings = $state(/** @type {Settings} */ (loadJSON(KEYS.settings, DEFAULTS)));
// A student who has counting off has not agreed to share class names either, whatever an older save says. The class
// switch is off and greyed out while counting is off, and turning counting back on never turns it on again.
if (settings.shareStats !== true) settings.shareClasses = false;
/** @type {Record<string,string>} period key -> the student's own class name */
export const customNames = $state(loadJSON(KEYS.names, {}));
/** @type {Record<string,{room?:string,teacher?:string}>} */
export const customMeta = $state(loadJSON(KEYS.meta, {}));

export const saveSettings = () => saveJSON(KEYS.settings, $state.snapshot(settings));
export const saveNames = () => saveJSON(KEYS.names, $state.snapshot(customNames));
export const saveMeta = () => saveJSON(KEYS.meta, $state.snapshot(customMeta));

/**
 * @template {keyof Settings} K
 * @param {K} key @param {Settings[K]} value
 */
export function setSetting(key, value) {
	settings[key] = value;
	saveSettings();
}

/**
 * The student's master privacy switch. Turning counting off turns class sharing off too, so turning counting back
 * on later is a fresh choice about class names, never a silent resume.
 * @param {boolean} on
 */
export function setShareStats(on) {
	settings.shareStats = on;
	if (!on) settings.shareClasses = false;
	saveSettings();
}

/** @param {string} key @param {string} value */
export function setClassName(key, value) {
	const v = value.trim();
	if (v) customNames[key] = v;
	else delete customNames[key];
	saveNames();
}

/** @param {string} key @param {'room'|'teacher'} field @param {string} value */
export function setClassMeta(key, field, value) {
	const cur = { ...(customMeta[key] ?? {}) };
	const v = value.trim();
	if (v) cur[field] = v;
	else delete cur[field];
	if (Object.keys(cur).length) customMeta[key] = cur;
	else delete customMeta[key];
	saveMeta();
}

/**
 * The share code in a page address, or null. New links keep it after the "#" (`#import=`): a browser never sends
 * that part to the website, so the class names, rooms and teachers inside it stay between the two phones. Links
 * made before 2.2 have it after the "?" (`?import=`), which the browser does send, and are still read. Legacy
 * links put raw base64 there, so a "+" arrives as a space: put it back.
 * @param {string} search location.search @param {string} hash location.hash
 * @returns {string | null}
 */
export function shareCodeFromUrl(search, hash) {
	for (const part of [hash.replace(/^#/, ''), search.replace(/^\?/, '')]) {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- read once, never mutated
		const p = new URLSearchParams(part);
		if (p.has('import')) return String(p.get('import')).replace(/ /g, '+');
	}
	return null;
}

/**
 * The share code's text, back into the payload it holds. Throws on anything that is not one (not base64, not JSON).
 * @param {string} code
 * @returns {any}
 */
function decodeCode(code) {
	return JSON.parse(decodeURIComponent(escape(atob(code))));
}

/**
 * Put a decoded payload into the app (the caller saves it). The settings start again from the defaults plus the payload's
 * (never its two privacy choices, and never a choice the app does not have: see CHOICES), the class names and the rooms
 * are replaced, and a part that is missing or is not an object leaves what is there alone.
 * @param {any} data
 */
function applyPayload(data) {
	if (data.s && typeof data.s === 'object') {
		// What a phone shares is its owner's choice: a link can carry everything else, never that.
		const theirs = knownChoices({ ...data.s });
		for (const k of PRIVATE_KEYS) delete theirs[k];
		Object.assign(settings, DEFAULT_SETTINGS, theirs);
	}
	if (data.n && typeof data.n === 'object') {
		for (const k of Object.keys(customNames)) delete customNames[k];
		Object.assign(customNames, data.n);
	}
	if (data.m && typeof data.m === 'object') {
		for (const k of Object.keys(customMeta)) delete customMeta[k];
		Object.assign(customMeta, data.m);
	}
}

/**
 * Apply a share link's code (see shareCodeFromUrl). Same format as before the port, so links that
 * students already sent each other keep working.
 * @param {string} code
 */
export function importShared(code) {
	applyPayload(decodeCode(code));
	saveSettings();
	saveNames();
	saveMeta();
}

/**
 * The code of a student arriving from the old address, or null. The old address (see docs/moving-hosts.md and
 * bridge/) sends its students here with the same code a share link has, but under its own name: `#moved=`. It is read
 * from the part after the "#" ONLY. A "?moved=" is a query string, which a browser sends to the website, and what is
 * carried (class names, rooms, teachers) must never travel there, so it is not even looked at. A "+" that arrived as a
 * space is put back, as shareCodeFromUrl does.
 * @param {string} hash location.hash
 * @returns {string | null}
 */
export function movedCodeFromUrl(hash) {
	// location.hash is '' or starts with "#". URLSearchParams would also drop a leading "?", so a query string handed in
	// by mistake would be read: refuse anything that is not a hash.
	if (!hash.startsWith('#')) return null;
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- read once, never mutated
	const p = new URLSearchParams(hash.slice(1));
	return p.has('moved') ? String(p.get('moved')).replace(/ /g, '+') : null;
}

/**
 * Whether an address still holds a code of either kind: a share code (`#import=` or `?import=`) or a moved code
 * (`#moved=`). The layout cleans the address after reading it, and asks this to be sure the cleaning happened on every
 * path, not only on the app's own pages.
 * @param {string} search location.search @param {string} hash location.hash
 * @returns {boolean}
 */
export function hasCodeInUrl(search, hash) {
	return shareCodeFromUrl(search, hash) !== null || movedCodeFromUrl(hash) !== null;
}

/**
 * The most characters a moved code may have. The same number as the bridge's own cap (MAX_CODE_CHARS in
 * bridge/carry.js, which a test compares): a finished code from the bridge is never longer, so a longer one did not come
 * from it, and is not applied.
 */
export const MAX_MOVED_CODE_CHARS = 6000;

/**
 * Apply the code of a student moving their OWN data here: exactly importShared, plus the two privacy choices, in one
 * direction only. A student who switched sharing OFF must stay off here, instead of silently going back to the default
 * (on). So a `false` is honoured; a `true`, or anything that is not exactly the boolean `false`, is ignored, which means
 * a forged link can never turn sharing on. Class sharing also stays off when counting is off, as it does when the app
 * starts. A malformed code throws before anything is touched.
 * Returns `remindersOff`: true when the code had Class reminders ON and they came over OFF (no permission here), so the
 * student can be told.
 * @param {string} code
 * @returns {{ remindersOff: boolean }}
 */
export function importMoved(code) {
	if (code.length > MAX_MOVED_CODE_CHARS) throw new Error('not a moved code: too long');
	const data = decodeCode(code);
	// What the bridge sends is an object with at least one part that holds something (it leaves out a part that is empty).
	// Anything else is not from it (a number, a list, `null`, `{}`, or `{"s":{},"n":{},"m":{}}`, which would only reset the
	// settings to their defaults), so it is malformed: nothing is touched and the student is not told their settings came
	// over.
	const isObject = (/** @type {unknown} */ v) => !!v && typeof v === 'object' && !Array.isArray(v);
	const holdsSomething = (/** @type {any} */ v) => isObject(v) && Object.keys(v).length > 0;
	if (
		!isObject(data) ||
		!(holdsSomething(data.s) || holdsSomething(data.n) || holdsSomething(data.m))
	)
		throw new Error('not a moved code');
	const mine = isObject(data.s) ? data.s : {};
	// Only the settings this app has: a key it does not know is never written into the saved settings.
	/** @type {Record<string, unknown>} */
	const known = {};
	for (const k of Object.keys(DEFAULTS)) if (Object.hasOwn(mine, k)) known[k] = mine[k];
	applyPayload({ s: isObject(data.s) ? known : undefined, n: data.n, m: data.m });
	for (const k of PRIVATE_KEYS) {
		if (known[k] === false) /** @type {Record<string, unknown>} */ (settings)[k] = false;
	}
	if (settings.shareStats !== true) settings.shareClasses = false;
	// A browser's permission to send notifications belongs to one address, and this address has not been given one unless
	// it says so. A switch that came over "on" with no permission behind it would show on and never fire a reminder, so it
	// comes over off, and turning it on asks the browser again (enableNotify). The settings the student did not bring are
	// not touched.
	let remindersOff = false;
	if (
		isObject(data.s) &&
		(typeof Notification === 'undefined' || Notification.permission !== 'granted')
	) {
		remindersOff = data.s.notify === true;
		settings.notify = false;
	}
	saveSettings();
	saveNames();
	saveMeta();
	return { remindersOff };
}

/**
 * The student arrives from the old address: apply what they brought, if it should be applied. Runs once, before the
 * first render, after a share link's import.
 *  - A normal share code (#import= or ?import=) in the same address wins: `shareCode` is not null and this does nothing.
 *  - A browser where the student has already set things up here is left alone, whatever the address says: their own
 *    settings, class names or rooms (OWN_DATA_KEYS) are never overwritten. The app's own saves do not count: a calendar copy
 *    or a seen record is written by a plain visit, and a student who only opened this address first still gets moved.
 *  - A malformed code keeps whatever is saved and throws nothing into the page.
 * `present` is whether the address carried a moved code at all, so the caller can clean it out of the address bar and
 * the history entry even when it was not applied.
 * @param {string} hash location.hash
 * @param {string | null} shareCode what shareCodeFromUrl found
 * @returns {{ present: boolean, applied: boolean, remindersOff: boolean }}
 */
export function takeMoved(hash, shareCode) {
	const code = movedCodeFromUrl(hash);
	if (code === null) return { present: false, applied: false, remindersOff: false };
	// An empty share code (`#import=` and nothing after it) is not a share: importShared rejects it and changes nothing.
	if ((shareCode !== null && shareCode !== '') || hasAnyStored(OWN_DATA_KEYS))
		return { present: true, applied: false, remindersOff: false };
	try {
		const { remindersOff } = importMoved(code);
		return { present: true, applied: true, remindersOff };
	} catch {
		// A malformed code: keep the student's data and say nothing, as a bad share link does.
		return { present: true, applied: false, remindersOff: false };
	}
}

/** @param {string} origin @param {string} pathname */
export function buildShareLink(origin, pathname) {
	const mine = { ...$state.snapshot(settings) };
	// Your privacy choices stay on your phone: they are not part of what you send a friend.
	for (const k of PRIVATE_KEYS) delete (/** @type {Record<string, unknown>} */ (mine)[k]);
	const payload = {
		s: mine,
		n: $state.snapshot(customNames),
		m: $state.snapshot(customMeta)
	};
	// URL-encode the base64: a raw "+" arrives as a space and the import fails
	// silently (BUG-SET-01). The importer also repairs links made the old way.
	const code = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
	// After the "#", not the "?": a browser never sends the part after a "#" to the website, so the website's
	// server (and its logs) never see the class names, rooms and teachers inside the link.
	return origin + pathname + '#import=' + encodeURIComponent(code);
}

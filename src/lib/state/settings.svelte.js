import { DEFAULT_SETTINGS } from '#lib/schedule/data.js';
import { KEYS, loadJSON, saveJSON } from './storage.js';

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
 * Apply a share link's code (see shareCodeFromUrl). Same format as before the port, so links that
 * students already sent each other keep working.
 * @param {string} code
 */
export function importShared(code) {
	const data = JSON.parse(decodeURIComponent(escape(atob(code))));
	if (data.s && typeof data.s === 'object') {
		// What a phone shares is its owner's choice: a link can carry everything else, never that.
		const theirs = { ...data.s };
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
	saveSettings();
	saveNames();
	saveMeta();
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

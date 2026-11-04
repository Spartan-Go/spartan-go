import { DEFAULT_SETTINGS } from '#lib/schedule/data.js';
import { KEYS, loadJSON, saveJSON } from './storage.js';

/**
 * @typedef {{grade:'highSchool'|'middleSchool', showP0:boolean, h24:boolean,
 *   appearance:'system'|'light'|'dark', lunchSlot:'auto'|'early'|'late',
 *   nav:'top'|'side', accent:string, notify:boolean, notifyMin:string}} Settings
 */

/** @type {Settings} */
export const settings = $state(/** @type {Settings} */ (loadJSON(KEYS.settings, DEFAULT_SETTINGS)));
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
 * Apply a ?import= share link. Same format as before the port, so links that
 * students already sent each other keep working.
 * @param {string} code
 */
export function importShared(code) {
	const data = JSON.parse(decodeURIComponent(escape(atob(code))));
	if (data.s && typeof data.s === 'object') Object.assign(settings, DEFAULT_SETTINGS, data.s);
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
	const payload = {
		s: $state.snapshot(settings),
		n: $state.snapshot(customNames),
		m: $state.snapshot(customMeta)
	};
	// URL-encode the base64: a raw "+" arrives as a space and the import fails
	// silently (BUG-SET-01). The importer also repairs links made the old way.
	const code = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
	return origin + pathname + '?import=' + encodeURIComponent(code);
}

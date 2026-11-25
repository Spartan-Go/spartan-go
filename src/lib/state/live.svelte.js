/**
 * Data from the school's live calendar feed. The bell schedule never depends
 * on it; it adds events, overrides (assemblies, minimum days) and notes.
 * The last good copy is kept on the device, so all of that survives offline.
 */
import { KEYS, loadJSON, saveJSON } from './storage.js';

/** @typedef {{t:string,time?:string,loc?:string,url?:string}} CalEvent */
/** @typedef {'highSchool'|'middleSchool'} Grade */

export const live = $state({
	/** @type {Record<string, (CalEvent|string)[]>} */ events: {},
	/** @type {Record<string, string>} */ overrides: {},
	/** @type {Record<string, string>} */ notes: {},
	ok: false,
	syncing: false,
	/** which grade band the data above belongs to */
	/** @type {string|null} */ grade: null
});

/** @param {unknown} v */
const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Restore the copy the last good sync saved, if it is for `grade` (at startup,
 * before anything has asked, any band). live.ok stays false: it isn't a fresh
 * sync, and the Calendar tab's "Live" badge must not say it is.
 * @param {Grade} [grade]
 */
function hydrate(grade) {
	const s = loadJSON(KEYS.live, /** @type {Record<string, any>} */ ({}));
	if (s.grade !== 'highSchool' && s.grade !== 'middleSchool') return;
	if (grade && s.grade !== grade) return;
	if (!isMap(s.events) || !isMap(s.overrides) || !isMap(s.notes)) return;
	live.events = s.events;
	live.overrides = s.overrides;
	live.notes = s.notes;
	live.grade = s.grade;
}
hydrate();

/**
 * How long one sync may take, answer and all. The server gives the school's feed 8 seconds and its optional AI pass
 * 6 more, so a healthy answer is never later than this; a request that is still open after it is given up, so
 * `syncing` cannot stay on (and the Update button cannot stay busy) behind a server or a connection that has gone quiet.
 */
export const SYNC_TIMEOUT_MS = 20000;

// Counts syncs, so a slow answer can tell that a newer sync has started.
let seq = 0;
/** @type {Promise<boolean>} */ let newest = Promise.resolve(false);

/** @param {Grade} grade @returns {Promise<boolean>} */
export function syncCalendar(grade) {
	newest = sync(grade, ++seq);
	return newest;
}

/** @param {Grade} grade @param {number} mine @returns {Promise<boolean>} */
async function sync(grade, mine) {
	// A different grade band's data is wrong for this student, so drop it first.
	// Only a good sync replaces the saved copy, so switching back while still
	// offline finds that band's copy here again.
	if (live.grade !== grade) {
		live.events = {};
		live.overrides = {};
		live.notes = {};
		live.grade = grade;
		live.ok = false;
		hydrate(grade);
	}
	live.syncing = true;
	/** @type {{events: any, overrides: any, notes: any} | null} */ let feed = null;
	// One clock for the request and for reading its text (aborting ends both).
	const ctl = new AbortController();
	const timer = setTimeout(() => ctl.abort(), SYNC_TIMEOUT_MS);
	try {
		const id = grade === 'middleSchool' ? '2' : '3';
		const res = await fetch('/api/calendar?id=' + id, { cache: 'no-store', signal: ctl.signal });
		if (!res.ok) throw new Error('calendar ' + res.status);
		const data = await res.json();
		feed = { events: data.events || {}, overrides: data.overrides || {}, notes: data.notes || {} };
	} catch {
		/* offline, too slow, or the feed broke: below keeps the last good data */
	} finally {
		clearTimeout(timer);
	}
	// A newer sync started while this one waited (the student changed grade band;
	// the feed can take seconds, so that one may even have finished first). Its
	// answer is the one that counts: this one touches nothing, not even the saved
	// copy, and reports how that one went.
	if (mine !== seq) return newest;
	live.syncing = false;
	if (!feed) {
		// Keep the last good data. This used to wipe it, so a failed Update on bad
		// wifi made assemblies and minimum days disappear (BUG-CAL-05).
		live.ok = false;
		return false;
	}
	live.events = feed.events;
	live.overrides = feed.overrides;
	live.notes = feed.notes;
	live.grade = grade;
	live.ok = true;
	// The raw feed, not the $state proxies. Only a good sync is saved, so a
	// failed one can never overwrite the copy that works offline.
	saveJSON(KEYS.live, { grade, ...feed, savedAt: Date.now() });
	return true;
}

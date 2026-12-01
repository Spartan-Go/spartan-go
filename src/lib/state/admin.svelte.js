/**
 * The owner's dashboard (/admin), from the browser's side: sign in with the dashboard key, fetch the summary,
 * show what came back.
 *
 * The key (STATS_KEY on the server) is handled like this, and nothing else:
 *  - it is typed once into a password field, and sent only as the `x-stats-key` header of
 *    GET /api/stats/summary. Never in a URL, never in a cookie, never in localStorage;
 *  - after the server accepts it, it is kept in sessionStorage for this tab (so a reload does not ask again) and
 *    in a variable in this module. Closing the tab forgets it. A key the server refuses is never stored;
 *  - Sign out removes it from both and drops the summary.
 *
 * The page never shows anything the server did not return (readSummary in adminView.js forces the answer into
 * shape and invents nothing). A failed refresh keeps the last good numbers and marks them stale.
 */
import { readSummary } from '#lib/stats/adminView.js';

/** The one sessionStorage slot. Not part of the localStorage contract with students' phones. */
export const SESSION_SLOT = 'spartan.adminKey';
export const SUMMARY_URL = '/api/stats/summary';
/** A wrong key is answered after a delay of up to 3 s (on purpose), so the wait is generous. */
const TIMEOUT_MS = 25000;

/**
 * @typedef {'signedout'|'loading'|'ready'|'error'} Status
 * @typedef {'' | 'empty' | 'badkey' | 'expired' | 'offline' | 'unavailable' | 'unexpected'} Problem
 */

export const admin = $state({
	/** signedout: the key form. loading: a stored key is being tried. ready: the dashboard. error: a stored key, but no answer. */
	/** @type {Status} */ status: 'signedout',
	/** @type {import('#lib/stats/adminView.js').Summary | null} */ summary: null,
	/** What went wrong, for one calm line. With a summary on screen it means "this is out of date". */
	/** @type {Problem} */ problem: '',
	/** A request is in flight. */
	busy: false,
	/** When the numbers on screen were fetched (ms since 1970), or 0. */
	fetchedAt: 0
});

/** @type {string} the key, in memory only */
let memoryKey = '';
/** @type {AbortController | null} */
let inflight = null;

/** @returns {string} */
function readSession() {
	try {
		return sessionStorage.getItem(SESSION_SLOT) ?? '';
	} catch {
		return ''; /* blocked storage: the key then lives in memory for this page only */
	}
}
/** @param {string} key */
function writeSession(key) {
	try {
		sessionStorage.setItem(SESSION_SLOT, key);
	} catch {
		/* nothing to do: it is still in memory */
	}
}
function clearSession() {
	try {
		sessionStorage.removeItem(SESSION_SLOT);
	} catch {
		/* nothing stored */
	}
}

/**
 * Ask the server for the summary with this key.
 * @param {string} key
 * @returns {Promise<{ ok: true, summary: import('#lib/stats/adminView.js').Summary } | { ok: false, problem: Problem }>}
 */
async function request(key) {
	inflight?.abort();
	const ctrl = new AbortController();
	inflight = ctrl;
	const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
	try {
		const res = await fetch(SUMMARY_URL, {
			method: 'GET',
			headers: { 'x-stats-key': key },
			cache: 'no-store',
			credentials: 'omit',
			referrerPolicy: 'no-referrer',
			signal: ctrl.signal
		});
		if (res.status === 401) return { ok: false, problem: 'badkey' };
		if (!res.ok) return { ok: false, problem: 'unavailable' };
		/** @type {unknown} */
		let body;
		try {
			body = await res.json();
		} catch {
			return { ok: false, problem: 'unexpected' };
		}
		const summary = readSummary(body);
		return summary ? { ok: true, summary } : { ok: false, problem: 'unexpected' };
	} catch {
		return { ok: false, problem: 'offline' };
	} finally {
		clearTimeout(timer);
		if (inflight === ctrl) inflight = null;
	}
}

/**
 * Called when the page opens. With a key already kept for this tab, try it; otherwise stay on the key form.
 */
export async function start() {
	const key = readSession();
	if (!key) return;
	memoryKey = key;
	admin.status = 'loading';
	admin.busy = true;
	const r = await request(key);
	admin.busy = false;
	if (r.ok) return show(r.summary);
	if (r.problem === 'badkey') return refuse('expired');
	admin.status = 'error';
	admin.problem = r.problem;
}

/**
 * The key form was submitted. The key is stored only if the server accepts it.
 * @param {string} typed
 * @returns {Promise<boolean>} whether the dashboard is now showing
 */
export async function signIn(typed) {
	const key = typed.trim();
	if (!key) {
		admin.problem = 'empty';
		return false;
	}
	if (admin.busy) return false;
	admin.busy = true;
	admin.problem = '';
	const r = await request(key);
	admin.busy = false;
	if (!r.ok) {
		admin.problem = r.problem;
		return false;
	}
	memoryKey = key;
	writeSession(key);
	show(r.summary);
	return true;
}

/** Fetch again with the key already accepted. A failure keeps the last good numbers, marked stale. */
export async function refresh() {
	if (!memoryKey || admin.busy) return;
	admin.busy = true;
	const r = await request(memoryKey);
	admin.busy = false;
	if (r.ok) return show(r.summary);
	if (r.problem === 'badkey') return refuse('expired');
	admin.problem = r.problem;
	if (!admin.summary) admin.status = 'error';
}

/** Forget the key everywhere and drop the numbers. */
export function signOut() {
	inflight?.abort();
	memoryKey = '';
	clearSession();
	admin.summary = null;
	admin.problem = '';
	admin.fetchedAt = 0;
	admin.busy = false;
	admin.status = 'signedout';
}

/** The page closed: stop any request that is still waiting. */
export function stop() {
	inflight?.abort();
}

/** @param {import('#lib/stats/adminView.js').Summary} summary */
function show(summary) {
	admin.summary = summary;
	admin.fetchedAt = Date.now();
	admin.problem = '';
	admin.status = 'ready';
}

/** The server no longer accepts the key: forget it and go back to the form. @param {Problem} why */
function refuse(why) {
	memoryKey = '';
	clearSession();
	admin.summary = null;
	admin.fetchedAt = 0;
	admin.status = 'signedout';
	admin.problem = why;
}

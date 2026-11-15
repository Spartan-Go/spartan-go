/**
 * Anonymous usage counts, from this phone's side. Once a day, if the student has the switch on AND the server
 * says collection is on, the phone sends ONE small ping: which grade group and settings it uses, and how many
 * questions Ask answered. docs/privacy.md says exactly what, and src/lib/privacy.js has the same words the
 * Settings screen shows.
 *
 * What makes it safe, in code form:
 *  - nothing is sent until GET /api/stats/config answers { enabled: true }: a server that is off gets nothing;
 *  - a phone that cannot save anything asks nothing and sends nothing (it is tested first, with a throwaway value);
 *  - there is NO identifier anywhere. spartan.stats holds only the date of the last ping, whether the first
 *    ping went, whether the server was collecting the last time it was asked, the date the one-time notice was
 *    shown, the Ask counters since then, and what class names this phone has already counted;
 *  - a phone's FIRST count waits until a day after the one-time notice ("Anonymous usage counts are on..."), so
 *    the student has time to switch it off;
 *  - Ask is counted by outcome only (a number goes up), and only while the server is collecting; what was typed
 *    never reaches this file;
 *  - class and teacher names go only when "Share my class names" is on, only with the daily ping, normalised,
 *    and only the ones this phone has not counted yet. Rooms are never read;
 *  - every failure (offline, blocked storage, server down) is swallowed, and none of it waits on the screen.
 */
import { KEYS, loadJSON, saveJSON, loadText } from './storage.js';
import { showToast } from '#lib/toast.svelte.js';
import { PRIVACY } from '#lib/privacy.js';
import { settings, customNames, customMeta } from './settings.svelte.js';
import { wallpaper } from './wallpaper.svelte.js';
import { ondevice, checkOnDevice } from './ondevice.svelte.js';
import { APP_VERSION } from '#lib/changelog.js';
import { ASK_KEYS, ENUMS, MAX_ASK, MAX_NAMES, laDate, normaliseName } from '#lib/stats-shared.js';

/** The phone waits this long after the app opens before it does anything, so the app is never slowed down. */
export const IDLE_MS = 5000;
/** A ping that has not been answered after this long is given up on. */
const TIMEOUT_MS = 10000;
/** Coming back to the app checks again, but no sooner than this after the last check. */
export const RESUME_GAP_MS = 30 * 60 * 1000;
/** A count that did not get through is tried again after about this long (up to twice as long), a few times. */
export const RETRY_MS = 3 * 60 * 1000;
export const RETRIES = 3;
/** The one-time notice waits for an open dialog to close, checking this often, for up to a couple of minutes. */
export const BUSY_MS = 10000;
const BUSY_TRIES = 12;
/** The throwaway value used to find out whether this phone can save anything. It is removed at once. */
export const PROBE_KEY = 'spartan.stats.probe';
/** How many already-counted names a phone remembers, per kind. */
const REMEMBER = 60;
/** The periods whose names a student sees in Settings. Period 0 only while "Show Period 0" is on. */
const PERIODS = [
	'PERIOD_0',
	'PERIOD_1',
	'PERIOD_2',
	'PERIOD_3',
	'PERIOD_4',
	'PERIOD_5',
	'PERIOD_6'
];

/**
 * @typedef {{ last: string, first: boolean, on: boolean, told: string, asks: Record<string, number>,
 *   classesSent: boolean, sent: { classes: string[], teachers: string[] } }} StatsState
 */

/** Settings reads this. null until the server has answered; false shows "Not collecting right now." */
export const statsUi = $state({
	/** @type {boolean | null} */ collecting: null
});

/** @returns {StatsState} */
const blank = () => ({
	last: '',
	first: false,
	on: false,
	told: '',
	asks: Object.fromEntries(ASK_KEYS.map((k) => [k, 0])),
	classesSent: false,
	sent: { classes: [], teachers: [] }
});

/** @param {unknown} n */
const whole = (n) =>
	typeof n === 'number' && Number.isInteger(n) && n > 0 ? Math.min(n, MAX_ASK) : 0;
/** @param {unknown} a @returns {string[]} */
const strings = (a) =>
	Array.isArray(a) ? a.filter((x) => typeof x === 'string').slice(-REMEMBER) : [];

/**
 * spartan.stats, forced into shape: a damaged or older value still reads as something safe.
 * @returns {StatsState}
 */
export function readStats() {
	const raw = /** @type {Record<string, any>} */ (loadJSON(KEYS.stats, {}));
	const s = blank();
	if (typeof raw.last === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.last)) s.last = raw.last;
	if (typeof raw.told === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.told)) s.told = raw.told;
	s.first = raw.first === true;
	s.on = raw.on === true;
	for (const k of ASK_KEYS) s.asks[k] = whole(raw.asks?.[k]);
	s.classesSent = raw.classesSent === true;
	s.sent = { classes: strings(raw.sent?.classes), teachers: strings(raw.sent?.teachers) };
	return s;
}

/** @param {StatsState} s */
const writeStats = (s) => saveJSON(KEYS.stats, s);

/**
 * Whether this phone can remember anything. With blocked site data (private mode) the date of the last ping
 * could never be saved, and the phone would ping, and call itself new, on every single open. So it saves a
 * throwaway value, reads it back and removes it, and does nothing at all if that did not stick. The throwaway
 * value is not spartan.stats, so nothing is created on a phone while counting is off on the server.
 */
function storageWorks() {
	try {
		localStorage.setItem(PROBE_KEY, '1');
		const ok = localStorage.getItem(PROBE_KEY) === '1';
		localStorage.removeItem(PROBE_KEY);
		return ok;
	} catch {
		return false;
	}
}

/**
 * Count one Ask outcome. A number goes up and nothing else is kept. Does nothing when the student has the
 * switch off, so nothing at all is gathered for them, and does nothing until the server has said it is
 * collecting (so nothing piles up on a phone while counting is off). Never throws.
 * @param {'instant'|'ai'|'device'|'offline'|'none'} kind
 */
export function countAsk(kind) {
	try {
		if (settings.shareStats !== true || !ASK_KEYS.includes(kind)) return;
		const s = readStats();
		if (!s.on) return;
		s.asks[kind] = whole(s.asks[kind] + 1);
		writeStats(s);
	} catch {
		/* counting is never worth an error */
	}
}

/** The student turned the switch off: forget the counters waiting to be sent. Creates nothing that was not there. */
export function clearAskCounts() {
	try {
		if (loadText(KEYS.stats) === null) return;
		const s = readStats();
		for (const k of ASK_KEYS) s.asks[k] = 0;
		writeStats(s);
	} catch {
		/* nothing to forget */
	}
}

/**
 * The class and teacher names this phone has not counted yet, normalised and without repeats. Room numbers
 * are never read. Only the periods the student can see in Settings count.
 * @param {Record<string, unknown>} names @param {Record<string, any>} meta
 * @param {boolean} showP0 @param {StatsState['sent']} sent
 */
export function pendingNames(names, meta, showP0, sent) {
	const keys = PERIODS.filter((k) => showP0 || k !== 'PERIOD_0');
	/** @param {(string | null)[]} list @param {string[]} done */
	const fresh = (list, done) => {
		/** @type {string[]} */
		const out = [];
		for (const n of list) if (n !== null && !out.includes(n) && !done.includes(n)) out.push(n);
		return out.slice(0, MAX_NAMES);
	};
	return {
		classes: fresh(
			keys.map((k) => normaliseName(names[k], 'class')),
			sent.classes
		),
		teachers: fresh(
			keys.map((k) => normaliseName(meta[k]?.teacher, 'teacher')),
			sent.teachers
		)
	};
}

/**
 * @param {unknown} value @param {readonly string[]} allowed @param {string} fallback
 */
const pick = (value, allowed, fallback) =>
	typeof value === 'string' && allowed.includes(value) ? value : fallback;

/**
 * The ping, from what this phone holds right now. Pure: everything it needs is passed in.
 * @param {{ settings: Record<string, any>, stats: StatsState, wallpaper: boolean, ondevice: boolean,
 *   names: { classes: string[], teachers: string[] } | null }} input
 */
export function buildPing({
	settings: s,
	stats,
	wallpaper: hasWallpaper,
	ondevice: hasModel,
	names
}) {
	/** @type {Record<string, any>} */
	const ping = {
		v: APP_VERSION,
		first: !stats.first,
		band: s.grade === 'middleSchool' ? '78' : '912',
		lunch: pick(s.lunchSlot, ENUMS.lunch, 'auto'),
		p0: s.showP0 === true,
		h24: s.h24 === true,
		nav: pick(s.nav, ENUMS.nav, 'top'),
		theme: pick(s.appearance, ENUMS.theme, 'system'),
		accent: pick(s.accent, ENUMS.accent, 'blue'),
		wallpaper: hasWallpaper,
		notify: s.notify === true,
		ondevice: hasModel,
		asks: Object.fromEntries(ASK_KEYS.map((k) => [k, whole(stats.asks[k])]))
	};
	// Only a phone that opted in sends names, and only when it has new ones.
	if (names?.classes.length) ping.classes = names.classes;
	if (names?.teachers.length) ping.teachers = names.teachers;
	return ping;
}

/** @param {number} ms */
function timeout(ms) {
	try {
		return AbortSignal.timeout(ms);
	} catch {
		return undefined; // an old browser: the request simply has no time limit
	}
}

/** Never a cookie, never a referrer, never a cached answer. */
const PLAIN = /** @type {const} */ ({
	credentials: 'omit',
	cache: 'no-store',
	referrerPolicy: 'no-referrer'
});

/**
 * Whether the server is collecting counts right now: true, false, or null when it could not be asked.
 * @param {typeof fetch} [fetchFn]
 * @returns {Promise<boolean | null>}
 */
export async function fetchCollecting(fetchFn = globalThis.fetch) {
	try {
		const r = await fetchFn('/api/stats/config', { ...PLAIN, signal: timeout(TIMEOUT_MS) });
		if (!r.ok) return null;
		const j = await r.json();
		return j?.enabled === true ? true : j?.enabled === false ? false : null;
	} catch {
		return null;
	}
}

/** Settings asks this when the Privacy card is on screen. A failure just leaves the line out. */
export async function checkCollecting() {
	statsUi.collecting = await fetchCollecting();
}

let running = false;

/** A modal dialog is open (the What's new card, an event, the update log): a note shown now would be hidden behind it. */
const dialogOpen = () =>
	typeof document !== 'undefined' && !!document.querySelector('dialog[open]');

/** Chrome can leave "is the on-device model ready?" unanswered for a long time. The count does not wait for it. */
export const ONDEVICE_WAIT_MS = 2000;

/**
 * Wait for a promise, but never longer than `ms`.
 * @param {Promise<unknown>} work @param {number} ms
 */
async function untilOrTimeout(work, ms) {
	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let timer;
	try {
		await Promise.race([work, new Promise((resolve) => (timer = setTimeout(resolve, ms)))]);
	} finally {
		clearTimeout(timer);
	}
}

/** The one-time notice. A toast, so nothing is in the way; a failure to show it is not worth an error. */
function showNotice() {
	try {
		showToast(PRIVACY.firstOpen, { icon: 'shield' });
	} catch {
		/* no screen to show it on */
	}
}

/**
 * The student turned counting off on the server's side (or it was never on): a phone that held Ask tallies
 * forgets them, and stops tallying until the server says it is collecting again. Creates nothing that was not there.
 */
function forgetTallies() {
	if (loadText(KEYS.stats) === null) return;
	const s = readStats();
	if (!s.on && ASK_KEYS.every((k) => s.asks[k] === 0)) return;
	s.on = false;
	for (const k of ASK_KEYS) s.asks[k] = 0;
	writeStats(s);
}

/**
 * The daily ping, if one is due. Resolves to what happened, so tests (and curious people) can see it; the app
 * only looks at 'failed' and 'busy', to try again.
 *  'off'       the student has the switch off: nothing is asked or sent
 *  'done'      a ping already went today: nothing is asked or sent
 *  'offline'   no connection: nothing is asked or sent
 *  'nostorage' this phone cannot save anything (private mode): nothing is asked or sent, or it would count itself
 *              again on every open
 *  'disabled'  the server is not collecting (or could not be asked): nothing is sent
 *  'busy'      a first count is due but a dialog is open, so the one-time notice has not been shown yet
 *  'notified'  the one-time notice was just shown: a phone that has never been counted waits until a later day
 *  'waiting'   the notice was shown today: still waiting for a later day
 *  'sent'      one ping went, and this phone's record was updated
 *  'failed'    the ping did not go; the record is untouched and the app tries again soon, and on the next open
 * @param {{ fetch?: typeof fetch, today?: string, notice?: () => void }} [options]
 * @returns {Promise<'off'|'done'|'offline'|'nostorage'|'disabled'|'busy'|'notified'|'waiting'|'sent'|'failed'>}
 */
export async function reportStats({
	fetch: fetchFn = globalThis.fetch,
	today = laDate(),
	notice = showNotice
} = {}) {
	if (running) return 'done';
	running = true;
	try {
		if (settings.shareStats !== true) return 'off';
		const early = readStats();
		if (early.last === today) return 'done';
		// The one-time notice was shown today: this phone's first count waits for a later day. No request at all.
		if (!early.first && early.told !== '' && early.told >= today) return 'waiting';
		if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
		if (!storageWorks()) return 'nostorage';
		const enabled = await fetchCollecting(fetchFn);
		statsUi.collecting = enabled;
		if (enabled === false) forgetTallies();
		if (enabled !== true) return 'disabled';
		// The student may have switched it off while the question was on its way.
		if (settings.shareStats !== true) return 'off';

		// The server is collecting: from now on this phone tallies Ask answers (and not before).
		const known = readStats();
		if (!known.on) {
			known.on = true;
			writeStats(known);
		}
		// A phone that has never been counted tells its student first, and counts from a later day.
		if (!known.first && known.told === '') {
			if (dialogOpen()) return 'busy';
			notice();
			writeStats({ ...readStats(), told: today });
			return 'notified';
		}

		await untilOrTimeout(
			checkOnDevice().catch(() => {}),
			ONDEVICE_WAIT_MS
		);
		const before = readStats();
		const names =
			settings.shareClasses === true
				? pendingNames(
						$state.snapshot(customNames),
						$state.snapshot(customMeta),
						settings.showP0 === true,
						before.sent
					)
				: null;
		const body = buildPing({
			settings: $state.snapshot(settings),
			stats: before,
			wallpaper: !!wallpaper.src,
			ondevice: ondevice.availability === 'available',
			names
		});
		const res = await fetchFn('/api/stats/ping', {
			...PLAIN,
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
			signal: timeout(TIMEOUT_MS)
		});
		if (!res.ok) return 'failed';

		// Only now does the record change. Ask counts that came in while the ping was on its way stay for tomorrow.
		const after = readStats();
		after.last = today;
		after.first = true;
		for (const k of ASK_KEYS) after.asks[k] = whole(after.asks[k] - body.asks[k]);
		if (body.classes || body.teachers) {
			after.classesSent = true;
			after.sent.classes = [...after.sent.classes, ...(body.classes ?? [])].slice(-REMEMBER);
			after.sent.teachers = [...after.sent.teachers, ...(body.teachers ?? [])].slice(-REMEMBER);
		}
		writeStats(after);
		return 'sent';
	} catch {
		return 'failed';
	} finally {
		running = false;
	}
}

/**
 * Start the daily ping from the app shell: about 5 seconds after the app opens, once it is on screen, and never
 * on the owner's /admin page. It looks again when the student comes back to the app (at most every 30 minutes,
 * so an app that stays open across midnight still counts the new day), and a count that did not get through is
 * tried again a few minutes later, a few times. Nearly all of these looks do nothing and send nothing: once
 * today's count has gone, there is no request at all. Returns a function that cancels it.
 * @returns {() => void}
 */
export function startStats() {
	if (typeof window === 'undefined') return () => {};
	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let timer;
	let stopped = false;
	/** a look was due while the page was in the background */
	let pending = false;
	let lastRun = 0;
	let failed = 0;
	let busy = 0;
	/** @param {number} ms */
	const later = (ms) => {
		clearTimeout(timer);
		timer = setTimeout(go, ms);
	};
	/** @param {string} outcome */
	const settle = (outcome) => {
		if (stopped) return;
		if (outcome === 'failed' && failed < RETRIES) {
			failed += 1;
			later(RETRY_MS + Math.random() * RETRY_MS); // spread out, so a busy moment does not repeat itself
			return;
		}
		if (outcome === 'busy' && busy < BUSY_TRIES) {
			busy += 1;
			later(BUSY_MS);
			return;
		}
		if (outcome !== 'failed') failed = 0;
		if (outcome !== 'busy') busy = 0;
	};
	function go() {
		if (stopped || location.pathname.startsWith('/admin')) return;
		if (document.hidden) {
			// Not looking at it: wait until it is on screen, so a tab restored in the background is not "a day of use".
			pending = true;
			return;
		}
		pending = false;
		lastRun = Date.now();
		const run = () => void reportStats().then(settle);
		if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 3000 });
		else run();
	}
	const onVisible = () => {
		if (stopped || document.hidden) return;
		if (pending || !lastRun || Date.now() - lastRun >= RESUME_GAP_MS) later(IDLE_MS);
	};
	document.addEventListener('visibilitychange', onVisible);
	timer = setTimeout(go, IDLE_MS);
	return () => {
		stopped = true;
		clearTimeout(timer);
		document.removeEventListener('visibilitychange', onVisible);
	};
}

/**
 * Pure time helpers. Nothing in this file reads global state, so every
 * function can be tested by passing values in.
 */
import { SCHEDULE } from './data.js';

export const TZ = SCHEDULE.timezone;

/** @typedef {{y:number,m:number,d:number,hour:number,min:number,sec:number}} Parts */
/** @typedef {{y:number,m:number,d:number}} Ymd */

const fmt = new Intl.DateTimeFormat('en-US', {
	timeZone: TZ,
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	second: '2-digit',
	hour12: false
});

/**
 * Wall-clock parts in school time (America/Los_Angeles), whatever the device timezone.
 * @param {Date} date
 * @returns {Parts}
 */
export function partsInTZ(date) {
	/** @type {Record<string,string>} */
	const p = {};
	for (const part of fmt.formatToParts(date))
		if (part.type !== 'literal') p[part.type] = part.value;
	let h = parseInt(p.hour, 10);
	if (h === 24) h = 0;
	return { y: +p.year, m: +p.month, d: +p.day, hour: h, min: +p.minute, sec: +p.second };
}

/** Milliseconds the school zone is ahead of UTC at an instant (-8 hours in winter, -7 in summer). @param {number} epoch */
function zoneOffsetMs(epoch) {
	const p = partsInTZ(new Date(epoch));
	return Date.UTC(p.y, p.m - 1, p.d, p.hour, p.min, p.sec) - Math.floor(epoch / 1000) * 1000;
}

/**
 * The real instant of a school-zone wall-clock time: `minutes` after midnight on y-m-d, in America/Los_Angeles,
 * as epoch ms. Wall-clock arithmetic is wrong across the two clock changes of the year (the day is 23 or 25
 * hours long), so a count to a first bell on another day has to be taken between real instants.
 * @param {number} y @param {number} m @param {number} d @param {number} minutes
 */
export function schoolInstant(y, m, d, minutes) {
	const wall = Date.UTC(y, m - 1, d) + Math.round(minutes * 60000);
	// The offset belongs to the answer, not to the wall time read as UTC: one refinement settles it.
	const first = wall - zoneOffsetMs(wall);
	return wall - zoneOffsetMs(first);
}

/** Fractional minutes since midnight — fractional on purpose, so progress bars move smoothly. */
/** @param {Parts} p */
export const minutesOfDay = (p) => p.hour * 60 + p.min + p.sec / 60;

/** @param {number} y @param {number} m @param {number} d */
export const dateKey = (y, m, d) =>
	String(m).padStart(2, '0') + '/' + String(d).padStart(2, '0') + '/' + y;

/** @param {number} y @param {number} m @param {number} d */
export const weekdayOf = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/** @param {string} k "MM/DD/YYYY" @returns {Ymd} */
export function keyToYMD(k) {
	const a = k.split('/');
	return { m: +a[0], d: +a[1], y: +a[2] };
}

/** @param {number} y @param {number} m @param {number} d */
export const ymdNum = (y, m, d) => y * 10000 + m * 100 + d;

/** Whole days from `a` to `b`. @param {Ymd} a @param {Ymd} b */
export const dayDiff = (a, b) =>
	Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86400000);

/** Add n days. @param {Ymd} a @param {number} n @returns {Ymd} */
export function addDays(a, n) {
	const dt = new Date(Date.UTC(a.y, a.m - 1, a.d + n));
	return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

/** "08:30 AM" -> 510. @param {string} str */
export function parseClock(str) {
	const m = str.match(/(\d+):(\d+)\s*(AM|PM)/i);
	if (!m) return 0;
	let h = +m[1] % 12;
	if (/PM/i.test(m[3])) h += 12;
	return h * 60 + +m[2];
}

/** @param {number} mins @param {boolean} h24 */
export function formatClock(mins, h24) {
	let h = Math.floor(mins / 60),
		mm = Math.round(mins % 60);
	if (mm === 60) {
		mm = 0;
		h++;
	}
	if (h24) return String(h).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
	const ap = h >= 12 ? 'PM' : 'AM';
	let hh = h % 12;
	if (hh === 0) hh = 12;
	return hh + ':' + String(mm).padStart(2, '0') + ' ' + ap;
}

/** "MM/DD/YYYY" range test. @param {number} y @param {number} m @param {number} d @param {[string,string]} r */
export function inRange(y, m, d, r) {
	const k = ymdNum(y, m, d),
		a = r[0].split('/'),
		b = r[1].split('/');
	return k >= ymdNum(+a[2], +a[0], +a[1]) && k <= ymdNum(+b[2], +b[0], +b[1]);
}

/** mm:ss so the number visibly moves. @param {number} minsLeft */
export function clockParts(minsLeft) {
	const total = Math.max(0, Math.round(minsLeft * 60));
	const h = Math.floor(total / 3600),
		m = Math.floor((total % 3600) / 60),
		sec = total % 60;
	const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
	return h > 0 ? { main: h + ':' + pad(m), sec: pad(sec) } : { main: String(m), sec: pad(sec) };
}

/** Days and hours — nobody counts down 62 days by the second. @param {number} mins */
export function longCountdown(mins) {
	const t = Math.max(0, Math.round(mins));
	const d = Math.floor(t / 1440),
		h = Math.floor((t % 1440) / 60),
		mm = t % 60;
	if (d > 0) return { main: d + 'd', tail: String(h).padStart(2, '0') + 'h' };
	if (h > 0) return { main: h + 'h', tail: String(mm).padStart(2, '0') + 'm' };
	return { main: String(mm), tail: 'min' };
}

/** The longest countdown shown: 999d 23h. A real one is a school break at most; this only keeps an absurd input readable. */
const MAX_COUNTDOWN_MINS = 1000 * 1440 - 1;

/**
 * Whole minutes left, rounded UP: the count never reads 0 while any time remains, and it changes exactly
 * when a real minute boundary passes (12 min until the last second of the 12th minute, then 11).
 * A hair (1e-9 min, 60 ns) is forgiven, because the clock hands this a float built from
 * `min + sec / 60`: a true 12 must not become 13 because of the float's last bit. Anything not a finite
 * positive number is 0 (the period has changed), so the screen can never show NaN, and a huge one stops at
 * 999d 23h.
 * @param {number} minsLeft
 */
function wholeMinutesLeft(minsLeft) {
	if (!Number.isFinite(minsLeft) || minsLeft <= 0) return 0;
	return Math.min(MAX_COUNTDOWN_MINS, Math.max(1, Math.ceil(minsLeft - 1e-9)));
}

/**
 * The countdown, minutes only: `{ main: '12', tail: 'min' }` under an hour, `{ main: '1h', tail: '05m' }`
 * from an hour, `{ main: '1d', tail: '16h' }` from a day (longCountdown's forms, on the rounded-up
 * minute). Nobody needs the seconds, and a number that changes once a minute is calm to read.
 * @param {number} minsLeft
 */
export function countdownParts(minsLeft) {
	return longCountdown(wholeMinutesLeft(minsLeft));
}

/** "12 min", "1h 05m", "1d 16h": the same countdown as one line. @param {number} minsLeft */
export function countdownText(minsLeft) {
	const c = countdownParts(minsLeft);
	return c.main + ' ' + c.tail;
}

/**
 * The countdown spelled out for a screen reader: "12 minutes", "1 minute", "1 hour 5 minutes",
 * "1 day 16 hours". Says what the digits say (the same rounded-up minute), never "12 min".
 * @param {number} minsLeft
 */
export function countdownSpoken(minsLeft) {
	const t = wholeMinutesLeft(minsLeft);
	const d = Math.floor(t / 1440),
		h = Math.floor((t % 1440) / 60),
		m = t % 60;
	const unit = (/** @type {number} */ n, /** @type {string} */ word) =>
		n + ' ' + word + (n === 1 ? '' : 's');
	// Mirror the digits: a day shows days and hours, an hour shows hours and minutes.
	if (d > 0) return h > 0 ? unit(d, 'day') + ' ' + unit(h, 'hour') : unit(d, 'day');
	if (h > 0) return m > 0 ? unit(h, 'hour') + ' ' + unit(m, 'minute') : unit(h, 'hour');
	return unit(m, 'minute');
}

/**
 * THE BIG HEADER COUNTDOWN ONLY. Minutes while 60 seconds or more remain (exactly countdownParts), then, once LESS
 * than a minute is left, the seconds: `{ main: '45', tail: 'sec' }`. Everything else that talks about a countdown
 * (the "Next ... in 56 min" fact, Coming up, the briefing) keeps countdownParts / countdownText: minutes only.
 *
 * The sequence, for a count that moves by whole seconds (the app's clock does):
 *   120 s, 61 s   "2 min"       (rounded up, as ever)
 *   60 s          "1 min"       exactly a minute is still the minute form: there is no "60 sec"
 *   59 s ... 1 s  "59 sec" ... "1 sec"
 *   0, below, NaN "0 min"       (the period has changed by then; never negative, never NaN)
 * Between whole seconds the count is rounded UP, as the minutes are, so it never reads 0 while any time is left,
 * and capped at 59: 59.9 s left is "59 sec", not "60 sec". The same float forgiveness as wholeMinutesLeft (60 ns),
 * in both directions, so a true 60 s that the clock's `min + sec / 60` float made 59.999999999999 or 60.000000000001
 * is "1 min", and a true 45 s that came out as 45.00000000000001 is "45 sec", not "46 sec".
 * @param {number} minsLeft
 * @returns {number} whole seconds, 1 to 59, while less than a minute remains; 0 when it does not (the minute form)
 */
export function lastMinuteSeconds(minsLeft) {
	if (!Number.isFinite(minsLeft) || minsLeft <= 0) return 0;
	if (minsLeft >= 1 - 1e-9) return 0;
	return Math.min(59, Math.max(1, Math.ceil(minsLeft * 60 - 60e-9)));
}

/**
 * The big countdown: countdownParts, except that the last minute counts seconds ("45" + "sec").
 * @param {number} minsLeft
 */
export function bigCountdownParts(minsLeft) {
	const s = lastMinuteSeconds(minsLeft);
	return s > 0 ? { main: String(s), tail: 'sec' } : countdownParts(minsLeft);
}

/**
 * The big countdown spelled out for a screen reader: countdownSpoken, except "45 seconds" and "1 second" in the
 * last minute. Says what the digits say.
 * @param {number} minsLeft
 */
export function bigCountdownSpoken(minsLeft) {
	const s = lastMinuteSeconds(minsLeft);
	return s > 0 ? s + ' second' + (s === 1 ? '' : 's') : countdownSpoken(minsLeft);
}

/** @param {Intl.DateTimeFormatOptions} opts @param {number} y @param {number} m @param {number} d */
export const fmtDate = (y, m, d, opts) =>
	new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });

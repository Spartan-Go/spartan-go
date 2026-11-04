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

/** @param {Intl.DateTimeFormatOptions} opts @param {number} y @param {number} m @param {number} d */
export const fmtDate = (y, m, d, opts) =>
	new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });

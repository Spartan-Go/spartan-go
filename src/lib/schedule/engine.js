/**
 * The schedule engine: what kind of day a date is, which periods it has, and
 * the calendar questions built on top of that. Ported line-for-line from the
 * pre-SvelteKit app; the one change is that functions which depend on "today"
 * take it as an argument, so tests can pin any date.
 */
import {
	SCHEDULE,
	LUNCH_PATTERNS,
	EVENTS_FALLBACK,
	SCHEDULE_LABELS,
	PERIOD_LABELS,
	PERIOD_COLORS,
	SCHEDTYPE_COLORS
} from './data.js';
import {
	dateKey,
	weekdayOf,
	parseClock,
	formatClock,
	inRange,
	keyToYMD,
	ymdNum,
	dayDiff,
	addDays,
	fmtDate
} from './time.js';
import { settings, customNames, customMeta } from '#lib/state/settings.svelte.js';
import { live } from '#lib/state/live.svelte.js';

/** @typedef {import('./time.js').Ymd} Ymd */
/** @typedef {{key:string,name:string,start:number,end:number,passing:boolean}} Period */

const BREAKS = SCHEDULE.dateRanges.breaks;

/* ---------- lunch ---------- */

/** 7/8 and 9-12 swap the early lunch slot each year; "auto" follows the 2026-27 default. */
/** @param {string} grade */
export const defaultLunchSlot = (grade) => (grade === 'middleSchool' ? 'early' : 'late');
export const activeLunchSlot = () =>
	settings.lunchSlot === 'auto' || !settings.lunchSlot
		? defaultLunchSlot(settings.grade)
		: settings.lunchSlot;

/* ---------- day type and periods ---------- */

/** @param {string} t */
export const isNoSchool = (t) => t === 'NONE' || Object.hasOwn(BREAKS, t);

/**
 * Live feed overrides win, then the hardcoded overrides, then breaks, then
 * custom weeks (the January block switch), then the weekday default.
 * @param {number} y @param {number} m @param {number} d
 * @returns {string}
 */
export function scheduleTypeFor(y, m, d) {
	const key = dateKey(y, m, d);
	if (live.overrides[key]) return live.overrides[key];
	/** @type {Record<string,string>} */
	const fixed = SCHEDULE.overrides.all;
	if (fixed[key]) return fixed[key];
	for (const n in BREAKS) if (inRange(y, m, d, /** @type {any} */ (BREAKS)[n])) return n;
	/** @type {Record<string,string[]>} */
	const weeks = SCHEDULE.dateRanges.customWeeks;
	for (const n in weeks)
		if (inRange(y, m, d, /** @type {[string,string]} */ (weeks[n])))
			return /** @type {any} */ (SCHEDULE.customWeeks)[n][weekdayOf(y, m, d)];
	return /** @type {any} */ (SCHEDULE.defaults)[weekdayOf(y, m, d)];
}

/**
 * Every period of a date, sorted, with explicit passing periods between them.
 * @param {number} y @param {number} m @param {number} d
 * @returns {{type:string, periods:Period[]}}
 */
export function buildPeriods(y, m, d) {
	const type = scheduleTypeFor(y, m, d);
	if (isNoSchool(type)) return { type, periods: [] };
	/** @type {any} */
	const levels = SCHEDULE.gradeLevels;
	let map =
		levels[settings.grade][type] || levels.highSchool[type] || levels[settings.grade].REGULAR;
	if (!map) return { type, periods: [] };
	/** @type {any} */
	const patterns = LUNCH_PATTERNS;
	if (patterns[type]) {
		const pat = patterns[type][activeLunchSlot()];
		if (pat) map = { ...map, ...pat };
	}
	/** @type {Period[]} */
	const base = [];
	for (const key in map) {
		if (key === 'PERIOD_0' && !settings.showP0) continue;
		base.push({
			key,
			name: /** @type {any} */ (PERIOD_LABELS)[key] || key,
			start: parseClock(map[key][0]),
			end: parseClock(map[key][1]),
			passing: false
		});
	}
	base.sort((a, b) => a.start - b.start);
	/** @type {Period[]} */
	const out = [];
	for (let i = 0; i < base.length; i++) {
		if (i > 0 && base[i].start > base[i - 1].end)
			out.push({
				key: 'PASSING',
				name: 'Passing',
				start: base[i - 1].end,
				end: base[i].start,
				passing: true
			});
		out.push(base[i]);
	}
	return { type, periods: out };
}

/** Periods a student sits in — no passing, no zero-length entries. @param {Period[]} periods */
export const realPeriods = (periods) => periods.filter((p) => !p.passing && p.end > p.start);

/* ---------- presentation helpers that depend on settings ---------- */

/** @param {number} mins */
export const fmtTime = (mins) => formatClock(mins, settings.h24);

/** @param {Period} p */
export const segColor = (p) =>
	p.passing ? 'var(--ring-track)' : /** @type {any} */ (PERIOD_COLORS)[p.key] || 'var(--blk-none)';

/** @param {string} t */
export const typeColor = (t) => /** @type {any} */ (SCHEDTYPE_COLORS)[t] || 'var(--blk-none)';

/** @param {string} t */
export const typeLabel = (t) => /** @type {any} */ (SCHEDULE_LABELS)[t] || t;

/** The student's own name for a period if they set one. @param {Period} p */
export const nameOf = (p) =>
	p.passing ? 'Passing' : customNames[p.key] || /** @type {any} */ (PERIOD_LABELS)[p.key] || p.name;

/** "Rm 204 · Mr. Lee", or "". @param {Period} p */
export function roomLine(p) {
	if (p.passing) return '';
	const m = customMeta[p.key] || {};
	return [m.room, m.teacher].filter(Boolean).join(' · ');
}

/* ---------- labels ---------- */

/** @type {Record<string,string>} */
const SHORT = {
	REGULAR: 'Reg',
	BLOCK_ODD: '1·3·5',
	BLOCK_EVEN: '2·4·6',
	ASSEMBLY: 'Assembly',
	MINIMUM: 'Min',
	FINALS: 'Finals',
	NONE: '—',
	CAASPP_NORMAL_ODD: 'CAASPP',
	CAASPP_NORMAL_EVEN: 'CAASPP',
	CAASPP_REVERSE_ODD: 'CAASPP',
	CAASPP_REVERSE_EVEN: 'CAASPP'
};
/** @param {string} t */
export const shortLabel = (t) => SHORT[t] || (Object.hasOwn(BREAKS, t) ? 'Break' : t);

/** Inside a 90px cell "Reg" saves nothing and costs clarity. */
/** @type {Record<string,string>} */
const CELL = {
	REGULAR: 'Regular',
	BLOCK_ODD: '1·3·5',
	BLOCK_EVEN: '2·4·6',
	ASSEMBLY: 'Assembly',
	MINIMUM: 'Minimum',
	FINALS: 'Finals',
	NONE: 'No school'
};
/** @param {string} t */
export function cellLabel(t) {
	if (CELL[t]) return CELL[t];
	if (Object.hasOwn(BREAKS, t)) return typeLabel(t).replace(/ Break$/, '');
	return shortLabel(t);
}

/** True when a weekday is NOT running the schedule it usually runs. @param {number} y @param {number} m @param {number} d */
export function isOffDefault(y, m, d) {
	const wd = weekdayOf(y, m, d);
	return (
		wd !== 0 && wd !== 6 && scheduleTypeFor(y, m, d) !== /** @type {any} */ (SCHEDULE.defaults)[wd]
	);
}

/* ---------- events ---------- */

/** @param {any} e @returns {import('#lib/state/live.svelte.js').CalEvent} */
export const evObj = (e) =>
	typeof e === 'string' ? { t: e } : e && typeof e === 'object' && e.t ? e : { t: String(e) };

/** @type {Record<string, unknown[]>} */
const FALLBACK = EVENTS_FALLBACK;

/** Live events first, then the built-in fallback, de-duplicated by title. @param {string} key */
export function eventsFor(key) {
	const all = [...(live.events[key] || []), ...(FALLBACK[key] || [])].map(evObj);
	const seen = new Set();
	return all.filter((e) => (seen.has(e.t) ? false : (seen.add(e.t), true)));
}

const allEventKeys = () => new Set([...Object.keys(EVENTS_FALLBACK), ...Object.keys(live.events)]);

/** @param {Ymd} today @param {number} count */
export function upcomingEvents(today, count) {
	const t0 = ymdNum(today.y, today.m, today.d);
	/** @type {{y:number,m:number,d:number,ev:any,num:number}[]} */
	const arr = [];
	allEventKeys().forEach((k) => {
		const { y, m, d } = keyToYMD(k);
		if (ymdNum(y, m, d) >= t0)
			eventsFor(k).forEach((ev) => arr.push({ y, m, d, ev, num: ymdNum(y, m, d) }));
	});
	arr.sort((a, b) => a.num - b.num);
	return arr.slice(0, count);
}

/** @param {number} year @param {number} month0 */
export function eventsInMonth(year, month0) {
	/** @type {{y:number,m:number,d:number,ev:any}[]} */
	const arr = [];
	allEventKeys().forEach((k) => {
		const { y, m, d } = keyToYMD(k);
		if (y === year && m === month0 + 1) eventsFor(k).forEach((ev) => arr.push({ y, m, d, ev }));
	});
	return arr.sort((a, b) => a.d - b.d);
}

/** "Today" / "Tomorrow" / "in 3 days" / "Fri, Nov 13". @param {Ymd} today @param {number} y @param {number} m @param {number} d */
export function evDateLabel(today, y, m, d) {
	const diff = dayDiff(today, { y, m, d });
	if (diff === 0) return 'Today';
	if (diff === 1) return 'Tomorrow';
	if (diff > 1 && diff < 7) return 'in ' + diff + ' days';
	return fmtDate(y, m, d, { weekday: 'short', month: 'short', day: 'numeric' });
}

/* ---------- calendar questions ---------- */

/**
 * Next weekday with no school, within ~6 months. With `match`, the next one
 * whose name (the feed's title for that day, or the break's label) matches,
 * within a year: /thanksgiving/ finds Thanksgiving, not the next day off.
 * @param {Ymd} today @param {RegExp} [match]
 */
export function nextDayOff(today, match) {
	for (let i = 1; i <= (match ? 370 : 170); i++) {
		const { y, m, d } = addDays(today, i);
		const wd = weekdayOf(y, m, d);
		if (wd === 0 || wd === 6) continue;
		const t = scheduleTypeFor(y, m, d);
		if (isNoSchool(t)) {
			const evs = eventsFor(dateKey(y, m, d));
			if (match) {
				const hit = [...evs.map((e) => e.t), typeLabel(t)].find((n) => match.test(n));
				if (hit) return { name: hit, days: i, y, m, d };
				continue;
			}
			return {
				name: evs.length ? evs[0].t : /** @type {any} */ (SCHEDULE_LABELS)[t] || 'No school',
				days: i,
				y,
				m,
				d
			};
		}
	}
	return null;
}

/**
 * From the live feed's "Last Day of School" event; null until a sync has run.
 * @param {Ymd} today
 * @returns {{y:number,m:number,d:number,num:number}|null}
 */
export function lastDayOfSchool(today) {
	const t0 = ymdNum(today.y, today.m, today.d);
	/** @type {{y:number,m:number,d:number,num:number}|null} */
	let best = null;
	for (const k of allEventKeys()) {
		const { y, m, d } = keyToYMD(k);
		const n = ymdNum(y, m, d);
		if (n >= t0 && eventsFor(k).some((e) => /last day of school/i.test(e.t)))
			if (!best || n < best.num) best = { y, m, d, num: n };
	}
	return best;
}

/** Instructional days from tomorrow up to and including the target. @param {Ymd} today @param {number} y @param {number} m @param {number} d */
export function schoolDaysUntil(today, y, m, d) {
	const stop = ymdNum(y, m, d);
	let n = 0;
	for (let i = 1; i < 400; i++) {
		const c = addDays(today, i);
		if (ymdNum(c.y, c.m, c.d) > stop) break;
		const wd = weekdayOf(c.y, c.m, c.d);
		if (wd >= 1 && wd <= 5 && !isNoSchool(scheduleTypeFor(c.y, c.m, c.d))) n++;
	}
	return n;
}

/**
 * Feed titles for days off are noisy ("No School - Teacher Workday"). Strip the
 * boilerplate so the label names the holiday, falling back to "Next holiday".
 * @param {string} raw
 */
export function holidayLabel(raw) {
	const t = String(raw || '')
		.replace(/\s*[-–—:]?\s*no\s+school\s*/gi, ' ')
		.replace(/^\s*[-–—:]\s*/, '')
		.replace(/\s*[-–—:]\s*$/, '')
		.replace(/\s{2,}/g, ' ')
		.trim();
	return !t || /^(none|no school)$/i.test(t) ? 'Next holiday' : t;
}

/**
 * A weekend or holiday is not an empty state — it points at the next day with
 * classes. Searches up to 260 days ahead.
 * @param {number} fromY @param {number} fromM @param {number} fromD
 */
export function nextSchoolDay(fromY, fromM, fromD) {
	const from = { y: fromY, m: fromM, d: fromD };
	for (let i = 1; i <= 260; i++) {
		const { y, m, d } = addDays(from, i);
		const { type, periods } = buildPeriods(y, m, d);
		const real = realPeriods(periods);
		if (real.length)
			return {
				y,
				m,
				d,
				type,
				periods,
				real,
				days: i,
				dayStart: real[0].start,
				dayEnd: real[real.length - 1].end,
				events: eventsFor(dateKey(y, m, d))
			};
	}
	return null;
}

/** "Tomorrow" / "Monday" / "Nov 30". @param {number} y @param {number} m @param {number} d @param {number} days */
export function relativeDayName(y, m, d, days) {
	if (days === 1) return 'Tomorrow';
	if (days < 7) return fmtDate(y, m, d, { weekday: 'long' });
	return fmtDate(y, m, d, { month: 'short', day: 'numeric' });
}

/** "Monday, Nov 2". @param {number} y @param {number} m @param {number} d */
export const longDateLine = (y, m, d) =>
	fmtDate(y, m, d, { weekday: 'long', month: 'short', day: 'numeric' });

/** The description under the Lunch setting. */
export function lunchDescription() {
	const pat = /** @type {any} */ (LUNCH_PATTERNS).REGULAR[activeLunchSlot()];
	return (
		'Your lunch on a regular day: ' +
		fmtTime(parseClock(pat.LUNCH[0])) +
		' – ' +
		fmtTime(parseClock(pat.LUNCH[1])) +
		'. 7/8 and 9–12 swap each year.'
	);
}

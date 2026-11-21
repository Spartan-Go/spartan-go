/**
 * Everything the Home page computes: the Stage, the week strip and the fact
 * row. Pure functions of their inputs — no DOM.
 */
import { SCHEDULE, SCHEDULE_LABELS } from './data.js';
import {
	dateKey,
	weekdayOf,
	minutesOfDay,
	addDays,
	fmtDate,
	countdownText,
	countdownParts,
	countdownSpoken,
	bigCountdownParts,
	bigCountdownSpoken,
	schoolInstant
} from './time.js';
import {
	buildPeriods,
	nameOf,
	roomLine,
	fmtTime,
	typeLabel,
	isNoSchool,
	scheduleTypeFor,
	eventsFor,
	nextSchoolDay,
	relativeDayName,
	longDateLine,
	nextDayOff,
	holidayLabel,
	lastDayOfSchool,
	schoolDaysUntil
} from './engine.js';

/** @typedef {import('./time.js').Parts} Parts */
/** @typedef {import('./time.js').Ymd} Ymd */

/**
 * What the Stage shows right now. `target` is the minute the big clock counts
 * down to; `away` is minutes until the next first bell on a day off.
 * @param {Parts} p
 */
export function stageModel(p) {
	const { type, periods } = buildPeriods(p.y, p.m, p.d);
	const nowMin = minutesOfDay(p);
	const real = periods.filter((x) => !x.passing);
	const dayStart = periods.length ? periods[0].start : 0;
	const dayEnd = periods.length ? periods[periods.length - 1].end : 0;
	const cur = periods.find((x) => nowMin >= x.start && nowMin < x.end) || null;
	/** @type {string} */ let state;
	/** @type {string} */ let title;
	/** @type {number|null} */ let target = null;
	let label = '';
	/** @type {ReturnType<typeof nextSchoolDay>} */ let next = null;
	/** @type {number|null} */ let away = null;

	if (!real.length) {
		next = nextSchoolDay(p.y, p.m, p.d);
		if (next) {
			state = 'Next school day';
			title = relativeDayName(next.y, next.m, next.d, next.days);
			// Between real instants, not wall clocks: across the two clock changes of the year the day is 23 or 25
			// hours long, and the wall-clock difference was an hour out until 3 AM Sunday.
			away =
				(schoolInstant(next.y, next.m, next.d, next.dayStart) -
					schoolInstant(p.y, p.m, p.d, nowMin)) /
				60000;
			label =
				'until first bell ' +
				(next.days === 1 ? 'tomorrow' : 'on ' + longDateLine(next.y, next.m, next.d));
		} else {
			state = 'No school';
			title = /** @type {any} */ (SCHEDULE_LABELS)[type] || 'No school';
		}
	} else if (nowMin < dayStart) {
		state = 'School starts in';
		title = nameOf(real[0]);
		target = dayStart;
		label = 'until first bell';
	} else if (nowMin >= dayEnd || !cur) {
		state = 'Done for today';
		title = "School's out";
		label = 'dismissed ' + fmtTime(dayEnd);
	} else if (cur.passing) {
		const nx = periods.find((x) => x.start === cur.end);
		state = 'Passing to';
		title = nx ? nameOf(nx) : 'Next';
		target = cur.end;
		label = 'until the bell';
	} else {
		state = 'Right now';
		title = nameOf(cur);
		target = cur.end;
		label = 'until the bell';
	}
	return {
		p,
		type,
		periods,
		real,
		nowMin,
		dayStart,
		dayEnd,
		cur,
		state,
		title,
		target,
		label,
		next,
		away
	};
}
/** @typedef {ReturnType<typeof stageModel>} StageModel */

/**
 * What the big Home countdown shows, as strings and a boolean, so nothing downstream runs until the text really
 * changes (once a minute, and once a second in the last minute). Whole minutes, rounded up: to the next bell in
 * school, or in days and hours to the next first bell on a day off. With `seconds` the last minute counts seconds
 * ("45 sec", from bigCountdownParts); without it (the default, which every other caller keeps) it is minutes only.
 *   main, tail   the digits ("12" + "min", "1h" + "05m", "45" + "sec"); empty when there is no countdown
 *   spoken       "12 minutes", "45 seconds", for assistive tech, from the same number the digits show
 *   urgent       the last minute of a school countdown, the whole seconds phase included (never on a day off:
 *                that count is hours, not a bell)
 *   hasClock     whether there is a countdown at all
 * @param {Pick<StageModel, 'target' | 'nowMin' | 'away'>} M
 * @param {{ seconds?: boolean }} [opts]
 */
export function clockModel(M, { seconds = false } = {}) {
	const mins = M.target !== null ? M.target - M.nowMin : M.away;
	const parts = mins == null ? null : (seconds ? bigCountdownParts : countdownParts)(mins);
	return {
		main: parts?.main ?? '',
		tail: parts?.tail ?? '',
		spoken: mins == null ? '' : (seconds ? bigCountdownSpoken : countdownSpoken)(mins),
		urgent: M.target !== null && mins != null && mins <= 1,
		hasClock: parts !== null
	};
}

/**
 * The timer's accessible name: the time in words, then what it counts to ("12 minutes until the bell").
 * @param {string} spoken @param {string} label
 */
export const clockName = (spoken, label) => (spoken + ' ' + label).trim();

/** The line under the headline. @param {StageModel} M */
export function stageMeta(M) {
	const bits = [];
	if (M.cur && !M.cur.passing) {
		const r = roomLine(M.cur);
		if (r) bits.push(r);
		bits.push('ends ' + fmtTime(M.cur.end));
	} else if (M.real.length && M.nowMin < M.dayStart) {
		bits.push('first bell ' + fmtTime(M.dayStart));
	} else if (!M.real.length && M.next) {
		bits.push(typeLabel(M.next.type) + ' schedule');
		bits.push(fmtTime(M.next.dayStart) + ' – ' + fmtTime(M.next.dayEnd));
		bits.push(M.next.real.length + ' periods');
	}
	return bits.join(' · ');
}

/** @param {number} hour */
export const greeting = (hour) =>
	hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

/**
 * Mon-Fri strip. On a weekend it shows the week you are walking into.
 * @param {Ymd} today
 */
export function weekStrip(today) {
	const dow = weekdayOf(today.y, today.m, today.d);
	const mon = dow === 0 ? -6 : 1 - dow;
	const shift = dow === 0 || dow === 6 ? 7 : 0;
	const days = [];
	for (let i = 0; i < 5; i++) {
		const { y, m, d } = addDays(today, mon + shift + i);
		const t = scheduleTypeFor(y, m, d);
		const wd = weekdayOf(y, m, d);
		days.push({
			y,
			m,
			d,
			t,
			off: isNoSchool(t),
			odd: t !== /** @type {any} */ (SCHEDULE.defaults)[wd],
			evs: eventsFor(dateKey(y, m, d)).length,
			today: y === today.y && m === today.m && d === today.d,
			letter: fmtDate(y, m, d, { weekday: 'short' }).charAt(0)
		});
	}
	const odd = days.filter((x) => x.odd && !x.off).length;
	const off = days.filter((x) => x.off).length;
	const bits = [];
	if (odd) bits.push(odd + ' not the usual');
	if (off) bits.push(off + ' off');
	const hint = bits.length ? bits.join(' · ') : shift ? 'next week · all normal' : 'all normal';
	return { days, hint };
}

/**
 * Up to four ranked facts. A cell never renders without a value.
 * @param {StageModel} M @param {Ymd} today
 */
export function facts(M, today) {
	/** `num`: the value is a time or a date (a figure), so it is set in the numeric face; a name (a class, a holiday) is not.
	 * @type {{k:string,v:string,w:string,ws?:string,num?:true}[]} */
	const cells = [];
	const nxt = M.periods.find((x) => !x.passing && x.start > M.nowMin);
	if (nxt) {
		const r = roomLine(nxt);
		cells.push({
			k: 'Next',
			v: nameOf(nxt),
			// Minutes only, the same rounded-up number as the big clock ("in 12 min", "in 1h 05m").
			w: fmtTime(nxt.start) + ' · in ' + countdownText(nxt.start - M.nowMin) + (r ? ' · ' + r : ''),
			// The same line with the count spelled out, for a screen reader ("in 1 hour 40 minutes", not "in 1h 40m").
			ws:
				fmtTime(nxt.start) + ' · in ' + countdownSpoken(nxt.start - M.nowMin) + (r ? ' · ' + r : '')
		});
	} else if (M.next) {
		const f = M.next.real[0];
		const r = roomLine(f);
		cells.push({
			k: 'Next',
			v: nameOf(f),
			w:
				relativeDayName(M.next.y, M.next.m, M.next.d, M.next.days) +
				' · ' +
				fmtTime(f.start) +
				(r ? ' · ' + r : '')
		});
	}
	if (M.real.length)
		cells.push({
			k: 'Out at',
			v: fmtTime(M.dayEnd),
			w: M.real.length + ' periods today',
			num: true
		});
	else if (M.next)
		cells.push({
			k: 'Out at',
			v: fmtTime(M.next.dayEnd),
			w: 'on ' + relativeDayName(M.next.y, M.next.m, M.next.d, M.next.days),
			num: true
		});

	// Only mention the day after if it changes shape; otherwise the next day off.
	const after = M.next ? null : nextSchoolDay(M.p.y, M.p.m, M.p.d);
	if (after && after.type !== M.type) {
		cells.push({
			k: relativeDayName(after.y, after.m, after.d, after.days),
			v: typeLabel(after.type),
			w:
				fmtTime(after.dayStart) +
				' – ' +
				fmtTime(after.dayEnd) +
				' · ' +
				after.real.length +
				' periods'
		});
	} else {
		const off = nextDayOff(today);
		if (off) {
			const named = holidayLabel(off.name);
			const dateStr = fmtDate(off.y, off.m, off.d, {
				weekday: 'short',
				month: 'short',
				day: 'numeric'
			});
			const when =
				off.days === 0 ? 'today' : off.days === 1 ? 'tomorrow' : 'in ' + off.days + ' days';
			const generic = /^next holiday$/i.test(named);
			cells.push({
				k: 'Next day off',
				v: generic ? dateStr : named,
				w: generic ? when : dateStr + ' · ' + when,
				...(generic ? { num: /** @type {const} */ (true) } : {})
			});
		}
	}
	const last = lastDayOfSchool(today);
	if (last) {
		const sd = schoolDaysUntil(today, last.y, last.m, last.d);
		if (sd > 0)
			cells.push({
				k: 'Summer',
				v: fmtDate(last.y, last.m, last.d, { month: 'short', day: 'numeric' }),
				w: 'in ' + sd + ' school day' + (sd === 1 ? '' : 's'),
				num: true
			});
	}
	return cells.slice(0, 4);
}

/**
 * Coloured segments of a day bar, as flex-basis percentages.
 * @param {import('./engine.js').Period[]} periods @param {number} start @param {number} end
 */
export function railSegments(periods, start, end) {
	const span = end - start || 1;
	return periods
		.filter((x) => x.end > x.start)
		.map((x) => ({ p: x, basis: ((x.end - x.start) / span) * 100 }));
}

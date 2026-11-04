/** The Calendar page's month grid, stats, legend and day detail. Pure. */
import { SCHEDULE } from './data.js';
import { dateKey, weekdayOf, fmtDate } from './time.js';
import {
	scheduleTypeFor,
	isNoSchool,
	buildPeriods,
	realPeriods,
	eventsFor,
	cellLabel,
	typeLabel,
	typeColor
} from './engine.js';

/** @typedef {import('./time.js').Ymd} Ymd */

/** Year and 0-based month `offset` months from today. @param {Ymd} today @param {number} offset */
export function monthAt(today, offset) {
	let m = today.m - 1 + offset;
	const y = today.y + Math.floor(m / 12);
	m = ((m % 12) + 12) % 12;
	return { year: y, month0: m };
}

/**
 * Every cell of a month plus the stats row and legend.
 * @param {Ymd} today @param {number} year @param {number} month0
 */
export function monthGrid(today, year, month0) {
	const mm = month0 + 1;
	const firstDow = weekdayOf(year, mm, 1);
	const daysIn = new Date(Date.UTC(year, mm, 0)).getUTCDate();
	const stats = { school: 0, irregular: 0, off: 0, early: 0, events: 0 };
	/** @type {number[]} */ const ends = [];
	/** @type {string[]} */ const legend = [];
	const cells = [];
	for (let d = 1; d <= daysIn; d++) {
		const type = scheduleTypeFor(year, mm, d);
		const key = dateKey(year, mm, d);
		const evs = eventsFor(key);
		const wd = weekdayOf(year, mm, d);
		const weekend = wd === 0 || wd === 6;
		const quiet = isNoSchool(type);
		// "odd" = this weekday is not running the schedule it normally runs.
		const odd = !weekend && type !== /** @type {any} */ (SCHEDULE.defaults)[wd];
		stats.events += evs.length;
		if (!weekend) {
			if (!legend.includes(type)) legend.push(type);
			if (quiet) stats.off++;
			else {
				stats.school++;
				if (odd) stats.irregular++;
				const real = realPeriods(buildPeriods(year, mm, d).periods);
				if (real.length) ends.push(real[real.length - 1].end);
			}
		}
		cells.push({
			d,
			key,
			type,
			weekend,
			quiet,
			today: year === today.y && mm === today.m && d === today.d,
			events: evs.length,
			spine: weekend && quiet ? null : typeColor(type),
			label: odd || (quiet && !weekend) ? cellLabel(type) : ''
		});
	}
	if (ends.length) {
		const norm = Math.max(...ends);
		stats.early = ends.filter((e) => e < norm - 25).length;
	}
	return {
		title: fmtDate(year, mm, 1, { month: 'long', year: 'numeric' }),
		monthName: fmtDate(year, mm, 1, { month: 'long' }),
		lead: firstDow,
		cells,
		stats,
		legend: legend.map((t) => ({ type: t, label: typeLabel(t), color: typeColor(t) }))
	};
}

/** Everything the day-detail card shows. @param {number} y @param {number} m @param {number} d */
export function dayDetail(y, m, d) {
	const type = scheduleTypeFor(y, m, d);
	const { periods } = buildPeriods(y, m, d);
	const real = realPeriods(periods);
	const start = real.length ? real[0].start : 0;
	const end = real.length ? real[real.length - 1].end : 0;
	return {
		y,
		m,
		d,
		type,
		periods,
		real,
		start,
		end,
		events: eventsFor(dateKey(y, m, d)),
		dow: fmtDate(y, m, d, { weekday: 'long' }),
		day: fmtDate(y, m, d, { month: 'long', day: 'numeric' }),
		pill: typeLabel(type) + (isNoSchool(type) ? '' : ' schedule'),
		color: typeColor(type),
		bar: periods.filter((p) => p.end > p.start && p.start >= start && p.end <= end)
	};
}

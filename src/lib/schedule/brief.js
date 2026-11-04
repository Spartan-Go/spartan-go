/**
 * The daily briefing. Facts are computed here and POSTed to /api/summary,
 * which only rephrases them — the model can never invent a bell time.
 */
import { dateKey, addDays, weekdayOf, fmtDate } from './time.js';
import {
	buildPeriods,
	nameOf,
	fmtTime,
	typeLabel,
	scheduleTypeFor,
	eventsFor,
	upcomingEvents,
	evDateLabel,
	nextDayOff,
	lastDayOfSchool
} from './engine.js';
import { live } from '#lib/state/live.svelte.js';

/** @typedef {import('./time.js').Ymd} Ymd */

/** The request body for /api/summary. @param {Ymd} today */
export function briefContext(today) {
	const { y, m, d } = today;
	const { type, periods } = buildPeriods(y, m, d);
	const dk = dateKey(y, m, d);
	const real = periods.filter((x) => !x.passing);
	const off = nextDayOff(today);
	const last = lastDayOfSchool(today);
	const dow = weekdayOf(y, m, d);
	const mon = dow === 0 ? -6 : 1 - dow;
	const weekAhead = [];
	for (let i = 0; i < 5; i++) {
		const c = addDays(today, mon + i);
		weekAhead.push(
			fmtDate(c.y, c.m, c.d, { weekday: 'short' }) + ' ' + typeLabel(scheduleTypeFor(c.y, c.m, c.d))
		);
	}
	return {
		dayName: fmtDate(y, m, d, { weekday: 'long' }),
		date: fmtDate(y, m, d, { month: 'long', day: 'numeric', year: 'numeric' }),
		scheduleType: typeLabel(type),
		periods: real.map((x) => nameOf(x) + ' ' + fmtTime(x.start) + '-' + fmtTime(x.end)),
		note: live.notes[dk] || '',
		todayEvents: eventsFor(dk).map((e) => e.t),
		upcoming: upcomingEvents(today, 4).map(
			(e) => evDateLabel(today, e.y, e.m, e.d) + ': ' + e.ev.t
		),
		nextDayOff: off ? off.name + ' in ' + off.days + ' day' + (off.days === 1 ? '' : 's') : '',
		lastDay: last
			? fmtDate(last.y, last.m, last.d, { month: 'long', day: 'numeric', year: 'numeric' })
			: '',
		weekAhead
	};
}

/** Plain-language fallback, built from period objects — never from formatted strings. @param {Ymd} today */
export function localBrief(today) {
	const { y, m, d } = today;
	const { type, periods } = buildPeriods(y, m, d);
	const dk = dateKey(y, m, d);
	const real = periods.filter((x) => !x.passing);
	const bits = [];
	if (!real.length) bits.push('No school today — ' + typeLabel(type).toLowerCase() + '.');
	else {
		bits.push(
			typeLabel(type) +
				' schedule today — first bell ' +
				fmtTime(real[0].start) +
				', out at ' +
				fmtTime(real[real.length - 1].end) +
				'.'
		);
		const lunch = real.find((x) => x.key === 'LUNCH');
		if (lunch) bits.push('Lunch is ' + fmtTime(lunch.start) + '–' + fmtTime(lunch.end) + '.');
	}
	const note = live.notes[dk] || '';
	if (note) bits.push(note + '.');
	const evs = eventsFor(dk).map((e) => e.t);
	if (evs.length)
		bits.push(evs.length === 1 ? evs[0] + ' today.' : evs.slice(0, 2).join(' and ') + ' today.');
	const off = nextDayOff(today);
	if (off)
		bits.push(
			'Next day off: ' + off.name + (off.days === 1 ? ' tomorrow.' : ' in ' + off.days + ' days.')
		);
	return bits.join(' ');
}

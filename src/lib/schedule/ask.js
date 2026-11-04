/**
 * The Ask box. askLocal answers the questions students repeat, instantly and
 * offline; anything else goes to /api/ask with askFacts as the only thing the
 * model is allowed to answer from.
 */
import { PERIOD_LABELS } from './data.js';
import { dateKey, addDays, fmtDate, clockParts, minutesOfDay } from './time.js';
import {
	buildPeriods,
	realPeriods,
	nameOf,
	roomLine,
	fmtTime,
	typeLabel,
	scheduleTypeFor,
	eventsFor,
	nextDayOff,
	schoolDaysUntil,
	lastDayOfSchool,
	holidayLabel,
	activeLunchSlot
} from './engine.js';
import { stageModel } from './home.js';
import { settings, customNames } from '#lib/state/settings.svelte.js';

/** @type {Record<string, string>} */
const LABELS = PERIOD_LABELS;

/** @typedef {import('./time.js').Parts} Parts */

// Breaks a student might ask about by name. `ask` spots it in the question;
// `match` finds it in the calendar, where the feed and our labels may name the
// same days differently (Fall Break vs "Thanksgiving Break - No School").
// Lunar New Year comes before New Year so it isn't taken for winter break.
const NAMED_BREAKS = [
	{ ask: /\blunar new year\b/, match: /lunar/i },
	{ ask: /\b(thanksgiving|fall break)\b/, match: /thanksgiving|fall break/i },
	{ ask: /\b(winter break|christmas|new year)/, match: /winter|christmas|new year/i },
	{ ask: /\bspring break\b/, match: /spring break/i },
	{ ask: /\bsummer\b/, match: /summer/i },
	{ ask: /\bveterans\b/, match: /veterans/i },
	{ ask: /\b(mlk|martin luther king)\b/, match: /martin luther king|mlk/i },
	{ ask: /\bpresidents?'? ?day\b/, match: /president|lincoln|washington/i },
	{ ask: /\blabor day\b/, match: /labor day/i },
	{ ask: /\bmemorial day\b/, match: /memorial/i }
];

const plural = (/** @type {number} */ n, /** @type {string} */ w) =>
	n + ' ' + w + (n === 1 ? '' : 's');

/**
 * Instant answer, or null to hand the question to the model.
 * @param {string} qRaw @param {Parts} p
 * @returns {string|null}
 */
export function askLocal(qRaw, p) {
	const q = String(qRaw || '')
		.toLowerCase()
		.trim();
	const M = stageModel(p);
	const today = { y: p.y, m: p.m, d: p.d };
	const find = (/** @type {string} */ k) => M.real.find((x) => x.key === k);

	if (/\b(next|upcoming)\b.*\b(class|period)\b|\bwhat.?s next\b/.test(q)) {
		const nxt = M.periods.find((x) => !x.passing && x.start > M.nowMin);
		if (!nxt) return 'Nothing left today — school ends at ' + fmtTime(M.dayEnd) + '.';
		const c = clockParts(nxt.start - M.nowMin);
		const r = roomLine(nxt);
		return (
			nameOf(nxt) +
			' at ' +
			fmtTime(nxt.start) +
			', in ' +
			c.main +
			':' +
			c.sec +
			'.' +
			(r ? ' ' + r + '.' : '')
		);
	}
	if (/\blunch\b/.test(q)) {
		const l = find('LUNCH');
		if (!l) return "There's no lunch period on today's " + typeLabel(M.type) + ' schedule.';
		if (/end|over|finish/.test(q)) return 'Lunch ends at ' + fmtTime(l.end) + '.';
		if (/start|begin|when/.test(q)) return 'Lunch starts at ' + fmtTime(l.start) + '.';
		return 'Lunch is ' + fmtTime(l.start) + ' to ' + fmtTime(l.end) + '.';
	}
	if (/\b(right now|current class|what class am i)\b/.test(q)) {
		if (!M.cur || M.cur.passing) return M.state + ' — ' + M.title + '.';
		const r = roomLine(M.cur);
		return M.title + ' until ' + fmtTime(M.cur.end) + '.' + (r ? ' ' + r + '.' : '');
	}
	// A break asked about by name means THAT break. This used to answer
	// "how many days until Thanksgiving break?" with the next day off.
	const named = NAMED_BREAKS.find((b) => b.ask.test(q));
	if (named && /\b(when|how many|how long|until|till|starts?|begins?|next|day off|off)\b/.test(q)) {
		const off = nextDayOff(today, named.match);
		if (!off) return null; // not on the calendar yet: let the model say so
		const when = fmtDate(off.y, off.m, off.d, { weekday: 'short', month: 'short', day: 'numeric' });
		const sd = schoolDaysUntil(today, off.y, off.m, off.d);
		return (
			holidayLabel(off.name) +
			' starts ' +
			when +
			', ' +
			plural(off.days, 'day') +
			' from now (' +
			plural(sd, 'school day') +
			' after today).'
		);
	}
	if (
		/\b(day off|no school|holiday|break)\b/.test(q) &&
		/\b(next|when|how many|how long)\b/.test(q)
	) {
		const off = nextDayOff(today);
		if (!off) return 'No day off found in the next few months.';
		const a = holidayLabel(off.name) + ' is in ' + plural(off.days, 'day') + '.';
		// "How many SCHOOL days" counts school days, not calendar days.
		return /\bschool days?\b/.test(q)
			? a +
					' ' +
					plural(schoolDaysUntil(today, off.y, off.m, off.d), 'school day') +
					' after today.'
			: a;
	}
	if (/\b(school (end|out|over)|last bell|dismiss)/.test(q) && M.real.length)
		return 'School ends at ' + fmtTime(M.dayEnd) + ' today.';
	if (/\b(school start|first bell)/.test(q) && M.real.length)
		return 'First bell is ' + fmtTime(M.dayStart) + ' today.';
	return null;
}

/**
 * Suggestions built from the student's own data.
 * @param {ReturnType<typeof stageModel>} M
 */
export function askChips(M) {
	const opts = [];
	if (M.real.length) {
		opts.push("What's my next class?");
		if (M.real.some((x) => x.key === 'LUNCH')) opts.push('When does lunch end?');
	}
	opts.push("When's the next day off?");
	const named = Object.keys(customNames);
	if (named.length) opts.push('Do I have ' + customNames[named[0]] + ' tomorrow?');
	else opts.push("What's different about this week?");
	return opts.slice(0, 4);
}

/**
 * The grounded fact sheet. Everything is computed locally, so the model only
 * rephrases what we already know. The server caps it at 20k characters.
 * @param {Parts} p
 */
export function askFacts(p) {
	const L = [];
	const today = { y: p.y, m: p.m, d: p.d };
	const dayStr = (/** @type {number} */ y, /** @type {number} */ m, /** @type {number} */ d) =>
		fmtDate(y, m, d, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

	L.push('TODAY: ' + dayStr(p.y, p.m, p.d) + ', current time ' + fmtTime(minutesOfDay(p)) + '.');
	L.push(
		'The student is in grade band ' +
			(settings.grade === 'middleSchool' ? '7-8' : '9-12') +
			' and has the ' +
			activeLunchSlot() +
			' lunch.'
	);

	const { type, periods } = buildPeriods(p.y, p.m, p.d);
	const real = realPeriods(periods);
	L.push("Today's schedule type: " + typeLabel(type) + '.');
	if (real.length) {
		L.push("Today's periods, in order:");
		for (const x of real) {
			const r = roomLine(x);
			L.push(
				'  - ' +
					nameOf(x) +
					': ' +
					fmtTime(x.start) +
					' to ' +
					fmtTime(x.end) +
					(r ? ' (' + r + ')' : '')
			);
		}
		L.push(
			'School starts at ' +
				fmtTime(real[0].start) +
				' and ends at ' +
				fmtTime(real[real.length - 1].end) +
				'.'
		);
	} else L.push('There is no school today.');

	const todayEvs = eventsFor(dateKey(p.y, p.m, p.d));
	if (todayEvs.length) L.push('Events today: ' + todayEvs.map((e) => e.t).join('; ') + '.');

	const named = Object.keys(customNames).filter((k) => customNames[k]);
	if (named.length)
		L.push(
			"The student's named classes: " +
				named.map((k) => (LABELS[k] || k) + ' is "' + customNames[k] + '"').join('; ') +
				'.'
		);

	// Three weeks ahead. The first eight days list classes by name, because on a
	// block day only half the periods meet.
	L.push('The next 21 days:');
	for (let i = 0; i < 21; i++) {
		const { y, m, d } = addDays(today, i);
		const t = scheduleTypeFor(y, m, d);
		const rr = realPeriods(buildPeriods(y, m, d).periods);
		const evs = eventsFor(dateKey(y, m, d)).map((e) => e.t);
		let line =
			'  - ' +
			dayStr(y, m, d) +
			': ' +
			typeLabel(t) +
			(rr.length
				? ', ' + fmtTime(rr[0].start) + ' to ' + fmtTime(rr[rr.length - 1].end)
				: ', no school');
		if (rr.length && i < 8)
			line +=
				'. Classes that meet: ' + rr.map((x) => nameOf(x) + ' ' + fmtTime(x.start)).join('; ');
		if (evs.length) line += '. Events: ' + evs.join('; ');
		L.push(line);
	}
	L.push('A class only meets on a day if it is listed under "Classes that meet" for that day.');

	const off = nextDayOff(today);
	if (off)
		L.push(
			'Next day with no school: ' +
				dayStr(off.y, off.m, off.d) +
				' (' +
				holidayLabel(off.name) +
				'), in ' +
				off.days +
				' day' +
				(off.days === 1 ? '' : 's') +
				'.'
		);
	const last = lastDayOfSchool(today);
	if (last) L.push('Last day of school: ' + dayStr(last.y, last.m, last.d) + '.');
	L.push('If the answer is not in these facts, say so rather than guessing.');
	return L.join('\n');
}

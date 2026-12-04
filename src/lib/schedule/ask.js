/**
 * The Ask box. askLocal answers schedule questions instantly and offline
 * through the answer engine (answers.js); anything it isn't sure of goes to
 * /api/ask with askFacts as the only thing the model is allowed to answer from.
 */
import { PERIOD_LABELS } from './data.js';
import { dateKey, addDays, fmtDate, minutesOfDay } from './time.js';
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
	lastDayOfSchool,
	holidayLabel,
	activeLunchSlot
} from './engine.js';
import { askEngine } from './answers.js';
import { settings, customNames } from '#lib/state/settings.svelte.js';

/** @type {Record<string, string>} */
const LABELS = PERIOD_LABELS;

/** @typedef {import('./time.js').Parts} Parts */

/**
 * Instant answer (or a refusal or clarifying question), or null to hand the
 * question to the model.
 * @param {string} qRaw @param {Parts} p
 * @returns {string|null}
 */
export function askLocal(qRaw, p) {
	// The Ask box has no way to recover from a throw, and a question the engine chokes on is exactly one for
	// the model to take, so a failure here is a hand-off like any other.
	try {
		const r = askEngine(qRaw, p);
		return r ? r.text : null;
	} catch {
		return null;
	}
}

/**
 * Suggestions built from the student's own data.
 * @param {import('./home.js').StageModel} M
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
 * The body of the one request Ask makes (POST /api/ask): the question and the fact sheet, and nothing else. A function of
 * its own so that a test can read exactly what leaves the phone (src/lib/guards/nameStaysOnPhone.spec.js does).
 * @param {string} question
 * @param {string} facts
 */
export function askBody(question, facts) {
	return JSON.stringify({ question, facts });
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

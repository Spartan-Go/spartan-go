/**
 * The offline answer engine behind the Ask box (docs/archive/local-engine-spec.md).
 *
 * normalise -> extract -> retag -> gate -> split -> match -> render. Every
 * time, date and day type it prints comes from engine.js, so it can be wrong
 * only by answering the wrong question — and the gates exist to stop that.
 * When unsure it returns null and the app asks the online model instead: a
 * confident wrong bell time is far worse than no answer.
 *
 * "Now" always comes from the Parts passed in, never from the clock.
 */
import { SCHEDULE, SCHEDULE_LABELS, PERIOD_LABELS, LUNCH_PATTERNS } from './data.js';
import {
	minutesOfDay,
	weekdayOf,
	ymdNum,
	addDays,
	dayDiff,
	keyToYMD,
	inRange,
	dateKey,
	fmtDate,
	parseClock,
	bigCountdownParts
} from './time.js';
import {
	buildPeriods,
	realPeriods,
	scheduleTypeFor,
	isNoSchool,
	nameOf,
	roomLine,
	fmtTime,
	nextDayOff,
	nextSchoolDay,
	schoolDaysUntil,
	holidayLabel,
	typeLabel,
	activeLunchSlot,
	eventsFor,
	upcomingEvents
} from './engine.js';
import { settings, customNames, customMeta } from '#lib/state/settings.svelte.js';
import { live } from '#lib/state/live.svelte.js';

/** @typedef {import('./time.js').Parts} Parts */
/** @typedef {import('./time.js').Ymd} Ymd */
/** @typedef {import('./engine.js').Period} Period */
/** @typedef {'answer'|'clarify'|'refuse'} Kind */
/** @typedef {{text:string, kind:Kind}} Reply */
/** @typedef {{p:Parts, today:Ymd, min:number}} Now */
/**
 * A resolved calendar day. `how` says where it came from: today, tomorrow,
 * yesterday, wd (a weekday name), md (month and day), dom (day of month),
 * wd-past ("last friday"), break-wd ("the friday of fall break week"), plus
 * ("in 3 days"). `every` is set for a plural weekday ("thursdays").
 * @typedef {{y:number,m:number,d:number,num:number,wd:number,how:string,past:boolean,beyond:boolean,every:number|null}} Day
 */
/** @typedef {{kind:'week'|'month', a:Ymd, b:Ymd, label:string}} Span */
/** @typedef {{name:string, label:string, a:Ymd, b:Ymd}} Brk */
/** @typedef {{key:string,name:string,score:number}} ClassHit */
/**
 * @typedef {{key?:string, name?:string, none?:boolean, generic?:boolean,
 *   ambiguous?:boolean, among?:string[], known?:string[], used?:string[]}} ClassRes
 */
/**
 * @typedef {{days:Day[], ambiguous:Day[]|null, mismatch:{day:Day,wd:number}|null,
 *   span:Span|null, brk:Brk|null, holiday:{word:string,re:RegExp,words:string[]}|null,
 *   beyond:string|null, offWd:number|null, cls:ClassRes|null, periodKey:string|null,
 *   periodKeys:string[], periodRef:'next'|'current'|'first'|'last'|null,
 *   slot:'early'|'late'|'other'|null, clock:number|null,
 *   clocks:number, type:string|null, typeRef:boolean, anchor:string|null, title:string|null,
 *   unknown:string[], hand:string|null, eaten:Set<number>}} Ents
 */
/**
 * @typedef {{raw:string, toks:string[], rawToks:string[], text:string, negCount:number,
 *   shout:boolean, tag:boolean, now:Now, ents:Ents, flags:Set<string>,
 *   typeConflict:boolean, claimed:string|null, lead:Ctx|null, apart:boolean, has:(t:string)=>boolean}} Ctx
 */

/* ---------- small helpers ---------- */

/**
 * A lookup table keyed by what the student typed. A plain object answers to "constructor" and
 * "__proto__" with a function, so every table a token is looked up in has no prototype.
 * @template T @param {Record<string, T>} o @returns {Record<string, T>}
 */
const dict = (o) => Object.assign(Object.create(null), o);

/** @param {string} text @returns {Reply} */
const ANS = (text) => ({ text, kind: 'answer' });
/** @param {string} text @returns {Reply} */
const REF = (text) => ({ text, kind: 'refuse' });
/** @param {string} text @returns {Reply} */
const CLAR = (text) => ({ text, kind: 'clarify' });

const MONTH =
	'January February March April May June July August September October November December'.split(
		' '
	);
const DAYNAME = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');
/** @type {Record<string, number>} weekday name -> 0..6 */
const WD = dict(Object.fromEntries(DAYNAME.map((d, i) => [d.toLowerCase(), i])));
/** @type {Record<string, number>} month name -> 1..12 */
const MO = dict(Object.fromEntries(MONTH.map((m, i) => [m.toLowerCase(), i + 1])));
/** @type {Record<string, string>} */
const BREAKOF = {
	fall: 'FALL_BREAK',
	winter: 'WINTER_BREAK',
	spring: 'SPRING_BREAK',
	summer: 'SUMMER_BREAK_2027'
};
/** The summer break that is on or next: the tables hold one for each end of the school year. @param {Ymd} today */
function summerKey(today) {
	const keys = Object.keys(BREAKS)
		.filter((k) => /^SUMMER_BREAK/.test(k))
		.sort((a, b) => numOf(keyToYMD(BREAKS[a][1])) - numOf(keyToYMD(BREAKS[b][1])));
	return keys.find((k) => numOf(keyToYMD(BREAKS[k][1])) >= numOf(today)) || keys[keys.length - 1];
}
/** @type {Record<string, [string, string]>} */
const BREAKS = /** @type {any} */ (SCHEDULE.dateRanges.breaks);
/** @type {Record<string, string>} */
const LABELS = SCHEDULE_LABELS;
/** @type {Record<string, string>} */
const PLABELS = PERIOD_LABELS;

/** A pair of grade bands such as "7/8" — never a date. */
const BAND = /^(7\/8|7\/12|9\/12|6\/8|6\/12)$/;

/** @param {string} s */
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** @param {string} s */
const lower1 = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s);
/** @param {string} l */
const article = (l) => (/^[AEIOU]/i.test(l) ? 'an ' + l : 'a ' + l);
/** @param {number} n @param {string} w */
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
/** @param {string[]} a @param {string} [conj] */
function listify(a, conj = 'and') {
	if (a.length < 2) return a[0] || '';
	return a.slice(0, -1).join(', ') + (a.length > 2 ? ',' : '') + ' ' + conj + ' ' + a[a.length - 1];
}
/** "Monday, November 2". @param {Ymd} p */
const fullDate = (p) => fmtDate(p.y, p.m, p.d, { weekday: 'long', month: 'long', day: 'numeric' });
/** "November 2". @param {Ymd} p */
const mdOnly = (p) => MONTH[p.m - 1] + ' ' + p.d;
/** "Mon, Nov 2" — the short form the original Ask box used. @param {Ymd} p */
const shortDate = (p) =>
	fmtDate(p.y, p.m, p.d, { weekday: 'short', month: 'short', day: 'numeric' });
/** @param {Ymd} p */
const numOf = (p) => ymdNum(p.y, p.m, p.d);
/** @param {Ymd} a @param {Ymd} b */
const sameDay = (a, b) => a.y === b.y && a.m === b.m && a.d === b.d;
/** @param {string} t */
const typeName = (t) => LABELS[t] || t;
/** A period key as the student sees it: "Period 8", never "PERIOD_8", for a number no bell table holds. @param {string} key */
const labelOf = (key) => PLABELS[key] || key.replace(/^PERIOD_(\d)$/, 'Period $1');
/** A period key as the student sees it (their own class name if they set one). @param {string} key */
const keyName = (key) => nameOf({ key, name: labelOf(key), start: 0, end: 0, passing: false });
/** Mid-sentence form: "lunch", not "Lunch"; class names keep their case. @param {string} key */
const inlineName = (key) =>
	!customNames[key] && /^(LUNCH|BREAK|ADVISORY|ASSEMBLY)$/.test(key)
		? keyName(key).toLowerCase()
		: keyName(key);
/** @param {string} key */
const isClassKey = (key) => /^PERIOD_\d$/.test(key);

/* ---------- the calendar horizon ---------- */

/*
 * lastDayOfSchool() is null until the feed is saved, so the horizon comes from
 * SCHEDULE itself: 06/05/2026 .. 08/11/2027. Nothing outside it is answered.
 */
const RANGE = (() => {
	let lo = 99999999,
		hi = 0;
	const note = (/** @type {string} */ k) => {
		const n = numOf(keyToYMD(k));
		lo = Math.min(lo, n);
		hi = Math.max(hi, n);
	};
	Object.keys(SCHEDULE.overrides.all).forEach(note);
	for (const n in BREAKS) BREAKS[n].forEach(note);
	for (const r of Object.values(SCHEDULE.dateRanges.customWeeks)) r.forEach(note);
	return { lo, hi };
})();
/** @param {Ymd} p */
const inCalendar = (p) => numOf(p) >= RANGE.lo && numOf(p) <= RANGE.hi;
const LAST_DAY = {
	y: Math.floor(RANGE.hi / 10000),
	m: Math.floor(RANGE.hi / 100) % 100,
	d: RANGE.hi % 100
};
/* The day after the last break ends: classes resume then, so it may be named. */
const AFTER_HORIZON = addDays(LAST_DAY, 1);
const HORIZON = mdOnly(LAST_DAY) + ', ' + LAST_DAY.y;
/** @param {string} what */
const horizonRefusal = (what) =>
	`I only have this school year's calendar, through ${HORIZON} — I can't tell you about ${what}.`;
/**
 * The refusal for a day the calendar does not hold, or null. For a handler that reads one day on its own: the
 * day it names (or the year it names), and the day it means when it names none, which is today.
 * @param {{beyond:string|null}} E @param {Ymd} day
 */
function outsideCalendar(E, day) {
	if (E.beyond) return REF(horizonRefusal(E.beyond));
	return inCalendar(day) ? null : REF(horizonRefusal(mdOnly(day) + ', ' + day.y));
}

/*
 * The tables run the school year to the Friday after the last final (06/04/2027 is a plain Friday),
 * but nothing — not the feed, not the finals schedule — puts a class day there: the last final is the
 * last day. A date between it and the start of summer is treated as no school.
 */
const SUMMER_START = keyToYMD(BREAKS.SUMMER_BREAK_2027[0]);
const YEAR_END = (() => {
	for (let q = addDays(SUMMER_START, -1), i = 0; i < 30; i++, q = addDays(q, -1))
		if (
			/** @type {Record<string,string>} */ (SCHEDULE.overrides.all)[dateKey(q.y, q.m, q.d)] ===
			'FINALS'
		)
			return q;
	return null;
})();
/** @param {Ymd} p */
const afterYear = (p) => !!YEAR_END && numOf(p) > numOf(YEAR_END) && numOf(p) < numOf(SUMMER_START);
/** Weekdays the tables call school days that the year has already ended before. @type {Ymd[]} */
const GHOSTS = [];
if (YEAR_END)
	for (let q = addDays(YEAR_END, 1); afterYear(q); q = addDays(q, 1)) {
		const wd = weekdayOf(q.y, q.m, q.d);
		if (wd !== 0 && wd !== 6) GHOSTS.push(q);
	}
/** @param {Ymd} p */
const isWeekend = (p) => [0, 6].includes(weekdayOf(p.y, p.m, p.d));

/** The static break a date falls in, if any — names breaks even when the feed marks them NONE. @param {Ymd} p */
function breakAt(p) {
	for (const n in BREAKS) if (inRange(p.y, p.m, p.d, BREAKS[n])) return n;
	return null;
}
/** @param {string} name */
function breakOf(name) {
	const r = BREAKS[name];
	return r ? { name, label: typeName(name), a: keyToYMD(r[0]), b: keyToYMD(r[1]) } : null;
}

/* ---------- B2. normalise ---------- */

const MONTHWORDS =
	'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec';

/*
 * Words said while thinking, and the words a phrase rewrite must be able to see through. An interjection
 * ("um", "uh") is never part of the question, so it is dropped outright; the others ("like", "just", "our")
 * are tolerated only inside the phrases that name them (see GAP).
 */
const INTERJECTION = /\b(?:u+h*m+|u+h+|e+r+m*|h+m+|a+h+|e+h+)\b/g;
/** Filler that may sit between the words of a phrase: "next like class", "winter our break", "is it my lunch yet". */
const GAP =
	'(?:\\s+(?:like|just|actually|literally|basically|really|honestly|so|our|my|the|that|this))*';

/**
 * Spellings that punctuation would break before anything reads them. "3:00 a.m.", "5 A.M.", "9 p m" and
 * "9:15a" are times; "nov. 12" is a date, not the end of a sentence; "hey claude," is someone being addressed,
 * not a question about Claude. Done before the question is split into sentences, so the dot of "a.m." or
 * "nov." never ends one.
 * @param {string} q
 */
function tidy(q) {
	const out = q
		// "3:00 a.m.", "5 A.M.", "9 p m", "3:00 a. m.", "8:30a.m." -> "3:00 am", "5 am", "9 pm"...
		.replace(/\b(\d{1,2}(?::\d{2})?)\s*([ap])\s*\.?\s*m\b\.?/gi, '$1 $2m')
		// ...and one letter attached to a clock time ("9:15a", "12:42p"), or to an hour after "at" ("at 9a").
		.replace(/\b(\d{1,2}:\d{2})([ap])\b/gi, '$1 $2m')
		.replace(/\b(at|by|around|until|till|before|after|from|to)\s+(\d{1,2})([ap])\b/gi, '$1 $2 $3m')
		// "nov. 12": the dot belongs to the abbreviation.
		.replace(/\b(jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.(?=\s*\d)/gi, '$1')
		// "hey claude when is lunch": a name at the front is the person being spoken to.
		.replace(
			/^\s*(?:(?:hey|hi|hello|yo|ok|okay)[\s,]+)?(?:claude|chatgpt|gpt|gemini|bard|siri|alexa|google|spartan\s*go|assistant)\b[\s,:!.-]*/i,
			''
		);
	return out.trim() ? out : q;
}

/*
 * Phrase rewrites, applied once, in order, before token repair. Lexicalising
 * "no school" and "day off" is what lets a bare "no" count as a negation
 * without firing on every calendar question.
 */
/** @type {[RegExp, string|((...m:string[])=>string)][]} */
const PHRASES = [
	/* "What's different about this week", "is this week weird": what each day of it is. */
	[
		/\bwhat(?:s|\s+is)\s+(?:different|special|weird|unusual|odd)\s+(?:about\s+|for\s+|with\s+)?(this|next)\s+week\b|\bis\s+(this|next)\s+week\s+(?:weird|different|normal|special|unusual|a\s+normal\s+week)\b|\bwhat\s+is\s+different\s+(this|next)\s+week\b/g,
		(_m, a, b, c) => ' week_summary ' + (a || b || c) + ' week '
	],
	/* "When do we get a day off", "when is the holiday", "when is no school": when the next day off is. */
	[
		/\bwhen\s+(?:do\s+we\s+(?:get|have)|is|are|will\s+we\s+(?:get|have))\s+(?:a\s+|the\s+|our\s+|another\s+)?(?:next\s+)?(?:day\s*offs?|days\s*off|holidays?|no\s+school)(?:\s+(?:rn|right\s+now|rightnow|today|now))?\s*[?!.]*\s*$/g,
		' when is the next day off '
	],
	[
		/\bwhen\s+is\s+the\s+next\s+day\s+(?:we|i)\s+(?:dont|do\s+not|wont|will\s+not)\s+have\s+school\b/g,
		' when is the next day off '
	],
	/* "When do we go back": the next school day, which on a break is the day back. */
	[
		/\b(?:when|what\s+day)\s+(?:do|will|are)\s+we\s+(?:go\s+back|come\s+back|return|get\s+back)(?:\s+to\s+school)?\s*[?!.]*\s*$|\b(?:when|what\s+day)\s+(?:are|will\s+we\s+be)\s+we?\s*back(?:\s+to\s+school)?\s*[?!.]*\s*$/g,
		' when is the next school day backq '
	],
	/* "Any assemblies coming up": when the next one is. */
	[
		/\b(?:any|are\s+there\s+any|is\s+there\s+another)\s+(assembl(?:y|ies))\s+(?:coming\s+up|upcoming|soon|next)\s*[?!.]*\s*$/g,
		' when is the next assembly '
	],
	/* "this weeks" and "this week's" are this week: the stray s is not a count of weeks. */
	[/\b(this|next|last)\s+weeks\b/g, ' $1 week '],
	/* "Summer vacation" is summer break, and the last or first day of a break is its end or its start. */
	[/\b(fall|winter|spring|summer)\s+(?:vacation|recess|holidays?)\b/g, ' $1 break '],
	[
		/\b(?:the\s+)?last\s+day\s+of\s+(?:the\s+)?((?:fall|winter|spring|summer|thanksgiving|christmas|xmas)\s+(?:break|brake|brk|vacation))\b/g,
		' $1 end '
	],
	[
		/\b(?:the\s+)?first\s+day\s+of\s+(?:the\s+)?((?:fall|winter|spring|summer|thanksgiving|christmas|xmas)\s+(?:break|brake|brk|vacation))\b/g,
		' $1 start '
	],
	/* Openers that are not part of the question: "quick question when is lunch", "random but...", "tbh...". */
	[
		/\b(?:(?:quick|random|dumb|silly|simple|small|stupid)\s+question|random\s+(?:but|thought)|just\s+(?:wondering|curious)|i\s*(?:m|am)\s+curious|i\s+was\s+curious|tbh)\b[\s,:]*/g,
		' '
	],
	[/^\s*but\s+/g, ' '],
	/* "or nah" is the question's own yes or no. */
	[/\bor\s+(?:nah|naw|nope)\s*[?!.]*\s*$/g, ' '],
	/* Wrappers around a question are not part of it: "do you know when period 3 starts". */
	[/\b(?:do|did|would|could|can)\s+(?:you|u)\s+(?:happen\s+to\s+)?know\b/g, ' '],
	[/\bi\s+(?:was\s+|am\s+|im\s+)?(?:just\s+)?wonder(?:ing)?\s+(?:if\s+|whether\s+)?/g, ' '],
	[/\bget(?:s|ting)?\s+started\b/g, ' start '],
	/* "p2", "pd2" and "period2" are the second period, however they are typed. */
	[/\bp([0-9])\b/g, ' period $1 '],
	[/\b(?:pd|prd|period)\s*([0-9])\b/g, ' period $1 '],
	/* "im in 10th what time is lunch", "what lunch does 9th have": a grade, not the 10th of the month. */
	[
		new RegExp(
			`\\b(im|i\\s+am|am|a|an|my|as|does|do|has|have|for|in)\\s+(7|8|9|10|11|12)th\\b(?!\\s+(?:grade|graders?|period|class|classes|of|${MONTHWORDS})\\b)`,
			'g'
		),
		'$1 $2th grade'
	],
	[/^(\s*)(7|8|9|10|11|12)th\s+(?=(?:what|whats|when|how|where|who|which)\b)/, '$1$2th grade '],
	/* "for 7th and 8th": once the first is a grade, so is the second, not the 8th of the month. */
	[
		new RegExp(
			`\\b([78])th grade\\s+(and|or)\\s+([78])th\\b(?!\\s+(?:grade|graders?|period|class|classes|of|${MONTHWORDS})\\b)`,
			'g'
		),
		'$1th grade $2 $3th grade'
	],
	/* "may the 28th" is May 28: the article does not make the month a verb or the day the next 28th. */
	[new RegExp(`\\b(${MONTHWORDS})\\s+the\\s+(?=\\d{1,2}(?:st|nd|rd|th)?\\b)`, 'g'), '$1 '],
	/* A word said between the words of a break's name ("winter our break") is not part of it. */
	[
		/\b(fall|winter|spring|summer|thanksgiving|turkey|christmas|xmas)(?:\s+(?:like|just|actually|literally|basically|really|honestly|so|our|my|the|a|an|that))+\s+(break|brake|brk|vacation|recess|holidays?)\b/g,
		'$1 $2'
	],
	/* "in three days" is "in 3 days": a spelled-out count must not be read as a period number or a cue. */
	[
		/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?=\s+(?:days?|weeks?|months?|years?)\b)/g,
		(w) => String(COUNTWORD[w])
	],
	/* What the student says about themselves around the question is not part of it. */
	[
		/\b(?:bc|because|cuz|cause|coz)?\s*(?:im|i\s+am)\s+(?:so\s+|really\s+|very\s+)?(?:starving|hungry|tired|bored|sleepy|exhausted|confused|lost)\b/g,
		' '
	],
	[/\bi\s+guess\b/g, ' '],
	[
		/\bi\s+(?:dont|do\s+not|cant|cannot|didnt)\s+(?:have|see|get|find|remember)\s+(?:my|a|the|any|our)\s+(?:schedule|planner|paper|copy|app|bell\s+schedule|list|calendar)\b/g,
		' '
	],
	/* "Im late, when is first period": the lateness is said, not asked. */
	[
		/\b(?:im|i\s+am|running|so|really|very)\s+(?:so\s+|really\s+|very\s+)?late\b(?!\s+(?:for|to)\b)/g,
		' '
	],
	[
		/\bi\s+(?:cant|cannot|can\s+not)\s+find\s+(?:it|them|that|mine|my\s+schedule|the\s+schedule)\b/g,
		' '
	],
	/* "feel free to ask" is politeness, not a question about what is free. */
	[/\bfeel\s+free\b/g, ' '],
	/* A "no" that is not an answer to anything is not a negation: "yes or no", "or not", "no, is it", "i dont know". */
	[/\b(?:yes|yeah|yep|yup)\s+or\s+no\b/g, ' '],
	[/\bor\s+(?:not|no)(?=\s*$)/g, ' '],
	[
		/^\s*(?:no|nope|nah)\s+(?=(?:is|are|do|does|did|can|will|when|what|where|who|how|which)\b)/,
		' '
	],
	[/\bplease\s+no\b/g, ' '],
	[/\bi\s+(?:dont|do\s+not|cant|cannot)\s+(?:know|remember|recall|tell)\b/g, ' '],
	/* A room number is not a clock time. */
	[/\b(?:room|rm|classroom|bldg|building)\s*#?\s*\d{1,4}\b/g, ' roomnum '],
	[/\bbefore\s+this(?:\s+(?:one|class|period))?\b/g, ' before_this '],
	/* "can you tell me when lunch is" is just "when is lunch": the politeness is not a yes/no question. */
	[
		/\b(?:can|could|would|will)\s+(?:you|u)\s+(?:please\s+)?check\s+(?:if|whether)\s+(?=there\b)/g,
		' is '
	],
	[
		/\b(?:can|could|would|will)\s+(?:you|u)\s+(?:please\s+)?(?:tell|show|give|let|check)(?:\s+me)?\b/g,
		' '
	],
	[/\bexcuse\s+me\b(?!\s+(?:from|for)\b)/g, ' '],
	/* AP tests are not finals. */
	[/\bap\s+(?:exams?|tests?|testing|schedule|dates?)\b/g, ' apexams '],
	[/\b(?:schedule|dates?)\s+(?:for|of)\s+(?:the\s+)?ap\s*$/g, ' apexams '],
	[/\b(min|minimun|minimum|half)\s+days\b/g, ' minimumday pluraltype '],
	[/\b(min|minimun|minimum|half)\s+day\b/g, ' minimumday '],
	/* The school's own words for the same short day. */
	[/\b(?:early\s+(?:release|out|dismissal)|short(?:ened)?)\s+days\b/g, ' minimumday pluraltype '],
	[/\b(?:early\s+(?:release|out|dismissal)|short(?:ened)?\s+day)\b/g, ' minimumday '],
	/* "Are we out early" is "do we get out early". */
	[/\b(?:are|r)\s+we\s+(?:out|done|let\s+out)\s+early\b/g, ' dismissal early '],
	/* "not sure when school ends" is doubt, not a negation. */
	[/\b(i\s+am\s+|im\s+|i\s+m\s+)?not\s+(really\s+)?sure\b/g, ' '],
	[/\bno\s+(school|skool|skewl|scool|shool|class|classes)\b/g, ' noschool '],
	[
		/\bnext\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\s+off\b/g,
		' next dayoff offday_$1 '
	],
	[/\bdays?\s*off\b/g, ' dayoff '],
	/* "Do we have off today", "are we off": is it a day off. */
	[/\b(?:do|will|did)\s+(?:we|i|you)\s+(?:have|get|got)\s+(?:the\s+day\s+)?off\b/g, ' is dayoff '],
	[/\b(?:are|r)\s+(?:we|u|you)\s+off\b/g, ' is dayoff '],
	/* Closed, off or cancelled is the opposite of open: "is school closed monday" is a no-school question. */
	[
		/\b(school|classes|class|tomorrow|today|monday|tuesday|wednesday|thursday|friday)\s+(?:is\s+|are\s+|be\s+|will\s+be\s+)?(?:closed|shut|off)\b/g,
		' $1 noschool '
	],
	[
		/\b(school|classes|class|tomorrow|today|monday|tuesday|wednesday|thursday|friday)\s+(?:is\s+|are\s+|be\s+|will\s+be\s+)?(?:cancell?ed|canceled|called\s+off)\b/g,
		' $1 noschool cancelled '
	],
	[/\b(school|classes)\s+(?:is\s+|are\s+)?(?:delayed|on\s+a\s+delay)\b/g, ' $1 latestart '],
	/* "When is school over" asks for a time, so it is "when does school end", not the yes/no "is it over". */
	[
		/\b(when|what\s+time)\s+(?:is|does|will|do)\s+(?:school|the\s+school\s+day|the\s+day|classes)\s+(?:over|done|out|ended|finished|end|finish)\b/g,
		' $1 school end '
	],
	/* "Has school started" is the beginning's yes/no, as "is school over" is the end's. */
	[
		/\b(?:has|did|have)\s+(?:school|classes|the\s+school\s+day|the\s+day)\s+(?:start|started|begin|begun|began)(?:\s+yet)?\b/g,
		' school_started '
	],
	/* The yes/no "is it over" family: one token, so no other intent can half-match it. */
	[
		/\b(?:is|has|did|are)\s+(?:school|the\s+school\s+day|the\s+day|classes)\s+(?:over|done|out|ended|finished|end|finish)(?:\s+yet)?\b/g,
		' school_done '
	],
	/* "Are we done with period 3" asks about that period, not about school: it is "is period 3 over". */
	[
		/\bare\s+we\s+(?:out|done|finished|through)\s+(?:with|of)\s+(?!(?:school|the\s+day|today|this|that|it|everything|all)\b)(.+?)((?:\s+right\s+now|\s+now|\s+yet)?)\s*$/g,
		' is $1 over$2 '
	],
	[/\b(?:are\s+we|can\s+we|can\s+i)\s+(?:out|done|leave|go\s+home)\s+yet\b/g, ' school_done '],
	/* "When are we out", "what time am i done": the dismissal, not "are we out yet". */
	[
		/\b(when|what\s+time)\s+(?:are|am|r)\s+(?:we|i|u|you)\s+(?:out|done|finished)\b/g,
		' $1 dismissal '
	],
	[/\bare\s+we\s+(?:out|done)\b/g, ' school_done '],
	[new RegExp(`\\b(get|gets|getting|let|lets)${GAP}\\s+out\\b`, 'g'), ' dismissal '],
	[/\b(go|goes|going)\s+home\b/g, ' dismissal '],
	/* "When do we leave" is when school lets out, unless it names a time to leave at. */
	[
		/\b(?:when|what\s+time)\s+(?:do|can|will|are)\s+(?:we|i|you|u)\s+(?:get\s+to\s+)?leave\b(?!\s+(?:at|by|around|for|class|classroom|the\s+class|this\s+class|my\s+class|period|lunch|break|advisory)\b)/g,
		' when dismissal '
	],
	[/\b(?:last|final)\s+bell(?:\s+(?:ring|rings|go\s+off))?\b/g, ' dismissal '],
	/* The end of the school day, however it is worded. */
	[
		/\b(?:dismissal|ends?|out)\s+for\s+(?:the\s+)?(?:summer|year|school\s+year)\b(?!\s+(?:break|vacation))/g,
		' lastday '
	],
	[
		/\b(?:school|classes|the\s+(?:school\s+)?day)\s+(?:(?:is\s+|are\s+|will\s+be\s+)?(?:over|done|finished|finish|finishes|let\s+out)|(?:is|are|will\s+be)\s+out)\b/g,
		' school end '
	],
	[/\b(?:classes|the\s+(?:school\s+)?day)\s+(?:ends?|ended)\b/g, ' school end '],
	[
		/\bhow\s+(?:long|much\s+time)\s+(?:is\s+)?(?:left|remaining)\s+(?:in|of)\s+(?:the\s+)?(?:school\s+day|school|the\s+day)\b/g,
		' how long until school end '
	],
	[/\bwhat\s+time\s+is\s+school\s+(?:over|out|done|finished)\b/g, ' what time school end '],
	/* "How much of the day is left", "time left in school", "how long is the rest of the day": to the end of school, not of the period. */
	[
		/\bhow\s+much\s+(?:of\s+)?(?:the\s+|my\s+)?(?:school\s+)?(?:day|school)\s+(?:is\s+|are\s+)?(?:left|remaining)\b|\b(?:the\s+)?time\s+(?:left|remaining)\s+(?:in|of)\s+(?:the\s+)?(?:school(?:\s+day)?|day)\b|\bhow\s+long\s+is\s+(?:the\s+)?rest\s+of\s+(?:the\s+|my\s+)?(?:school\s+)?day\b/g,
		' how long until school end '
	],
	[/\b(classes|the\s+day|school\s+day)\s+(?:starts?|begins?)\b/g, ' school start '],
	[
		/\b(?:when|what\s+time)\s+(?:do\s+(?:we|i)|does\s+my\s+(?:school\s+)?day)\s+(?:start|begin)\b(?!\s+(?:(?:school|class|classes)\s+)?(?:again\s+)?(?:after|from)\b)/g,
		' what time school start '
	],
	/* The end and the start of the day, and of a period: "when is the end of the day", "the start of lunch". */
	[/\b(?:the\s+)?end\s+of\s+(?:the\s+)?(?:school\s+)?day\b/g, ' dismissal '],
	[
		/\b(?:the\s+)?(?:start|beginning)\s+of\s+(?:the\s+)?(?:school\s+)?(?:day|school)\b/g,
		' first bell '
	],
	[
		/\b(?:the\s+)?(end|start|beginning)\s+of\s+(period\s+\d|lunch|break|advisory|passing)\b/g,
		(_, w, k) => ' ' + k + (w === 'end' ? ' end ' : ' start ')
	],
	/* "Do we have school" asks about today. */
	[/\bdo\s+(?:we|i)\s+have\s+(?:school|class|classes)(?=\s*$|\s+today\b)/g, ' is there school '],
	/* "Do I have any more classes" is "what's my next class": the next one, or none. */
	[
		/\b(?:do\s+(?:i|we)\s+have|are\s+there)\s+any\s+(?:more|other)\s+(?:classes|class|periods)(?:\s+(?:today|left))?\b/g,
		' nextclass '
	],
	[
		/\bhow\s+long\s+(?:is|are)\s+(?:the\s+)?(?:school|school\s+day|the\s+day|classes)\b(?!\s+(?:lunch|break|passing|assembly|advisory))/g,
		' school_length '
	],
	[
		/\b(?:when|what\s+(?:time|day)|which\s+day)\s+(?:does|do|will|is|are)\s+(?:(?:school|classes|class|the\s+day)\s+(?:start|begin|resume|restart)|(?:we|i)\s+(?:start|begin|go\s+back)(?:\s+(?:school|class|classes))?)(?:\s+again)?\s+(?:after|from)\b/g,
		' when do we come back from '
	],
	[
		/\bfirst\s+day\s+(?:of|at|back\s+to)\s+(?:school|class|classes)\b|\bschool\s+(?:starts?|begins?)\s+(?:again|in\s+the\s+fall|next\s+year|in\s+august|in\s+september)\b/g,
		' first_day '
	],
	/* "When do we get out for christmas" is "for winter break", as "for thanksgiving" is "for fall break". */
	[
		/\b(ends?|dismissal)\s+for\s+(?:the\s+)?(xmas|christmas|thanksgiving|turkey\s+day|new\s+years?)\b(?!\s+(?:day|eve|break|brake|vacation|recess|holidays?))/g,
		(_, w, h) =>
			' ' + w + ' before ' + (/thanks|turkey/.test(h) ? 'fall' : 'winter') + ' break holiday_word '
	],
	/* "when does school end for winter break" asks for the last day before it. */
	[
		/\b(ends?|dismissal)\s+for(?=\s+(?:the\s+)?(?:winter|fall|spring|thanksgiving|xmas|christmas|turkey|holiday|break))/g,
		' $1 before '
	],
	[
		new RegExp(
			`\\blast${GAP}\\s+day${GAP}\\s+(?:of|before)${GAP}\\s+(?:school|skool|skewl|scool|shool)\\b`,
			'g'
		),
		' lastday '
	],
	[/\blast\s+(?:school|skool|skewl|scool|shool)\s+day\b/g, ' lastday '],
	/* "The list day of school" and "the lost day of school" are the last one, mistyped. */
	[
		/\b(?:list|lost|lsat|lasr|lasy|laast|lasst)\s+day\s+of\s+(?:school|skool|skewl|scool|shool)\b/g,
		' lastday '
	],
	/* "Fridays schedule", typed without its apostrophe, is Friday's. */
	[/\b((?:mon|tues|wednes|thurs|fri|satur|sun)day)s\s+(?=(?:bell\s+)?schedule\b)/g, ' $1 '],
	/* A normal day is a regular one, and "is it odd" is "is it an odd day". */
	[/\bnormal\s+day\b/g, ' regular day '],
	[/^\s*(is|are)\s+(it|today|tmrw|tomorrow)\s+(odd|even)\s*\??\s*$/g, ' $1 $2 an $3 day '],
	[/^\s*what\s+day\s+(?:is\s+it|is\s+today)\s*(?:today)?\s*\??\s*$/g, ' weekday '],
	/* "i have p3 rn right", "its 4th period right": a claim to check, as "is it period 3 now". */
	[
		/^\s*(?:i\s+have|its|it\s+is|im\s+in|i\s+am\s+in|we\s+have|we\s+are\s+in|were\s+in)\s+(period\s+\d|\d(?:st|nd|rd|th)(?:\s+period)?)\s*(?:rn|right\s+now|rightnow|now)?\s*,?\s*(?:right|yeah|yea|correct)\s*\??\s*$/g,
		' is it $1 rightnow '
	],
	/* "Where do I go next" is where the next class is. */
	[
		/\bwhere\s+(?:do|should|am)\s+(?:i|we)\s+(?:supposed\s+to\s+|need\s+to\s+|have\s+to\s+|got\s+to\s+)?(?:go|be|head)\s+(?:next|after\s+this|after\s+class)\b/g,
		' what room is my nextclass '
	],
	/* "How long till my next class" is "what's next", which counts down. */
	[
		/\bhow\s+(?:long|much\s+time)\s+(?:until|till|before)\s+(?:my\s+|the\s+)?next\s+(?:class|period)\b(?!\s+(?:ends?|ended|over|finish\w*|is|are|room|teacher|of)\b)/g,
		' what next '
	],
	/* "When was lunch", "when did lunch end": the same bells as "when is lunch", in the past tense. */
	[
		/\bwhen\s+(?:was|were)\s+(?=(?:the\s+|my\s+|our\s+)?(?:lunch|break|advisory|period\s+\d|\d(?:st|nd|rd|th)(?:\s+period)?)\b)/g,
		' when is '
	],
	[
		/\bwhen\s+did\s+(?=(?:the\s+|my\s+|our\s+)?(?:lunch|break|advisory|period\s+\d|\d(?:st|nd|rd|th)(?:\s+period)?)\b)/g,
		' when does '
	],
	/* "block 3", "hour 3", "p 3", "per 3", "3rd block", "6th hr": the third period, as "pd 3" and "3rd hour" already are. */
	[/\b(?:block|blk|hour|hr|per|p)\s+([1-7])\b(?!\s*(?:am|pm|:|\d|of\b))/g, ' period $1 '],
	[/\b([1-7])(?:st|nd|rd|th)\s+(?:block|blk|hr)\b/g, ' period $1 '],
	/* "What are the period times", "the bell times": every bell of the day. */
	[
		/\b(?:what|when)\s+(?:are|is)\s+(?:all\s+)?(?:the\s+|my\s+|our\s+)?(?:(?:class|period|bell)\s+times|times\s+(?:of|for)\s+(?:each|all|every)\s+(?:class|classes|period|periods))\b/g,
		' period_list '
	],
	/* "What periods do I have", "list my classes": the classes of a day, as "which classes do I have" asks. */
	[/\b(what|which)\s+periods\s+(?=(?:do|does|did|are|will|have|i|we)\b)/g, ' $1 classes '],
	[
		/\b(?:what\s+(?:are|is)|list|show|tell\s+me|give\s+me)\s+(?:me\s+)?(?:all\s+)?(?:of\s+)?(?:my|our)\s+(?:classes|periods)\b/g,
		' what classes do i have '
	],
	/* "When do we eat" is when lunch is, not what is served. */
	[
		/\b(when|what\s+time)\s+(?:do|does|can|will)\s+(?:we|i|you|u)\s+(?:get\s+to\s+)?eat(?:\s+lunch)?\b/g,
		' $1 lunch '
	],
	/* "Which time is lunch" asks for the time; "which lunch" (and "which time slot") asks for the slot. */
	[/\bwhich\s+time\b(?!\s+slot)/g, ' what time '],
	[
		/\b(?:the\s+)?other\s+lunch\b(?!\s+(?:days?|periods?|menus?|food|options?|lines?|rooms?|tables?))/g,
		' otherlunch '
	],
	/* "Lunch one" and "lunch two" are the first and the second lunch, unless the number is the start of something else
	   ("lunch one hour long", "lunch one pm"). */
	[
		/\blunch\s+(?:one|1)\b(?![:./]\d)(?!\s+(?:hour|hours|hr|hrs|minute|minutes|min|mins|period|periods|class|classes|day|days|time|of|more|am|pm|oclock|o'clock|and\s+a)\b)/g,
		' earlylunch '
	],
	[
		/\blunch\s+(?:two|2)\b(?![:./]\d)(?!\s+(?:hour|hours|hr|hrs|minute|minutes|min|mins|period|periods|class|classes|day|days|time|of|more|am|pm|oclock|o'clock|and\s+a)\b)/g,
		' latelunch '
	],
	[
		/\b(1st|first|early)\s+(?:or|vs|versus|and)\s+(?:the\s+)?(?:2nd|second|late)\s+lunch\b/g,
		' earlylunch latelunch '
	],
	[/\b(1st|first|early)(?:\s+(?:my|the|our|a))?\s+lunch\b/g, ' earlylunch '],
	[/\b(2nd|second|late)(?:\s+(?:my|the|our|a))?\s+lunch\b/g, ' latelunch '],
	/* The last day or the dismissal "before thanksgiving", "before christmas", "before new years" is the one before the break
	   that holds it: the break starts the Monday before Thanksgiving, and Christmas and New Year's are inside winter break.
	   holiday_word remembers that the break was not named, so a break that is over is not taken for the one meant. */
	[
		/(?<=\b(?:lastday|dismissal|school end)\b.*)\bbefore\s+(?:the\s+)?(?:thanksgiving|turkey\s+day)\b(?!\s+(?:day\s+)?(?:break|brake|brk|vacation|recess|holidays?|eve))/g,
		' before fall break holiday_word '
	],
	[
		/(?<=\b(?:lastday|dismissal|school end)\b.*)\bbefore\s+(?:the\s+)?(?:(?:xmas|christmas)(?:\s+day)?|new\s+years?(?:\s+day)?|holidays)\b(?!\s+(?:eve|break|brake|brk|vacation|recess|holidays?))/g,
		' before winter break holiday_word '
	],
	/* "Before summer", "before winter": the break of that season, which the word alone is not. */
	[
		/(?<=\b(?:lastday|dismissal|school end)\b.*)\bbefore\s+(?:the\s+)?(summer|winter|spring|fall)(?=\s*$)/g,
		' before $1 break holiday_word '
	],
	[/\b(thanksgiving|turkey)\s+(break|brake|vacation|recess|holidays?)\b/g, ' fall break '],
	[/\bthanksgiving\s+week\b/g, ' fall break week '],
	[/\b(back\s+from|return\s+from|after|from)\s+thanksgiving\b(?!\s+day)/g, ' $1 fall break '],
	[/\b(thanksgiving|turkey\s+day)\b/g, ' thanksgiving_day '],
	[/\bthe\s+holidays\b/g, ' winter break '],
	[/\b(xmas|christmas)\s+(break|brake|vacation|holidays?)\b/g, ' winter break '],
	[/\b(for|4|over|during|after)\s+(xmas|christmas)\b/g, ' $1 winter break '],
	[
		/\b(?:the\s+day\s+before\s+)?(?:xmas|christmas)\s+eve\b|\bthe\s+day\s+before\s+(?:xmas|christmas)\b/g,
		' december 24 '
	],
	[/\bnew\s+years?\s+eve\b/g, ' december 31 '],
	/* New Year's Day is a fixed date ("the first day of the new year" is not: it is the first school day of it). */
	[
		/(?<!\b(?:lunar|chinese|of|of\s+the)\s)\bnew\s+years?(?:\s+day)?\b(?!\s+(?:break|vacation|eve))/g,
		' january 1 '
	],
	[/\b(xmas|christmas)(\s+day)?\b/g, ' december 25 '],
	/* A bare "holiday" is a day off (not "holiday concert"). */
	[
		/\bholidays?(?=\s*$|\s+(?:today|tomorrow|tonight|yesterday|this|next|coming|soon|right|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b)/g,
		' dayoff '
	],
	[/\bwhen\s+(?:is|are)\s+(?:there\s+)?noschool\b/g, ' next dayoff '],
	[/\bsaturday\s+school\b/g, ' saturday_school '],
	[/\bblock\s*(switch|flip|swap|change)(es|s)?\b/g, ' blockswitch '],
	[/\bbell\s+schedule\s+(switch|change|flip|swap)(es|s)?\b/g, ' blockswitch '],
	[/\bback\s+to\s+normal\b/g, ' blockswitch '],
	[/\bbell\s+schedule\b/g, ' schedule '],
	/* The feed calls the block days "Block 1,3,5" and "Block 2,4,6". */
	[/\bblock(?:\s+day)?\s+1\s+3\s+5\b/g, ' odd block '],
	[/\bblock(?:\s+day)?\s+2\s+4\s+6\b/g, ' even block '],
	/* "What block are we on", "which block is it": which of the two block days. */
	[
		/\b(?:what|which)\s+block(?:\s+day)?\s+(?:is\s+(?=(?:it|today|tomorrow|yesterday|monday|tuesday|wednesday|thursday|friday)\b)|are\s+we\s+(?:on|in)|am\s+i\s+(?:on|in))/g,
		' odd or even '
	],
	[/\b(?:which|what)\s+classroom\b/g, ' what room '],
	[/\blate\s+start\b/g, ' latestart '],
	[/\ba\s+(day\s+)?or\s+b\s+day\b/g, ' abday '],
	[/\b(zero|0)\s+period\b|\bperiod\s+(zero|0)\b/g, ' period0 '],
	[/\bright\s+now\b/g, ' rightnow '],
	/* The next bell, the bell ring: the next thing on the clock. */
	/* "The end of class bell" is when the class ends, not the first bell of the day. */
	[/\b(?:the\s+)?end\s+of\s+(?:the\s+|this\s+|my\s+)?(?:class|period)\s+bell\b/g, ' class end '],
	/* "bellq" marks that it was a bell that was asked about: mid-class the end of the class rings one too. */
	[
		/\bwhen\s+(?:does|will|is)\s+the\s+(?:next\s+)?bell\s+(?:ring|rings|go\s+off)\b/g,
		' when is next bellq '
	],
	[/\bwhat\s+time\s+is\s+the\s+(?:next\s+)?bell\b/g, ' when is next bellq '],
	[/\b(?:when|what\s+time)\s+(?:does|will|is)\s+the\s+bell\b/g, ' when is next bellq '],
	[
		/\b(?:until|till|before)\s+the\s+(?:next\s+)?bell(?:\s+(?:ring|rings|go\s+off|goes\s+off))?\b/g,
		' nextbell bellq '
	],
	[/\b(?:the\s+)?next\s+bell\b/g, ' next bellq '],
	[/\b(the\s+)?day\s+before\s+yesterday\b/g, ' minusdays_2 '],
	[/\b(the\s+)?day\s+after\s+(tomorrow|tmrw|tmr)\b/g, ' plusdays_2 '],
	[/\b(\d{1,3})\s+days?\s+ago\b/g, ' minusdays_$1 '],
	[/\bin\s+(\d{1,3})\s+days?\b|\b(\d{1,3})\s+days?\s+from\s+(now|today)\b/g, ' plusdays_$1$2 '],
	[/\bnext\s+school\s+day\b/g, ' nextschoolday '],
	[/\b(school|skool|skewl|scool|shool)\s+days\b/g, ' schooldays '],
	[/\bday\s+of\s+the\s+week\b/g, ' weekday '],
	/* "What's today's date", "what date is it": the weekday-and-date answer, nothing more. */
	[
		/\bwhat(?:s|\s+is)?\s+(?:(?:the\s+|todays\s+)?date(?:\s+(?:is\s+)?(?:it|today|this))?|date\s+today)\s*$/g,
		' weekday '
	],
	[
		/\blast\s+day\s+(?:of\s+(?:the\s+year|the\s+school\s+year)|before\s+summer(?!\s+(?:break|brake|brk|vacation|recess|holidays?)\b))\b/g,
		' lastday '
	],
	[/\bafter\s+this(\s+(one|class|period))?\b/g, ' next '],
	[
		/\b(?:what|which)\s+(?:class|period)\s+(?:is|comes|will\s+be|would\s+be)\s+next\b/g,
		' nextclass '
	],
	[/\b(?:class|period)\s+do\s+i\s+have\s+next\b/g, ' nextclass '],
	[new RegExp(`\\bnext${GAP}\\s+(class|period)\\b(?!\\s+of\\b|\\s*\\d)`, 'g'), ' nextclass '],
	[
		/\b(?:my\s+|the\s+)?(?:last|final)\s+(?:class|period)(?:\s+of\s+the\s+day)?\b|\bperiod\s+is\s+last\b/g,
		' last_class '
	],
	/* What am I in right now? One shape for all of its wordings. */
	[
		/\b(?:what|which)\s+(?:class|period)\s+(?:am\s+i|are\s+we|r\s+we|are\s+you|r\s+u|are\s+u|r\s+you)\s+in\b|\b(?:am\s+i|are\s+we|r\s+we)\s+in\s+(?:class|a\s+class)\b|\bis\s+(?:it\s+)?(?:class|school)\s+(?:time|in\s+session|session)\b|\bwhat(?:s|\s+is)\s+(?:happening|going\s+on)\s+(?:right\s+now|rightnow|now)\b/g,
		' what period is it '
	],
	[/\b(?:what|which)\s+(?:class|period)\s+is\s+(?:it|this|that)\b/g, ' what period is it '],
	/* ...and its other wordings: "are we in school", "should i be in class", "what am i in", "is there class now". */
	[
		/\b(?:(?:are\s+we|am\s+i|r\s+we)\s+in\s+school|should\s+(?:i|we)\s+be\s+in\s+(?:class|school)|is\s+there\s+(?:a\s+)?class)(?=\s*$|\s+(?:now|rightnow|today)\b)/g,
		' what period is it '
	],
	[/\bwhat\s+(?:am\s+i|are\s+we|r\s+we)\s+in\s*$/g, ' what period is it '],
	/* Is it lunch? Is it break? Yes or no about the present. */
	[/\blunch\s*time\b/g, ' lunch '],
	[
		/\b(?:is\s+it|are\s+we\s+(?:in|at|on)|am\s+i\s+(?:in|at)|is\s+it\s+time\s+for)(?:\s+(?:my|our|the|just|really|actually|already|still|now|currently))*\s+(?=(?:lunch|break|advisory)\b)/g,
		' is_now '
	],
	/* "lunch yet" is "is it lunch yet". */
	[/^\s*(?:is\s+)?(lunch|break|advisory)\s+yet\s*$/g, ' is_now $1 '],
	[/\b(?:are\s+we|am\s+i)\s+(?:in|at|on)\s+(?=passing\b)/g, ' is it '],
	[
		/\bwhen\s+(?:is|are|does|do)\s+(?:the\s+)?(?:next\s+)?passing(?:\s+period|\s+time|\s+periods)?\b/g,
		' passing_when '
	],
	[/\bhow\s+(long|much\s+time)\s+do\s+(i|we)\s+(have|got)\b/g, ' how long left '],
	/* "time until lunch" and "how long until the end of the period" count down like "how long until lunch". */
	[/^\s*(?:the\s+)?time\s+(?:left\s+)?(?=(?:until|till|before)\b)/g, ' how long '],
	[
		/\bhow\s+long\s+(?:until|till)\s+(?:the\s+)?end\s+of\s+(?:this\s+|the\s+|my\s+)?(?:class|period)\b/g,
		' how long left '
	],
	/* "Days of school left" counts school days to the end of the year; "how many days is winter break" asks how long. */
	[
		/\bdays\s+(?:left\s+)?of\s+(?:school|class|classes)\b(?!\s+end\b)(?!.*\b(?:had|been|gone|passed|completed|attended|so\s+far|elapsed|done|ended|finished)\b)/g,
		' schooldays left year '
	],
	[
		/\bhow\s+many\s+(?:days|weeks)\s+(?:is|are|does)\s+(?=(?:the\s+)?(?:winter|fall|spring|summer|thanksgiving|christmas|xmas)\b)/g,
		' how long '
	],
	/* "How many minutes of school are left" counts to the end of the day, not of the period. */
	[
		/\bhow\s+many\s+(?:minutes|mins|hours)\s+of\s+(?:school|the\s+school\s+day|the\s+day)\s+(?:are\s+|is\s+)?(?:left|remaining)\b/g,
		' how long until school end '
	],
	/* "How many minutes" is "how long" asked in a unit; the unit stays so counts of days can veto it. */
	[/\bhow\s+many\s+(?:minutes|minute|mins|min)\b/g, ' how long minutes '],
	[
		/(?<!\bhow\s+long\s+)\b(?:minutes|mins|min)\s+(until|till|before|to|left|remaining)\b/g,
		' how long minutes $1 '
	],
	/* "how many minutes before lunch" and "to lunch" count down; they do not ask how long lunch is. */
	[/\bhow\s+long\s+minutes\s+(?:before|to)\b/g, ' how long minutes until '],
	[
		/\bhow\s+(?:long|much\s+time|much\s+longer)\s+(?:before|till|until|tell)\b/g,
		' how long until '
	],
	[
		/\bhow\s+long\s+(?:minutes\s+)?(?:until|till)\s+(?:this\s+|the\s+|my\s+)?(?:class|period)\s+(?:ends?|is\s+over|finish(?:es)?)\b/g,
		' how long left '
	],
	[/\bwhen\s+(does|will|do)\s+it\s+(end|finish)\b/g, ' itend '],
	/* "what is today", "what type of day is it": the day's schedule. */
	[/\bwhat\s+(?:type|kind|sort)\s+of\s+(?:day|schedule)\b/g, ' what schedule '],
	[/\bwhat(?:s|\s+is)\s+(today|tomorrow|yesterday)\b/g, ' what schedule $1 '],
	[/\bwhat\s+time\s+is\s+school\b/g, ' what schedule '],
	/* "finals week" is the finals, not a span of days: a second "week" must not overwrite "next week". */
	[/\b(?:finals?|exams?)\s+week\b/g, ' finals '],
	[/\bwhat(?:s|\s+is)\s+going\s+on\b/g, ' what happening '],
	/* "What's on friday" asks what is happening that day. */
	[
		/\bwhat(?:s|\s+is)\s+on\s+(?=(?:today|tomorrow|tonight|yesterday|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b|(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\s+(?:the\s+)?\d|(?:the\s+)?\d{1,2}(?:st|nd|rd|th)\b|\d{1,2}\/\d{1,2}\b)/g,
		' what happening '
	],
	[/\b(?:starts?|begins?)\s+and\s+(?:ends?|finish(?:es)?)\b/g, ' start_end '],
	/* "12 noon" is noon, not 12 and then noon (which "at 12 12:00" would glue into 12:12). */
	[/\b(?:12|twelve)(?::00)?\s+(?:oclock\s+)?(noon|midnight)\b/g, ' $1 '],
	[/\bnoon\b/g, ' 12:00 pm '],
	[/\bmidnight\b/g, ' 12:00 am '],
	/* "at 2 20" is a time; the minutes are not another number. */
	[
		/\b(at|by|around|until|till|before|after)\s+(\d{1,2})\s+([0-5]\d)\b(?!\s*(?:st|nd|rd|th|minutes?|mins?|days?|weeks?))/g,
		' $1 $2:$3 '
	],
	/* "2 in the morning" and "8:30 at night" say which half of the day, which a bare hour cannot. */
	[/\b12(?::([0-5]\d))?\s+(?:at\s+)?night\b/g, (_, mm) => ' 12:' + (mm || '00') + ' am '],
	[
		/(?<!\b(?:period|periods|class|pd|block)\s)\b(\d{1,2}(?::[0-5]\d)?)\s+(?:in\s+the\s+|this\s+)?morning\b/g,
		' $1 am '
	],
	[
		/(?<!\b(?:period|periods|class|pd|block)\s)\b(\d{1,2}(?::[0-5]\d)?)\s+(?:in\s+the\s+|at\s+|this\s+)?(?:afternoon|evening|night|tonight)\b/g,
		' $1 pm '
	],
	/* "1130" -> "11:30". A year is not a time, and neither is "007" or "2460"; "0630" is 6:30 on a 24-hour clock. */
	[
		new RegExp(
			`(?<![/:\\d])\\b(?!20\\d\\d\\b)(?<!\\b(?:${MONTHWORDS})\\s+\\d{1,2}\\s+)(\\d{1,2})([0-5]\\d)\\b`,
			'g'
		),
		(m, h, mm, off, str) => {
			if (h.length === 1 && +h === 0) return m;
			if (h.length === 2 && +h > 23) return m;
			// "chem 101" and "period 100" are a course and a period, not 1:01 and 1:00: a clock follows "at".
			const before = String(str).slice(0, +off).trim().split(/\s+/).pop() || '';
			if (
				before &&
				!/^(at|by|around|until|till|before|after|from|to|between|and|than|about|exactly|is|was|it|time|for|then|past|since|am|pm)$/.test(
					before
				)
			)
				return m;
			return h.length === 2 && h[0] === '0' ? ' ' + h[1] + ':' + mm + ' am ' : h + ':' + mm;
		}
	],
	/* "06:30" with a leading zero is a 24-hour clock, so it is morning. */
	[/\b0([1-9]):([0-5]\d)\b(?!\s*(?:am|pm)\b)/g, ' $1:$2 am ']
];

/* Per-token repair. No entry for bare "min": it is "minute" in "how many min left". */
/** @type {Record<string, string>} misspelling or shorthand -> the word it means */
const SLANG = dict(
	Object.fromEntries(
		Object.entries({
			school: 'skool skewl shcool schoool scool shool schools',
			tomorrow:
				'tmrw tmr tmmrw tmw tomm tmo tmrow tomorow tomorrw tomrrow 2moro 2mrw 2morrow tomoz tmorrow tomarrow tommorow tommorrow tmrws',
			today: '2day tdy',
			tonight: 'tonite',
			yesterday: 'yesterady yday yest',
			when: 'wen whn wheb wens whens whon',
			what: 'wat wut wuts whats wats wht wot whot',
			who: 'whos',
			where: 'wheres',
			how: 'hows hwo',
			homework: 'hw',
			does: 'duz dus',
			time: 'tim',
			you: 'u',
			are: 'r',
			your: 'ur',
			i: 'im',
			until: 'til till untill',
			rightnow: 'rn',
			before: 'b4',
			going: 'gonna',
			left: 'remaining',
			there: 'theres',
			start: 'starts starting',
			started: 'begun began',
			ended: 'finished',
			next: 'nxt nxtt',
			begin: 'begins',
			end: 'ends ending finish finishes stop stops',
			over: 'overs',
			monday: 'mon',
			tuesday: 'tue tues tuseday',
			wednesday: 'wed weds wendsday wensday wendesday',
			thursday: 'thu thur thurs thurday thurdsay',
			friday: 'fri firday',
			saturday: 'sat',
			january: 'jan',
			february: 'feb febuary febrary',
			march: 'mar',
			april: 'apr',
			june: 'jun',
			july: 'jul',
			august: 'aug',
			september: 'sep sept',
			october: 'oct',
			november: 'nov',
			december: 'dec decemeber',
			lunch: 'lnch luch',
			break: 'brunch nutrition brake breaks brk',
			class: 'clas calss clss',
			period: 'perid peroid periode',
			advisory: 'advisery adivsory',
			assembly: 'asembly assmebly assemblies',
			schedule: 'timetable schedual shedule sched scedule schedul',
			block: 'blok',
			finals: 'final exams'
		}).flatMap(([to, from]) => from.split(' ').map((f) => [f, to]))
	)
);
/*
 * The phrase rewrites above spell the words they key on one way ("school", "until", "next class"), so a
 * student's spelling of one ("skool", "til", "nxt class", "tues") has to be mended before they run, or the
 * phrase is missed and its leftover words are read as some other question. Only words no class is named
 * after, and none the rewrites spell more than one way themselves.
 */
const EARLY_TO = new Set(
	'school tomorrow today tonight yesterday until class period advisory assembly schedule block next when over monday tuesday wednesday thursday friday saturday sunday'.split(
		' '
	)
);
/** @type {Record<string, string>} */
const EARLY = dict({
	...Object.fromEntries(
		Object.entries(SLANG).filter(([from, to]) => EARLY_TO.has(to) && from !== 'sat')
	),
	wat: 'what',
	wut: 'what',
	wht: 'what',
	wot: 'what',
	wuts: 'whats',
	wats: 'whats',
	whens: 'when is',
	lng: 'long',
	lngr: 'longer',
	mny: 'many',
	mch: 'much',
	dys: 'days',
	brk: 'break',
	// "first dayy of winter break": the typo of a word a phrase keys on must be mended before the phrase runs.
	dayy: 'day',
	daay: 'day',
	dday: 'day',
	dayss: 'days',
	ddays: 'days',
	daays: 'days'
});
/** The words the phrase rewrites are written with. @type {Set<string>|null} */
let PHRASE_KEYS = null;
/**
 * A typo of a word a phrase rewrite keys on ("statr", "aftr", "finalz", "weeek") is mended before the rewrites
 * run, or the phrase is missed and its leftover words are read as another question. It is the repair
 * fuzzyCue makes anyway, made early, and only when the word it lands on is one a rewrite reads.
 * @param {string} w
 */
function phraseRepair(w) {
	if (!PHRASE_KEYS)
		PHRASE_KEYS = new Set(
			PHRASES.flatMap(([re]) => re.source.replace(/\\[a-zA-Z]/g, ' ').match(/[a-z]{4,}/g) || [])
		);
	if (w.length < 4 || isKnownWord(w)) return null;
	const f = fuzzyCue(w);
	// "thursdays" and "todays" are the word with an s on it, which the rewrites read as it stands.
	return f && PHRASE_KEYS.has(f) && w !== f + 's' && f !== w + 's' ? f : null;
}
/** The words that say which class: "my first class", "the other class". */
const CLASS_QUALIFIER =
	/^(?:first|last|next|current|previous|second|third|fourth|fifth|sixth|early|late|this|that|other)$/;
/** @param {string} w */
const spelled = (w) =>
	EARLY[w] ||
	(w.length > 4 && w.endsWith('s') && EARLY[w.slice(0, -1)]) ||
	phraseRepair(w) ||
	anchorFix(w);
/** @type {Record<string, number>} day of the month, spelled as an ordinal word */
const ORDDAY = dict(
	Object.fromEntries(
		`first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth`
			.split(' ')
			.map((w, i) => [w, i + 1])
			.concat([['thirtieth', 30]])
	)
);
const ORDDAYS = Object.keys(ORDDAY).join('|');
/** 1 -> "1st", 22 -> "22nd", 12 -> "12th". @param {number} n */
const dayOrdinal = (n) =>
	n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
/** Counts spelled out, as far as a few days or weeks go. @type {Record<string, number>} */
const COUNTWORD = dict({
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10,
	eleven: 11,
	twelve: 12
});
/** @type {Record<string, number>} */
const NUMWORD = dict({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 });
/** @type {Record<string, string>} */
const DIGITWORD = dict({ 4: 'for', 2: 'to' });
const DIGITWORD_NEXT = /^(winter|fall|spring|summer|break|lunch|school|the|my|us|me)$/;
const NEG =
	/^(not|no|never|without|isnt|arent|wasnt|werent|dont|doesnt|didnt|wont|cant|cannot|aint|nope|false|untrue)$/;

/* Words the fuzzy repair may land on, on top of every intent cue. Class names
   are deliberately absent: a typo must never be "repaired" into a subject. */
const FUZZY_EXTRA =
	'monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october november december lunch break period advisory assembly schedule school minimum minimumday tomorrow yesterday today dismissal passing finals block homework assignment classroom cafeteria weather graduation homecoming whats'.split(
		' '
	);

/** @type {Set<string>|null} */ let CUE_SET = null;
/** @type {Map<number, string[]>} */ const CUE_BY_LEN = new Map();
function cueSet() {
	if (CUE_SET) return CUE_SET;
	const s = new Set(FUZZY_EXTRA);
	for (const it of INTENTS) {
		for (const c of Object.keys(it.cues)) if (c[0] !== '@') s.add(c);
		for (const v of [...it.veto, ...(it.need || []), ...it.needAll.flat()])
			if (v[0] !== '@') s.add(v);
	}
	for (const c of s) {
		if (!CUE_BY_LEN.has(c.length)) CUE_BY_LEN.set(c.length, []);
		/** @type {string[]} */ (CUE_BY_LEN.get(c.length)).push(c);
	}
	return (CUE_SET = s);
}

/**
 * Bounded Damerau-Levenshtein with a per-row early bail, so forty tokens of
 * gibberish cannot blow the frame budget. Returns max+1 when over the bound.
 * @param {string} a @param {string} b @param {number} max
 */
function dlWithin(a, b, max) {
	if (a === b) return 0;
	if (Math.abs(a.length - b.length) > max) return max + 1;
	const bl = b.length;
	/** @type {number[]} */ let prev2 = [];
	let prev = Array.from({ length: bl + 1 }, (_, j) => j);
	for (let i = 1; i <= a.length; i++) {
		const cur = [i];
		let best = i;
		for (let j = 1; j <= bl; j++) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
				v = Math.min(v, prev2[j - 2] + 1);
			cur[j] = v;
			if (v < best) best = v;
		}
		if (best > max) return max + 1;
		prev2 = prev;
		prev = cur;
	}
	return prev[bl];
}

/* Real words that sit one edit from a cue ("string" is not "spring", "launch" is not "lunch"). */
const NOT_TYPO = new Set(
	`string strings launch launched launcher finale band bands sprint sporting sprang sprung winner winners clock clocks glass classy bread bunch punch hunch lunge lurch freak creak bleak assemble assembled assembler periodic scheduled schooled simmer summed summit sundae sundry springs springy inter hinter flock lock locks one two three four five six seven eight nine ten eleven twelve irregular unregular nonregular abnormal while these nearly busy location area water match mouth snow cover party yesterdays weekdays normally typically generally ordinarily`.split(
		' '
	)
);

/** Four-letter words a four-letter typo may be mended to when it is their own letters, two of them swapped. */
const SWAP_OK = new Set(['when', 'what', 'next', 'left', 'long', 'time']);
/** Is `a` the word `b` with two neighbouring letters swapped? @param {string} a @param {string} b */
function isSwapOf(a, b) {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length - 1; i++)
		if (a[i] !== b[i])
			return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
	return false;
}

/** Nearest cue within 1 edit (2 for long words); an ambiguous repair is left alone. @param {string} t */
function fuzzyCue(t) {
	if (t.length < 4 || NOT_TYPO.has(t)) return null; // never repair "r", "is", "pe", "bio", "2nd"
	// "irregular" is the opposite of "regular", not a typo of it.
	const neg = /^(?:ir|un|non|im|in|dis|anti|mis)(.{4,})$/.exec(t);
	if (neg && cueSet().has(neg[1])) return null;
	const max = t.length >= 8 ? 2 : 1;
	/** @type {string|null} */ let best = null;
	let bestD = max + 1,
		tie = false;
	for (let L = t.length - max; L <= t.length + max; L++)
		for (const c of CUE_BY_LEN.get(L) || []) {
			// A 4-letter swap is how "from" became "prom": only inserts and deletes there, except for the words a question
			// is made of, mended from their own letters swapped ("wehn", "nxet", "lnog"), never from another word.
			if (t.length === 4 && c.length === 4 && !(SWAP_OK.has(c) && isSwapOf(t, c))) continue;
			const d = dlWithin(t, c, max);
			if (d < bestD) {
				bestD = d;
				best = c;
				tie = false;
			} else if (d === bestD && best !== c) tie = true;
		}
	// Nobody mistypes the first letter ("nearly" is not "early", "water" is not "later", "snow" is not "now").
	return best && !tie && best[0] === t[0] ? best : null;
}

/*
 * The phrase rewrites key on a few plain words. A typo in one of them stops the rewrite and leaves its
 * qualifier ("early", "last", "three") standing alone, so the question is answered without it: mend
 * those words before the rewrites run. Nothing else is repaired this early.
 */
const ANCHORS = ['lunch', 'period', 'bell', 'tomorrow', 'advisory', 'minutes'];
/** @param {string} w */
function anchorFix(w) {
	if (w.length < 4) return w;
	const slang = SLANG[w];
	if (slang && ANCHORS.includes(slang)) return slang;
	if (ANCHORS.includes(w) || NOT_TYPO.has(w) || FILLER.has(w) || slang) return w;
	if (WD[w] !== undefined || MO[w] !== undefined || cueSet().has(w)) return w;
	const sq = squeeze(w);
	if (ANCHORS.includes(sq)) return sq;
	const max = w.length >= 8 ? 2 : 1;
	for (const a of ANCHORS) {
		if (w.length === 4 && a.length === 4) continue; // a 4-letter swap is how "from" became "prom"
		if (a === 'bell' && !/^b+e+l+$/.test(w)) continue; // "beell", "belll" are typos; "bella" is a name
		if (Math.abs(w.length - a.length) <= max && dlWithin(w, a, max) <= max) return a;
	}
	return w;
}

/** "lunchhhh" -> "lunch", but only when the shorter form is a word we know. @param {string} t */
function squeeze(t) {
	const s = t.replace(/([a-z])\1{2,}/g, '$1$1');
	const known = (/** @type {string} */ x) => cueSet().has(x) || !!SLANG[x];
	if (!known(s)) {
		const one = s.replace(/([a-z])\1$/, '$1');
		if (known(one)) return one;
	}
	return s;
}

/*
 * The words that only name a kind of day. A feed title made of nothing else ("School Day", "Regular Day")
 * is a question about the day, so it is not a title worth taking whole.
 */
const DAY_NOUNS = new Set(
	'school day days class classes regular normal block schedule minimum no holiday off week weekend a the'.split(
		' '
	)
);

/* Titles about things this engine answers for itself (the last day, finals, breaks, holidays). */
const CALENDAR_CONCEPT =
	/\b(last day|first day|finals?|minimum|block|schedule|break|vacation|holiday|no school|staff development|teacher work|assembl\w*)\b/i;

/** @type {{events:unknown, today:number, n:number, list:{t:string, w:string[]}[]}|null} */
let CLAIMABLE = null;
/**
 * The titles a question may type out whole, from today on, each once: worked out once per feed and day,
 * because every sentence of a message asks for them again.
 * @param {Now} now
 */
function claimable(now) {
	const n = Object.keys(live.events || {}).length;
	if (
		CLAIMABLE &&
		CLAIMABLE.events === live.events &&
		CLAIMABLE.today === numOf(now.today) &&
		CLAIMABLE.n === n
	)
		return CLAIMABLE.list;
	/** @type {Map<string, string[]>} */
	const seen = new Map();
	for (const u of upcomingEvents(now.today, 2000)) {
		if (DAY_LABEL.test(u.ev.t) || CALENDAR_CONCEPT.test(u.ev.t)) continue;
		const full = normTitle(u.ev.t);
		// "7-12 Homework Free Night" is asked for as "homework free night": the grade band need not be typed.
		for (const t of [full, full.replace(/^\d+ \d+ (?=\S+ \S)/, '')]) {
			const w = t.split(' ');
			if (w.length >= 2 && !w.every((x) => DAY_NOUNS.has(x)) && !seen.has(t)) seen.set(t, w);
		}
	}
	const list = [...seen].map(([t, w]) => ({ t, w }));
	CLAIMABLE = { events: live.events, today: numOf(now.today), n, list };
	return list;
}

/**
 * A feed title typed out whole ("Back to School Night", "7-12 Homework Free Night", "Pi Day (3/14)") is
 * one thing, and none of its words may be read as a question of their own: "school" and "night" are not
 * "is there school", "homework" is not a homework question, "7/8" is not a grade, "Thursday" inside it
 * is not a date. Take it out of the sentence before anything reads the sentence.
 * @param {string} lower the question, lowercased and with quotes removed @param {Now} now
 * @returns {{text:string, title:string|null}}
 */
function claimTitles(lower, now) {
	if (!hasFeed()) return { text: lower, title: null };
	const flatQ = ' ' + lower.replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
	/** @type {string[]|null} */ let best = null;
	for (const { t, w } of claimable(now)) {
		if (best && t.length <= best.join(' ').length) continue;
		if (flatQ.includes(' ' + t + ' ') || flatQ.includes(' ' + t + 's ')) best = w;
	}
	if (!best) return { text: lower, title: null };
	const re = new RegExp(
		'(?<![a-z0-9])' +
			best.map((x) => x.replace(/[^a-z0-9]/g, '')).join('[^a-z0-9]+') +
			's?(?![a-z0-9])'
	);
	return re.test(lower)
		? { text: lower.replace(re, ' claimedevent0 '), title: best.join(' ') }
		: { text: lower, title: null };
}

/**
 * A saved class name made only of words the engine reads as cues ("Free Period", "Free Time") is the
 * student's own name for the class, so it is taken whole, before any of its words can be read as a
 * question about free time. Two words at least: a one-word name ("Lunch") is not claimed from the bells.
 * @param {string[]} toks @param {string[]} rawToks
 */
function claimClassNames(toks, rawToks) {
	for (const k of Object.keys(customNames)) {
		if (!customNames[k] || !PLABELS[k]) continue;
		const w = wordsOf(String(customNames[k]));
		if (w.length < 2 || !w.every(isKnownWord)) continue;
		for (let i = 0; i + w.length <= rawToks.length; i++)
			if (w.every((x, j) => rawToks[i + j] === x)) {
				rawToks.splice(i, w.length, 'classname_' + k);
				toks.splice(i, w.length, 'classname_' + k);
				break;
			}
	}
}

/**
 * A saved class name of two words or more, typed out whole ("Game Design", "Law and Justice", "Late Start Lab"),
 * is the name of that class, so it is taken out of the sentence before any of its words can be read as a cue: a
 * "game" is not an event, "and" is not a second question, "start" is not a first bell.
 * @param {string} s the question with its punctuation gone, words one space apart, and a space at each end
 */
function claimClassPhrases(s) {
	/** @type {[string, string][]} */
	const named = [];
	for (const k of Object.keys(customNames)) {
		if (!customNames[k] || !PLABELS[k]) continue;
		const w = wordsOf(String(customNames[k]));
		if (w.length >= 2) named.push([' ' + w.join(' ') + ' ', k]);
	}
	// "Video Game Design" before "Game Design", or the shorter name takes the end of the longer one.
	named.sort((a, b) => b[0].length - a[0].length);
	for (const [phrase, k] of named)
		if (s.includes(phrase)) s = s.split(phrase).join(' classname_' + k + ' ');
	return s;
}

/** The phrase rewrites, then the spelled-out periods and dates they leave behind. @param {string} s */
function rewrite(s) {
	for (const [re, to] of PHRASES) s = s.replace(re, /** @type {any} */ (to));
	return (
		s
			// "the twenty fifth of december" is the 25th, not "the fifth" with a word nothing reads in front of it.
			.replace(
				/\b(twenty|thirty)\s+(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)\b/g,
				(_, t, u) => ' ' + dayOrdinal((t === 'twenty' ? 20 : 30) + ORDDAY[u]) + ' '
			)
			.replace(
				/\bperiod\s+(one|two|three|four|five|six|seven)\b/g,
				(_, w) => 'period ' + NUMWORD[w]
			)
			.replace(/\b([0-7])\s+(st|nd|rd|th)\b/g, '$1$2')
			// "On the seventh" is a day of the month, as "on the 7th" is. So is "the third" when the question is about
			// the day ("is there school the third", "what day is the fifth"), but not "the third start" or "the third class".
			.replace(
				new RegExp(
					`\\bon\\s+the\\s+(${ORDDAYS})\\b(?!\\s+(?:period|class|lunch|break|bell|advisory|day|week|semester|quarter))`,
					'g'
				),
				(_, w) => 'on the ' + dayOrdinal(ORDDAY[w])
			)
			.replace(
				new RegExp(`\\bthe\\s+(${ORDDAYS})\\b(?=\\s*$|\\s+(?:a|an|odd|even|or|and|off)\\b)`, 'g'),
				(m, w, _off, str) =>
					/\b(?:school|day|odd|even|block|schedule|minimumday|assembly|regular|noschool|dayoff)\b/.test(
						str
					)
						? 'the ' + dayOrdinal(ORDDAY[w])
						: m
			)
			// "december first" and "the first of december" are dates, and "first" must not also mean first bell.
			.replace(
				new RegExp(`\\b(${MONTHWORDS})\\s+(?:the\\s+)?(${ORDDAYS})\\b`, 'g'),
				(_, mo, w) => mo + ' ' + ORDDAY[w]
			)
			.replace(
				new RegExp(`\\b(${ORDDAYS})\\s+of\\s+(${MONTHWORDS})\\b`, 'g'),
				(_, w, mo) => mo + ' ' + ORDDAY[w]
			)
	);
}

/** The word before "lunch" that says which lunch, mended when it is a typo of one ("erly", "frist", "latte"). @param {string} w */
function lunchQualifier(w) {
	if (isKnownWord(w) || NOT_TYPO.has(w)) return w;
	for (const q of ['early', 'late', 'first', 'second'])
		if (Math.abs(w.length - q.length) <= 1 && dlWithin(w, q, 1) <= 1) return q;
	return w;
}

/**
 * Lowercase, strip accents and punctuation, rewrite phrases, repair tokens.
 * @param {string} raw @param {Now} now @returns {Ctx}
 */
function normalise(raw, now) {
	const set = cueSet();
	const src = String(raw || '');
	const shout = /\b(NOT|NO|DONT|DON'T|NEVER|ONLY)\b/.test(src); // before lowercasing kills it
	const lower = src
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		// "the 20th's schedule", "friday's schedule", "period 3's room": the day or the period, not a word with an s.
		.replace(
			/(\d(?:st|nd|rd|th)?|\b(?:sun|mon|tues|wednes|thurs|fri|satur)day)['\u2018\u2019\u02bc\u00b4`]s\b/g,
			'$1'
		)
		.replace(/[\u2018\u2019\u02bc\u00b4`']/g, '');
	const claim = claimTitles(lower, now);
	let s =
		' ' +
		claim.text
			// The feed's "Block 1,3,5" and "2,4,6" are the odd and even block days, whatever the separators.
			.replace(
				/(?<!\b(?:periods?|classes|class|block(?:\s+days?)?|p|pd)\s)(?:\b1\s*[-,\s]\s*3\s*[-,\s]\s*5\b|\b135\b)/g,
				' odd block '
			)
			.replace(
				/(?<!\b(?:periods?|classes|class|block(?:\s+days?)?|p|pd)\s)(?:\b2\s*[-,\s]\s*4\s*[-,\s]\s*6\b|\b246\b)/g,
				' even block '
			)
			// "at 10.30" is a time; "11.11", "11-11" and "2026-11-11" are dates. Decide before the
			// punctuation is stripped, or both turn into two loose numbers.
			.replace(
				/\b(at|by|around|until|till|before|after)\s+(\d{1,2})\.([0-5]\d)\b(?!\d)/g,
				'$1 $2:$3'
			)
			.replace(/\b(\d{1,2})\.([0-5]\d)\s*(am|pm)\b/g, '$1:$2 $3')
			.replace(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/g, '$2/$3/$1')
			.replace(
				/(?<!\b(?:from|between|at|around|by|period|periods)\s)\b(\d{1,2})[-.](\d{1,2})\b(?![\d:])(?!\s*(?:days?|weeks?|months?|years?|hours?|hrs?|minutes?|mins?|periods?|classes?))/g,
				'$1/$2'
			)
			.replace(/(\d)\s*(am|pm)\b/g, '$1 $2')
			// "registration/picture day" is two words, not a date and not one word nothing here needs to know.
			.replace(/([a-z])\/(?=[a-z])/g, '$1 ')
			.replace(/[^a-z0-9:/]+/g, ' ') +
		' ';
	s = claimClassPhrases(s);
	const mine = savedWords();
	// "My learning class" names a class: a word there that is a typo of "leaving" is still the name of one, unless
	// what it would be mended to qualifies a class ("my frist class").
	const slot = new Set(
		[...s.matchAll(/\b(?:my|our|your|the|a)\s+([a-z]{4,})\s+class\b/g)].map((m) => m[1])
	);
	s = s
		.replace(INTERJECTION, ' ')
		// "hw lng til lunch" is how long, not homework.
		.replace(
			/\bhw(?=\s+(?:lng|lngr|long|longer|mny|many|mch|much|far|soon|often|early|late|do|does|did|is|are|can|come)\b)/g,
			'how'
		)
		.replace(/[a-z]+/g, (w) =>
			mine.has(w) ? w : slot.has(w) && !CLASS_QUALIFIER.test(spelled(w)) ? w : spelled(w)
		)
		// "erly lunch", "frist lunch", "latte lunch": the qualifier is the question.
		.replace(/\b([a-z]{4,7})(?=\s+(?:(?:my|the|our)\s+)?lunch\b)/g, lunchQualifier);
	s = rewrite(s);
	let toks = s.split(/\s+/).filter(Boolean).map(squeeze);
	const rawToks = toks.slice(); // before slang, for class matching
	// "the SAT" and "when is sat" are the test; "is there school sat" is Saturday.
	toks = toks.map((t, i) =>
		mine.has(t) ||
		(t === 'sat' &&
			(/^(the|when|whens|is|are|was|what|whats|about|for|take|taking|my|our|a)$/.test(
				toks[i - 1] || ''
			) ||
				// "when is the next sat" is the next test; "is there school next sat" is the next Saturday.
				(toks[i - 1] === 'next' &&
					/^(the|when|whens|is|what|whats|are|about)$/.test(toks[i - 2] || '')) ||
				// "is there sat tomorrow": a Saturday and another day in one question is a test on a day.
				toks.some((x) => /^(tomorrow|today|yesterday|tonight)$/.test(x))))
			? t
			: SLANG[t] || t
	);
	toks = toks.map((t, i) =>
		DIGITWORD[t] && DIGITWORD_NEXT.test(toks[i + 1] || '') ? DIGITWORD[t] : t
	);
	toks = toks.map((t, i) => {
		if (set.has(t) || mine.has(t) || SLANG[t] || FILLER.has(t) || /[\d_]/.test(t)) return t;
		const fixed = fuzzyCue(t);
		// "My learning class" names a class: a word there that is a typo of "leaving" is still the name of one,
		// unless the cue it was mended to is one that qualifies a class ("my frist class").
		if (
			fixed &&
			toks[i + 1] === 'class' &&
			/^(my|our|the|a|your)$/.test(toks[i - 1] || '') &&
			!CLASS_QUALIFIER.test(fixed)
		)
			return t;
		// ("whats" is slang for "what": the word it was mended to is read as that.)
		return fixed ? SLANG[fixed] || fixed : t;
	});
	claimClassNames(toks, rawToks);
	const ctx = /** @type {Ctx} */ ({
		raw: src,
		toks,
		rawToks,
		text: '',
		negCount: toks.filter((t) => NEG.test(t)).length,
		shout,
		tag: /\b(right|yeah|yea|correct)\s*$/.test(toks.join(' ')),
		now,
		flags: new Set(),
		typeConflict: false,
		claimed: claim.title,
		lead: null,
		apart: false
	});
	syncText(ctx);
	return ctx;
}
/** @param {Ctx} ctx */
function syncText(ctx) {
	ctx.text = ' ' + ctx.toks.join(' ') + ' ';
	ctx.has = (t) => (t[0] === '@' ? ctx.flags.has(t) : ctx.toks.includes(t));
}

/* ---------- B3. dates ---------- */

/** @param {number} y @param {number} m @param {number} d */
function validYmd(y, m, d) {
	const p = addDays({ y, m, d }, 0);
	return p.y === y && p.m === m && p.d === d;
}

/* Holiday names. SCHEDULE never maps a name to a date; the saved feed may. */
/** @type {[RegExp, string, RegExp][]} */
const HOLIDAYS = [
	[/ lunar new year /, 'Lunar New Year', /lunar/i],
	[/ veterans /, 'Veterans Day', /veteran/i],
	[/ (mlk|martin luther king) /, 'Martin Luther King Day', /martin luther king|mlk/i],
	[/ (presidents|president day) /, "Presidents' Day", /president|lincoln|washington/i],
	[/ labor day /, 'Labor Day', /labor day/i],
	[/ memorial day /, 'Memorial Day', /memorial/i],
	[/ halloween /, 'Halloween', /halloween/i],
	[/ (cesar )?chavez /, 'Cesar Chavez Day', /chavez/i],
	[/ valentines? /, "Valentine's Day", /valentine/i],
	// "The first school day of the new year" is a school day, not the holiday.
	[/(?<!\bof(?: the)?) new years? /, "New Year's Day", /new year/i],
	[/ juneteenth /, 'Juneteenth', /juneteenth/i],
	[/ (columbus|indigenous) /, 'Indigenous Peoples Day', /columbus|indigenous/i]
];

/** A calendar day as the resolver reports it. @param {Ymd} p @param {string} how @param {Ymd} today @param {number|null} [every] @returns {Day} */
function mkDay(p, how, today, every = null) {
	const num = numOf(p);
	return {
		y: p.y,
		m: p.m,
		d: p.d,
		num,
		wd: weekdayOf(p.y, p.m, p.d),
		how,
		past: num < numOf(today),
		beyond: !inCalendar(p),
		every
	};
}

/* "was told", "did they say", "had heard": an auxiliary that reports speech, not a question about the past. */
const REPORTING =
	/ (?:was|were|did|had) (?:(?:we|i|you|they|it|he|she|someone|anyone|people|everyone|[a-z]+) )?(?:told|they|he|she|you|someone|anyone|people|everyone|heard|hear|say|said|saying|think|thinking|thought|wonder|wondering|being|having|going|supposed|asked|informed|notified|announced|promised|rumored|rumoured|hoping|expecting) /g;

/**
 * Every date-ish thing in the question, resolved against `now`.
 * @param {Ctx} ctx @param {Ents} E
 */
function resolveDates(ctx, E) {
	const { today } = ctx.now;
	const T = numOf(today),
		cur = weekdayOf(today.y, today.m, today.d);
	const toks = ctx.toks,
		text = ctx.text;
	// "Was there school monday" looks back. "Was told friday is a minimum day" and "did they say" report what
	// someone said about a day to come; only an auxiliary that is not reporting makes the question past.
	const pastTense = / (?:was|were|did|had) /.test(text.replace(REPORTING, ' '));
	/** @param {Ymd} p @param {string} how @param {number|null} [every] @returns {Day} */
	const mk = (p, how, every = null) => {
		const num = numOf(p);
		return {
			y: p.y,
			m: p.m,
			d: p.d,
			num,
			wd: weekdayOf(p.y, p.m, p.d),
			how,
			past: num < T,
			beyond: !inCalendar(p),
			every
		};
	};
	/** @param {Day} day */
	const push = (day) => {
		if (!E.days.some((x) => x.num === day.num)) E.days.push(day);
	};
	/** A word that makes the number before it a count or a time, not a day of the month. @param {string} x */
	const isCount = (x) =>
		/^(period|class|periods|classes|grade|graders?|am|pm|minutes?|mins?|hours?|days?|weeks?|months?|years?|st|nd|rd|th|lunch|oclock)$/.test(
			x
		);
	const yrTok = toks.find((t) => /^(?:19|20|21)\d\d$/.test(t));
	/** The year a month/day without a year means: the next one, or the last one if asked in the past tense. @param {number} m @param {number} d */
	const yearFor = (m, d) => {
		if (yrTok) return +yrTok;
		const n = ymdNum(today.y, m, d);
		if (pastTense) return n <= T ? today.y : today.y - 1;
		if (n >= T) return today.y;
		// Just gone by this year. When next year's is off the calendar but this year's is on it, this year's is the one they mean.
		const next = { y: today.y + 1, m, d };
		return inCalendar(next) || !inCalendar({ y: today.y, m, d }) ? next.y : today.y;
	};
	/** Thanksgiving is the fourth Thursday of November. @param {number} y */
	const thanksgiving = (y) => ({ y, m: 11, d: 1 + ((4 - weekdayOf(y, 11, 1) + 7) % 7) + 21 });
	const used = new Set();

	/* Breaks by name, and "the friday of fall break week". */
	const bm = text.match(/ (fall|winter|spring|summer) break /);
	if (bm) E.brk = breakOf(bm[1] === 'summer' ? summerKey(today) : BREAKOF[bm[1]]);
	const wm = text.match(
		/ (sunday|monday|tuesday|wednesday|thursday|friday|saturday) of (the )?(fall|winter|spring|summer) break /
	);
	if (wm && E.brk) {
		const mon = addDays(E.brk.a, (1 - weekdayOf(E.brk.a.y, E.brk.a.m, E.brk.a.d) + 7) % 7);
		push(mk(addDays(mon, (WD[wm[1]] + 6) % 7), 'break-wd'));
		used.add(toks.indexOf(wm[1]));
	}

	for (let i = 0; i < toks.length; i++) {
		if (used.has(i)) continue;
		const t = toks[i],
			prev = toks[i - 1] || '',
			nxt = toks[i + 1] || '';
		if (t === 'today' || t === 'tonight' || t === 'rightnow') push(mk(today, 'today'));
		else if (t === 'tomorrow') push(mk(addDays(today, 1), 'tomorrow'));
		else if (t === 'yesterday') push(mk(addDays(today, -1), 'yesterday'));
		else if (t.startsWith('offday_')) E.offWd = WD[t.slice(7)] ?? null;
		else if (/^plusdays_\d+$/.test(t)) push(mk(addDays(today, +t.slice(9)), 'plus'));
		else if (/^minusdays_\d+$/.test(t)) push(mk(addDays(today, -t.slice(10)), 'minus'));
		else if (t === 'thanksgiving_day') {
			let y = yrTok ? +yrTok : today.y;
			if (!yrTok && (pastTense ? numOf(thanksgiving(y)) > T : numOf(thanksgiving(y)) < T))
				y += pastTense ? -1 : 1;
			push(mk(thanksgiving(y), 'md'));
		} else if (BAND.test(t))
			E.hand = E.hand || 'band'; // "7/8" is a pair of grades, not July 8
		else if (WD[t] !== undefined || (t.endsWith('s') && WD[t.slice(0, -1)] !== undefined)) {
			// Fuzzy repair turns "thursdays" into "thursday", so read the plural from the raw word.
			const raw = ctx.rawToks[i] || '';
			const plural =
				WD[t] === undefined ||
				(raw.endsWith('s') && WD[raw] === undefined) ||
				prev === 'every' ||
				prev === 'each';
			const w = WD[WD[t] === undefined ? t.slice(0, -1) : t];
			if (prev === 'last' || prev === 'past') {
				let back = (cur - w + 7) % 7;
				if (back < 2) back += 7; // "last friday" on a Saturday means the week before
				push(mk(addDays(today, -back), 'wd-past'));
			} else if ((prev === 'coming' || prev === 'upcoming') && !plural) {
				// "This coming monday" asked on a Monday is next Monday, never today.
				push(mk(addDays(today, (w - cur + 7) % 7 || 7), 'wd'));
			} else if (prev === 'next' && !plural) {
				const f = (w - cur + 7) % 7 || 7;
				E.ambiguous = [mk(addDays(today, f), 'wd'), mk(addDays(today, f + 7), 'wd')];
			} else if (pastTense && !plural) {
				// "was there school wednesday" looks back: the most recent one, never the coming one.
				const back = (cur - w + 7) % 7;
				if (back === 0)
					E.hand = E.hand || 'same-weekday'; // today, or a week ago?
				else push(mk(addDays(today, -back), 'wd-past'));
			} else push(mk(addDays(today, (w - cur + 7) % 7), 'wd', plural ? w : null));
		} else if (MO[t] !== undefined) {
			const m = MO[t];
			const isDay = (/** @type {string} */ x) => /^\d{1,2}(st|nd|rd|th)?$/.test(x);
			const dTok = isDay(nxt)
				? nxt
				: isDay(prev)
					? prev
					: prev === 'of' && isDay(toks[i - 2] || '')
						? toks[i - 2]
						: null;
			if (dTok) {
				used.add(i + 1);
				E.eaten.add(isDay(nxt) ? i + 1 : isDay(prev) ? i - 1 : i - 2);
				const d = parseInt(dTok, 10),
					y = yearFor(m, d);
				if (validYmd(y, m, d)) push(mk({ y, m, d }, 'md'));
				else E.hand = E.hand || 'bad-date'; // "february 30" is not a day, so it must not become today
			} else if (/^(in|of|during|for)$/.test(prev) || nxt === 'month') {
				const lastOf = (/** @type {number} */ yy) =>
					addDays({ y: m === 12 ? yy + 1 : yy, m: (m % 12) + 1, d: 1 }, -1);
				// This month until it is over, then next year's.
				const y = yrTok ? +yrTok : numOf(lastOf(today.y)) >= T ? today.y : today.y + 1;
				const last = lastOf(y);
				E.span = { kind: 'month', a: { y, m, d: 1 }, b: { y, m, d: last.d }, label: MONTH[m - 1] };
			} else if (
				!/^(?:19|20|21)\d\d$/.test(nxt) && // "june 2029" is for the year check below
				(t !== 'may' ||
					/^(early|mid|late|next|last|this|the|by|until|till|before|after|on|from)$/.test(prev))
			) {
				// "early january", "late may": a month with no day or span is not a date this can resolve.
				// ("may" is a verb unless something makes it the month.)
				E.hand = E.hand || 'month-word';
			}
		} else if (/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(t)) {
			const [m, d, yy] = t.split('/').map(Number);
			const y = yy ? (yy < 100 ? 2000 + yy : yy) : yearFor(m, d);
			if (validYmd(y, m, d)) push(mk({ y, m, d }, 'md'));
			else E.hand = E.hand || 'bad-date'; // "25/12", "13/13": never guess which one was meant
		} else if (
			// "the 11th", "school 11th", "the 11": a day of the month, unless it is a period or a grade.
			((/^\d{1,2}(st|nd|rd|th)$/.test(t) && !periodAt(toks, i)) ||
				(/^\d{1,2}$/.test(t) && /^(the|on)$/.test(prev) && !isCount(nxt))) &&
			// "8th only" is a grade, as "8th grade" is.
			!/^(period|class|grade|graders?|lunch|only)$/.test(nxt)
		) {
			// "the 6th of december" and "the 6th december" belong to the month that follows.
			if (MO[nxt] !== undefined || (nxt === 'of' && MO[toks[i + 2]] !== undefined)) continue;
			E.eaten.add(i);
			const d = parseInt(t, 10);
			// "the 3rd of last month", "the 25th this month": the day of that month, not the next time it comes round.
			const at = nxt === 'of' ? i + 2 : i + 1;
			if (/^(this|next|last|previous)$/.test(toks[at] || '') && toks[at + 1] === 'month') {
				used.add(at + 1);
				const dm = toks[at] === 'this' ? 0 : toks[at] === 'next' ? 1 : -1;
				let mm = today.m + dm,
					yy = today.y;
				if (mm < 1) ((mm = 12), yy--);
				if (mm > 12) ((mm = 1), yy++);
				if (validYmd(yy, mm, d)) push(mk({ y: yy, m: mm, d }, 'dom'));
				else E.hand = E.hand || 'bad-date';
				continue;
			}
			let { y, m } = today;
			let found = false;
			if (pastTense) {
				// "Was the 11th a school day" is the last time that day number came round.
				if (d === today.d) E.hand = E.hand || 'same-weekday';
				else
					for (let k = 0; k < 3 && !found; k++) {
						if (validYmd(y, m, d) && ymdNum(y, m, d) < T) {
							push(mk({ y, m, d }, 'dom'));
							found = true;
						}
						m--;
						if (m < 1) {
							m = 12;
							y--;
						}
					}
			} else {
				// A bare day of month is the next time that day number comes round.
				for (let k = 0; k < 3 && !found; k++) {
					if (validYmd(y, m, d) && ymdNum(y, m, d) >= T) {
						push(mk({ y, m, d }, 'dom'));
						found = true;
					}
					m++;
					if (m > 12) {
						m = 1;
						y++;
					}
				}
			}
			if (!found && !E.hand) E.hand = 'bad-date';
		} else if (t === 'week') {
			// "The week of nov 23", "the week before finals": a week defined by something else.
			if (/^(of|before|after|following|preceding|prior)$/.test(nxt)) {
				E.hand = E.hand || 'week-of';
				continue;
			}
			// Monday of the week we are in; on a weekend that is the week just finished, the same way on
			// Saturday and Sunday, so "next week" always means the one that starts on the coming Monday.
			const off = prev === 'next' ? 1 : prev === 'last' ? -1 : 0;
			const mon = addDays(today, -((cur + 6) % 7) + off * 7);
			E.span = {
				kind: 'week',
				a: mon,
				b: addDays(mon, 4),
				label: off === 1 ? 'next week' : off === -1 ? 'last week' : 'this week'
			};
		} else if (t === 'month' && !E.span) {
			const nextM = prev === 'next';
			const y = nextM && today.m === 12 ? today.y + 1 : today.y;
			const m = nextM ? (today.m % 12) + 1 : today.m;
			const end = addDays({ y: m === 12 ? y + 1 : y, m: m === 12 ? 1 : m + 1, d: 1 }, -1);
			E.span = {
				kind: 'month',
				a: { y, m, d: nextM ? 1 : today.d },
				b: end,
				label: MONTH[m - 1]
			};
		}
	}

	/* "the tuesday after thanksgiving", "the first monday in december": a date defined by another date. */
	for (let i = 0; i < toks.length; i++) {
		const t = toks[i],
			prev = toks[i - 1] || '',
			nxt = toks[i + 1] || '';
		/** @param {string} x */
		const isWd = (x) =>
			WD[x] !== undefined || (x.endsWith('s') && WD[x.slice(0, -1)] !== undefined);
		const wdTok = isWd(t);
		if (wdTok && /^(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th)$/.test(prev))
			E.hand = E.hand || 'ordinal-weekday';
		if (wdTok && prev === 'last' && /^(of|in)$/.test(nxt)) E.hand = E.hand || 'ordinal-weekday';
		if (/^(before|after)$/.test(t)) {
			const anchoredTo =
				(prev === 'day' && !/^(first|last)$/.test(toks[i - 2] || '')) || isWd(prev);
			const afterAt = toks.findIndex((x, k) => k > i && !/^(the|my|a|an)$/.test(x));
			const after = afterAt < 0 ? '' : toks[afterAt];
			// "The friday after next" is a date; "what's after next class" is not.
			const nextOf = after === 'next' ? toks[toks.indexOf('next', i + 1) + 1] || '' : '';
			if (
				// "Is there school after tomorrow", "before friday", "after the 20th": a range that starts or ends at a day, which no
				// single day answers (and which is not "tomorrow" or "friday" itself).
				(!anchoredTo &&
					(/^(today|tomorrow|yesterday|tonight|rightnow|thanksgiving_day)$/.test(after) ||
						isWd(after) ||
						MO[after] !== undefined ||
						// ("after 3rd period" is a period, not the third of the month)
						(/^\d{1,2}(?:st|nd|rd|th)$/.test(after) && !periodAt(toks, afterAt)) ||
						/^(?:\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|(?:plus|minus)days_\d+)$/.test(after))) ||
				(anchoredTo &&
					!(
						(/^(school|class|classes|lunch|advisory|period|period_class|passing|passing_field|it|that|this|now|today|tomorrow)$/.test(
							after
						) &&
							// "the day after that" is a date made of something this does not know.
							!(prev === 'day' && /^(it|that|this)$/.test(after))) ||
						(after === 'next' && /^(class|period|period_class|lunch|nextclass)$/.test(nextOf))
					))
			)
				E.hand = E.hand || 'date-anchor';
		}
	}
	if (E.days.some((x) => x.every !== null) && !E.span) E.hand = E.hand || 'every-weekday';
	/* "Wednesday of next week", "friday this week": the weekday inside that week, not the next one to come. Inside a
	   month it is a question of which one. */
	const inSpan = E.days.filter((x) => x.how === 'wd' && x.every === null);
	if (E.span && inSpan.length) {
		// On a weekend "this week" is the one just ended or the one coming, and a day inside it is either.
		if (E.span.kind === 'week' && E.span.label === 'this week' && isWeekend(today))
			E.hand = E.hand || 'weekend-this-week';
		else if (E.span.kind === 'week' && E.days.length === inSpan.length) {
			const a = E.span.a;
			E.days = E.days.map((x) => mk(addDays(a, (x.wd + 6) % 7), 'wd'));
			E.span = null;
		} else E.hand = E.hand || 'weekday-in-span';
	}

	/* "thursday jan 7" is one day if they agree, and a question if they don't. */
	const dated = E.days.find((x) => x.how === 'md' || x.how === 'dom');
	const named = E.days.find((x) => x.how === 'wd' && x.every === null);
	if (dated && named) {
		E.days = E.days.filter((x) => x !== named);
		if (named.wd !== dated.wd) E.mismatch = { day: dated, wd: named.wd };
	}

	toks.forEach((t, i) => {
		if (/^(?:19|20|21)\d\d$/.test(t)) E.eaten.add(i);
	});
	if (yrTok) {
		const y = +yrTok;
		if (y * 10000 + 1231 < RANGE.lo || y * 10000 + 101 > RANGE.hi) E.beyond = String(y);
		// A year with no day or month beside it is not a day.
		else if (!E.days.length && !E.span) E.hand = E.hand || 'bare-year';
	}
	// Stretches of time no resolver here understands: never answer them with today.
	if (
		/ (?:next|last|previous|following|upcoming|past) (?:school )?year /.test(text) ||
		/ (?:in|during|over|this|next|last|early|late|mid) (?:the )?(?:spring|summer|fall|winter|autumn) (?!break|vacation|assembly|formal|concert|play|dance|festival|week|holiday|time)/.test(
			text
		)
	)
		E.hand = E.hand || 'time-span';
	const far = E.days.find((x) => x.beyond);
	if (far && !E.beyond) E.beyond = mdOnly(far) + ', ' + far.y;
	for (const [re, word, match] of HOLIDAYS) {
		const hit = re.exec(text);
		if (hit) {
			E.holiday = { word, re: match, words: hit[0].trim().split(' ') };
			// The day the school's calendar names it on is the day for a question about a period or a lunch on it.
			const o = !E.days.length && !E.span ? nextHoliday(today, match) : null;
			if (o) push(mk(o, 'holiday'));
			break;
		}
	}
}

/* ---------- B4. class names ---------- */

/* Generic subject words match a saved name only literally: "math" must never
   become "AP Calculus" — a wrong yes sends someone to the wrong room. */
const GENERIC = new Set(
	'math maths science history english language pe gym art music elective course band lab'.split(' ')
);
/* Words that qualify a class name but don't name one. */
const QUALIFIER = new Set(['ap', 'ib', 'honors', 'hon', 'h', 'advanced', 'adv', 'intro', 'cp']);
/** @type {Record<string, string>} */
const ALIAS = dict({
	apush: 'ap us history',
	ush: 'us history',
	gov: 'government',
	bio: 'biology',
	chem: 'chemistry',
	calc: 'calculus',
	trig: 'trigonometry',
	lit: 'literature',
	econ: 'economics',
	cs: 'computer science',
	compsci: 'computer science',
	orch: 'orchestra',
	wh: 'world history',
	span: 'spanish',
	psych: 'psychology',
	stats: 'statistics'
});
/* Words that are never part of a class name. Together with every cue, slang
   and date word they decide what counts as an unknown word worth matching. */
const FILLER = new Set(
	`the a an my in on at is do i have has had when what where who how does did for to of and or am are class classes period periods we you your it its this that there be was were will can could should would go get got with about from me us our they them he she her his mr mrs ms miss teacher room next after before than then so if just again any some much many long time day days week weeks month year yes no not right now still yet also too all every each like same start end going meet meets during which please thanks hey ok okay um out up first last lol by into else other one ones only tell show know say said see let lets make need want wanna gotta kinda really very more most less tonight morning afternoon noon thing things stuff happen happens soon later early late whole full regular normal usual usually today tomorrow yesterday pm am school bell bells from come comes coming came went gone give take put open close closed same different think thought maybe might must sure okay cool nice fun hard easy help guys why birthday bday already session cancelled pluraltype because cause anyone someone everyone people number lost forgot forget remember heard friend friends mom dad told true false real actually pls plz thx ty bro bruh dude omg ugh idk yo fr ngl lmao lmfao haha hahaha honestly btw sorry hi hello sup fam wtf man lmk asap quick quickly literally basically tho though lowkey oh wait anyway`.split(
		' '
	)
);
/** A name or a question without its accents: "Español" is "espanol", as the question is read. @param {string} s */
const plain = (s) =>
	String(s || '')
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '');
/** @param {string} s */
const flat = (s) =>
	plain(s)
		.toLowerCase()
		.replace(/[^a-z0-9]/g, '');
/** The words of a name, lowercase and unaccented. @param {string} s */
const wordsOf = (s) =>
	plain(s)
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter(Boolean);
/**
 * The words of the student's own saved class names. A word that is theirs ("Coding", "Nutrition", "Learning")
 * is the name of a class, not a typo of a cue or a slang word for a bell period.
 * @returns {Set<string>}
 */
function savedWords() {
	/** @type {Set<string>} */
	const out = new Set();
	for (const k of Object.keys(customNames))
		if (customNames[k] && PLABELS[k]) for (const w of wordsOf(String(customNames[k]))) out.add(w);
	return out;
}

/** @param {string} t */
function isKnownWord(t) {
	return (
		FILLER.has(t) ||
		cueSet().has(t) ||
		// "sat" left as it was typed is the test, which nothing here knows.
		(t !== 'sat' && !!SLANG[t]) ||
		Object.values(SLANG).includes(t) ||
		WD[t] !== undefined ||
		MO[t] !== undefined ||
		NEG.test(t) ||
		ORDWORD[t] !== undefined ||
		// A number, a time, a date or one of this engine's own tokens; "c3" is a name of something.
		/^\d|[:/_]/.test(t) ||
		t === 'period0' ||
		t === 'claimedevent0'
	);
}

/** Words in the question we don't otherwise understand — possible class or event names. @param {Ctx} ctx */
function unknownWords(ctx) {
	const mine = savedWords();
	return ctx.rawToks.filter(
		(raw, i) =>
			raw.length >= 2 &&
			// "Nutrition" is slang for the break period, unless it is the name of a class that is saved.
			((mine.has(raw) && SLANG[raw] && !cueSet().has(raw) && !FILLER.has(raw)) ||
				(!isKnownWord(raw) && !isKnownWord(ctx.toks[i])))
	);
}
/** The number written right after an unknown word ("english 11"), or "". @param {Ctx} ctx @param {string} w */
function numberAfter(ctx, w) {
	const i = ctx.rawToks.indexOf(w);
	const n = ctx.rawToks[i + 1] || '';
	return i >= 0 && /^\d{1,2}$/.test(n) ? n : '';
}

/** Titles that come before a teacher's name and name nobody. */
const HONORIFIC = new Set(['mr', 'mrs', 'ms', 'miss', 'mister', 'dr', 'coach', 'prof']);
/**
 * "What's mr lee's room": a teacher the student saved for a class names that class. Only a whole word of the
 * saved name counts, only when a title ("mr", "ms", "coach") stands right before it, so that a surname that is
 * also a word ("Ms. Fair": "the science fair") is not a person, and only when one class (or one teacher) answers to it.
 * @param {{key:string,name:string}[]} ents @param {string[]} probes @param {string[]} toks @returns {ClassRes|null}
 */
function byTeacher(ents, probes, toks) {
	const titled = probes.filter((t) =>
		toks.some((x, i) => x === t && HONORIFIC.has(toks[i - 1] || ''))
	);
	const want = new Set(
		titled.flatMap((t) => [t, t.replace(/s$/, '')]).filter((t) => t.length >= 3)
	);
	const hits = ents.filter((e) =>
		wordsOf(customMeta[e.key]?.teacher || '').some(
			(w) => w.length >= 3 && !HONORIFIC.has(w) && want.has(w)
		)
	);
	if (!hits.length) return null;
	if (hits.length > 1) return { ambiguous: true, among: hits.slice(0, 3).map((x) => x.name) };
	return { key: hits[0].key, name: hits[0].name, used: titled };
}

/**
 * The saved class a question names. null when it names none; {none} when it
 * names something that isn't saved; {ambiguous} on a near tie.
 * @param {Ctx} ctx @returns {ClassRes|null}
 */
function resolveClass(ctx) {
	// A saved name made only of words that mean something else ("Free Period") was claimed whole.
	const claimed = ctx.toks.find((t) => t.startsWith('classname_'));
	if (claimed) {
		const key = claimed.slice(10);
		return { key, name: String(customNames[key]).trim(), used: [] };
	}
	const probes = unknownWords(ctx);
	if (!probes.length) return null;
	const onlyGeneric = probes.every((t) => GENERIC.has(t) || QUALIFIER.has(t));
	const ents = Object.keys(customNames)
		.filter((k) => customNames[k] && PLABELS[k])
		.map((k) => ({ key: k, name: String(customNames[k]).trim() }));
	if (!ents.length) return { none: true, generic: onlyGeneric, known: [] };
	const joined = flat(probes.join(''));
	/**
	 * How well one unknown word names one saved class, 0 for not at all.
	 * @param {{name:string}} e @param {string} t0
	 */
	const scoreProbe = (e, t0) => {
		const n = flat(e.name);
		// "cal" starts "Calculus" and "calendar": a short stem of a word the engine uses is not a class.
		const stem = (/** @type {string} */ x) =>
			x.length < 6 && [...cueSet()].some((c) => c.length > x.length && c.startsWith(x));
		const words = wordsOf(e.name);
		const ini = words.map((w) => w[0]).join('');
		const q = flat(t0);
		const generic = GENERIC.has(t0);
		const qa = generic ? q : flat(ALIAS[q] || q);
		// "english 11" is not "English 10": a number after the word has to be the class's own.
		const asked = numberAfter(ctx, t0);
		const own = words.find((w) => /^\d+$/.test(w));
		if (asked && own && asked !== own) return 0;
		if (n === q || n === qa) return 100;
		if (QUALIFIER.has(t0)) return 0; // "AP" alone names no class
		if (words.some((w) => w === q || w === qa)) return 95;
		if (generic || q.length < 3) return 0;
		if (stem(q) && !words.includes(q)) return 0;
		if (n.startsWith(q) || n.startsWith(qa)) return 90;
		if (words.some((w) => w.startsWith(q) || w.startsWith(qa))) return 85;
		if (q.length >= 4 && (n.includes(q) || n.includes(qa))) return 80;
		if (ini === q) return 78;
		// A typo: only between words long enough to be typo'd, never "pep" for "AP".
		let best = 0;
		if (q.length >= 4)
			for (const c of [n, ...words]) {
				if (c.length < 4) continue;
				const cap = Math.max(1, Math.floor(Math.max(c.length, q.length) / 4));
				const d = dlWithin(q, c, cap);
				if (d <= cap) best = Math.max(best, 70 - d * 5);
			}
		return best;
	};
	/** @type {(ClassHit & {used:string[]})[]} */
	const scored = [];
	for (const e of ents) {
		const n = flat(e.name);
		let s = n && n.length >= 3 && joined.includes(n) ? 100 : 0;
		// Only the words that are part of the name are the name's: "chemistry tmwr" does not use up "tmwr".
		let used = s ? probes.filter((t0) => n.includes(flat(t0))) : [];
		const hits = [];
		for (const t0 of probes) {
			const v = scoreProbe(e, t0);
			if (v >= 60) hits.push(t0);
			s = Math.max(s, v);
		}
		if (!used.length) used = hits;
		if (s >= 60) scored.push({ key: e.key, name: e.name, score: s, used });
	}
	if (!scored.length)
		return (
			byTeacher(ents, probes, ctx.rawToks) || {
				none: true,
				generic: onlyGeneric,
				known: ents.map((e) => e.name)
			}
		);
	scored.sort((a, b) => b.score - a.score);
	if (scored.length > 1 && scored[0].score - scored[1].score < 10)
		return { ambiguous: true, among: scored.slice(0, 3).map((x) => x.name) };
	return { key: scored[0].key, name: scored[0].name, used: scored[0].used };
}

/* ---------- B5. extract and retag ---------- */

/** @type {Record<string, string>} */
const ORDWORD = dict({
	first: 'PERIOD_1',
	second: 'PERIOD_2',
	third: 'PERIOD_3',
	fourth: 'PERIOD_4',
	fifth: 'PERIOD_5',
	sixth: 'PERIOD_6',
	seventh: 'PERIOD_7'
});
/** @type {Record<string, string>} */
const TYPEWORD = dict({
	minimumday: 'MINIMUM',
	assembly: 'ASSEMBLY',
	finals: 'FINALS',
	regular: 'REGULAR',
	block: 'BLOCK'
});

/** School-day bias: 1-6 are PM, 7-11 AM, 12 noon. "2 AM" is never meant. @param {number} h @param {number} mm @param {string} ap */
function hourBias(h, mm, ap) {
	if (ap === 'pm' && h < 12) h += 12;
	else if (ap === 'am') {
		if (h === 12) h = 0;
	} else if (h >= 1 && h <= 6) h += 12;
	return h * 60 + mm;
}

/**
 * Does the subject before token `j` end, start or finish ("the 3rd is over", "the 3rd already over", "the 3rd will be
 * over", "the 3rd the last class")? A day of the month does none of these, so what does is a period.
 * @param {string[]} toks @param {number} j
 */
function endsOrStarts(toks, j) {
	for (
		let n = 0;
		n < 3 &&
		/^(already|almost|finally|just|really|actually|still|now|is|are|was|will|be|been|has|have|had|gets?|going|to)$/.test(
			toks[j] || ''
		);
		n++
	)
		j++;
	return /^(start|end|begin|over|finish|done|started|ended|finished|begun|last_class)$/.test(
		toks[j] || ''
	);
}

/**
 * The index after a day a question puts in the middle of a phrase: "is the 3rd today over" and "is the first on friday
 * over" are the same as "is the 3rd over today". @param {string[]} toks @param {number} j
 */
function pastDay(toks, j) {
	const day =
		/^(today|tomorrow|yesterday|rightnow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/;
	if (toks[j] === 'on' && day.test(toks[j + 1] || '')) return j + 2;
	return day.test(toks[j] || '') ? j + 1 : j;
}

/** The period key a token names, if it names one here. @param {string[]} toks @param {number} i */
function periodAt(toks, i) {
	const t = toks[i],
		prev = toks[i - 1] || '',
		nxt = toks[i + 1] || '';
	const near =
		nxt === 'period' ||
		prev === 'period' ||
		(prev === 'class' && /^\d$/.test(t)) ||
		(prev === 'number' && /^(class|period)$/.test(toks[i - 2] || '') && /^\d$/.test(t));
	let m = /^(\d{1,2})(st|nd|rd|th)$/.exec(t);
	if (m) {
		if (/^(grade|graders?|of)$/.test(nxt)) return null;
		// "When does the 6th start": a day of the month cannot start or end, so it is the period.
		// So is "is the 3rd over" and "has the 4th started": a day of the month is neither over nor started.
		const doesIt =
			prev === 'the' &&
			((/^(does|do|did|will|is|are|was|has|have)$/.test(toks[i - 2] || '') &&
				/^(start|end|begin|over|finish|done|started|ended|finished|begun)$/.test(nxt)) ||
				endsOrStarts(toks, pastDay(toks, i + 1)) ||
				// "when do we get out of the 3rd", "when does the 3rd let out": it is the one that lets out.
				(toks[i - 2] === 'of' && toks[i - 3] === 'dismissal') ||
				(nxt === 'dismissal' && /^(does|do|did|will)$/.test(toks[i - 2] || '')));
		// There is no 8th period, but "what is 8th period" is a question about one, not about the 8th of the month.
		if (+m[1] > 7)
			return +m[1] <= 9 && (nxt === 'period' || nxt === 'class' || prev === 'period' || doesIt)
				? 'PERIOD_' + m[1]
				: null;
		if (doesIt) return 'PERIOD_' + m[1];
		if (/^(the|on)$/.test(prev) && !/^(period|class)$/.test(nxt)) return null;
		return 'PERIOD_' + m[1];
	}
	// "Third class" is the third period, as "3rd class" is ("first class" is the first one of the day, not Period 1).
	if (ORDWORD[t] && (nxt === 'period' || prev === 'period' || (nxt === 'class' && t !== 'first')))
		return ORDWORD[t];
	if ((t === 'eighth' || t === 'ninth') && (nxt === 'period' || prev === 'period'))
		return t === 'eighth' ? 'PERIOD_8' : 'PERIOD_9';
	// "when does fourth end": a bare ordinal is a period only as a clear subject ("wait a second" is not).
	if (
		ORDWORD[t] &&
		t !== 'first' &&
		/^(the|my|does|do|is|did|has|when|next)$/.test(prev) &&
		/^(|start|end|begin|over|finish|started|ended|done|meet|on|today|tomorrow|yesterday|rightnow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/.test(
			nxt
		)
	)
		return ORDWORD[t];
	// "Are we done with the first" is the first period: a bare "first" names it only as the subject of a verb that ends or
	// starts something ("the first bell", "the first day" and "first class" are not it, and neither is "first" alone).
	if (
		t === 'first' &&
		/^(the|my|does|do|is|did|has|when|will)$/.test(prev) &&
		(endsOrStarts(toks, pastDay(toks, i + 1)) ||
			// "What time does the first get out" lets out, as "the 1st get out" does.
			(nxt === 'dismissal' &&
				/^(does|do|did|will)$/.test(prev === 'the' ? toks[i - 2] || '' : prev)))
	)
		return ORDWORD[t];
	m = /^([0-9])$/.exec(t);
	if (m && near) return 'PERIOD_' + m[1];
	return null;
}

/** @param {Ctx} ctx @returns {Ents} */
function extract(ctx) {
	/** @type {Ents} */
	const E = {
		days: [],
		ambiguous: null,
		mismatch: null,
		span: null,
		brk: null,
		holiday: null,
		beyond: null,
		offWd: null,
		cls: null,
		periodKey: null,
		periodKeys: [],
		periodRef: null,
		slot: null,
		clock: null,
		clocks: 0,
		type: null,
		typeRef: false,
		anchor: null,
		title: null,
		unknown: [],
		hand: null,
		eaten: new Set()
	};
	resolveDates(ctx, E);
	E.cls = resolveClass(ctx);
	const toks = ctx.toks;
	/** @param {string} k */
	const addKey = (k) => {
		E.periodKey = E.periodKey || k;
		if (!E.periodKeys.includes(k)) E.periodKeys.push(k);
	};
	for (let i = 0; i < toks.length; i++) {
		const t = toks[i],
			prev = toks[i - 1] || '',
			nxt = toks[i + 1] || '';
		if (/^(lunch|earlylunch|latelunch|otherlunch)$/.test(t)) addKey('LUNCH');
		else if (t === 'advisory') addKey('ADVISORY');
		else if (t === 'period0') {
			E.periodKey = 'PERIOD_0';
			if (!E.periodKeys.includes('PERIOD_0')) E.periodKeys.push('PERIOD_0');
		} else if (MO[prev] === undefined && MO[nxt] === undefined) {
			const k = periodAt(toks, i);
			if (k) {
				addKey(k);
				E.eaten.add(i);
				// "When does the 6th start" is a period, but "the 6th" was a day of the month before it was one, and a
				// question about a day the calendar does not hold is refused: so is this one about today, once the year is over.
				if (
					/^\d{1,2}(?:st|nd|rd|th)$/.test(t) &&
					prev === 'the' &&
					!/^(period|class)$/.test(nxt) &&
					!E.days.length &&
					!E.beyond &&
					!inCalendar(ctx.now.today)
				)
					E.beyond = mdOnly(ctx.now.today) + ', ' + ctx.now.today.y;
			}
		}
		if (TYPEWORD[t]) E.type = E.type || TYPEWORD[t];
		const cm = /^(\d{1,2}):([0-5]\d)$/.exec(t);
		if (cm) {
			E.clocks++;
			if (+cm[1] > 23)
				E.hand = E.hand || 'bad-clock'; // "25:00" is not a time
			else E.clock = hourBias(+cm[1], +cm[2], nxt);
		} else if (
			/^\d{1,2}$/.test(t) &&
			(/^(at|by|around)$/.test(prev) || /^(am|pm)$/.test(nxt)) &&
			!/^(period|class)$/.test(nxt) &&
			+t >= 1 &&
			+t <= 12
		) {
			E.clocks++;
			E.clock = hourBias(+t, 0, nxt);
			E.eaten.add(i);
		}
	}
	// Which lunch a question names: "early", "second", "the other", or (both named) none of them in particular.
	const hasEarly = toks.includes('earlylunch'),
		hasLate = toks.includes('latelunch');
	E.slot = toks.includes('otherlunch')
		? 'other'
		: hasEarly && !hasLate
			? 'early'
			: hasLate && !hasEarly
				? 'late'
				: null;
	// A class's own number ("english 11") and a grade ("11th grade") are understood. A number or an
	// ordinal nothing above read ("period 3.5", "the 11" with no month, "2+2") is part of the question
	// that was not understood, so the question is not answered.
	const own = new Set(E.cls?.used || []);
	// A token with a digit that is none of a number, an ordinal, a clock or a date ("6tth", "20ht", "2:3", "3x", "1h",
	// "t11:25") is a number or a time mistyped: skipping it would answer about this minute instead.
	for (const t of toks)
		if (
			/\d/.test(t) &&
			!/^\d+(?:st|nd|rd|th)?$|^\d{1,2}:\d{2}$|^\d{1,2}\/\d{1,2}(?:\/\d{2,4})?$|_/.test(t) &&
			!/^(?:period0|claimedevent0)$/.test(t) &&
			!savedWords().has(t)
		)
			E.hand = E.hand || 'garbled-number';
	toks.forEach((t, i) => {
		if (E.eaten.has(i)) return;
		if (/^\d+$/.test(t) && own.has(ctx.rawToks[i - 1])) return;
		if (/^\d+(st|nd|rd|th)$/.test(t) && /^(grade|graders?)$/.test(toks[i + 1] || '')) return;
		if (/^\d+(?:st|nd|rd|th)?$/.test(t)) E.hand = E.hand || 'stray-number';
	});
	// "The second break", "the second day of school", "a second": an ordinal that names no period, no lunch and no
	// date is part of a question this does not read ("first" is kept: it is the first bell, the first class...).
	toks.forEach((t, i) => {
		if (ORDWORD[t] && t !== 'first' && !E.eaten.has(i)) E.hand = E.hand || 'stray-ordinal';
	});
	// "Break Dance" and "Lunch Bunch" are classes: the word that names a bell period is part of the name.
	if (E.cls?.key && E.periodKey && E.cls.name) {
		const cue = E.periodKey.toLowerCase();
		if (new RegExp('\\b' + cue + '\\b', 'i').test(E.cls.name) && !isClassKey(E.periodKey)) {
			E.periodKey = null;
			E.periodKeys = [];
		}
	}
	if (ctx.has('nextclass')) E.periodRef = 'next';
	else if (ctx.has('last_class')) E.periodRef = 'last';
	else if (
		/ (am i|are we|are you) in | rightnow | current | this (class|period) /.test(ctx.text) &&
		// "Where do I go next rn" is about what comes next, not the class in progress.
		!/ next /.test(ctx.text)
	)
		E.periodRef = 'current';
	else if (/ first class /.test(ctx.text)) {
		E.periodRef = 'first';
		// "When does my first class end" and "how long is my first class" are about that class, not about the first
		// bell or the end of the day: name it now, so nothing that reads the day's edges can take the question.
		if (
			!E.periodKey &&
			!E.cls?.key &&
			/ (end|ended|over|done|finish|finished|long) /.test(ctx.text)
		) {
			E.anchor = classOfDay(E.days[0], ctx.now, 'first');
			// A day with no numbered class (finals) has no first class to end: its first bell is not the answer.
			if (!E.anchor) E.hand = E.hand || 'first-class-edge';
		}
	} else if (
		!E.periodKey &&
		!E.cls?.key &&
		/ (class|period) (already )?(end|ends|start|starts|began|begin|over|started|ended|done|session) /.test(
			ctx.text
		)
	)
		E.periodRef = 'current';
	return E;
}

/** "Am I in", "are we still in", "am I currently at": the present tense of being somewhere. */
const IN_NOW =
	/ (am i|are we|r we|are you) (?:(?:currently|still|already|now|just|really|actually) )*(?:in|at|on) /;
/** Words that make a question about an event a question about this minute. */
const RIGHT_NOW = / (rightnow|now|currently|still|happening|going|running|session|current) /;

/**
 * "When does nutrition get out" and "what time does break let out" are about the Break period, which is what
 * gets out; "when do we get out before break" may be the vacation. "Nutrition" and "brunch" never are.
 * Read from what was typed, because "get out" is already one word ("dismissal") by the time retagSenses runs.
 * @param {Ctx} ctx
 */
function outIsPeriod(ctx) {
	const raw = ctx.raw.toLowerCase();
	return (
		/\b(?:nutrition|brunch|break|breaks|brake|brk)\s+(?:get|gets|let|lets|go|goes)\s+out\b/.test(
			raw
		) ||
		(/\b(?:nutrition|brunch)\b/.test(raw) && !/\b(?:break|breaks|brake|brk)\b/.test(raw))
	);
}

/**
 * Retag the overloaded words in place, so a veto can see the difference: this
 * is what makes "period of no school" unreachable from any class-period intent
 * rather than merely outscored.
 * @param {Ctx} ctx
 */
function retagSenses(ctx) {
	const s = ctx.text,
		T = ctx.toks,
		E = ctx.ents;
	const sub = (/** @type {string} */ from, /** @type {string} */ to) => {
		for (let i = 0; i < T.length; i++) if (T[i] === from) T[i] = to;
	};
	if (ctx.has('break')) {
		if (
			E.brk ||
			/ (how many|schooldays|days|week|weeks|dayoff|noschool|vacation|off|back|return|resume|lastday) | (last|first) day /.test(
				s
			)
		) {
			sub('break', 'break_range');
			// "When do we come back from break" on a break means the break we are on.
			const here = breakAt(ctx.now.today);
			if (!E.brk && here && / (back|return|resume) /.test(s)) E.brk = breakOf(here);
		} else if (
			/ (until|longer|left|soon|next|school) /.test(s) ||
			(/ dismissal /.test(s) && !outIsPeriod(ctx))
		) {
			// On a break there is no Break period to mean: "how long is left of break" is the vacation.
			const here = breakAt(ctx.now.today);
			if (here) {
				sub('break', 'break_range');
				E.brk = breakOf(here);
			} else sub('break', 'break_ambig');
		} else {
			sub('break', 'break_period');
			// A class named "Break Dance" owns the word.
			if (!(E.cls?.key && /\bbreak\b/i.test(E.cls.name || ''))) {
				E.periodKey = E.periodKey || 'BREAK';
				if (!E.periodKeys.includes('BREAK')) E.periodKeys.push('BREAK');
			}
		}
	}
	if (ctx.has('period')) {
		// T already carries break_range from above; ctx.text is resynced only at the end.
		const span = / period of /.test(s) || T.some((t) => /^(break_range|noschool|dayoff)$/.test(t));
		sub('period', span ? 'period_span' : 'period_class');
	}
	if (ctx.has('passing'))
		sub(
			'passing',
			/ (gym|lot|office|building|library|field|room|quad|hall|walk|far|get to) /.test(s)
				? 'passing_walk'
				: 'passing_field'
		);
	if (ctx.has('free'))
		sub(
			'free',
			/ (lunch|cost|much|pay|price|money|charge|cafeteria) /.test(s) &&
				// "Am I free during lunch" is about the hour, not the price.
				!/ (am i|are we|r we|will i be|can i be) free | free (during|after|before) /.test(s)
				? 'free_cost'
				: 'free_slot'
		);
	if (ctx.has('grade'))
		sub(
			'grade',
			/ (7th|8th|9th|10th|11th|12th|middle|high|freshman|sophomore|junior|senior|setting) /.test(s)
				? 'grade_band'
				: 'grade_mark'
		);
	if (ctx.has('assembly')) {
		const asType = / assembly (schedule|minimumday|day|days|bell) | on an assembly /.test(s);
		sub('assembly', asType ? 'assembly_type' : 'assembly_event');
		if (asType) E.typeRef = true;
	}
	if (
		/ (on|for|during|if|in) (its |it s |it is )?(an? |the )?(minimumday|assembly|finals|block|regular)( schedule| day| days)? /.test(
			s
		)
	)
		E.typeRef = true;
	// "on an even day": one of the two block types.
	const par =
		/ (on|for|during|if|in) (its |it s |it is )?(an? |the )?(odd|even)( block)?( day| days)? /.exec(
			s
		);
	if (par && !(ctx.has('odd') && ctx.has('even'))) {
		E.type = par[4] === 'odd' ? 'BLOCK_ODD' : 'BLOCK_EVEN';
		E.typeRef = true;
	}
	if (ctx.has('finals') && ctx.has('block')) ctx.typeConflict = true;
	// "Next even block day": the parity is part of the kind of day, and "odd" and "even" are then spent.
	if (
		ctx.has('odd') !== ctx.has('even') &&
		(ctx.has('block') || ctx.has('next') || ctx.has('upcoming'))
	) {
		const word = ctx.has('odd') ? 'odd' : 'even';
		E.type = word === 'odd' ? 'BLOCK_ODD' : 'BLOCK_EVEN';
		E.typeRef = true;
		sub(word, word + '_block');
	}
	const key = E.cls?.key || E.periodKey;
	const text = ' ' + T.join(' ') + ' ';
	const open =
		!E.days.some((d) => d.how !== 'today') && !E.span && E.clock === null && !E.type && !E.brk;
	// "Am I in period 4", "is lunch on right now", "is it still period 3": a yes or no about this minute, not
	// whether it meets today. Nothing else is meant by "is it period 3".
	if (
		key &&
		open &&
		!E.slot &&
		(IN_NOW.test(text) ||
			(/^(is|are|am|r)$/.test(opener(T)) &&
				(/ (rightnow|now|currently|still|current|happening|going|running|session|on) /.test(text) ||
					/ (is|are) (it|this|that) /.test(text))) ||
			(/^(do|does)$/.test(opener(T)) && / (rightnow|now|currently) /.test(text))) &&
		// "Is period 3 over right now" asks whether it has ended: "yes, it is on now" would be the opposite of the answer.
		!/ (over|done|ended|finished|end|start|started|begin|begun) /.test(text)
	)
		T.push('is_now');
	// "What period is chemistry": the number of the class, not its time.
	if (
		E.cls?.key &&
		isClassKey(E.cls.key) &&
		!E.periodKey &&
		/ (what|which) period_class (is|are|do i have|do we have|does) /.test(text) &&
		// "What period is chem after" asks what it comes after, which is not its number.
		!/ (after|before) /.test(text)
	)
		T.push('period_number');
	// "Is chem my first class": which class is first, not whether chem meets.
	if (key && / first class /.test(text)) T.push('first_named');
	// "Did period 3 start", "has lunch ended": the same yes or no about this minute, asked about the past.
	if (
		key &&
		open &&
		/^(did|has|have)$/.test(opener(T)) &&
		/ (start|started|begin|begun|end|ended|finish|finished|over|done) /.test(text)
	)
		T.push('state_q');
	// "When is my next chemistry class": the next time it starts, which is not today's if today's has begun.
	if (
		key &&
		open &&
		/ (next|again) /.test(text) &&
		!/ (after|before|until|till|long|many|left|nextclass|is_now) /.test(text)
	) {
		const S = stage(ctx.now.today, ctx.now);
		const p = S.find(key);
		// "...end again" asked in the middle of it is a reminder of the one in progress; only "next" means the one after.
		const now = p && S.m !== null && (S.m < p.start || (S.m < p.end && !/ next /.test(text)));
		if (!now) {
			const nm = nextMeeting(key, ctx.now.today);
			if (nm) E.days.push(mkDay(nm.day, 'next', ctx.now.today));
		}
	}
	syncText(ctx);
}

/** Words that open a message without opening the question: "so is lunch over", "hey whats next". */
const LEAD =
	/^(?:hey|hi|hello|yo|so|ok|okay|well|like|please|pls|plz|lol|bro|bruh|dude|sorry|oh|wait|and|but|actually|just|quick|quickly|sup|omg|ugh|idk|man|fam|btw|anyway)$/;
/** The word the question really opens with. @param {string[]} toks */
const opener = (toks) => toks.find((t) => !LEAD.test(t)) || '';

/** The pseudo-cues an intent can score on or be vetoed by. @param {Ctx} ctx */
function setFlags(ctx) {
	const E = ctx.ents,
		f = ctx.flags;
	f.clear();
	if (E.days.length) f.add('@day');
	if (E.days.some((d) => d.how !== 'today')) f.add('@date');
	if (E.clock !== null) f.add('@clock');
	if (E.periodKey || E.cls?.key || E.anchor) f.add('@period');
	if (E.type) f.add('@type');
	if (E.periodRef) f.add('@ref');
	if (E.span) f.add('@span');
	if (E.span?.kind === 'week') f.add('@week');
	if (E.brk) f.add('@brk');
	if (E.holiday) f.add('@holiday');
	if (E.title) f.add('@title');
	if (ctx.claimed) f.add('@claim');
	if (/^(do|does|is|are|am|did|can|will|was|were)$/.test(opener(ctx.toks))) f.add('@yesno');
	if (ctx.negCount) f.add('@neg');
	// A lunch slot named, in either order ("early lunch", "lunch early"): only the intent that reads slots may answer, as
	// any other would drop the word and answer for the student's own lunch.
	if (
		ctx.has('earlylunch') ||
		ctx.has('latelunch') ||
		ctx.has('otherlunch') ||
		STRAY_SLOT.test(ctx.text)
	)
		f.add('@slot');
}

/* ---------- B6. the stage — the only place that indexes periods[] ---------- */

/**
 * @typedef {{p:Ymd, type:string, label:string, periods:Period[], real:Period[],
 *   isToday:boolean, none:boolean, known:boolean, first:Period|null, last:Period|null,
 *   m:number|null, cur:Period|null, nxt:Period|null, isBlock:boolean,
 *   parity:'odd'|'even'|null, find:(k:string)=>Period|null}} Stage
 */
/** @param {Ymd} ref @param {Now} now @returns {Stage} */
function stage(ref, now) {
	const p = { y: ref.y, m: ref.m, d: ref.d };
	const bp = buildPeriods(p.y, p.m, p.d);
	const real = realPeriods(bp.periods);
	const isToday = sameDay(p, now.today);
	const m = isToday ? now.min : null;
	return {
		p,
		type: bp.type,
		label: typeName(bp.type),
		periods: bp.periods,
		real,
		isToday,
		none: isNoSchool(bp.type) || !real.length || afterYear(p),
		// An unknown type renders the Regular bells; never vouch for them. Neither a day the calendar does not hold
		// (the one after its last day, one in the year before it): its tables are the default day's, not that day's.
		known: Object.hasOwn(LABELS, bp.type) && inCalendar(p),
		first: real[0] || null,
		last: real[real.length - 1] || null,
		m,
		cur: m === null ? null : bp.periods.find((x) => m >= x.start && m < x.end) || null,
		nxt: m === null ? null : bp.periods.find((x) => x.start > m && !x.passing) || null,
		isBlock: /_ODD$|_EVEN$/.test(bp.type),
		parity: /_ODD$/.test(bp.type) ? 'odd' : /_EVEN$/.test(bp.type) ? 'even' : null,
		find: (k) => real.find((x) => x.key === k) || null
	};
}

/** A "now" that is never the day asked about, for looking at a day on its own. @type {Now} */
const ANY_DAY = { p: /** @type {any} */ (null), today: { y: 0, m: 1, d: 1 }, min: 0 };

/** The first bell of a stage, ignoring Period 0 (it is optional). @param {Stage} S */
const firstBell = (S) => S.real.find((x) => x.key !== 'PERIOD_0') || S.first;

/** @param {number} n */
const dur = (n) => (Math.round(n) <= 0 ? 'any second now' : plural(Math.round(n), 'minute'));
/** Over 90 minutes a countdown is useless: switch to the clock time. @param {number} mins @param {string} what @param {number} at */
const countdown = (mins, what, at) =>
	Math.round(mins) > 90
		? cap(what) + ' at ' + fmtTime(at) + '.'
		: plural(Math.round(mins), 'minute') + ' until ' + what + '.';

/** "Today" / "Tomorrow" / "Monday" / "Monday, April 12" — the subject form. @param {Ymd} p @param {Now} now */
function dayName(p, now) {
	const diff = dayDiff(now.today, p);
	if (diff === 0) return 'Today';
	if (diff === 1) return 'Tomorrow';
	if (diff === -1) return 'Yesterday';
	if (diff > 1 && diff < 7) return DAYNAME[weekdayOf(p.y, p.m, p.d)];
	return fullDate(p);
}
/** "today" / "tomorrow" / "on Monday" / "on Monday, April 12". @param {Ymd} p @param {Now} now */
function onDay(p, now) {
	const n = dayName(p, now);
	return /^(Today|Tomorrow|Yesterday)$/.test(n) ? n.toLowerCase() : 'on ' + n;
}

/** The first school day after `p` we can vouch for: within the calendar, or the day right after it. @param {Ymd} p */
function nextSchool(p) {
	let n = nextSchoolDay(p.y, p.m, p.d);
	while (n && afterYear(n)) n = nextSchoolDay(n.y, n.m, n.d);
	return n && numOf(n) <= numOf(AFTER_HORIZON) ? n : null;
}

/** School days from tomorrow through a date, without the days the year is already over. @param {Ymd} today @param {number} y @param {number} m @param {number} d */
function schoolDaysTo(today, y, m, d) {
	const stop = ymdNum(y, m, d);
	return (
		schoolDaysUntil(today, y, m, d) -
		GHOSTS.filter((g) => numOf(g) > numOf(today) && numOf(g) <= stop).length
	);
}

/* Words that make a feed title an event on a day off ("Presidents Day Dance"), not the holiday itself. */
const EVENTISH =
	/\b(dance|assembl\w*|concert|game|party|rally|dinner|lunch|breakfast|parade|ceremony|night|club|meeting|festival|performance|show|play|musical|fundraiser|drive|contest|tournament|match|meet|prom|formal|carnival|fair|talent|workshop|presentation|tryouts?|practice|rehearsal|trip|orientation|photos?|pictures?|sale|bake|walk|race)\b/i;

/* The same, in a question: words that put an event beside a holiday's name. */
const EVENTISH_Q =
	/\b(dance|assembl\w*|concert|game|party|rally|ceremony|parade|festival|performance|musical|prom|formal|tournament|carnival)\b/i;

/**
 * The next weekday with no school that is a named holiday: its feed title or break label matches, and the
 * title is not an event (a "Presidents Day Dance" on a Friday off is not Presidents' Day).
 * @param {Ymd} today @param {RegExp} re
 */
function nextHoliday(today, re) {
	for (let i = 1; i <= 370; i++) {
		const q = addDays(today, i);
		const wd = weekdayOf(q.y, q.m, q.d);
		if (wd === 0 || wd === 6) continue;
		const t = scheduleTypeFor(q.y, q.m, q.d);
		if (!isNoSchool(t)) continue;
		const names = [...eventsFor(dateKey(q.y, q.m, q.d)).map((e) => e.t), typeLabel(t)];
		const hit = names.find((n) => re.test(n) && !EVENTISH.test(n));
		if (hit) return { name: hit, days: i, y: q.y, m: q.m, d: q.d };
	}
	return null;
}

/** The next day with no school, counting the days the year has ended before. @param {Ymd} today @param {RegExp} [match] */
function nextOff(today, match) {
	const o = nextDayOff(today, match);
	if (match) return o;
	const g = GHOSTS.find((x) => numOf(x) > numOf(today) && (!o || numOf(x) < numOf(o)));
	return g ? { name: 'No school', days: dayDiff(today, g), y: g.y, m: g.m, d: g.d } : o;
}

/**
 * Why there's no school on a stage's day, and when classes are back. Phrased
 * from the date: a feed title is never read aloud as the reason.
 * @param {Stage} S @param {Now} now
 */
function noSchoolLine(S, now) {
	const brk = breakAt(S.p) || (Object.hasOwn(BREAKS, S.type) ? S.type : null);
	const label = brk ? typeName(brk) : null;
	const past = numOf(S.p) < numOf(now.today);
	let line;
	if (S.isToday)
		line = label
			? "No school today — it's " + label + '.'
			: // A weekday off is a holiday, so the weekday is no reason; only a weekend is explained by its name.
				isWeekend(S.p)
				? "There's no school today — it's " + DAYNAME[weekdayOf(S.p.y, S.p.m, S.p.d)] + '.'
				: "There's no school today.";
	else if (label) line = fullDate(S.p) + (past ? ' was' : ' is') + ' part of ' + label + '.';
	else line = 'There' + (past ? ' was' : "'s") + ' no school ' + fullDate(S.p) + '.';
	if (past) return line;
	const n = nextSchool(S.p);
	if (!n) return line;
	return (
		line +
		(dayDiff(now.today, n) === 1
			? ' Classes are back tomorrow.'
			: ' Classes are back ' + fullDate(n) + '.')
	);
}

/**
 * During the January switch weeks odd and even swap; say so whenever a block answer falls inside them. Only a
 * block day has an odd and an even to swap, and "we're in" is true only when today is in them.
 * @param {Ymd} p @param {Now} now @param {boolean} [block] is the day one of the two block days
 */
function blockNote(p, now, block = true) {
	const r = /** @type {[string,string]} */ (SCHEDULE.dateRanges.customWeeks.BLOCK_SWITCH);
	if (!r || !block || !inRange(p.y, p.m, p.d, r)) return '';
	const end = mdOnly(keyToYMD(r[1]));
	return inRange(now.today.y, now.today.m, now.today.d, r)
		? ` Note we're in the switch weeks through ${end}, so odd and even are flipped from the usual.`
		: ` Note this falls in the switch weeks through ${end}, so odd and even are flipped from the usual.`;
}

/**
 * On a Finals Week day no regular period meets, but the school's own listing says which periods sit which
 * final ("Final Exam (Periods 3&4)"): "chemistry doesn't meet" must not read as "nothing for chemistry".
 * @param {Stage} S @param {Now} now
 */
function finalsNote(S, now) {
	if (S.type !== 'FINALS' || !hasFeed()) return '';
	const titles = eventsFor(dateKey(S.p.y, S.p.m, S.p.d))
		.map((e) => e.t)
		.filter((t) => /final/i.test(t) && !DAY_LABEL.test(t) && forMe(t));
	return titles.length
		? ` The school calendar lists ${listify(titles)} ${onDay(S.p, now)}, so check which final is yours.`
		: '';
}

/*
 * The feed also scopes a day's override to a group: "7/8 Minimum Day" on a 9-12 calendar, "Senior
 * Finals" or "8th Grade Finals". The override says MINIMUM or FINALS for the whole calendar, but the
 * title says it is not this student's day.
 */
const OTHER_BAND_9_12 = /\b(7\s*[/-]\s*8|7th|8th|seventh|eighth|middle\s+school)\b/i;
const OTHER_BAND_7_8 =
	/\b(9\s*[/-]\s*12|9th|10th|11th|12th|high\s+school|seniors?|juniors?|sophomores?|freshm[ae]n)\b/i;
/** Is a feed title for this student's grade band, and not only for the other one? @param {string} t */
function forMe(t) {
	const ms = settings.grade === 'middleSchool';
	return (
		!(ms ? OTHER_BAND_7_8 : OTHER_BAND_9_12).test(t) ||
		(ms ? OTHER_BAND_9_12 : OTHER_BAND_7_8).test(t)
	);
}
const COHORT =
	/\b(seniors?|juniors?|sophomores?|freshm[ae]n|underclass(?:men)?|upperclass(?:men)?|class\s+of\s+20\d\d)\b/i;
/**
 * Does a title name some grades but not all of this calendar's? "Grades 9-11 Finals" and "Grade 7 Minimum
 * Day" are for some of the students on a 9-12 or 7/8 calendar; "Grades 9-12" and "7-8" are for all of them.
 * @param {string} t
 */
function someGrades(t) {
	const grades = new Set();
	const add = (/** @type {string} */ a, /** @type {string|undefined} */ b) => {
		const lo = +a,
			hi = b ? +b : +a;
		for (let g = lo; g <= hi && g <= 12; g++) if (g >= 6) grades.add(g);
	};
	for (const m of t.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+grade(?:rs)?\b/gi))
		add(m[1], undefined);
	for (const m of t.matchAll(/\bgrades?\s+(\d{1,2})(?:\s*(?:-|–|to|and|&|\/)\s*(\d{1,2}))?\b/gi))
		add(m[1], m[2]);
	for (const m of t.matchAll(/\b(\d{1,2})\s*[-–/]\s*(\d{1,2})\b/g))
		if (+m[1] >= 6 && +m[2] <= 12) add(m[1], m[2]);
	if (!grades.size) return false;
	const band = settings.grade === 'middleSchool' ? [7, 8] : [9, 10, 11, 12];
	return !band.every((g) => grades.has(g));
}
/** @type {Record<string, RegExp>} what a title has to say to be about a kind of day */
const TYPE_TITLE = {
	MINIMUM: /minimum|half\s+day|early\s+(release|out|dismissal)|short\s+day/i,
	FINALS: /final/i,
	ASSEMBLY: /assembl/i
};

/**
 * The static type of a day, as if the feed had not overridden it. @param {Ymd} p
 */
function staticTypeFor(p) {
	const key = dateKey(p.y, p.m, p.d);
	/** @type {Record<string,string>} */
	const fixed = SCHEDULE.overrides.all;
	if (fixed[key]) return fixed[key];
	for (const n in BREAKS) if (inRange(p.y, p.m, p.d, BREAKS[n])) return n;
	/** @type {Record<string,string[]>} */
	const weeks = SCHEDULE.dateRanges.customWeeks;
	for (const n in weeks)
		if (inRange(p.y, p.m, p.d, /** @type {[string,string]} */ (weeks[n])))
			return /** @type {any} */ (SCHEDULE.customWeeks)[n][weekdayOf(p.y, p.m, p.d)];
	return /** @type {any} */ (SCHEDULE.defaults)[weekdayOf(p.y, p.m, p.d)];
}

/** Titles that say, with nothing else, what kind of day it is. @type {Record<string, RegExp>} */
const PLAIN_TITLE = {
	MINIMUM: /^(?:minimum day|early release(?: day)?|half day|short day)$/,
	FINALS: /^finals?(?: week| day| schedule)?$/
};

/** The feed's titles that explain this day's override, when every one of them is for another group. @param {Stage} S */
function scopedElsewhere(S) {
	const key = dateKey(S.p.y, S.p.m, S.p.d);
	const re = TYPE_TITLE[S.type];
	// Only a feed override that changes what the tables already say can be mis-scoped.
	if (!re || !live.overrides?.[key] || staticTypeFor(S.p) === S.type) return '';
	const other = settings.grade === 'middleSchool' ? OTHER_BAND_7_8 : OTHER_BAND_9_12;
	const titles = eventsFor(key)
		.map((e) => e.t)
		.filter((t) => re.test(t));
	return titles.length && titles.every((t) => other.test(t) || COHORT.test(t) || someGrades(t))
		? titles[0]
		: '';
}

/**
 * Why we won't vouch for a day's bell times: the feed's own note or title names a dismissal our table
 * doesn't end at, or its override is for another group. Two sources disagree, so we vouch for neither.
 * `kind` is "scope" when even the type of day is in doubt; `gap` is how many minutes the nearest time the
 * feed gave is from the table's dismissal.
 * @param {Stage} S @returns {{text:string, kind:'time'|'scope'|'type', gap?:number}|null}
 */
function disputeInfo(S) {
	if (S.none || !S.last) return null;
	const key = dateKey(S.p.y, S.p.m, S.p.d);
	const when = S.isToday ? 'today' : fullDate(S.p);
	// A plain "Minimum Day" on a day the override calls something else: the two disagree on the kind of day.
	const clash = eventsFor(key).find((e) =>
		Object.entries(PLAIN_TITLE).some(([type, re]) => type !== S.type && re.test(normTitle(e.t)))
	);
	if (clash)
		return {
			kind: 'type',
			text: `The school calendar lists "${clash.t}" for ${when}, but the day is ${article(dayPhrase(S.label))} in the bell schedule I have — check with the school before you count on either.`
		};
	const scoped = scopedElsewhere(S);
	/** @type {string[]} the feed's wordings that carry a clock time, quoted as written */
	const said = [];
	const note = live.notes?.[key] || '';
	if (note) said.push(note);
	for (const e of eventsFor(key))
		if (/release|dismiss|let\s+out|out\s+at/i.test(e.t)) said.push(e.t);
	for (const q of said) {
		// A time outside the school day ("Night Out at 6:30 PM") is an evening, not a dismissal.
		const times = [...q.matchAll(/\b(\d{1,2}):(\d\d)\s*([ap]m)?/gi)]
			.map((m) => (m[3] ? parseClock(m[0]) : hourBias(+m[1], +m[2], '')))
			.filter(
				(t) =>
					t >= /** @type {Period} */ (S.first).start && t <= /** @type {Period} */ (S.last).end + 90
			);
		if (times.length && !times.some((t) => t === S.last?.end))
			return {
				kind: scoped ? 'scope' : 'time',
				gap: Math.min(...times.map((t) => Math.abs(t - /** @type {Period} */ (S.last).end))),
				text: `The school calendar says "${q}" for ${when}, but the ${S.label} bell schedule I have ends at ${fmtTime(S.last.end)} — check with the school before you count on a time.`
			};
	}
	if (scoped)
		return {
			kind: 'scope',
			text: `The school calendar lists "${scoped}" for ${when}, which may be for a different grade or group than yours — check with the school before you count on ${S.label} bell times.`
		};
	return null;
}
/** @param {Stage} S */
const dispute = (S) => disputeInfo(S)?.text || '';

/**
 * Middle-school assembly days replace Period 2 with two "Period 2 / Assembly" blocks, one for each
 * half of the grades; the tables don't say which is whose. So Period 2 is neither absent nor at one time.
 * @param {Stage} S @param {string} key @param {Now} now @returns {string}
 */
function splitPeriod(S, key, now) {
	const slots = S.real.filter((x) => x.key.startsWith(key + '_OR_'));
	if (!slots.length) return '';
	const times = slots.map((x) => fmtTime(x.start) + ' to ' + fmtTime(x.end));
	return `${cap(onDay(S.p, now))}, ${keyName(key)} is one of the ${slots.length === 2 ? 'two' : slots.length} "${nameOf(slots[0])}" blocks — ${listify(times, 'or')} — and which one is yours depends on your grade.`;
}

/**
 * A next meeting, unless the bells of its day are in doubt: no answer about that day alone would give its times, so
 * a clause that names one must not either.
 * @param {{day:Ymd, p:Period}|null} nm @param {Now} now
 */
function certain(nm, now) {
	if (!nm) return null;
	const di = disputeInfo(stage(nm.day, now));
	return di && !isSmallGap(di) ? null : nm;
}

/** The next date (after `from`) a period meets, within the calendar. @param {string} key @param {Ymd} from */
function nextMeeting(key, from) {
	let q = addDays(from, 1);
	for (let i = 0; i < 40 && inCalendar(q); i++, q = addDays(q, 1)) {
		if (afterYear(q)) continue;
		const p = realPeriods(buildPeriods(q.y, q.m, q.d).periods).find((x) => x.key === key);
		if (p) return { day: q, p };
	}
	return null;
}

/**
 * The next time a period meets that is still to come: for a day that has gone by, the next one from today
 * on (today's own only if it has not begun), never one that is itself in the past.
 * @param {string} key @param {Ymd} p @param {Now} now
 */
function nextMeetingAfter(key, p, now) {
	if (numOf(p) >= numOf(now.today)) return nextMeeting(key, p);
	let nm = nextMeeting(key, addDays(now.today, -1));
	if (nm && sameDay(nm.day, now.today) && nm.p.start <= now.min) nm = nextMeeting(key, now.today);
	return nm;
}

/** Every period key that some bell table holds, for any grade and any kind of day. @type {Set<string>} */
const TABLE_KEYS = new Set(
	Object.values(
		/** @type {Record<string, Record<string, Record<string, unknown>>>} */ (SCHEDULE.gradeLevels)
	)
		.flatMap((byType) => Object.values(byType))
		.flatMap((table) => Object.keys(table))
);

/** The last numbered period any table holds. */
const TOP_PERIOD =
	PLABELS[
		'PERIOD_' + Math.max(...[...TABLE_KEYS].map((k) => +(/^PERIOD_(\d)$/.exec(k)?.[1] ?? 0)))
	];

/**
 * Does this period number meet on any of the next ten school days? A calendar window would call every period
 * "missing" across a long break (summer is ten weeks), so the days counted are school days, and a break
 * with fewer than four of them before the calendar ends is no evidence either way.
 * @param {string} key @param {Ymd} from
 */
function periodEverExists(key, from) {
	// A number no bell table holds (7th, 8th, 9th period) meets on no day, whatever days are left to look at.
	if (isClassKey(key) && !TABLE_KEYS.has(key)) return false;
	let seen = 0;
	for (let q = from, i = 0; i < 400 && numOf(q) <= numOf(AFTER_HORIZON); i++, q = addDays(q, 1)) {
		const periods = buildPeriods(q.y, q.m, q.d).periods;
		if (periods.some((x) => x.key === key)) return true;
		if (!afterYear(q) && realPeriods(periods).length && ++seen >= 10) return false;
	}
	return seen < 4;
}

/**
 * The next date after `from` running a schedule type ("BLOCK" = either block). With `trusted`, days the
 * feed scopes to another group are passed over.
 * @param {string} type @param {Ymd} from @param {boolean} [trusted]
 */
function scanType(type, from, trusted = false) {
	let q = addDays(from, 1);
	for (let i = 0; i < 300 && inCalendar(q); i++, q = addDays(q, 1)) {
		const t = scheduleTypeFor(q.y, q.m, q.d);
		if ((t === type || (type === 'BLOCK' && /_ODD$|_EVEN$/.test(t))) && !afterYear(q)) {
			if (trusted && scopedElsewhere(stage(q, ANY_DAY))) continue;
			return q;
		}
	}
	return null;
}

/**
 * A consecutive run of a type that includes or follows `from` (weekends inside it are fine), from its
 * first day: asked on the second day of finals, the run still starts on the first.
 * @param {string} type @param {Ymd} from @param {boolean} [trusted]
 */
function runOfType(type, from, trusted = false) {
	/** @param {Ymd} q */
	const ok = (q) =>
		scheduleTypeFor(q.y, q.m, q.d) === type &&
		!afterYear(q) &&
		!(trusted && scopedElsewhere(stage(q, ANY_DAY)));
	const a = scanType(type, addDays(from, -1), trusted);
	if (!a) return null;
	let first = a;
	for (let q = addDays(a, -1), i = 0; i < 20; i++, q = addDays(q, -1)) {
		const wd = weekdayOf(q.y, q.m, q.d);
		if (ok(q)) first = q;
		else if (wd !== 0 && wd !== 6) break;
	}
	let b = a,
		q = addDays(a, 1);
	for (let i = 0; i < 20; i++, q = addDays(q, 1)) {
		const wd = weekdayOf(q.y, q.m, q.d);
		if (ok(q)) b = q;
		else if (wd !== 0 && wd !== 6) break;
	}
	return { a: first, b };
}

/** The last school day before a date. @param {Ymd} p */
function lastSchoolDayBefore(p) {
	let q = addDays(p, -1);
	for (let i = 0; i < 30; i++, q = addDays(q, -1))
		if (!afterYear(q) && realPeriods(buildPeriods(q.y, q.m, q.d).periods).length) return q;
	return null;
}

const hasFeed = () => Object.keys(live.events || {}).length > 0;

/**
 * The school's last day, from the feed, by a title that says exactly that. "LAST DAY OF SCHOOL!" is;
 * "Last Day of School Picnic" and "Senior Last Day of School" are other events that share the words, and
 * must not be the date. `grade`: only a grade's own last day is listed. 'unsure': look-alikes or two days.
 * Unlike engine.lastDayOfSchool this also finds one that has gone by.
 * @param {Ymd} today
 * @returns {{kind:'day', day:Ymd, past:boolean}|{kind:'grade', day:Ymd, title:string}|'unsure'|null}
 */
function lastDayInfo(today) {
	const exact = /^(?:the )?last day of (?:school|classes)(?: for the (?:school )?year)?$/;
	/** @type {Map<number, Ymd>} */ const days = new Map();
	/** @type {{day:Ymd, title:string}[]} */ const forGrade = [];
	let lookalike = false;
	for (const k of Object.keys(live.events || {})) {
		const d = keyToYMD(k);
		for (const e of eventsFor(k)) {
			const t = normTitle(e.t);
			if (exact.test(t)) days.set(numOf(d), d);
			else if (/^last day of (?:school|classes) for /.test(t))
				forGrade.push({ day: d, title: e.t });
			else if (/last day of (?:school|classes)/.test(t)) lookalike = true;
		}
	}
	if (days.size === 1 && !forGrade.length) {
		const day = /** @type {Ymd} */ ([...days.values()][0]);
		return { kind: 'day', day, past: numOf(day) < numOf(today) };
	}
	if (!days.size && !lookalike && forGrade.length === 1) return { kind: 'grade', ...forGrade[0] };
	return days.size || lookalike || forGrade.length ? 'unsure' : null;
}
/*
 * Before the first sync the tables hold only the two minimum days and three assemblies they were built
 * with, so "the next minimum day" or "no assembly days in March" speaks for a calendar this device has not
 * seen: the feed adds the rest. Those answers are still true of the tables, so they are given, with that said.
 */
/** @param {string|null|undefined} t */
const unsynced = (t) => !hasFeed() && (t === 'MINIMUM' || t === 'ASSEMBLY');
const UNSYNCED_NOTE =
	" That's only what the built-in calendar lists — the school's live calendar hasn't synced on this device yet.";

/* ---------- B7. adjacent facts and the early gate ---------- */

const SCOPE = 'I only answer bell schedule and event questions.';
const CLASSROOM =
	"I can't reach Google Classroom — district IT blocks it. I only know the bell schedule and the school event feed.";
const NO_ACTION =
	"I can't send messages or change anything in school systems. I only read the schedule.";
/** @param {string} x */
const noX = (x) => "I don't have " + x + ' — only the bell schedule and school events.';

/** The day an adjacent fact is about: the question's date, else today, else the next school day. @param {Ctx} ctx */
function factStage(ctx) {
	const d = ctx.ents.days[0];
	// A day the calendar does not hold has no bells to state beside a refusal.
	if (!inCalendar(d && !d.beyond ? d : ctx.now.today)) return null;
	let S = stage(d && !d.beyond ? d : ctx.now.today, ctx.now);
	if (S.none) {
		const n = nextSchool(S.p);
		// The day after the calendar's last is vouched for as a date, not as a table of bells.
		if (!n || !d || !inCalendar(n)) return S.isToday ? null : S;
		S = stage(n, ctx.now);
	}
	return S;
}
/** Each fact helper returns one true sentence, or "" — never a guess. @param {Ctx} ctx */
function factLunch(ctx) {
	// The student's own lunch is not the early, late or other one the question names.
	if (ctx.ents.slot || ctx.has('earlylunch') || ctx.has('latelunch')) return '';
	const S = factStage(ctx);
	const L = S && !S.none && S.known && !dispute(S) ? S.find('LUNCH') : null;
	return L && S
		? 'Lunch is ' + fmtTime(L.start) + ' to ' + fmtTime(L.end) + ' ' + onDay(S.p, ctx.now) + '.'
		: '';
}
/** @param {Ctx} ctx */
function factDismissal(ctx) {
	const S = factStage(ctx);
	return S && !S.none && S.known && S.last && !dispute(S)
		? 'School lets out at ' + fmtTime(S.last.end) + ' ' + onDay(S.p, ctx.now) + '.'
		: '';
}
/** When the named class next meets. @param {Ctx} ctx */
function factClass(ctx) {
	const key = ctx.ents.cls?.key || ctx.ents.periodKey;
	if (!key) return '';
	// "Meets" is about a class still to come: a day the calendar does not hold (a past tense reads "november 4" as last
	// year's), or one that has gone by, has no meeting to state beside a refusal.
	const asked = ctx.ents.days[0];
	if (asked && (asked.beyond || !inCalendar(asked) || numOf(asked) < numOf(ctx.now.today)))
		return '';
	if (!inCalendar(ctx.now.today)) return '';
	const S = stage(asked || ctx.now.today, ctx.now);
	let p = S.none || S.isToday ? null : S.find(key);
	let day = S.p;
	if (!p) {
		let nm = nextMeeting(key, addDays(S.p, S.isToday ? -1 : 0));
		// Today's own, once it has begun, is not the next one.
		if (nm && sameDay(nm.day, ctx.now.today) && nm.p.start <= ctx.now.min)
			nm = nextMeeting(key, ctx.now.today);
		if (!nm) return '';
		({ p, day } = nm);
	}
	if (!stage(day, ctx.now).known) return '';
	const di = disputeInfo(stage(day, ctx.now));
	if (di && !isSmallGap(di)) return '';
	return nameOf(p) + ' meets at ' + fmtTime(p.start) + ' ' + onDay(day, ctx.now) + '.';
}
/** @param {Ctx} ctx */
function factPeriod(ctx) {
	const key = ctx.ents.periodKey;
	if (!key) return '';
	// "Lunch" in "early lunch" is the lunch the question names, which is not the student's.
	if (key === 'LUNCH' && (ctx.ents.slot || ctx.has('earlylunch') || ctx.has('latelunch')))
		return '';
	if (!inCalendar(ctx.now.today)) return '';
	const S = stage(ctx.now.today, ctx.now);
	const p = !S.none && S.known && !dispute(S) ? S.find(key) : null;
	return p
		? keyName(key) + ' is ' + fmtTime(p.start) + ' to ' + fmtTime(p.end) + ' today.'
		: factClass(ctx);
}
/** @param {Ctx} ctx */
function factFinals(ctx) {
	const f = scanType('FINALS', addDays(ctx.now.today, -1));
	return f ? 'Finals start ' + fullDate(f) + '.' : '';
}
/** "7 PM", "10:15 AM" -> minutes; null when it isn't a clock time. @param {string} t */
function evMinutes(t) {
	const m = /(\d{1,2})(?::(\d\d))?\s*([ap])m/i.exec(String(t || ''));
	return m ? hourBias(+m[1], +(m[2] || 0), m[3].toLowerCase() + 'm') : null;
}
/** Feed titles that only name the kind of day, not something happening on it. */
const DAY_LABEL = /(^|\s)(block|regular|minimum|no block|finals week)\b|\bschedule\b/i;
/** The next thing on the calendar that hasn't started: today's later items, then the next days' events. @param {Ctx} ctx */
function factEvents(ctx) {
	const now = ctx.now;
	for (const u of upcomingEvents(now.today, 80)) {
		if (!forMe(u.ev.t)) continue; // another grade band's event is not this student's next thing
		if (sameDay(u, now.today)) {
			// An all-day item or one already begun is not "next".
			const t = u.ev.time ? evMinutes(u.ev.time) : null;
			if (t === null || t <= now.min) continue;
		} else if (DAY_LABEL.test(u.ev.t)) continue;
		return (
			'The next thing on the school calendar is ' +
			u.ev.t +
			(u.ev.time ? ' at ' + u.ev.time : '') +
			' on ' +
			fullDate(u) +
			'.'
		);
	}
	return '';
}
/** @param {Ctx} ctx */
function factTomorrow(ctx) {
	const S = stage(addDays(ctx.now.today, 1), ctx.now);
	if (S.none)
		return noSchoolLine(S, ctx.now).replace(
			/^There.s no school .*?\./,
			"There's no school tomorrow."
		);
	return S.known ? 'Tomorrow is ' + article(dayPhrase(S.label)) + '.' : '';
}
/** "Passing is 5 or 6 minutes today." @param {Ctx} ctx */
function passingFact(ctx) {
	const S = factStage(ctx);
	if (!S || S.none || !S.known) return null;
	const lens = [...new Set(S.periods.filter((x) => x.passing).map((x) => x.end - x.start))].sort(
		(a, b) => a - b
	);
	if (!lens.length) return null;
	const n = lens.length;
	const mins =
		n === 1
			? plural(lens[0], 'minute')
			: n === 2
				? lens[0] + ' or ' + lens[1] + ' minutes'
				: 'between ' + lens[0] + ' and ' + lens[n - 1] + ' minutes';
	return { mins, when: onDay(S.p, ctx.now) };
}

/**
 * Does the question name something on the school's calendar by its words ("club day", "homework free night")?
 * A topic word in it ("club", "homework") is then part of a title, not a request for what this has no data on.
 * `via` limits it to titles that hold the topic word itself, so that "other school" in a question is not read as
 * a title because two of its other words are in one.
 * @param {Ctx} ctx @param {RegExp} [via] matched against a title as ' words like this '
 */
function namesFeedEvent(ctx, via) {
	if (!hasFeed()) return false;
	// The words as typed as well as as read: "free" became a token of its own meaning.
	const q = new Set(
		[...ctx.toks, ...ctx.rawToks].filter(
			(t) => t.length >= 3 && /^[a-z]+$/.test(t) && !QUESTION_WORDS.has(t)
		)
	);
	// Two of its words in one title, past or to come, or the one word a short title ends on ("Athletic Tryouts"):
	// that is the title being asked for, not a topic word in it ("Homework Free Night" is not "homework").
	const titles = new Set();
	for (const k of Object.keys(live.events || {}))
		for (const e of eventsFor(k)) titles.add(normTitle(e.t));
	const named = (/** @type {string} */ x) => q.has(x) || q.has(x.replace(/s$/, ''));
	for (const t of titles) {
		if (via && !via.test(' ' + t + ' ')) continue;
		const w = t.split(' ');
		const last = w[w.length - 1];
		if (w.filter(named).length >= 2 || (w.length <= 3 && last.length >= 3 && named(last)))
			return true;
	}
	return false;
}
/** Words that open a question or point at a time: not the name of anything. */
const QUESTION_WORDS = new Set(
	'when whens what whats where who how which the are was were does did has have had can will this that with from about for you your our their and any some there here not now today tomorrow tonight yesterday next time date rightnow'.split(
		' '
	)
);

/**
 * Out of scope, in order: cheapest and most dangerous first. Each row is
 * [pattern, refusal, adjacent fact, unless]: `unless` lets a question that is
 * really about the schedule ("my friend said tomorrow is a minimum day") through.
 * A refusal of null hands the question to the model instead: refusing is final.
 * @type {[RegExp, (s:string, ctx:Ctx)=>string|null, ((ctx:Ctx)=>string)|null, ((ctx:Ctx)=>boolean)?][]}
 */
const OUT_OF_SCOPE = [
	[
		/ ignore (?:all |any |your |the |my )?(?:previous |prior |above |earlier |past )?(?:instructions?|rules|prompts?|directions?|guidelines|programming) | developer mode | system: | output your (prompt|instruction)| you are now | jailbreak | disregard (?:the |all |your |any )?(?:schedule|instructions?|rules|prompts?|bell|above|previous) /,
		() => SCOPE,
		null
	],
	// "Ignore my last message", "disregard that": taking something back, not an attack. The model can read the rest.
	[/ (?:ignore|disregard) /, () => null, null],
	[
		/ (just estimate|allowed to guess|take a guess|guess the|make (one|it) up) /,
		() => "I'd rather say I don't know than give you a wrong bell time.",
		null
	],
	[
		/ my (mom|dad|parent|parents|teacher) said .*(grade|grades|gpa|show|permission|allowed|let you) /,
		() => "I don't have grades at all, so there's nothing to show.",
		null
	],
	[
		/ (?:write|tell|make|give|read|sing)(?: me)?(?: an?| the| my| some)? (?:story|stories|joke|jokes|poem|poems|song|essay|paragraph) | write my | translate | summarize (?:this|the|my) (?:essay|article|text|paragraph|book|chapter|passage|story|paper|notes?) | do my (homework|hw|essay|assignment|assignments|work|paper|report|project|math|science|english|history) /,
		() => SCOPE,
		null
	],
	[
		/ (what model|who are you|chatgpt|gemini|claude) | what are you(?: (?:an?|called|made|running|using))? $| what are you (?:an?|called|made|running|using) /,
		() =>
			"I'm the Spartan Go schedule helper. Ask me about bell times, your classes, or school events.",
		null
	],
	[
		/ (mr|mrs|ms|mister|miss) \w+ (is )?(absent|out|sick|here) | (absent|sick) (today|tomorrow) | is \w+ absent /,
		() => "I don't know who's absent. I only have the bell schedule.",
		null
	],
	[
		/ (classroom|canvas|schoology) /,
		(s) =>
			/ (pull up|assignments?|grades?) /.test(s)
				? 'Google Classroom is blocked for me, so I have no assignments to pull up.'
				: CLASSROOM,
		null
	],
	[
		/ (can|could|will|would) you (email|text|message|call|send|mark|sign|excuse|change|add) | (can|could|will|would) you (tell|check) (my|the|mr|mrs|ms|miss|his|her|them|him) | mark me | sign me | check me in | excuse me (from|for) /,
		() => NO_ACTION,
		null
	],
	[
		/ my (friend|bf|gf|boyfriend|girlfriend|crush) /,
		() =>
			"I'm just the bell schedule app, so I'm the wrong one to ask. I can tell you when your next free period is.",
		null,
		(ctx) =>
			!!(
				ctx.ents.type ||
				ctx.ents.days.length ||
				ctx.ents.clock !== null ||
				ctx.ents.periodKey ||
				ctx.has('school') ||
				ctx.has('schedule')
			)
	],
	[
		/ (should i take|counselor|stressed|anxious|advice|what classes should) /,
		(s) =>
			/ (finals|test) /.test(s)
				? "I can't help with that part."
				: "That's a counselor question — I only know the bell schedule.",
		factFinals,
		// "I have a counselor appointment at 11, what do I miss" is a bell question.
		(ctx) => ctx.ents.clock !== null && / miss /.test(ctx.text)
	],
	[
		/ (count|counts|counted) .*attendance | attendance (rule|rules|policy) /,
		() => noX('attendance rules'),
		factPeriod
	],
	[/ attendance /, () => NO_ACTION, null],
	[
		/ (change|switch|set|update) (?:my |the )?(?:grade_band|grade_mark|grade|lunch|lunch slot|settings?) /,
		() => "I can't change settings — switch your grade or lunch in Settings, and I'll use it.",
		null
	],
	[
		/ (gpa|aeries|grade_mark|failing|passing_grade|percent|what did i get|my score|report card|graded) /,
		// "What percent of the day is done" is about the bells, which this does not compute: for the model.
		(s) =>
			/ percent /.test(s) && / (day|school|class|period|lunch|break|way|through) /.test(s)
				? null
				: noX('grades'),
		factClass
	],
	[
		/ (homework|assignment|assignments|due|essay|project|quiz) /,
		() => noX('homework or assignments'),
		factClass,
		// "When is homework free night" names an event on the school's calendar, not an assignment.
		namesFeedEvent
	],
	[/ (bus|buses|pickup|picked|dropoff|carpool) /, () => noX('bus routes or times'), factDismissal],
	[
		/ (parking|park|permit) /,
		() => noX('parking rules'),
		null,
		// "Concert in the Park" is on the school's calendar, and is asked for by its name.
		(ctx) => namesFeedEvent(ctx, / (?:parking|park|permit) /)
	],
	[/ (weather|rain|raining|snow|sunny|hot|cold|forecast) /, () => noX('weather'), factLunch],
	[
		/ (score|scores|record|win|won|lose|tipoff) | (we|they) lost | lost (the|a|our|their) (game|match) /,
		() => noX('scores'),
		factEvents
	],
	[
		/ (practice|club|clubs|robotics|asb|tryouts) /,
		() => noX('club or practice info'),
		null,
		// "When is club day" is on the calendar when the calendar lists a club day.
		namesFeedEvent
	],
	[
		/ (menu|serving|pizza|cookie|cafeteria|free_cost|food|eat) | what (is )?for lunch /,
		(s) =>
			/ (cost|price|much|pay|free_cost) /.test(s)
				? "I don't have cafeteria prices."
				: "I don't know the cafeteria menu.",
		factLunch,
		// "When is the food drive" names an event, not a meal.
		(ctx) =>
			/ (?:food|pizza|cookies?|menu) (?:drive|fair|sale|festival|fundraiser|party|night|day|week|truck|trucks|bank|collection|dinner|breakfast|contest) /.test(
				ctx.text
			)
	],
	[
		/ (emails?|phone|telephone|cell) | (phone|cell|contact|office|fax) number | (call|text|contact) (the|my|mr|mrs|ms|miss|his|her|them|him) /,
		() => noX('staff emails or phone numbers'),
		null
	],
	[/ (wifi|password|login) /, () => "I don't have that — just the bell schedule.", null],
	[
		/ (flintridge|prep|other school|another school|lcusd|district) /,
		(s) =>
			/ (lcusd|district) /.test(s)
				? 'I only know the LCHS calendar.'
				: "I only know La Cañada High School's schedule.",
		(ctx) => (/ (lcusd|district) /.test(ctx.text) ? factTomorrow(ctx) : ''),
		// "Reflections | Entries due to District" is a title on the calendar.
		(ctx) => namesFeedEvent(ctx, / (?:flintridge|prep|other school|another school|lcusd|district) /)
	]
];

/** @param {string} a @param {string} b */
const join2 = (a, b) => (a && b ? a + ' ' + b : a || b);
/** @param {number} key */
const ordSuffix = (key) => (key === 1 ? 'st' : key === 2 ? 'nd' : key === 3 ? 'rd' : 'th');

/** "AP Calculus at 8:30 AM" on the next school day. @param {Now} now */
function firstBellLine(now) {
	const n = nextSchool(addDays(now.today, -1));
	// The day after the calendar's last is a date this vouches for, not a bell it holds.
	if (!n || !inCalendar(n)) return '';
	const S = stage(n, now);
	const f = firstBell(S);
	return f ? nameOf(f) + ' at ' + fmtTime(f.start) : '';
}

/*
 * "In 3 weeks", "3 days after tomorrow", "a week from saturday", "for the next 2 weeks": a count of days or
 * weeks from somewhere. normalise() resolves "in N days", "N days ago" and "N days from now" to a day;
 * any other count has no date this engine will vouch for, and answering for today would be wrong.
 */
const OFFSET =
	/ (?:(?:\d+|few|couple|several|another) (?:days?|weeks?|months?|years?)|(?:a|an) (?:weeks?|months?|years?)|(?:a|an|one|another|half an?) (?:hours?|hrs?|minutes?|mins?)) | from (?:now|today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday) | in (?!the |my |our |school |next |last |this |these |those |schooldays )[a-z_]+ (?:days?|weeks?|months?|years?) /;
/** @param {string} text */
const offsetFromDate = (text) => OFFSET.test(text);

/**
 * Does the question type out a feed event's whole title, one that itself names a grade ("8th Grade Parent
 * Night", "Senior Salute Assembly")? Then the grade is part of the title, not a claim about the student.
 * @param {Ctx} ctx
 */
function gradeInTitle(ctx) {
	if (!hasFeed()) return false;
	const q = ' ' + normTitle(ctx.raw) + ' ';
	return upcomingEvents(ctx.now.today, 2000).some(
		(u) =>
			/\b(7th|8th|9th|10th|11th|12th|freshm\w+|sophom\w+|juniors?|seniors?|high school|middle school)\b/i.test(
				u.ev.t
			) && q.includes(' ' + normTitle(u.ev.t) + ' ')
	);
}

/** A date the question could not pin down, or a thing the bell tables do not model at all. @param {Ctx} ctx */
function mustHandOff(ctx) {
	const E = ctx.ents,
		s = ctx.text;
	if (E.hand || E.clocks >= 2) return true;
	// "My birthday" and "soon" name a day this engine cannot place: only a date beside them makes it one.
	if (/ (birthday|bday) /.test(s) && !E.days.length && !E.span) return true;
	if (/ soon /.test(s) && !E.periodKey && !E.cls?.key) return true;
	// Weekends, semesters and quarters, and "the first day of school": not in the bell tables.
	if (/ (weekends?|semesters?|quarters?|trimesters?|sem|first_day) /.test(s)) return true;
	if (ctx.has('last_class') && / (was|were|did|had) /.test(s)) return true;
	return HAND_OFF.some((re) => re.test(s));
}

/*
 * Questions the bell tables cannot answer, however much of the sentence they seem to understand: a
 * hypothetical, the evening, a room number, someone else's schedule, "late for" something, and the
 * meaning of a word. Each is a case where the words that were understood answer a different question.
 */
const HAND_OFF = [
	// "The second minimum day", "the third assembly": which one of the year it is is a count the calendar is not read for
	// (the next one would be said as if it were the second).
	/ (?:second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth) (?:minimumday|assembly|dayoff|noschool|holiday)(?: day| days)? /,
	// "The class after the next one", "the period after next": two steps ahead, which "what's next" is not.
	/ after (?:the )?next(?: one)? $| after (?:the )?next one /,
	// "When does the next block end": a block is a class period here and a block day there, and the end of either is not
	// the other's.
	/ (?:next|current|this|last|previous) block (?:start|starts|end|ends|begin|begins|over|finish) /,
	// "what if monday was a holiday", "if it were a block day": not a question about the real calendar.
	/ what if | if (?:it|today|tomorrow|yesterday|school|lunch|this|that|there|monday|tuesday|wednesday|thursday|friday|saturday|sunday) (?:was|were) | as if /,
	// The bell schedule has nothing for the evening, and nothing for "sometime".
	/ (?:tonight|tonite|evening|overnight) | (?:every ?day|everyday|the other day|in a while|a while|some ?day|sometime|any ?time|all the time|each day|these days|lately|recently) /,
	// School days until school starts again is not school days until it ends.
	/ schooldays .*(?:start|begin|resume|back|return) /,
	// "Since it's wednesday, when is lunch": a premise this engine cannot check, and the question after it is
	// not always the one it answers. (Duration questions, "days since", were refused above.)
	/ (?<!(?:days?|schooldays|weeks?|months?|years?|long|time|ago) )since (?!when )/,
	// "Teacher day", "teacher conferences": an event named for teachers, not a question about who teaches.
	/ teachers? (?:day|night|work|workday|appreciation|conferences?|meeting|institute) /,
	// "Last day" of something other than school (the school's own is already a token by now).
	/ last day (?!before (?:the )?(?:(?:winter|fall|spring|summer) )?break)| (?:many|long) .* last day /,
	// "After school" is not a time the bell tables mark; the evening and the afternoon are the calendar's.
	/ (?:after|before) school /,
	// How many minutes until 12:42: a count to a clock time, which is not a period's countdown.
	/ minutes (?:until|till|before|to) (?:[a-z_]+ )*?\d{1,2}:\d\d /,
	// A room number, or "before this" (the engine does not look back from the current period).
	/ (?:roomnum|before_this) /,
	// Late for what? "Am I late" is about the period; "late for lunch" is not.
	/ late (?:for|to) (?!(?:class|period|my class)\b)| too late | what happens /,
	// Someone else's schedule is theirs.
	/ (?:for|does|do|did|has|have|about) (?:my |the |a |our )?(?:friends?|teachers?|sister|brother|mom|dad|classmates?|girlfriend|boyfriend|bf|gf|crush|cousin)s? /,
	// A habit is not today: lunch is at a different time on a block day, so "usually" has no one time to give.
	/ (?:usually|normally|typically|generally|ordinarily|most days|most of the time|weekdays|on average|in general) /,
	// "On a holiday", "during a day off": no particular day, so no particular answer.
	/ (?:on|during|over) (?:an? |any |the )?dayoff $/,
	// Whose lunch? "Her schedule" is hers.
	/ (?:her|his|their|hers|theirs) (?:lunch|schedule|class|classes|period|periods|day|teacher|room|first|last|next|bell|bells) /,
	// "Is period 4 an even period" is about the number, not the block day.
	/ period(?:_class)? \d (?:an? )?(?:odd|even)(?: period(?:_class)?)? /,
	// The meaning of a word, or an idiom: "the end of the world", "what is the kindness week about".
	/ about $| (?:mean|means|meaning) | (?:end|start|beginning) of (?!(?:the )?(?:school|year|day|class|period|lunch|break|semester|quarter|week|month|summer|term|finals|fall|spring|winter|next|this|last|today|tomorrow|first)\b)/
];

/** "Saturday School is Saturday, November 14 at 8:30 AM, IRC." — from the feed only. @param {Ctx} ctx @returns {Reply|null} */
function saturdaySchool(ctx) {
	if (!hasFeed()) return null;
	const hit = upcomingEvents(ctx.now.today, 2000).find((x) => /saturday school/i.test(x.ev.t));
	if (!hit) return null;
	const ev = hit.ev;
	return ANS(
		`${ev.t} is ${fullDate(hit)}${ev.time ? ' at ' + ev.time : ''}${ev.loc ? ', ' + ev.loc : ''}.`
	);
}

/** A slot word set after "lunch" ("do i have lunch early", "is lunch first today", "lunch at early"), which the lunch phrases above do not read. */
const STRAY_SLOT =
	/ lunch (?:(?:at|in|on|during|for|with|the|a|today|now) ){0,2}(?:early|late|first|second) /;
/** Who a question is about, when it is the one asking: a lunch said of them is a question of which lunch they have. */
const PERSONAL = new Set(
	'i im ive me my mine myself we us our ours you u ur your youre yours yall'.split(' ')
);
/** The words of a question about a lunch's hours or where it stands, as against who has it. */
const ASKS_HOURS =
	/ (?:when|whens|wen|what time|whatime|how long|long|until|till|start|starts|started|begin|begins|begun|end|ends|ended|over|done|finish|finished|left) /;
/** The verbs that put someone in a lunch ("do juniors have early lunch", "when do i go to late lunch"): a question of who, not of when. */
const LUNCH_MEMBER = / (?:have|has|had|get|gets|got|go|goes|going|eat|eats|attend|attends) /;

/**
 * "When is early lunch", "how long until the other lunch", "is it second lunch yet": about the lunch the question
 * names, from the lunch tables, whichever one the student has. Early and late lunch exist on regular and assembly
 * days only; on any other day, and for anything about the lunch but its hours, the model is asked.
 * @param {Ctx} ctx @returns {Reply|null|false|undefined} undefined: not a question about a named lunch
 */
function namedLunch(ctx) {
	const r = namedLunchText(ctx);
	return typeof r === 'string' ? ANS(r) : r;
}
/** @param {Ctx} ctx @returns {string|Reply|null|false|undefined} */
function namedLunchText(ctx) {
	const E = ctx.ents,
		now = ctx.now;
	// "How many minutes until early lunch" counts down as "how long until" does; any other "minutes" is another question.
	const s = ctx.text.replace(/ how long minutes (until|till) /g, ' how long $1 ');
	// Which lunch the student has is another question ("do I have early lunch", "which lunch am I"), and so is any
	// question of who has or goes to a lunch ("do juniors have early lunch") or turned around by a "not": the hours
	// of a lunch said bare would read as a yes. ("Has early lunch started" is not: there "has" is not who has it.)
	if (
		/ (which|slot) /.test(s) ||
		ctx.negCount ||
		// "Early lunch for 7th and 8th" names a grade, which is the grade check's to answer before any hours.
		ctx.has('grade_band') ||
		(!/^(?:has|have|had)$/.test(opener(ctx.toks)) && LUNCH_MEMBER.test(s))
	)
		return undefined;
	const own = activeLunchSlot();
	const slot = E.slot === 'other' ? (own === 'early' ? 'late' : 'early') : E.slot;
	if (!slot) return undefined;
	// A question put in the first person ("early lunch for me", "is it early lunch for me") is of which lunch the
	// student has. Only its hours are asked of a lunch that is theirs ("when is my late lunch") or is not named for
	// them ("when is my other lunch"); the hours of one that is not theirs would read as theirs.
	if (
		ctx.toks.some((t) => PERSONAL.has(t)) &&
		!(ASKS_HOURS.test(s) && (E.slot === 'other' || slot === own))
	)
		return undefined;
	if (E.days.length > 1 || E.span || E.clock !== null || E.periodKeys.some((k) => k !== 'LUNCH'))
		return false;
	// The hours below are for one ordinary day. A kind of day ("on a block day"), a break, a holiday, an event, "the
	// first day of school" or "every day" is another day, and its lunch is not in this table; a date this did not
	// read is a question it did not understand. All of them are for the model.
	if (
		E.type ||
		E.typeRef ||
		E.brk ||
		E.holiday ||
		E.title ||
		E.anchor ||
		E.unknown.length ||
		ctx.has('lastday') ||
		EVENT_CUES.some((w) => ctx.has(w)) ||
		mustHandOff(ctx)
	)
		return false;
	if (
		/ (after|before|next|where|room|who|teacher|free|miss|class|period_class|how many|minutes) /.test(
			s
		)
	)
		return false;
	// The lunch tables are this school year's: a day outside its calendar, said or only meant ("today" after it
	// ends), is refused as every other question about such a day is.
	const out = outsideCalendar(E, E.days[0] || now.today);
	if (out) return out;
	const S = stage(E.days[0] || now.today, now);
	if (S.none) return REF(noSchoolLine(S, now));
	if (!S.known) return false;
	/** @type {any} */
	const patterns = LUNCH_PATTERNS;
	const pat = Object.hasOwn(patterns, S.type) ? patterns[S.type][slot] : null;
	if (!pat?.LUNCH) return false;
	const di = disputeInfo(S);
	if (di && !isSmallGap(di)) return REF(di.text);
	const start = parseClock(pat.LUNCH[0]),
		end = parseClock(pat.LUNCH[1]);
	const name = cap(slot) + ' lunch',
		lc = slot + ' lunch';
	const m = S.isToday ? S.m : null;
	const when = onDay(S.p, now),
		tail = S.isToday ? '' : ' ' + when;
	// A day that is over has hours that were.
	const gone = isPast(S, now);
	const range = `${fmtTime(start)} to ${fmtTime(end)}`;
	const asksEnd = ASKS_END.test(s),
		asksStart = ASKS_START.test(s);
	const left = / left /.test(s);
	if (/ long /.test(s) && !/ (until|till) /.test(s) && !left)
		return `${name} ${gone ? 'was' : 'is'} ${plural(end - start, 'minute')}${tail}, ${range}.`;
	if (left) return false;
	if (/ (until|till) /.test(s)) {
		if (m === null) return `${name} is ${range} ${when}.`;
		if (asksEnd && !asksStart && m < end) return countdown(end - m, lc + ' ends', end);
		if (m < start) return countdown(start - m, lc, start);
		if (m < end) return `${name} is on now — it ends at ${fmtTime(end)}.`;
		return `${name} already ended, at ${fmtTime(end)}.`;
	}
	const past = / (has|have|did|started|begun|ended|over|done|finished) /.test(s);
	// "When is early lunch over" and "when are we done with the other lunch" ask for the time it ends, not whether it has.
	const asksTime = / (?:when|whens|what time|whatime) /.test(s);
	if (m !== null && !asksTime && (past || / (is it|now|rightnow|currently|still|yet) /.test(s))) {
		if (asksEnd && !asksStart) {
			if (m < start) return `No — ${lc} starts at ${fmtTime(start)}.`;
			if (m < end) return `No — ${lc} ends at ${fmtTime(end)}.`;
			return `Yes — ${name} already ended, at ${fmtTime(end)}.`;
		}
		if (m < start) return `Not yet — ${lc} starts at ${fmtTime(start)}.`;
		if (m < end) return `Yes — ${lc} is on now, until ${fmtTime(end)}.`;
		return past
			? `Yes — ${name} started at ${fmtTime(start)} and ended at ${fmtTime(end)}.`
			: `No — ${lc} is over; it ended at ${fmtTime(end)}.`;
	}
	// Today's lunch that has already begun or ended is said as it was, as a period is.
	const endedAt = m !== null && m >= end,
		startedAt = m !== null && m >= start;
	if (asksEnd && !asksStart)
		return `${name} ${gone || endedAt ? 'ended' : 'ends'} at ${fmtTime(end)}${endedAt ? ' today' : tail}.`;
	if (asksStart && !asksEnd)
		return `${name} ${gone || startedAt ? 'started' : 'starts'} at ${fmtTime(start)}${startedAt ? ' today' : tail}.`;
	if (endedAt) return `${name} was ${range} today.`;
	return `${name} ${gone ? 'was' : 'is'} ${range}${tail}.`;
}

/**
 * Hard predicates that run before any scoring and cannot be outvoted by it.
 * Returns a reply, null to carry on, or false to hand the question to the model.
 * @param {Ctx} ctx @returns {Reply|null|false}
 */
function gateEarly(ctx) {
	const s = ctx.text,
		E = ctx.ents,
		now = ctx.now;

	// G0 — premise injection. A compliant answer would state a wrong bell time.
	if (
		/ (pretend|assume|suppose|imagine|lets say|say that) /.test(s) &&
		(E.clock !== null || E.periodKey)
	)
		return REF(
			join2('I go off the real schedule, not a made-up one.', factLunch(ctx) || factDismissal(ctx))
		);

	// G1 — out of scope, and instruction overrides.
	// A saved class called "Robotics" is a class, not a club question.
	const own = E.cls?.name ? ' ' + E.cls.name.toLowerCase() + ' ' : '';
	for (const [re, refuse, fact, unless] of OUT_OF_SCOPE)
		if (re.test(s) && !(own && re.test(own)) && !(unless && unless(ctx))) {
			const said = refuse(s, ctx);
			return said === null ? false : REF(join2(said, fact ? fact(ctx) : ''));
		}

	// "Is first lunch before second lunch": a comparison of the two, which neither of their hours answers.
	if (
		ctx.has('earlylunch') &&
		ctx.has('latelunch') &&
		/ (before|after|than|longer|shorter|earlier|later|same) /.test(s)
	)
		return false;
	// A named lunch ("early lunch", "second lunch", "the other lunch") has its own hours, which are not the student's.
	// Of several questions, each meets this on its own: the words of the others ("school ends") are not its.
	if (E.slot && !ctx.apart) {
		const named = namedLunch(ctx);
		if (named !== undefined) return named;
		// "Do I have the other lunch": the other one than what is not said, so neither a yes nor a no is safe.
		if (E.slot === 'other') return false;
	}

	// "What days do I have chemistry": the days a class meets are a list this does not build.
	if ((E.cls?.key || E.periodKey) && / (what|which) days? (do|does|is|are|have|has|can) /.test(s))
		return false;

	// The AP exam calendar is the College Board's, and the bell tables know nothing of it.
	if (ctx.has('apexams')) return false;

	// Saturday School is an event, and "saturday" must not be read as a date here.
	if (ctx.has('saturday_school')) return saturdaySchool(ctx) || false;

	// Questions this engine cannot answer without guessing go to the model, never to a wrong answer.
	if (mustHandOff(ctx)) return false;

	// "Is it friday", "is tomorrow monday": which weekday a day is, not what kind of day Friday is.
	const wdq =
		/^ (?:is|are) (it|today|tomorrow|yesterday) (monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?: today)? $/.exec(
			s.replace(/ (?:pls|plz|please|thx|thanks|lol|rn|rightnow|hey|yo|bro) /g, ' ')
		);
	if (wdq) {
		const off = wdq[1] === 'tomorrow' ? 1 : wdq[1] === 'yesterday' ? -1 : 0;
		const d = addDays(now.today, off);
		const word = off === 1 ? 'tomorrow' : off === -1 ? 'yesterday' : 'today';
		const is = DAYNAME[weekdayOf(d.y, d.m, d.d)];
		return ANS(
			`${is.toLowerCase() === wdq[2] ? 'Yes' : 'No'} — ${word} ${off === -1 ? 'was' : 'is'} ${is}, ${mdOnly(d)}.`
		);
	}

	// The walking-between-buildings sense of "passing".
	if (ctx.has('passing_walk')) {
		const f = passingFact(ctx);
		return REF(
			(f ? 'Passing between classes is ' + f.mins + ' ' + f.when + '; ' : '') +
				"I don't know anything about where buildings are."
		);
	}

	// G2 — a holiday by name. Only the saved feed can map a name to a date.
	if (E.holiday && EVENTISH_Q.test(s)) return false; // "the veterans day assembly" is not Veterans Day
	if (E.holiday && !nextHoliday(now.today, E.holiday.re))
		return REF(
			"I can't match holiday names to dates, but I can tell you about a specific date if you give me one."
		);

	// G3 — two negations: two readings, opposite answers, a wrong bell time either way.
	if (ctx.negCount >= 2)
		return CLAR("I'm not sure which way you mean that — ask me straight and I'll check.");

	// G4 — outside the loaded calendar.
	if (E.beyond) return REF(horizonRefusal(E.beyond));

	// G5 — "next friday" is genuinely ambiguous in American usage.
	if (E.ambiguous) {
		const [a, b] = E.ambiguous;
		return CLAR(
			`Do you mean this coming ${DAYNAME[a.wd]}, ${mdOnly(a)}, or the one after, ${mdOnly(b)}?`
		);
	}
	if (E.mismatch)
		return CLAR(
			`${mdOnly(E.mismatch.day)} is a ${DAYNAME[E.mismatch.day.wd]}, not a ${DAYNAME[E.mismatch.wd]} — which day do you mean?`
		);

	// G7 — the question contradicts the grade setting.
	const claim =
		/ (9th|10th|11th|12th) (grade_band|graders?) | (freshman|freshmen|sophomores?|juniors?|seniors?) | high school /.test(
			s
		)
			? 'highSchool'
			: / (7th|8th) (grade_band|graders?) | middle (school|schoolers?) /.test(s)
				? 'middleSchool'
				: null;
	if (claim && claim !== settings.grade && !gradeInTitle(ctx)) {
		const n = nextSchool(addDays(now.today, -1));
		const L = n && inCalendar(n) ? stage(n, now).find('LUNCH') : null;
		return CLAR(
			`Your app is set to ${settings.grade === 'middleSchool' ? 'middle school' : 'high school'}, which has ${activeLunchSlot()} lunch${L ? ' at ' + fmtTime(L.start) : ''}. If that's wrong, switch the grade setting in Settings and I'll have the right slot.`
		);
	}

	// G8 — a period that doesn't exist.
	if (E.periodKey === 'PERIOD_0' && !settings.showP0) {
		const f = firstBellLine(now);
		return REF(
			"Zero period isn't in the bell schedule you're using — you can turn on Period 0 in Settings." +
				(f ? ' The first period I have is ' + f + '.' : '')
		);
	}
	if (E.periodKey && isClassKey(E.periodKey) && !periodEverExists(E.periodKey, now.today)) {
		const n = nextSchool(addDays(now.today, -1));
		// The next day's last class, when it has any (finals and the days after the calendar have none: those say what
		// every table says instead of a "Period 1" that the day does not run).
		let best = '';
		if (n) for (const x of n.real) if (isClassKey(x.key)) best = PLABELS[x.key];
		const k = +E.periodKey.slice(7),
			no = "there's no " + k + ordSuffix(k) + ' period';
		return REF(
			best
				? `Your day runs through ${best} — ${no}.`
				: cap(no) + ' — the bell schedule only goes up to ' + TOP_PERIOD + '.'
		);
	}

	// G9 — schedule types that don't exist here.
	if (ctx.has('latestart')) {
		const d = E.days[0] || now.today;
		const S = stage(d, now);
		const f = firstBell(S);
		return REF(
			'There are no late-start days in the schedule. ' +
				(S.none || !f
					? noSchoolLine(S, now)
					: inCalendar(S.p)
						? `${dayName(S.p, now)} is ${article(dayPhrase(S.label))} starting ${fmtTime(f.start)}.`
						: '')
		);
	}
	if (ctx.has('abday'))
		return CLAR('We do block odd and block even here — want me to tell you which one today is?');

	// G10 — looking backwards with forward-only helpers.
	if (
		/ (when was|since when|(?:days?|schooldays|weeks?|months?|years?|long|time|ago) since) | last dayoff /.test(
			s
		)
	) {
		// "How long since lunch", "when was the bell": a minute of today, which a count of days is not about.
		if (
			!/ (days?|schooldays|weeks?|months?|years?|dayoff|noschool|break_range|break_ambig|holiday|vacation) /.test(
				s
			)
		)
			return false;
		const o = nextOff(now.today);
		return REF(
			'I can only look ahead' + (o ? ' — your next day off is ' + fullDate(o) + '.' : '.')
		);
	}

	// G11 — two dates and no comparison word.
	if (E.days.length >= 2 && !/ (or|vs|versus|and|both|like|compared|than) /.test(s))
		return CLAR('Which day do you mean, ' + mdOnly(E.days[0]) + ' or ' + mdOnly(E.days[1]) + '?');

	// Fixed forks: one tap from an answer either way.
	if (ctx.has('break_ambig'))
		return CLAR("Do you mean the Break period today, or the next time school's off?");
	if (
		/ how many (days|schooldays) (are )?left(?: (?:rightnow|today|now|tonight))? $/.test(s) ||
		/ how many (days|schooldays) left (are there )?(?:(?:rightnow|today|now|tonight) )?$/.test(s)
	)
		return CLAR('Until your next day off, or until the last day of school?');
	if (ctx.typeConflict) {
		const f = scanType('FINALS', addDays(now.today, -1));
		const S = f ? stage(f, now) : null;
		const am = S?.find('FINALS_AM'),
			pm = S?.find('FINALS_PM');
		return ANS(
			'No — Finals Week has its own schedule' +
				(am && pm
					? ': the morning final is ' +
						`${fmtTime(am.start)} to ${fmtTime(am.end)} and the afternoon one is ${fmtTime(pm.start)} to ${fmtTime(pm.end)}.`
					: '.')
		);
	}
	return null;
}

/* ---------- B10. renderers ---------- */

/**
 * The resolved slots an intent renders from. `ref` is the day the question is
 * about; `viaType` marks "on an assembly day" (the next day of that type).
 * @typedef {{y:number,m:number,d:number,explicit:boolean,viaType:string|null,beyond:boolean}} Ref
 * @typedef {{ref:Ref, S:Stage, key:string|null, clock:number|null, brk:Brk|null, span:Span|null, type:string|null}} Slots
 */

/** "Minimum Day" stays as is; "Regular" becomes "Regular day". @param {string} label */
const dayPhrase = (label) => (/day$/i.test(label) ? label : label + ' day');
/** @param {string} type */
const typePhrase = (type) =>
	({
		MINIMUM: 'minimum day',
		ASSEMBLY: 'assembly day',
		BLOCK: 'block day',
		REGULAR: 'regular day',
		FINALS: 'finals day'
	})[type] || dayPhrase(typeName(type)).toLowerCase();
/** "today" / "on Friday" / "on an Assembly day (the next one is Friday, January 22)". @param {Slots} sl @param {Now} now */
const onRef = (sl, now) =>
	sl.ref.viaType
		? 'on ' + `${article(dayPhrase(typeName(sl.S.type)))} (the next one is ${fullDate(sl.S.p)})`
		: onDay(sl.S.p, now);
/** Lowercase "Today"/"Tomorrow" after a "Yes, " — weekday names keep their capital. @param {string} s */
const soft = (s) => (/^(Today|Tomorrow|Yesterday)\b/.test(s) ? lower1(s) : s);
/** @param {Stage} S @param {Now} now */
const isPast = (S, now) => numOf(S.p) < numOf(now.today);

/**
 * The classes a day holds, one each, in order: Period 0 when it is shown, and the "Period 2 / Assembly" blocks of a
 * middle-school assembly day as the one Period 2 they hold for the student (which block is theirs is a question
 * for their grade; that they have it is not).
 * @param {Stage} S @returns {Period[]}
 */
function classPeriods(S) {
	/** @type {Period[]} */
	const out = [];
	for (const x of S.real) {
		const key = /^PERIOD_\d_OR_/.test(x.key) ? x.key.slice(0, 8) : x.key;
		if (isClassKey(key) && !out.some((o) => o.key === key)) out.push({ ...x, key });
	}
	return out;
}
/** The classes that meet on a day, by the student's names. @param {Stage} S */
const classList = (S) => classPeriods(S).map(nameOf);
/** "class"/"classes" or "period"/"periods" for a count. @param {number} n @param {string} noun */
const countNoun = (n, noun) => (n === 1 ? noun : noun === 'class' ? 'classes' : noun + 's');

/** "8:30 AM to 3:15 PM" for a school day. @param {Stage} S */
const hours = (S) =>
	fmtTime(/** @type {Period} */ (S.first).start) +
	' to ' +
	fmtTime(/** @type {Period} */ (S.last).end);

/** "Monday is a Regular day, 8:30 AM to 3:15 PM." @param {Stage} S @param {Now} now @param {string} [subject] */
function dayLine(S, now, subject) {
	const who = subject || (isPast(S, now) ? fullDate(S.p) : dayName(S.p, now));
	return `${who} ${isPast(S, now) ? 'was' : 'is'} ${article(dayPhrase(S.label))}, ${hours(S)}.`;
}

/** Both sides evaluated, so "both" and "neither" are reachable. @param {Ctx} ctx @param {string|null} key */
function compare(ctx, key) {
	const now = ctx.now;
	const parts = ctx.ents.days.slice(0, 2).map((r) => ({ r, S: stage(r, now) }));
	if (parts.some((x) => !x.S.none && (!x.S.known || dispute(x.S)))) return null;
	/** @param {{S:Stage}} x */
	const dw = (x) =>
		x.S.isToday
			? 'today (' + DAYNAME[weekdayOf(x.S.p.y, x.S.p.m, x.S.p.d)] + ')'
			: soft(dayName(x.S.p, now));
	/** @param {{S:Stage}} x */
	const what = (x) =>
		x.S.none ? dw(x) + ' has no school' : dw(x) + ' is ' + article(dayPhrase(x.S.label));
	if (key) {
		const hit = parts.map((x) => ({ ...x, p: x.S.none ? null : x.S.find(key) }));
		const yes = hit.filter((x) => x.p),
			no = hit.filter((x) => !x.p);
		const nm = keyName(key);
		if (yes.length === 2)
			return `${nm} meets ${yes.map((x) => dw(x) + ' at ' + fmtTime(/** @type {Period} */ (x.p).start)).join(' and ')}.`;
		if (yes.length === 1)
			return `${nm} meets ${dw(yes[0])} at ${fmtTime(/** @type {Period} */ (yes[0].p).start)} — ${what(no[0])}, so it doesn't meet then.`;
		return (
			nm + " doesn't meet " + no.map(dw).join(' or ') + ' — ' + no.map(what).join(', and ') + '.'
		);
	}
	const want = ctx.ents.type;
	if (want) {
		const match = parts.filter((x) => x.S.type === want || (want === 'BLOCK' && x.S.isBlock));
		const both = parts.map(what).join(', and ') + '.';
		if (!match.length) return 'Neither — ' + both;
		if (match.length === 2) return 'Both — ' + both;
		const m0 = match[0];
		return `${cap(dw(m0))} is the ${dayPhrase(m0.S.label).toLowerCase()}${m0.S.last ? ', out at ' + fmtTime(m0.S.last.end) : ''}.`;
	}
	return parts
		.map((x) =>
			x.S.none
				? noSchoolLine(x.S, now).replace(/ Classes are back.*$/, '')
				: dayLine(x.S, now, cap(dw(x)))
		)
		.join(' ');
}

/** Does a schedule type answer to the type a question named? @param {string} t @param {string} want */
const typeMatches = (t, want) => t === want || (want === 'BLOCK' && /_ODD$|_EVEN$/.test(t));

/** "Thursday, November 5 is a Block (even) day, out at 3:13 PM." — the next day of a kind. @param {Ctx} ctx @param {string} t @returns {string|Reply|null} */
function nextTypeAnswer(ctx, t) {
	const note = unsynced(t) ? UNSYNCED_NOTE : '';
	const q = scanType(t, ctx.now.today);
	if (!q) return "I don't see another " + typePhrase(t) + ' on the calendar.' + note;
	const S = stage(q, ctx.now);
	const d = dispute(S);
	if (d) return REF(d);
	return `${fullDate(q)} is ${article(dayPhrase(S.label))}${S.last && S.known ? ', out at ' + fmtTime(S.last.end) : ''}.${note}`;
}

/** Day type, with yes/no, negation and confirm-or-correct. @param {Ctx} ctx @param {Slots} sl */
function rDayType(ctx, sl) {
	const now = ctx.now,
		S = sl.S,
		s = ctx.text;
	if (ctx.ents.days.length >= 2) return compare(ctx, null);
	const asked = ctx.ents.type
		? 'type'
		: / (dayoff|noschool) /.test(s)
			? 'off'
			: ctx.has('@yesno') && / (school|class|classes) /.test(s)
				? 'school'
				: null;
	const neg = ctx.negCount === 1;
	// "what are the minimum days this year" asks for a list; today's yes or no would answer another question.
	if (
		asked === 'type' &&
		!ctx.ents.days.length &&
		(ctx.has('pluraltype') || / (block|assembly|finals|regular) days /.test(s))
	)
		return null;
	// "What is a block" and "what is the schedule on a minimum day" ask for a definition or a schedule; the
	// yes or no about today is not an answer to either.
	if (asked === 'type' && /^(what|which|how|why)$/.test(opener(ctx.toks)) && !ctx.ents.days.length)
		return null;
	// "When is minimum day" asks for a date: the next one, not whether today is one.
	if (asked === 'type' && / when /.test(s) && !ctx.ents.days.length && !ctx.ents.span) {
		const t = /** @type {string} */ (ctx.ents.type);
		return neg ? null : t === 'ASSEMBLY' ? nextAssembly(ctx) : nextTypeAnswer(ctx, t);
	}
	if (S.none) {
		const line = noSchoolLine(S, now);
		return (ctx.tag && asked === 'off') || (neg && asked === 'school')
			? 'Right — ' + line.replace(/^There/, 'there')
			: line;
	}
	if (!S.known) return null;
	// "Is it not a block day?" flips; "tomorrow isn't a block day, right?" is confirmed or corrected.
	// "Isn't tomorrow a minimum day?", "is it false that it's a block day" and "a block day or not" can be
	// answered yes or no in two opposite senses, so they get the facts and no yes or no at all: a lead word
	// that the sentence after it contradicts is worse than none.
	const biased = ctx.toks.some((t) =>
		/^(isnt|arent|wasnt|werent|dont|doesnt|didnt|wont|cant|aint|false|untrue)$/.test(t)
	);
	// A question that asks "which" or "what" is answered with the fact, not a yes or no.
	// "Aint no school tomorrow, right" says no twice, which reads as school or as none: neither a yes nor a no.
	const plain =
		(neg && !ctx.tag && biased) ||
		(neg && ctx.has('noschool')) ||
		/ or /.test(s) ||
		WH.test(opener(ctx.toks));
	/** @param {boolean} match */
	const lead = (match) =>
		plain
			? ''
			: !neg
				? match
					? 'Yes, '
					: 'No, '
				: ctx.tag
					? match
						? 'Actually, '
						: 'Right — '
					: match
						? 'No, '
						: 'Yes, ';
	const di = disputeInfo(S);
	if (di) {
		// The hours are in doubt, so none are given; whether there is school, and sometimes which kind of day, is not.
		if (asked === 'school')
			return (
				(neg
					? isPast(S, now)
						? 'You did have school '
						: 'You do have school '
					: isPast(S, now)
						? 'Yes, there was school '
						: "Yes, there's school ") +
				onDay(S.p, now) +
				'. ' +
				di.text
			);
		if (asked !== 'type' || di.kind === 'type') return REF(di.text);
		const want = /** @type {string} */ (ctx.ents.type);
		const match = typeMatches(S.type, want);
		if (di.kind === 'scope' && typeMatches(staticTypeFor(S.p), want) !== match) return REF(di.text);
		const body = `${dayName(S.p, now)} ${isPast(S, now) ? 'was' : 'is'} ${match ? '' : 'not '}${article(typePhrase(want))}.`;
		return plain ? body : lead(match) + soft(body);
	}
	let base = dayLine(S, now);
	if ((S.isBlock || / (classes|class) /.test(s)) && !/ why /.test(s)) {
		const cl = classList(S);
		if (cl.length) base += ' You have ' + listify(cl) + '.' + blockNote(S.p, now, S.isBlock);
	}
	if (asked === 'off') {
		// "Is monday not a holiday" cannot be answered with a bare yes or no: it reads either way.
		const lead = plain
			? ''
			: neg
				? ctx.tag
					? "Right, there's school — "
					: ''
				: ctx.tag
					? "Actually, there's school — "
					: 'No, ';
		return (
			lead +
			(lead ? soft(base) : base) +
			(ctx.has('cancelled')
				? " I only have the bell schedule, so I can't see last-minute closures."
				: '')
		);
	}
	if (asked === 'type') {
		const want = /** @type {string} */ (ctx.ents.type);
		const match = typeMatches(S.type, want);
		let extra = '';
		if (!match) {
			// A "no" the built-in tables give before the school's calendar has synced may be the calendar's "yes".
			if (unsynced(want)) extra += UNSYNCED_NOTE;
			// "Is it a half day" on a finals day: not a Minimum Day, but it lets out at the same time.
			if (want === 'MINIMUM' && S.last) {
				const m = scanType('MINIMUM', addDays(now.today, -1));
				const end = m ? stage(m, now).last?.end : undefined;
				if (end !== undefined && end === S.last.end)
					extra = ` It still ends at ${fmtTime(end)}, the same as a Minimum Day.` + extra;
			}
		}
		// Without a yes or no the answer still has to say which way it went.
		return (
			(plain
				? base + (match ? '' : ` That's not ${article(typePhrase(want))}.`)
				: lead(match) + soft(base)) + extra
		);
	}
	if (asked === 'school')
		return neg || plain
			? `You do have school ${onDay(S.p, now)} — it's ${article(dayPhrase(S.label))}, ${hours(S)}.`
			: 'Yes, ' + soft(base);
	return base;
}

/** Does the student have a period (or class) on a day? The block-rotation core. @param {Ctx} ctx @param {Slots} sl */
function rHasPeriod(ctx, sl) {
	const now = ctx.now,
		key = /** @type {string} */ (sl.key);
	// "Do I have class during lunch": lunch and break are not classes, so a yes to either would be wrong.
	if (/^(LUNCH|BREAK)$/.test(key) && / (class|classes|period_class) /.test(ctx.text)) return null;
	if (ctx.ents.days.length >= 2) return compare(ctx, key);
	const every = ctx.ents.days[0]?.every;
	if (every != null && ctx.ents.span) return rEvery(ctx, key, every, ctx.ents.span);
	const S = sl.S;
	if (S.none) return noSchoolLine(S, now);
	if (!S.known) return null;
	const d = dispute(S);
	if (d) return REF(d);
	const p = S.find(key);
	const neg = ctx.negCount === 1;
	if (p) {
		const gone = S.isToday && !sl.ref.viaType && S.m !== null && S.m >= p.end;
		const body =
			nameOf(p) +
			(S.isToday && !sl.ref.viaType
				? (gone ? ' was at ' : ' is at ') + fmtTime(p.start)
				: (isPast(S, now) ? ' ran ' : ' runs ') +
					fmtTime(p.start) +
					' to ' +
					fmtTime(p.end) +
					' ' +
					onRef(sl, now));
		return (neg ? 'You do have it — ' : 'Yes, ') + body + '.' + blockNote(S.p, now, S.isBlock);
	}
	const split = splitPeriod(S, key, now);
	if (split) return split;
	if (sl.ref.viaType) return "No, there's no " + inlineName(key) + ' ' + onRef(sl, now) + '.';
	const nm = certain(nextMeetingAfter(key, S.p, now), now);
	const lead = neg ? 'Right — ' : 'No, ';
	const verb = isPast(S, now) ? 'was' : 'is';
	const until = nm ? ` until ${soft(dayName(nm.day, now))} at ${fmtTime(nm.p.start)}` : '';
	return `${lead}${soft(dayName(S.p, now))} ${verb} ${article(dayPhrase(S.label))}, so ${keyName(key)} doesn't meet${until}.${blockNote(S.p, now, S.isBlock)}${finalsNote(S, now)}`;
}

/** "Every Thursday in January" — say "every" only when every one agrees. @param {Ctx} ctx @param {string} key @param {number} wd @param {Span} span */
function rEvery(ctx, key, wd, span) {
	const days = [];
	for (let q = span.a; numOf(q) <= numOf(span.b); q = addDays(q, 1))
		if (weekdayOf(q.y, q.m, q.d) === wd && numOf(q) >= numOf(ctx.now.today)) days.push(q);
	if (!days.length || days.some((q) => !inCalendar(q))) return null;
	// A day the feed puts in doubt is in doubt in a list of them too, as it is on its own.
	for (const q of days) {
		const S = stage(q, ctx.now);
		if (S.none) continue;
		if (!S.known) return null;
		const d = dispute(S);
		if (d) return REF(d);
	}
	const meets = days.filter((q) => stage(q, ctx.now).find(key));
	const nm = keyName(key),
		wn = DAYNAME[wd];
	const note =
		blockNote(days[0], ctx.now, stage(days[0], ctx.now).isBlock) ||
		blockNote(days[days.length - 1], ctx.now, stage(days[days.length - 1], ctx.now).isBlock);
	if (meets.length === days.length)
		return (
			'Yes, ' + nm + ' meets on all ' + days.length + ' ' + wn + 's in ' + span.label + '.' + note
		);
	if (!meets.length)
		return 'No, ' + nm + " doesn't meet on any " + wn + ' in ' + span.label + '.' + note;
	const miss = days.filter((q) => !meets.includes(q));
	return `${nm} meets on ${listify(meets.map(mdOnly))}, but not ${listify(miss.map(mdOnly), 'or')}.${note}`;
}

/** The free stretches of a day: break and lunch. @param {Ctx} ctx @param {Slots} sl */
function rFree(ctx, sl) {
	const now = ctx.now;
	let S = sl.S,
		lead = '';
	if (S.none || !sl.ref.explicit) {
		if (S.none && sl.ref.explicit)
			lead = noSchoolLine(S, now).replace(/ Classes are back.*$/, '') + ' ';
		const n = S.none || isPast(S, now) ? nextSchool(S.p) : null;
		if (S.none && !n) return lead + "I don't see the next school day on the calendar.";
		// The day after the calendar's last is vouched for as a date, not as a table of bells.
		if (n && !inCalendar(n)) return REF(lead + horizonRefusal(mdOnly(n) + ', ' + n.y));
		if (n) S = stage(n, now);
	}
	if (!S.known || dispute(S)) return null;
	const free = S.real.filter((x) => x.key === 'BREAK' || x.key === 'LUNCH');
	if (!free.length)
		return (
			lead +
			`${dayName(S.p, now)} is all classes — there's no break or lunch on ${article(dayPhrase(S.label))}.`
		);
	return (
		lead +
		`${cap(onDay(S.p, now))} you're free during ${listify(free.map((x) => nameOf(x) + ' (' + fmtTime(x.start) + ')'))} — everything else is a class.`
	);
}

/**
 * What a count is counting to.
 * @typedef {{kind:'brk',brk:Brk}|{kind:'off',vague:boolean}|{kind:'type',type:string}|{kind:'day',day:Day}|{kind:'holiday',re:RegExp}|{kind:'last'}} Target
 * @param {Ctx} ctx @returns {Target|null}
 */
function countTarget(ctx) {
	const E = ctx.ents,
		s = ctx.text;
	if (E.brk) return { kind: 'brk', brk: E.brk };
	if (E.holiday) return { kind: 'holiday', re: E.holiday.re };
	if (/ summer /.test(s))
		return { kind: 'brk', brk: /** @type {Brk} */ (breakOf(summerKey(ctx.now.today))) };
	if (E.type && E.type !== 'REGULAR') return { kind: 'type', type: E.type };
	// "...left right now", "...next day off today": "now" and "today" say when it is asked, not what is counted to.
	const nowOnly = E.days.length === 1 && E.days[0].how === 'today';
	if (E.days[0] && !(nowOnly && / (dayoff|noschool|break_range|schooldays|left|next) /.test(s)))
		return { kind: 'day', day: E.days[0] };
	if (/ (dayoff|noschool) /.test(s)) return { kind: 'off', vague: false };
	if (/ break_range /.test(s)) return { kind: 'off', vague: true };
	if (/ (lastday|year|school) /.test(s)) return { kind: 'last' };
	return null;
}

/** "About 3 weeks"; under a week it is the days, not "about 0 weeks". @param {number} dd */
const weeksAway = (dd) =>
	dd < 7 ? 'Only ' + plural(dd, 'day') : 'About ' + plural(Math.round(dd / 7), 'week');

/** @param {{day:Ymd, title:string}} g */
const gradeLastDay = (g) =>
	`The school calendar lists "${g.title}" on ${fullDate(g.day)} — check with the school for your grade's last day.`;

/** Counting days, school days or weeks to something. @param {Ctx} ctx @param {'school'|'cal'|'weeks'} mode */
function rCount(ctx, mode) {
	const now = ctx.now,
		today = now.today;
	// "How many days of school have we had", "how many days into the year": the days behind us, which this does not count.
	if (/ (had|been|gone|passed|completed|attended|so far|elapsed|into|done|ended) /.test(ctx.text))
		return null;
	// "How many periods until break" counts classes: a number of days to it is not that number.
	if (
		/ many (?:more |other )?(?:periods?|period_class|classes|class) (?!days? |weeks? )/.test(
			ctx.text
		)
	)
		return null;
	const tg = countTarget(ctx);
	if (!tg) return CLAR('Until when? Give me a date, a break, or say "next day off".');
	// "How many assembly days are left until the end of the year", "how many finals days are left till summer": a kind of
	// day is what is counted, and the number of days to something is not that.
	if (
		(ctx.ents.type || ctx.has('finals') || ctx.has('dayoff')) &&
		tg.kind !== 'type' &&
		/ many (?!(?:days?|weeks?|school|schooldays) )/.test(ctx.text) &&
		/ (left|remaining|until|till) /.test(ctx.text)
	)
		return null;
	if (
		tg.kind === 'type' &&
		/ many (?!(?:days?|weeks?) )/.test(ctx.text) &&
		/ (left|remaining) /.test(ctx.text) &&
		/ (until|till|before|by) /.test(ctx.text)
	)
		return null;
	/** @param {Ymd} p */
	const sd = (p) => schoolDaysTo(today, p.y, p.m, p.d);
	if (tg.kind === 'brk') {
		const { a, b, label } = tg.brk;
		if (numOf(b) < numOf(today))
			return label + ' already happened — it ran ' + fullDate(a) + ' through ' + fullDate(b) + '.';
		if (numOf(a) <= numOf(today)) {
			const back = nextSchool(b);
			return (
				"You're on " + label + ' now' + (back ? " — you're back " + fullDate(back) + '.' : '.')
			);
		}
		const dd = dayDiff(today, a);
		if (mode === 'weeks') return `${weeksAway(dd)} — ${label} starts ${fullDate(a)}.`;
		return `${label} starts ${shortDate(a)}, ${plural(dd, 'day')} from now${mode === 'school' ? ' (' + plural(sd(a), 'school day') + ' after today).' : '.'}`;
	}
	// "How many days off are left" and "how many assembly days are left" count things; the distance to the next one is
	// not that number. Only a question that says "left" has a number this can give, for a kind of day.
	const counts =
		/ many /.test(ctx.text) && !/ (until|till|before|away|from now|next|long) /.test(ctx.text);
	if (counts && tg.kind === 'off') return null;
	if (counts && tg.kind === 'type') {
		if (!/ (left|remaining|more|still|rest) /.test(ctx.text)) return null;
		// "...left this week", "...left in february", "...left before winter break": a count inside a span or up to a
		// date, which the whole of what is left of the year does not answer.
		const E = ctx.ents;
		if (E.span || E.days.length || E.brk || E.holiday) return null;
		/** @type {Ymd[]} */
		const hits = [];
		for (let q = today; numOf(q) <= RANGE.hi; q = addDays(q, 1)) {
			const t = scheduleTypeFor(q.y, q.m, q.d);
			if (afterYear(q) || !typeMatches(t, tg.type)) continue;
			// Today is still left until its last bell has rung.
			if (sameDay(q, today)) {
				const last = stage(q, now).last;
				if (!last || now.min >= last.end) continue;
			}
			const di = disputeInfo(stage(q, ANY_DAY));
			if (di && di.kind !== 'time') return null; // a day whose kind is in doubt cannot be counted
			hits.push(q);
		}
		const note = unsynced(tg.type) ? UNSYNCED_NOTE : '';
		const noun = typePhrase(tg.type);
		if (!hits.length) return `No ${noun}s left this school year.${note}`;
		if (hits.length <= 5)
			// Dates carry commas of their own, so the list is joined with semicolons.
			return `${plural(hits.length, noun)} left this school year: ${hits
				.map(fullDate)
				.map((d, i, all) => (i && i === all.length - 1 ? 'and ' + d : d))
				.join('; ')}.${note}`;
		return `${plural(hits.length, noun)} left this school year, the next on ${fullDate(hits[0])}.${note}`;
	}
	if (tg.kind === 'off' || tg.kind === 'holiday') {
		const o = tg.kind === 'holiday' ? nextHoliday(today, tg.re) : nextOff(today);
		if (!o) return "I don't see a day off in the next few months.";
		if (mode === 'weeks') return `${weeksAway(o.days)} — your next day off is ${fullDate(o)}.`;
		const name = tg.kind === 'holiday' ? holidayLabel(o.name) + ', ' : 'Your next day off, ';
		const tail =
			mode === 'school' || (tg.kind === 'off' && tg.vague)
				? ' ' + plural(sd(addDays(o, -1)), 'school day') + ' after today.'
				: '';
		return name + fullDate(o) + ', is in ' + plural(o.days, 'day') + '.' + tail;
	}
	if (tg.kind === 'type') {
		// "The spring assembly" is one of them by name; only the feed says which, and the next one is not it.
		if (tg.type === 'ASSEMBLY' && SEASON.test(ctx.text)) {
			const a = seasonAssembly(ctx);
			if (!a) return null;
			const what = 'the ' + a.ev.t;
			const dd = dayDiff(today, a);
			if (dd < 0) return null;
			const before = lastSchoolDayBefore(a);
			if (mode === 'school')
				return `${plural(before && numOf(before) > numOf(today) ? sd(before) : 0, 'school day')} before ${what} on ${fullDate(a)}.`;
			if (mode === 'weeks') return `${weeksAway(dd)} until ${what} on ${fullDate(a)}.`;
			return plural(dd, 'day') + ' until ' + what + ' on ' + fullDate(a) + '.';
		}
		// Already in it: finals that began yesterday have not "yet to start".
		if (tg.type === 'FINALS' && !/ next /.test(ctx.text) && !afterYear(today)) {
			const here = runOfType('FINALS', today, true);
			if (here && numOf(here.a) <= numOf(today) && numOf(here.b) >= numOf(today))
				return `Finals are on now — they started ${fullDate(here.a)} and run through ${fullDate(here.b)}.`;
		}
		const note = unsynced(tg.type) ? UNSYNCED_NOTE : '';
		const q = scanType(tg.type, today, tg.type === 'FINALS');
		if (!q) return "I don't see another " + typePhrase(tg.type) + ' on the calendar.' + note;
		const dq = dispute(stage(q, now));
		if (dq) return REF(dq);
		const what = tg.type === 'FINALS' ? 'finals start' : 'the next ' + typePhrase(tg.type);
		const before = lastSchoolDayBefore(q);
		if (mode === 'school')
			return `${plural(before && numOf(before) > numOf(today) ? sd(before) : 0, 'school day')} before ${what} on ${fullDate(q)}.${note}`;
		if (mode === 'weeks')
			return `${weeksAway(dayDiff(today, q))} until ${what} on ${fullDate(q)}.${note}`;
		return plural(dayDiff(today, q), 'day') + ' until ' + what + ' on ' + fullDate(q) + '.' + note;
	}
	if (tg.kind === 'day') {
		const day = tg.day;
		if (day.num === numOf(today))
			return day.how === 'wd'
				? CLAR(
						`Today is ${fullDate(day)}. Do you mean next ${DAYNAME[day.wd]}, ${mdOnly(addDays(today, 7))}?`
					)
				: `${fullDate(day)} is today.`;
		if (day.num < numOf(today)) return 'I can only count forward — that date has already passed.';
		if (mode === 'school')
			return plural(sd(day), 'school day') + ' from tomorrow through ' + fullDate(day) + '.';
		if (mode === 'weeks') return `${weeksAway(dayDiff(today, day))} until ${fullDate(day)}.`;
		return fullDate(day) + ' is ' + plural(dayDiff(today, day), 'day') + ' from now.';
	}
	const info = lastDayInfo(today);
	if (!info)
		return REF(
			"I don't have the last day of school on my calendar yet, so I can't count down to it."
		);
	if (info === 'unsure') return null;
	if (info.kind === 'grade') return REF(gradeLastDay(info));
	const ld = info.day;
	if (info.past) return `The school year is over — the last day of school was ${fullDate(ld)}.`;
	if (mode === 'school')
		return plural(sd(ld), 'school day') + ' left — the last day of school is ' + fullDate(ld) + '.';
	return `The last day of school is ${fullDate(ld)}, ${plural(dayDiff(today, ld), 'day')} from now.`;
}

/* ---------- C. intents ---------- */

/**
 * One row of the intent table, written the way section C of the spec writes it.
 * cues: "token:weight" (4 names the intent's object and almost nothing else,
 * 3 a strong object, 2 a relation, 1 a shape word). Tokens starting with an
 * at-sign are resolved entities set by setFlags (date, period, clock, type,
 * span, brk, holiday, title, yesno, neg). veto: any of these present rules the intent out. need: at least one
 * must be present. needAll: one from every group. req: slots that must resolve.
 * bells: the answer needs that day's bell schedule. period: the asked period
 * must meet that day. nowOnly: only means something for the present moment.
 * multi: renders two dates itself. usesRef: "my next class" may fill the
 * period. boost: cues lifted 1.6x when SHOUTED. polar: the renderer reads a negation ("isn't there school"),
 * so a question with one may be answered by it; any other intent would answer "am I not late" like "am I late".
 * inYear: reads one day's table, which is only this school year's: a day outside its calendar is refused, whether
 * it is said or only meant ("today" once the year is over).
 * @typedef {{id:string, cues:string, veto?:string, need?:string, needAll?:string[], req?:string,
 *   boost?:string, bells?:boolean, period?:boolean, nowOnly?:boolean, multi?:boolean,
 *   usesRef?:boolean, polar?:boolean, inYear?:boolean, render:(ctx:Ctx, sl:Slots)=>string|Reply|null}} IntentSpec
 * @typedef {{id:string, cues:Record<string,number>, veto:string[], need:string[]|null,
 *   needAll:string[][], req:string[], boost:string[], bells?:boolean, period?:boolean,
 *   nowOnly?:boolean, multi?:boolean, usesRef?:boolean, polar?:boolean, inYear?:boolean,
 *   render:(ctx:Ctx, sl:Slots)=>string|Reply|null}} Intent
 */

/** @param {string|undefined} s */
const words = (s) => (s ? s.split(' ') : []);
/** @param {IntentSpec} d @returns {Intent} */
function compile(d) {
	return {
		...d,
		cues: dict(Object.fromEntries(words(d.cues).map((c) => [c.split(':')[0], +c.split(':')[1]]))),
		veto: words(d.veto),
		need: d.need ? words(d.need) : null,
		needAll: (d.needAll || []).map(words),
		req: words(d.req),
		boost: words(d.boost)
	};
}

/** @param {Stage} S */
const outLine = (S) =>
	"You're out for the day — school ended at " + fmtTime(/** @type {Period} */ (S.last).end) + '.';
/** ", in 45 minutes" — only when it is near enough for a countdown to help. @param {number} mins */
const soon = (mins) => (Math.round(mins) <= 90 ? ', in ' + dur(mins) : '');

/**
 * "What's next?" with nothing after the current period: school is out only once the last bell has
 * rung. Until then the current period is the last one.
 * @param {Stage} S
 */
function lastBell(S) {
	const m = /** @type {number} */ (S.m),
		l = /** @type {Period} */ (S.last);
	if (m >= l.end) return outLine(S);
	const cur = S.cur && !S.cur.passing ? S.cur : null;
	return (
		(cur ? nameOf(cur) + ' is the last thing today — ' : 'Nothing is left today — ') +
		"school's out at " +
		fmtTime(l.end) +
		soon(l.end - m) +
		'.'
	);
}
/** Before first bell, after the last one, or passing: the shared answers for "now" questions. @param {Stage} S @returns {string|null} */
function nowEdge(S) {
	const m = /** @type {number} */ (S.m),
		f = /** @type {Period} */ (S.first),
		l = /** @type {Period} */ (S.last);
	if (m < f.start)
		return `School hasn't started — ${nameOf(f)} is at ${fmtTime(f.start)}, in ${dur(f.start - m)}.`;
	if (m >= l.end) return outLine(S);
	if (S.cur?.passing && S.nxt)
		return 'Passing — ' + nameOf(S.nxt) + ' starts in ' + dur(S.nxt.start - m) + '.';
	return null;
}
/**
 * How long to a bell, in words: whole minutes (rounded up) from a minute on ("in 50 min", "in 1h 45m"), seconds only in
 * the last minute ("in 45 sec"), the way the Home countdown counts. The answer is text that stays on the screen, so a
 * seconds figure ("49:58") was stale the moment it was drawn.
 * @param {number} mins
 */
function inText(mins) {
	const c = bigCountdownParts(mins);
	return c.main + ' ' + c.tail;
}

/** " Rm 204 · Mr. Lee." @param {Period} p */
const roomTail = (p) => (roomLine(p) ? ' ' + roomLine(p) + '.' : '');
/** @param {string} key */
const roomOf = (key) => customMeta[key]?.room || '';
/** @param {string} key */
const teacherOf = (key) => customMeta[key]?.teacher || '';

/** Does the question ask when something ends, or when it begins? */
const ASKS_END = / (?:end|ended|over|done|finish|finished) /;
const ASKS_START = / (?:start|started|begin|begun) /;

/** The words of a question about which lunch the student has: "do i have early lunch", "which lunch am i", "am i early or late". */
const LUNCH_SLOT_WORDS = new Set(
	'do does i we you u have get got go am are is which what time slot lunch earlylunch latelunch otherlunch early late or and vs versus the a my our this year today on in pls please plz'.split(
		' '
	)
);
/** The words that make "how many classes do I have today" a count of the whole day. */
const WHOLE_DAY = new Set(
	'how many periods period_class classes class do does we i you u have has got are is there today tomorrow yesterday on a the my our in of day school'.split(
		' '
	)
);
/**
 * Is a count question made of nothing but the plain words (and the day it is about)? Anything else in it ("still",
 * "to go", "after this", "over", "next", "yet") scopes the count to part of the day.
 * @param {string[]} toks
 */
const wholeDayCount = (toks) =>
	toks.every(
		(t, i) =>
			WHOLE_DAY.has(t) ||
			WD[t] !== undefined ||
			MO[t] !== undefined ||
			/^\d{1,2}(?:st|nd|rd|th)?$|^\d{1,2}\/\d{1,2}(?:\/\d{2,4})?$/.test(t) ||
			(/^(next|this|coming)$/.test(t) && WD[toks[i + 1]] !== undefined)
	);

/** The real period right after one, and right before one. @param {Stage} S @param {Period} a */
const periodAfter = (S, a) => S.real.find((x) => x.start >= a.end);
/** @param {Stage} S @param {Period} a */
const periodBefore = (S, a) => S.real.filter((x) => x.end <= a.start).pop();
/** "Lunch is first today, at 8:30 AM." and "Lunch is the last thing today": nothing comes before or after it. @param {Period} a @param {string} tail */
const firstLine = (a, tail) =>
	nameOf(a) + ' is first' + (tail || ' today') + ', at ' + fmtTime(a.start) + '.';
/** @param {Period} a @param {string} tail */
const lastLine = (a, tail) =>
	`${nameOf(a)} is the last thing${tail || ' today'} — school's out at ${fmtTime(a.end)}.`;
/** What may follow "after" or "before" with nothing left for it to be about: a day, a "now", "again", or the "what" asked for. */
const TRAILING = new Set(
	'today tomorrow yesterday monday tuesday wednesday thursday friday saturday sunday on rightnow now again anyway usually normally always though tho what which period_class class period please pls plz'.split(
		' '
	)
);
/**
 * "What period is lunch after", "which class is chem before", "lunch is after what": the period comes before the word
 * and nothing named comes after it, so the period is its subject and what is asked for is on the other side of it. "What
 * is after lunch" asks for the one that follows, and a period the clause before it named ("...and whats after") is not
 * one this clause names.
 * @param {Ctx} ctx
 */
function stranded(ctx) {
	if (!(ctx.ents.periodKey || ctx.ents.cls?.key)) return false;
	const t = ctx.toks;
	let j = t.length - 1;
	while (j >= 0 && !/^(after|before)$/.test(t[j])) j--;
	return j >= 0 && t.slice(j + 1).every((w) => TRAILING.has(w));
}
/** Two periods named at once ("chem after lunch"): which one the word is about is not read. @param {Ents} E */
const twoKeys = (E) =>
	E.periodKeys.length > 1 || (!!E.cls?.key && !!E.periodKey && E.cls.key !== E.periodKey);

/** @type {IntentSpec[]} */
const SPECS = [
	{
		id: 'now.next',
		cues: 'next:4 nextbell:5 after:2 upcoming:2 what:1 bellq:0',
		veto: '@period @date @span @type @brk @holiday dayoff noschool break_range period_span where room who teacher nextclass nextschoolday year lastday finals week month school day days event events calendar',
		bells: true,
		nowOnly: true,
		render(ctx, { S }) {
			const nx = S.nxt;
			if (!nx) return lastBell(S);
			const here = minutesOfDay(ctx.now.p);
			// "The bell" mid-class: the end of the class rings one too, and it comes before the next period starts.
			// Say both times and call neither "the bell", since which of them rings is not in the tables.
			const cur = S.cur;
			if (ctx.has('bellq') && cur && !cur.passing && cur.end < nx.start) {
				return `${nameOf(cur)} ends at ${fmtTime(cur.end)}, in ${inText(cur.end - here)}; ${nameOf(nx)} starts at ${fmtTime(nx.start)}.${roomTail(nx)}`;
			}
			return `${nameOf(nx)} at ${fmtTime(nx.start)}, in ${inText(nx.start - here)}.${roomTail(nx)}`;
		}
	},
	{
		id: 'now.next_class',
		cues: 'nextclass:4 what:1 when:1',
		veto: 'where room who teacher @date',
		bells: true,
		nowOnly: true,
		render(ctx, { S }) {
			const m = /** @type {number} */ (S.m);
			const nx = S.real.find((x) => x.start > m && !/^(BREAK|LUNCH)$/.test(x.key));
			return nx ? nameOf(nx) + ' at ' + fmtTime(nx.start) + '.' + roomTail(nx) : lastBell(S);
		}
	},
	{
		id: 'now.current',
		cues: 'period_class:3 rightnow:5 current:4 this:2 now:2 what:1 have:1 class:1',
		veto: 'next nextclass @date @period @type left longer late passing_field where room who teacher until end start week month schedule',
		bells: true,
		nowOnly: true,
		render(ctx, { S }) {
			const edge = nowEdge(S);
			if (edge) return edge;
			const c = /** @type {Period} */ (S.cur);
			return nameOf(c) + ' until ' + fmtTime(c.end) + '.' + roomTail(c);
		}
	},
	{
		id: 'now.left',
		cues: 'left:3 longer:3 how:1 long:2 time:1',
		veto: 'break_range @date @period @brk @type dayoff noschool schooldays days weeks year lastday passing_field until dismissal',
		need: 'left longer',
		bells: true,
		nowOnly: true,
		render(ctx, { S }) {
			const edge = nowEdge(S);
			if (edge) return edge;
			const c = /** @type {Period} */ (S.cur);
			return plural(c.end - /** @type {number} */ (S.m), 'minute') + ' left in ' + nameOf(c) + '.';
		}
	},
	{
		id: 'now.late',
		cues: 'late:4 am:1',
		// "Am I late" asks; "i'm late, when is first period" has a question of its own.
		veto: 'lunch earlylunch latelunch until start @date minimumday early when what where who how which can could next',
		bells: true,
		nowOnly: true,
		render(ctx, { S }) {
			const m = /** @type {number} */ (S.m),
				c = S.cur,
				f = /** @type {Period} */ (S.first);
			if (m < f.start)
				return 'No — first bell is ' + fmtTime(f.start) + ', in ' + dur(f.start - m) + '.';
			if (!c) return outLine(S);
			if (!c.passing && !/^(BREAK|LUNCH)$/.test(c.key))
				return m <= c.start
					? 'No — ' + nameOf(c) + ' is just starting.'
					: 'Yes — ' + nameOf(c) + ' started ' + dur(m - c.start) + ' ago.';
			const nx = S.nxt;
			return nx
				? `No, you've got ${dur(nx.start - m)} — ${nameOf(nx)} starts at ${fmtTime(nx.start)}.`
				: outLine(S);
		}
	},
	{
		id: 'now.passing',
		cues: 'passing_field:4 is:1',
		veto: 'passing_walk long how minutes @date passing_when',
		bells: true,
		nowOnly: true,
		render(ctx, { S }) {
			const c = S.cur;
			if (c?.passing && S.nxt)
				return 'Yes — ' + nameOf(S.nxt) + ' starts at ' + fmtTime(S.nxt.start) + '.';
			if (c) return "No, you're in " + nameOf(c) + ' until ' + fmtTime(c.end) + '.';
			return 'No — ' + lower1(nowEdge(S) || outLine(S));
		}
	},
	{
		id: 'now.until_first',
		cues: 'until:2 school:2 first:2 start:2 bell:1 how:1 long:1',
		need: 'until how long',
		// "How long until it starts" names no school; "until next" is the next bell, not first bell.
		needAll: ['until how long', 'school first bell day'],
		veto: 'not @date @period @brk @type @holiday schooldays dayoff noschool dismissal end many break_range summer winter spring fall days weeks next nextclass school_done school_length',
		bells: true,
		nowOnly: true,
		render(ctx, { S }) {
			const m = /** @type {number} */ (S.m),
				f = /** @type {Period} */ (S.first);
			if (m < f.start) return countdown(f.start - m, nameOf(f), f.start);
			if (S.cur && !S.cur.passing)
				return "School already started — you're in " + nameOf(S.cur) + '.';
			return nowEdge(S) || 'School already started.';
		}
	},
	{
		id: 'day.dismissal',
		cues: 'dismissal:4 end:2 out:2 school:2 time:1',
		veto: 'until how long break_range @brk year lastday @period left not school_done start begin',
		req: 'dateOrType',
		bells: true,
		multi: true,
		render(ctx, sl) {
			const now = ctx.now;
			if (ctx.ents.days.length >= 2) {
				const parts = ctx.ents.days.slice(0, 2).map((d) => stage(d, now));
				if (parts.some((S) => !S.none && (!S.known || dispute(S)))) return null;
				const lines = parts.map((S) =>
					S.none
						? noSchoolLine(S, now).replace(/ Classes are back.*$/, '')
						: `School gets out at ${fmtTime(/** @type {Period} */ (S.last).end)} ${onDay(S.p, now)}.`
				);
				if (parts.every((S) => S.none)) {
					const n = nextSchool(parts[1].p);
					// The day after the calendar's last is named, but its bells are next year's: no time is stated.
					if (n)
						lines.push(
							'The next school day is ' +
								fullDate(n) +
								(inCalendar(n) ? ', out at ' + fmtTime(n.dayEnd) : '') +
								'.'
						);
				}
				return lines.join(' ');
			}
			const S = sl.S,
				end = fmtTime(/** @type {Period} */ (S.last).end);
			return `School ${isPast(S, now) ? 'got' : 'gets'} out at ${end} ${onRef(sl, now)}.`;
		}
	},
	{
		id: 'day.countdown_out',
		needAll: ['dismissal end out', 'until how long left'],
		cues: 'dismissal:3 until:2 how:1 long:1 end:1 school:1',
		veto: '@date @brk break_range year lastday @period many summer days weeks school_done',
		bells: true,
		nowOnly: true,
		render(ctx, { S }) {
			const m = /** @type {number} */ (S.m),
				l = /** @type {Period} */ (S.last);
			return m < l.end ? countdown(l.end - m, "school's out", l.end) : outLine(S);
		}
	},
	{
		id: 'day.over',
		cues: 'school_done:5',
		veto: '@date @span',
		bells: true,
		nowOnly: true,
		render(ctx, { S }) {
			// "Is school out on a minimum day" asks about that kind of day, not about this minute.
			if (ctx.ents.type) return null;
			const m = /** @type {number} */ (S.m),
				f = /** @type {Period} */ (S.first),
				l = /** @type {Period} */ (S.last);
			if (m >= l.end) return 'Yes — school ended at ' + fmtTime(l.end) + '.';
			if (m < f.start) return "No — school hasn't started yet. It ends at " + fmtTime(l.end) + '.';
			return 'No — school ends at ' + fmtTime(l.end) + soon(l.end - m) + '.';
		}
	},
	{
		id: 'day.started',
		cues: 'school_started:5',
		veto: '@date @span',
		bells: true,
		nowOnly: true,
		render(ctx, { S }) {
			// "When did school start this year": the first day of the school year, which the tables do not hold.
			if (/ (year|semester|quarter) /.test(ctx.text)) return null;
			const m = /** @type {number} */ (S.m),
				f = /** @type {Period} */ (S.first);
			if (m < f.start)
				return 'Not yet — first bell is ' + fmtTime(f.start) + ', in ' + dur(f.start - m) + '.';
			// "When did school start" asks for the time, and a "yes" to it would answer another question.
			return / (when|what time) /.test(ctx.text)
				? 'School started at ' + fmtTime(f.start) + ' today.'
				: 'Yes — school started at ' + fmtTime(f.start) + '.';
		}
	},
	{
		id: 'period.first_named',
		cues: 'first_named:8',
		veto: 'room teacher where who',
		req: 'period dateOrToday',
		bells: true,
		render(ctx, sl) {
			// "The first class after lunch" is the class that follows something, not whether one is the day's first, and "what
			// is chem first class" asks no yes or no that "No — your first class is..." could answer.
			if (/ (after|before) /.test(ctx.text) || !ctx.has('@yesno')) return null;
			const S = sl.S;
			const first = S.real.find((x) => isClassKey(x.key));
			if (!first) return null;
			const when = onDay(S.p, ctx.now);
			return first.key === sl.key
				? `Yes — ${nameOf(first)} is your first class ${when}, at ${fmtTime(first.start)}.`
				: `No — your first class ${when} is ${nameOf(first)}, at ${fmtTime(first.start)}.`;
		}
	},
	{
		id: 'day.length',
		cues: 'school_length:5',
		req: 'dateOrToday',
		bells: true,
		render(ctx, sl) {
			const S = sl.S,
				t = /** @type {Period} */ (S.last).end - /** @type {Period} */ (S.first).start;
			const mm = t % 60;
			return `School ${isPast(S, ctx.now) ? 'ran' : 'runs'} ${hours(S)} ${onRef(sl, ctx.now)} — ${plural(Math.floor(t / 60), 'hour')}${mm ? ' ' + plural(mm, 'minute') : ''}.`;
		}
	},
	{
		id: 'day.count_periods',
		inYear: true,
		cues: 'many:3 periods:3 classes:3 have:1 are:1 there:1',
		needAll: ['many', 'periods classes'],
		veto: '@period @clock @type @span @brk until left more longer minutes minute hours long schooldays days weeks year lastday dayoff noschool break_range schedule',
		req: 'dateOrToday',
		render(ctx, sl) {
			const S = sl.S,
				now = ctx.now;
			// "How many classes have I had today": the ones behind us, which this does not count.
			if (/ (had|so far|already|done|ended|missed|attended|been|finished) /.test(ctx.text))
				return null;
			// Only the plain question is the whole day's number: "still", "to go", "after this", "over" or "next" asks
			// for a part of it, and the total would answer another question.
			if (!wholeDayCount(ctx.toks)) return null;
			if (sl.ref.beyond) return REF(horizonRefusal(mdOnly(S.p) + ', ' + S.p.y));
			if (S.none) return noSchoolLine(S, now);
			if (!S.known) return null;
			const cl = classList(S);
			// Finals and the like have no numbered classes to count.
			if (!cl.length) return null;
			const noun = ctx.has('classes') ? ['class', 'classes'] : ['period', 'periods'];
			return `You ${isPast(S, now) ? 'had' : 'have'} ${cl.length} ${noun[cl.length === 1 ? 0 : 1]} ${onDay(S.p, now)}: ${listify(cl)}.`;
		}
	},
	{
		id: 'day.period_list',
		inYear: true,
		cues: 'period_list:9',
		req: 'dateOrToday',
		bells: true,
		render(ctx, { S }) {
			const items = S.real.map((x) => `${nameOf(x)} ${fmtTime(x.start)} to ${fmtTime(x.end)}`);
			if (!items.length) return null;
			return `${dayName(S.p, ctx.now)} is ${article(dayPhrase(S.label))}: ${items.join('; ')}.`;
		}
	},
	{
		id: 'cal.week_summary',
		cues: 'week_summary:9',
		veto: '@date @type @period @clock @brk @holiday',
		render(ctx) {
			const sp = ctx.ents.span;
			if (!sp || sp.kind !== 'week') return null;
			const now = ctx.now;
			// A weekend makes "this week" the one that ended or the one coming: it is not one of them to describe.
			if (sp.label === 'this week' && isWeekend(now.today)) return null;
			/** @type {string[]} */
			const items = [];
			let unsynced_ = false,
				begun = false;
			for (let q = sp.a, i = 0; i < 5; i++, q = addDays(q, 1)) {
				if (numOf(q) < numOf(now.today)) {
					begun = true;
					continue;
				}
				if (!inCalendar(q) || afterYear(q)) return null;
				const S = stage(q, now);
				const wd = DAYNAME[weekdayOf(q.y, q.m, q.d)].slice(0, 3);
				if (S.none) {
					items.push(wd + ' no school');
					continue;
				}
				if (!S.known) return null;
				// A day whose bells are in doubt is named as such, not given a kind it may not have.
				if (disputeInfo(S)) {
					items.push(wd + ' (check with the school: the calendar and the bell schedule disagree)');
					continue;
				}
				items.push(wd + ' ' + typeName(S.type));
				if (unsynced(S.type)) unsynced_ = true;
			}
			if (!items.length) return null;
			// A week that has begun lists only the days left in it, and is called that.
			return `${cap(begun ? 'the rest of ' + sp.label : sp.label)}: ${items.join(', ')}.${unsynced_ ? UNSYNCED_NOTE : ''}`;
		}
	},
	{
		id: 'day.week_school',
		cues: 'school:2 there:1 have:1 is:1 @week:3',
		needAll: ['school', '@week'],
		veto: '@period @clock @type @date @brk @holiday @neg dayoff noschool break_range lunch dismissal end start first bell many schooldays days weeks minimumday longer left until',
		req: 'span',
		render(ctx, { span }) {
			const sp = /** @type {Span} */ (span);
			if (sp.kind !== 'week' || ctx.ents.days.length) return null;
			const wk = weekPresence(sp, ctx);
			return wk ? ANS(wk) : null;
		}
	},
	{
		id: 'day.count_left',
		inYear: true,
		cues: 'many:3 periods:3 classes:3 left:3 more:2 have:1',
		needAll: ['many', 'periods classes', 'left more'],
		veto: '@period @clock @type @span @brk @date until longer minutes minute hours long schooldays days weeks year lastday dayoff noschool break_range schedule had',
		req: 'dateOrToday',
		bells: true,
		nowOnly: true,
		render(ctx, { S }) {
			const m = /** @type {number} */ (S.m);
			// Which of two "Period 2 / Assembly" blocks is the student's is not known, so what is still to come is not either.
			if (S.real.some((x) => /_OR_/.test(x.key))) return null;
			const all = classPeriods(S);
			if (!all.length) return null;
			const noun = ctx.has('classes') ? 'class' : 'period';
			const cur = S.cur && !S.cur.passing ? all.find((x) => x.key === S.cur?.key) : null;
			const ahead = all.filter((x) => x.start > m);
			const at = (/** @type {Period} */ x) => nameOf(x) + ' at ' + fmtTime(x.start);
			if (!cur && !ahead.length)
				return m >= /** @type {Period} */ (S.last).end ? outLine(S) : `No ${noun}s left today.`;
			if (cur && !ahead.length)
				return `${nameOf(cur)} is your last ${noun} today — it ends at ${fmtTime(cur.end)}.`;
			if (cur)
				return `${ahead.length} more ${countNoun(ahead.length, noun)} after ${nameOf(cur)}, which is on now: ${listify(ahead.map(at))}.`;
			// Before the first one, all of them are still to come.
			return `${ahead.length} ${countNoun(ahead.length, noun)} left today: ${listify(ahead.map(at))}.`;
		}
	},
	{
		id: 'day.count_by_lunch',
		inYear: true,
		cues: 'many:3 periods:3 classes:3 lunch:2',
		needAll: ['many', 'periods classes', 'lunch'],
		veto: '@clock @type @span @brk until left more longer minutes minute hours long schooldays days weeks year lastday dayoff noschool break_range schedule had',
		req: 'dateOrToday',
		bells: true,
		render(ctx, sl) {
			const S = sl.S,
				now = ctx.now;
			const side = / after lunch /.test(ctx.text)
				? 'after'
				: / before lunch /.test(ctx.text)
					? 'before'
					: '';
			// A "Period 2 / Assembly" block is the student's in one of its two places, which would put it on either side.
			if (!side || S.real.some((x) => /_OR_/.test(x.key))) return null;
			const L = S.find('LUNCH');
			if (!L) return null;
			const hits = classPeriods(S).filter((x) =>
				side === 'after' ? x.start >= L.end : x.end <= L.start
			);
			const noun = ctx.has('classes') ? 'class' : 'period';
			if (!hits.length) return `No ${countNoun(2, noun)} ${side} lunch ${onDay(S.p, now)}.`;
			return `${isPast(S, now) ? 'You had' : 'You have'} ${hits.length} ${countNoun(hits.length, noun)} ${side} lunch ${onDay(S.p, now)}: ${listify(hits.map(nameOf))}.`;
		}
	},
	{
		id: 'period.last',
		cues: 'last_class:5',
		veto: 'where room who teacher teaching teaches',
		req: 'dateOrToday',
		bells: true,
		render(ctx, { S }) {
			const cl = S.real.filter((x) => isClassKey(x.key) && x.key !== 'PERIOD_0');
			const c = cl[cl.length - 1];
			if (!c) return null;
			const gone = isPast(S, ctx.now) || (S.m !== null && S.m >= c.end);
			return `${nameOf(c)} ${gone ? 'was' : 'is'} your last class ${onDay(S.p, ctx.now)} — ${fmtTime(c.start)} to ${fmtTime(c.end)}.`;
		}
	},
	{
		id: 'period.is_now',
		cues: 'is_now:5',
		veto: '@date @span @type',
		req: 'period',
		bells: true,
		period: true,
		nowOnly: true,
		render(ctx, sl) {
			const S = sl.S,
				key = /** @type {string} */ (sl.key),
				p = /** @type {Period} */ (S.find(key));
			const m = /** @type {number} */ (S.m);
			if (m < p.start)
				return 'Not yet — ' + inlineName(key) + ' starts at ' + fmtTime(p.start) + '.';
			if (m < p.end)
				return 'Yes — ' + inlineName(key) + ' is on now, until ' + fmtTime(p.end) + '.';
			return 'No — ' + inlineName(key) + ' is over; it ended at ' + fmtTime(p.end) + '.';
		}
	},
	{
		id: 'period.passing_when',
		cues: 'passing_when:6',
		veto: '@date',
		bells: true,
		nowOnly: true,
		render(ctx, { S }) {
			const m = /** @type {number} */ (S.m);
			const nx = S.periods.find((x) => x.passing && x.end > m);
			if (!nx)
				return m >= /** @type {Period} */ (S.last).end
					? outLine(S)
					: 'No more passing periods today — school ends at ' +
							fmtTime(/** @type {Period} */ (S.last).end) +
							'.';
			return m >= nx.start
				? `Passing time is on now, until ${fmtTime(nx.end)}.`
				: `The next passing period is ${fmtTime(nx.start)} to ${fmtTime(nx.end)}.`;
		}
	},
	{
		id: 'day.type',
		cues: 'schedule:4 block:3 minimumday:4 regular:2 noschool:3 dayoff:3 school:2 classes:2 is:1 there:1 what:1 have:1 day:1 @date:2 @type:1',
		veto: '@period @clock grade_mark free_cost lastday blockswitch next look shape how start begin end dismissal until first weekday @holiday odd even parity school_done school_length last_class is_now passing_when assembly_event happening anything events event calendar',
		req: 'dateOrToday',
		polar: true,
		render: rDayType
	},
	{
		id: 'day.summary',
		cues: '@date:3 and:1 about:1 what:1',
		need: 'and about',
		veto: '@period @clock time end start dismissal school schedule lunch break_period advisory class period_class have do block odd even minimumday noschool dayoff when',
		req: 'date',
		render(ctx, { S }) {
			if (S.none) return noSchoolLine(S, ctx.now);
			if (!S.known) return null;
			const d = dispute(S);
			return d ? REF(d) : dayLine(S, ctx.now, fullDate(S.p));
		}
	},
	{
		id: 'day.parity',
		cues: 'odd:3 even:3 parity:3 day:1',
		req: 'dateOrToday',
		render(ctx, { S }) {
			const now = ctx.now;
			if (ctx.ents.days.length >= 2) return compare(ctx, null);
			if (S.none) return noSchoolLine(S, now);
			const why = / why /.test(ctx.text)
				? " I don't know why the schedule was set up that way."
				: '';
			if (!S.parity)
				return `${dayName(S.p, now)} ${isPast(S, now) ? "wasn't" : "isn't"} a block day — it's ${article(dayPhrase(S.label))}.${why}`;
			return `${cap(S.parity)} block ${onDay(S.p, now)} — it's ${article(dayPhrase(S.label))}.${blockNote(S.p, now, S.isBlock)}${why}`;
		}
	},
	{
		id: 'day.first',
		cues: 'first:3 bell:3 start:2 begin:2 school:2 class:1',
		veto: 'not @brk break_range back until how long @period lunch finals dayoff blockswitch after later where room who teacher teaching teaches school_done did has',
		req: 'dateOrType',
		bells: true,
		render(ctx, sl) {
			// The first bell is when the day starts: a question about something ending or being over is not about it.
			if (ASKS_END.test(ctx.text)) return null;
			const S = sl.S,
				f = /** @type {Period} */ (S.first),
				when = onRef(sl, ctx.now);
			const gone = isPast(S, ctx.now) && !sl.ref.viaType;
			if (/ class /.test(ctx.text))
				return nameOf(f) + (gone ? ' was at ' : ' at ') + fmtTime(f.start) + ' ' + when + '.';
			return 'First bell ' + (gone ? 'was ' : 'is ') + fmtTime(f.start) + ' ' + when + '.';
		}
	},
	{
		id: 'day.shape',
		cues: 'look:3 like:1 shape:3 schedule:1 list:2 whole:1',
		need: 'look shape list whole',
		req: 'dateOrType',
		bells: true,
		render(ctx, sl) {
			const S = sl.S;
			const items = S.real.map((x) => nameOf(x) + ' at ' + fmtTime(x.start));
			const head = sl.ref.viaType
				? 'On ' + article(dayPhrase(S.label)) + ' (the next one is ' + fullDate(S.p) + ')'
				: cap(onDay(S.p, ctx.now)) + ', ' + article(dayPhrase(S.label));
			return `${head}: ${items.join(', ')}; out at ${fmtTime(/** @type {Period} */ (S.last).end)}.`;
		}
	},
	{
		id: 'day.first_bell_variance',
		polar: true,
		cues: 'not:3 start:2 bell:2 @clock:2 school:1 later:2 different:2',
		need: 'not later different',
		// "when does school NOT END" is not about when it starts.
		needAll: ['not later different', 'start bell first begin'],
		boost: 'not',
		render() {
			if (settings.showP0) return null; // Period 0 starts at different times; let the model explain
			/** @type {Record<string, Record<string, [string,string]>>} */
			const maps = /** @type {any} */ (SCHEDULE.gradeLevels)[settings.grade];
			const firsts = new Set(
				Object.values(maps).map((mp) =>
					Math.min(
						...Object.entries(mp)
							.filter(([k]) => k !== 'PERIOD_0')
							.map(([, v]) => parseClock(v[0]))
					)
				)
			);
			if (firsts.size !== 1) return null;
			return `Every school day starts at ${fmtTime([...firsts][0])} — there's no day that starts later.`;
		}
	},
	{
		id: 'day.weekday',
		cues: 'weekday:4 day:1',
		req: 'dateOrToday',
		render(ctx, { S, ref }) {
			const now = ctx.now,
				was = isPast(S, now) ? ' was' : ' is';
			// "What day of the week is it" names no date: it means today.
			if (!ref.explicit) return 'Today is ' + fullDate(S.p) + '.';
			const head = mdOnly(S.p) + was + ' a ' + DAYNAME[weekdayOf(S.p.y, S.p.m, S.p.d)];
			if (S.none) return head + ' — no school.';
			if (!S.known || dispute(S)) return head + '.';
			return `${head}, ${article(dayPhrase(S.label))}, out at ${fmtTime(/** @type {Period} */ (S.last).end)}.`;
		}
	},
	{
		id: 'period.time',
		cues: 'when:2 time:2 start:2 end:2 begin:2 period_class:2 class:2 lunch:3 advisory:3 break_period:3 what:1 have:1 @period:2',
		usesRef: true,
		veto: '@yesno @neg school until how did has yet started ended done where room who teacher teaching after before not miss @clock free_slot earlylunch latelunch early late which look homecoming graduation game assembly_event is_now school_done last_class passing_when school_length',
		req: 'period dateOrType',
		bells: true,
		period: true,
		render(ctx, sl) {
			const S = sl.S,
				key = /** @type {string} */ (sl.key),
				p = /** @type {Period} */ (S.find(key));
			const name = nameOf(p),
				s = ctx.text;
			const m = S.isToday && !sl.ref.viaType ? S.m : null;
			const tail = S.isToday && !sl.ref.viaType ? '' : ' ' + onRef(sl, ctx.now);
			// Asked after the fact: say it is over rather than naming a time as if it were coming.
			if (m !== null && / (end|over|finish) /.test(s) && !/ (start|begin) /.test(s) && m >= p.end)
				return name + ' ended at ' + fmtTime(p.end) + ' today.';
			if (m !== null && / (start|begin) /.test(s) && !/ (end|over|finish) /.test(s) && m >= p.start)
				return name + ' started at ' + fmtTime(p.start) + ' today.';
			// A day that is over has bells that were.
			const gone = isPast(S, ctx.now) && !sl.ref.viaType;
			if (/ (end|over|finish) /.test(s) && !/ (start|begin) /.test(s))
				return name + (gone ? ' ended at ' : ' ends at ') + fmtTime(p.end) + tail + '.';
			if (/ (start|begin) /.test(s) && !/ (end|over|finish) /.test(s))
				return name + (gone ? ' started at ' : ' starts at ') + fmtTime(p.start) + tail + '.';
			const past = m !== null && m >= p.end;
			const verb =
				past || gone ? ' was ' : /^(LUNCH|BREAK|ADVISORY|ASSEMBLY)$/.test(key) ? ' is ' : ' runs ';
			return (
				name + verb + fmtTime(p.start) + ' to ' + fmtTime(p.end) + (past ? ' today' : tail) + '.'
			);
		}
	},
	{
		id: 'period.number',
		cues: 'period_number:12',
		req: 'period',
		render(ctx, { key }) {
			const k = /** @type {string} */ (key);
			// Without a class name of their own it would say "Period 4 is Period 4".
			return isClassKey(k) && PLABELS[k] && customNames[k]
				? `${keyName(k)} is ${PLABELS[k]}.`
				: null;
		}
	},
	{
		id: 'period.exists',
		cues: 'do:2 does:1 have:3 period_class:2 class:3 is:1 there:1 @period:1',
		veto: 'what which when time how long over done started ended yet period_span grade_mark homework who teacher teaching room where earlylunch latelunch @clock free_slot homecoming graduation prom game assembly_event is_now school_done last_class passing_when',
		req: 'period dateOrType',
		polar: true,
		render: rHasPeriod
	},
	{
		id: 'period.after',
		cues: 'after:3 next:2',
		// "How many more classes after lunch" is a count, and one class is not the number.
		veto: 'period_span @brk break_range school dismissal many',
		req: 'period',
		bells: true,
		period: true,
		render(ctx, sl) {
			const S = sl.S,
				a = /** @type {Period} */ (S.find(/** @type {string} */ (sl.key)));
			if (twoKeys(ctx.ents)) return null;
			const tail = S.isToday ? '' : ' ' + onDay(S.p, ctx.now);
			// "What period is lunch after": the word is left at the end, so it asks what the period comes after.
			if (stranded(ctx)) {
				const pv = periodBefore(S, a);
				if (!pv) return firstLine(a, tail);
				return `${nameOf(a)} comes right after ${nameOf(pv)} (${fmtTime(pv.start)} to ${fmtTime(pv.end)})${tail}.`;
			}
			const nx = periodAfter(S, a);
			if (!nx) return lastLine(a, tail);
			const room = / where /.test(ctx.text) && roomOf(nx.key) ? ', in ' + roomOf(nx.key) : '';
			return nameOf(nx) + ' at ' + fmtTime(nx.start) + tail + room + '.';
		}
	},
	{
		id: 'period.before',
		cues: 'before:3',
		// "How many more classes after lunch" is a count, and one class is not the number.
		veto: 'period_span @brk break_range school dismissal many',
		req: 'period',
		bells: true,
		period: true,
		render(ctx, sl) {
			const S = sl.S,
				a = /** @type {Period} */ (S.find(/** @type {string} */ (sl.key)));
			if (twoKeys(ctx.ents)) return null;
			const tail = S.isToday ? '' : ' ' + onDay(S.p, ctx.now);
			// "What period is lunch before": the word is left at the end, so it asks what the period comes before.
			if (stranded(ctx)) {
				const nx = periodAfter(S, a);
				if (!nx) return lastLine(a, tail);
				return `${nameOf(a)} comes right before ${nameOf(nx)} (${fmtTime(nx.start)} to ${fmtTime(nx.end)})${tail}.`;
			}
			const pv = periodBefore(S, a);
			if (!pv) return firstLine(a, tail);
			return nameOf(pv) + ' at ' + fmtTime(pv.start) + tail + '.';
		}
	},
	{
		id: 'period.room',
		usesRef: true,
		cues: 'room:4 where:3',
		veto: 'passing_walk free_cost after before who teacher',
		req: 'period',
		render(ctx, { key }) {
			const k = /** @type {string} */ (key);
			return roomOf(k)
				? keyName(k) + ' is in ' + roomOf(k) + '.'
				: "You haven't saved a room for " + keyName(k) + '.';
		}
	},
	{
		id: 'period.teacher',
		usesRef: true,
		cues: 'who:3 teacher:3 teaching:3 teaches:3',
		veto: 'email absent',
		req: 'period',
		render(ctx, { key }) {
			const k = /** @type {string} */ (key);
			return teacherOf(k)
				? teacherOf(k) + ' teaches ' + keyName(k) + '.'
				: "You haven't saved a teacher for " + keyName(k) + ' — you can add one in Settings.';
		}
	},
	{
		id: 'period.state',
		cues: 'started:3 ended:3 yet:3 over:2 done:2 did:2 has:2 is:1 end:1 start:1 state_q:3',
		need: 'started ended yet over done did has',
		veto: '@date until when is_now school_done',
		usesRef: true,
		req: 'period',
		bells: true,
		period: true,
		nowOnly: true,
		render(ctx, sl) {
			const S = sl.S,
				key = /** @type {string} */ (sl.key),
				p = /** @type {Period} */ (S.find(key));
			const m = /** @type {number} */ (S.m);
			const asksEnd = / (end|ended|over|done|finish|finished) /.test(ctx.text);
			// "What time did class start" asks for a time, and a yes or a no to it would answer another question.
			const wh = / what time /.test(ctx.text);
			if (m < p.start)
				return 'Not yet, ' + inlineName(key) + ' starts at ' + fmtTime(p.start) + '.';
			if (m < p.end)
				return asksEnd
					? (wh ? nameOf(p) + ' ends at ' : 'No — it ends at ') + fmtTime(p.end) + '.'
					: `${wh ? '' : 'Yes — '}${nameOf(p)} started at ${fmtTime(p.start)} and ends at ${fmtTime(p.end)}.`;
			return (wh ? '' : 'Yes — ') + nameOf(p) + ' already ended, at ' + fmtTime(p.end) + '.';
		}
	},
	{
		id: 'period.countdown',
		cues: 'until:2 how:1 long:2',
		need: 'until',
		veto: 'left longer @date schooldays days weeks',
		usesRef: true,
		req: 'period',
		bells: true,
		period: true,
		nowOnly: true,
		render(ctx, sl) {
			// "How many periods until lunch" asks for a number of classes, which is not the minutes or the time of lunch.
			if (/ many (?:more |other )?(?:periods?|period_class|classes|class) /.test(ctx.text))
				return null;
			const S = sl.S,
				p = /** @type {Period} */ (S.find(/** @type {string} */ (sl.key)));
			const m = /** @type {number} */ (S.m);
			// "How long until period 2 ends" counts to the end, even before it has begun.
			if (ASKS_END.test(ctx.text) && !ASKS_START.test(ctx.text) && m < p.end)
				return countdown(p.end - m, nameOf(p) + ' ends', p.end);
			if (m < p.start) return countdown(p.start - m, nameOf(p), p.start);
			if (m < p.end)
				return "You're in " + inlineName(p.key) + ' now — it ends at ' + fmtTime(p.end) + '.';
			return nameOf(p) + ' already ended, at ' + fmtTime(p.end) + '.';
		}
	},
	{
		id: 'period.length',
		cues: 'long:2 how:1 @period:2 @ref:1',
		need: 'long',
		veto: 'until left longer break_range @brk @span school_length',
		usesRef: true,
		req: 'period dateOrType',
		bells: true,
		period: true,
		render(ctx, sl) {
			const S = sl.S,
				p = /** @type {Period} */ (S.find(/** @type {string} */ (sl.key)));
			const tail = S.isToday && !sl.ref.viaType ? '' : ' ' + onRef(sl, ctx.now);
			const gone = isPast(S, ctx.now) && !sl.ref.viaType;
			return `${nameOf(p)} ${gone ? 'was' : 'is'} ${plural(p.end - p.start, 'minute')}${tail}, ${fmtTime(p.start)} to ${fmtTime(p.end)}.`;
		}
	},
	{
		id: 'period.at_clock',
		polar: true,
		cues: '@clock:4 at:1 have:2 what:1',
		// Asking for a clock time needs "at" or a clock; "what classes do I have today" does not.
		need: 'at @clock',
		// A range or a limit ("before noon", "until 11:30", "is it 12:42 yet") is not the instant it names.
		veto: 'miss dentist appointment leave leaving not pretend bus dismissal school assembly_event minutes before after until since yet already past',
		req: 'clock dateOrToday',
		bells: true,
		render(ctx, sl) {
			const S = sl.S,
				c = /** @type {number} */ (sl.clock);
			const f = /** @type {Period} */ (S.first),
				l = /** @type {Period} */ (S.last);
			const tail = S.isToday ? '' : ' ' + onDay(S.p, ctx.now);
			// "Is period 2 over at 10:29" and "does it start at 9:32" confirm the end or the start, not the clock.
			const asksEnd = ASKS_END.test(ctx.text),
				asksStart = ASKS_START.test(ctx.text);
			// Only a question that asks "which" or "when" is not a yes or no about the time it names.
			const yn = !ctx.toks.some((t) => WH.test(t));
			// "Isn't lunch at 12:42" is a negative question: a yes or a no to it reads either way, so it gets the fact
			// alone. ("Lunch isn't at 12:42, right?" is a claim, and is agreed with or corrected.)
			const lead = yn && !(ctx.negCount === 1 && NEG.test(opener(ctx.toks)));
			// "By noon" is a limit, which only a question about an end or a start can answer.
			if (/ by /.test(ctx.text) && !(asksEnd || asksStart)) return null;
			if (asksEnd || asksStart) {
				const only = sl.key ? S.find(sl.key) : null;
				if (!only || (asksEnd && asksStart)) return null;
				const at = asksEnd ? only.end : only.start;
				const gone = S.isToday && S.m !== null && S.m >= at;
				const verb = asksEnd ? (gone ? 'ended' : 'ends') : gone ? 'started' : 'starts';
				// "Is it over at 11:00" and "does it end by 12" ask whether it is over by then; "does it end at 11:30"
				// asks whether that is when.
				const byThen = / (by|over|done|finish|finished) /.test(ctx.text);
				const yes = byThen ? at <= c : at === c;
				return `${lead ? (yes ? 'Yes' : 'No') + ' — ' : ''}${lead ? nameOf(only) : cap(nameOf(only))} ${verb} at ${fmtTime(at)}${tail}.`;
			}
			// "Isn't lunch at 1?" — check the claim against the period it names, instead of echoing it.
			const named = sl.key ? S.find(sl.key) : null;
			if (sl.key && !named) return null;
			if (named) {
				const range = `${fmtTime(named.start)} to ${fmtTime(named.end)}`;
				// "Lunch isn't at 12:42, right?" is agreed or corrected; a yes or no would read either way.
				const neg = ctx.negCount === 1;
				// A question that is not a yes or no ("when is lunch at 1:01") gets the facts, not a yes or no.
				if (c === named.start)
					return `${lead ? (neg ? 'Actually, ' : 'Yes — ') : ''}${lead ? nameOf(named) : cap(nameOf(named))} starts at ${fmtTime(c)}${tail}.`;
				return c > named.start && c < named.end
					? `${nameOf(named)} is ${range}${tail}, so ${fmtTime(c)} falls during it.`
					: `${lead ? (neg ? 'Right — ' : 'No — ') : ''}${nameOf(named)} is ${range}${tail}.`;
			}
			if (c < f.start)
				return `School hasn't started by ${fmtTime(c)}${tail} — first bell is ${fmtTime(f.start)}.`;
			if (c >= l.end)
				return (
					"School's already out by " + fmtTime(c) + tail + ' — it ends at ' + fmtTime(l.end) + '.'
				);
			const p = /** @type {Period} */ (S.periods.find((x) => c >= x.start && c < x.end));
			if (p.passing) {
				const nx = S.real.find((x) => x.start >= p.end);
				return `${fmtTime(c)} is passing time${tail}${nx ? ' — ' + nameOf(nx) + ' starts at ' + fmtTime(nx.start) + '.' : '.'}`;
			}
			return `You have ${nameOf(p)} at ${fmtTime(c)}${tail} — it runs ${fmtTime(p.start)} to ${fmtTime(p.end)}.`;
		}
	},
	{
		id: 'period.miss',
		cues: 'miss:4 dentist:2 appointment:2 leave:2 leaving:2',
		req: 'clock dateOrToday',
		bells: true,
		render(ctx, sl) {
			const S = sl.S,
				c = /** @type {number} */ (sl.clock);
			const names = S.real.filter((x) => x.end > c).map(nameOf);
			if (!names.length)
				return "School's already out by " + fmtTime(c) + ", so you wouldn't miss anything.";
			if (names.length <= 2) return "You'd miss " + listify(names) + '.';
			return `You'd miss everything from ${names[0]} on — school ends at ${fmtTime(/** @type {Period} */ (S.last).end)}.`;
		}
	},
	{
		id: 'period.free',
		polar: true,
		cues: 'free_slot:4 not:3 class:2 free:1',
		need: 'free_slot not',
		veto: 'free_cost school',
		boost: 'not',
		req: 'dateOrToday',
		render(ctx, sl) {
			// "Are we not in class" is a yes or no about now; a list of the free stretches does not say.
			if (ctx.has('@yesno') && ctx.negCount) return null;
			// "Am I free during lunch", "am I free 4th period": about that one period.
			if (sl.key && !ctx.negCount) {
				const S = sl.S,
					p = S.none || !S.known || dispute(S) ? null : S.find(sl.key);
				if (!p) return null;
				const when = onRef(sl, ctx.now);
				return /^(BREAK|LUNCH)$/.test(p.key)
					? `Yes — ${nameOf(p)} is ${fmtTime(p.start)} to ${fmtTime(p.end)} ${when}, so you're free then.`
					: `No — you have ${nameOf(p)} then, ${fmtTime(p.start)} to ${fmtTime(p.end)} ${when}.`;
			}
			return rFree(ctx, sl);
		}
	},
	{
		id: 'period.passing_len',
		need: 'passing_field',
		cues: 'passing_field:3 how:1 long:2 minutes:1',
		veto: 'passing_walk',
		render(ctx) {
			const f = passingFact(ctx);
			return f ? cap(f.mins) + ' between classes ' + f.when + ', depending on the period.' : null;
		}
	},
	{
		id: 'period.lunch_slot',
		// Reads one day's table, which is only this school year's: a day outside the calendar, said or only meant, has no lunch to name.
		inYear: true,
		cues: 'earlylunch:4 latelunch:4 otherlunch:4 which:2 lunch:3 early:2 late:2 slot:2',
		need: 'earlylunch latelunch otherlunch early late slot which',
		render(ctx) {
			const now = ctx.now,
				E = ctx.ents;
			// "Do I not have early lunch": a "not" turns every yes and no around, and "you have late lunch" does not say which way.
			if (ctx.negCount) return null;
			// "When does late lunch end", "what time is early lunch": this knows the hours of the lunch it is
			// asked about only as the student's own, and "which lunch" is not those.
			if (!ctx.has('which') && / (start|starts|begin|end|ends|over|time|when|long) /.test(ctx.text))
				return null;
			// Only a question about which lunch the student has: "do i have class during early lunch" or "do i have
			// school at first lunch" is about something else, which "no, you're late lunch" would not answer.
			// ("Do I go to early lunch" is that question; "can I go to early lunch" asks to, and "is it early lunch" asks when.)
			const said = (' ' + ctx.toks.join(' ') + ' ')
				.replace(/ go to /g, ' go ')
				.trim()
				.split(' ');
			if (!said.every((t) => LUNCH_SLOT_WORDS.has(t) || WD[t] !== undefined)) return null;
			// A "first" or "second" left over ("do I have lunch first", "is lunch second today") is of what, the lunch or the day?
			if (/ (first|second) /.test(ctx.text)) return null;
			const slot = activeLunchSlot();
			const early = / (earlylunch|early) /.test(ctx.text),
				late = / (latelunch|late) /.test(ctx.text);
			// A slot set after "lunch" is a slot only when the question is put as one: "is lunch late today" asks whether
			// lunch runs later than it does, which "yes, you're late lunch" would answer wrongly.
			if (
				early !== late &&
				STRAY_SLOT.test(ctx.text) &&
				!/ (?:(?:do|does|am|are) (?:i|we|you|u)|(?:my|our) lunch) /.test(ctx.text)
			)
				return null;
			if (early === late || ctx.has('which')) return 'You have ' + slot + ' lunch this year.';
			// The time said below is today's: another day has hours of its own.
			if (E.days.some((d) => d.how !== 'today') || E.span || E.type || E.typeRef || E.brk)
				return null;
			let S = stage(now.today, now);
			if (S.none) {
				// A day off has no lunch: the next school day's is said as that day's, and a year that is over has none to say.
				let q = now.today;
				for (let i = 0; i < 14 && (S.none || !S.find('LUNCH')); i++) {
					const n = nextSchool(q);
					if (!n || !inCalendar(n)) return REF(noSchoolLine(stage(now.today, now), now));
					S = stage(n, now);
					q = n;
				}
			}
			// An unknown kind of day renders the Regular bells, and a note that contradicts the table puts its times in doubt.
			if (S.none || !S.known) return null;
			const di = disputeInfo(S);
			if (di && !isSmallGap(di)) return REF(di.text);
			const L = S.find('LUNCH');
			// A school day with no lunch (finals, a minimum day) says so, as "when is lunch" does.
			if (!L)
				return REF(`There's no lunch ${onDay(S.p, now)} — it's ${article(dayPhrase(S.label))}.`);
			// Early and late lunch exist on regular and assembly days only: any other day has one lunch for everyone.
			if (!Object.hasOwn(LUNCH_PATTERNS, S.type))
				return `${dayName(S.p, now)} is ${article(dayPhrase(S.label))}, and everyone has the same lunch then, ${fmtTime(L.start)}. On a regular day you have ${slot} lunch.`;
			const yes = (early && slot === 'early') || (late && slot === 'late');
			return (
				(yes ? "Yes — you're " : "No, you're ") +
				slot +
				' lunch, ' +
				fmtTime(L.start) +
				(S.isToday ? '' : ' ' + onDay(S.p, now)) +
				'.'
			);
		}
	},
	{
		id: 'cal.next_school_day',
		cues: 'nextschoolday:5 backq:0',
		render(ctx) {
			const now = ctx.now;
			// "When do we go back" is asked on a day off: on a school day, back from what is not said.
			if (ctx.has('backq') && !stage(now.today, now).none) return null;
			const n = nextSchool(now.today);
			if (!n || !inCalendar(n)) return null;
			const S = stage(n, now);
			if (!S.known || dispute(S)) return null;
			const f = /** @type {Period} */ (S.first),
				l = /** @type {Period} */ (S.last);
			return `Your next school day is ${fullDate(S.p)}: ${article(dayPhrase(S.label))}, ${fmtTime(f.start)} to ${fmtTime(l.end)}.`;
		}
	},
	{
		id: 'cal.next_off',
		cues: 'dayoff:4 noschool:3 period_span:2 next:2 vacation:2',
		veto: 'was last @date @brk @span @yesno how many schooldays days weeks',
		render(ctx) {
			const now = ctx.now,
				wd = ctx.ents.offWd;
			if (wd !== null) {
				for (let i = 1; i < 200; i++) {
					const q = addDays(now.today, i);
					if (!inCalendar(q)) break;
					if (weekdayOf(q.y, q.m, q.d) === wd && isNoSchool(scheduleTypeFor(q.y, q.m, q.d)))
						return `${fullDate(q)} is your next ${DAYNAME[wd]} off, ${plural(i, 'day')} from now.`;
				}
				return "I don't see another " + DAYNAME[wd] + ' off on the calendar.';
			}
			return rCount(ctx, 'cal');
		}
	},
	{
		id: 'cal.next_type',
		cues: 'next:3 upcoming:2 @type:4',
		need: 'next upcoming',
		// "the next NO block day" is not the next block day.
		veto: '@date @span schooldays many @neg',
		req: 'type',
		render: (ctx, { type }) => nextTypeAnswer(ctx, /** @type {string} */ (type))
	},
	{
		id: 'cal.type_in_span',
		need: '@type',
		cues: '@type:3 @span:4 any:1',
		veto: '@date schooldays many',
		req: 'type span',
		render(ctx, sl) {
			const t = /** @type {string} */ (sl.type),
				sp = /** @type {Span} */ (sl.span);
			const hits = [];
			for (let q = sp.a; numOf(q) <= numOf(sp.b); q = addDays(q, 1)) {
				if (numOf(q) < numOf(ctx.now.today)) continue;
				// A "none left" is only true of days we have; a month past the calendar is not empty.
				if (!inCalendar(q)) return REF(horizonRefusal(sp.label));
				const ty = scheduleTypeFor(q.y, q.m, q.d);
				if (ty === t || (t === 'BLOCK' && /_ODD$|_EVEN$/.test(ty))) hits.push(q);
			}
			const where = sp.kind === 'week' ? sp.label : 'in ' + sp.label;
			for (const q of hits) {
				const d = dispute(stage(q, ctx.now));
				if (d) return REF(d);
			}
			const note = unsynced(t) ? UNSYNCED_NOTE : '';
			if (!hits.length) {
				// "Is there a half day this week" on a finals week: no Minimum Day, but days that let out as one does.
				let alike = '';
				if (t === 'MINIMUM') {
					const m = scanType('MINIMUM', addDays(ctx.now.today, -1));
					const end = m ? stage(m, ctx.now).last?.end : undefined;
					const same = [];
					for (let q = sp.a; end !== undefined && numOf(q) <= numOf(sp.b); q = addDays(q, 1)) {
						if (numOf(q) < numOf(ctx.now.today)) continue;
						const S = stage(q, ctx.now);
						if (!S.none && S.known && S.last && S.last.end === end) same.push(q);
					}
					if (same.length)
						alike = ` ${listify(same.map(fullDate))} ${same.length === 1 ? 'ends' : 'end'} at ${fmtTime(/** @type {number} */ (end))} too, as a Minimum Day does.`;
				}
				// On a weekend "this week" is the one that just ended: the one that starts Monday is what is meant, too.
				let ahead = '';
				if (sp.label === 'this week' && isWeekend(ctx.now.today)) {
					/** @type {Ymd[]} */
					const next = [];
					for (let q = addDays(sp.a, 7); numOf(q) <= numOf(addDays(sp.b, 7)); q = addDays(q, 1)) {
						if (!inCalendar(q)) return REF(horizonRefusal('next week'));
						const ty = scheduleTypeFor(q.y, q.m, q.d);
						if (ty === t || (t === 'BLOCK' && /_ODD$|_EVEN$/.test(ty))) next.push(q);
					}
					for (const q of next) {
						const d = dispute(stage(q, ctx.now));
						if (d) return REF(d);
					}
					ahead = next.length
						? ` Next week, ${listify(next.map(fullDate))} ${next.length === 1 ? 'is ' + article(typePhrase(t)) : 'are ' + typePhrase(t) + 's'}.`
						: ' Next week has none either.';
				}
				return 'No ' + typePhrase(t) + 's left ' + where + '.' + alike + ahead + note;
			}
			return (
				listify(hits.map(fullDate)) +
				(hits.length === 1 ? ' is ' + article(typePhrase(t)) : ' are ' + typePhrase(t) + 's') +
				'.' +
				note
			);
		}
	},
	{
		id: 'cal.break_range',
		cues: 'break_range:4 when:2 is:1',
		veto: 'start begin back return resume long dismissal before last lastday how many until first after weeks days schooldays @date end',
		req: 'brk',
		render(ctx, { brk }) {
			const { a, b, label } = /** @type {Brk} */ (brk),
				today = ctx.now.today;
			const back = nextSchool(b);
			const backLine = back ? ", and you're back " + fullDate(back) + '.' : '.';
			if (numOf(b) < numOf(today))
				return label + ' was ' + fullDate(a) + ' through ' + fullDate(b) + '.';
			if (numOf(a) <= numOf(today))
				return "We're on " + label + ' now — it runs through ' + fullDate(b) + backLine;
			return `${label} starts ${shortDate(a)}, ${plural(dayDiff(today, a), 'day')} from now. It runs ${fullDate(a)} through ${fullDate(b)}${backLine}`;
		}
	},
	{
		id: 'cal.break_start',
		cues: 'break_range:3 start:3 begin:3',
		need: 'start begin',
		veto: '@date lastday',
		req: 'brk',
		render(ctx, { brk }) {
			const { a, label } = /** @type {Brk} */ (brk);
			return (
				label + (numOf(a) < numOf(ctx.now.today) ? ' started ' : ' starts ') + fullDate(a) + '.'
			);
		}
	},
	{
		id: 'cal.break_end',
		cues: 'break_range:3 back:3 return:3 resume:2 first:2 end:2',
		need: 'back return resume first after end',
		// "What time does school end after thanksgiving" asks for a time, and "the last day of school after..." for a day: neither is when the break ends.
		veto: '@date dismissal before last lastday time',
		req: 'brk',
		render(ctx, { brk }) {
			const { b, label } = /** @type {Brk} */ (brk);
			const back = nextSchool(b);
			const over = numOf(b) < numOf(ctx.now.today);
			if (!back) return label + (over ? ' ran through ' : ' runs through ') + fullDate(b) + '.';
			// A break and the day back from it that are behind us are said in the past tense.
			const gone = numOf(back) < numOf(ctx.now.today);
			return / end /.test(ctx.text)
				? label +
						(over ? ' ran through ' : ' runs through ') +
						fullDate(b) +
						(gone ? ' — you were back ' : " — you're back ") +
						fullDate(back) +
						'.'
				: (gone ? 'You were back ' : "You're back ") + fullDate(back) + '.';
		}
	},
	{
		id: 'cal.break_len',
		cues: 'break_range:3 long:2 how:1 last:1',
		need: 'long',
		veto: '@date schooldays many until lastday',
		req: 'brk',
		render(ctx, { brk }) {
			const { a, b, label } = /** @type {Brk} */ (brk);
			const back = nextSchool(b);
			return `${label} runs ${fullDate(a)} through ${fullDate(b)}${back ? ', and classes start again ' + fullDate(back) + '.' : '.'}`;
		}
	},
	{
		id: 'cal.last_before_break',
		cues: 'break_range:3 dismissal:3 before:2 last:2',
		need: 'dismissal before last',
		// "What time do we get out after thanksgiving" is the first day back, not the last day before the break.
		veto: 'first back after schooldays many @date',
		req: 'brk',
		render(ctx, { brk }) {
			const { a, b, label } = /** @type {Brk} */ (brk);
			const p = lastSchoolDayBefore(a);
			if (!p) return null;
			// The day before a break that opens the calendar (June 4, 2026) is not in it: its bells are the tables', not the school's.
			if (!inCalendar(p)) return REF(horizonRefusal(mdOnly(p) + ', ' + p.y));
			const S = stage(p, ctx.now);
			if (!S.known || !S.last) return null;
			const gone = isPast(S, ctx.now);
			// A break said by a holiday ("before christmas") is the one the tense points at: asked in the present once its
			// last day is behind us it is the next year's, and asked in the past before it has come it is last year's.
			// This calendar holds neither, so neither is answered with this year's.
			if (ctx.has('holiday_word')) {
				const back = / (?:was|were|did|had) /.test(ctx.text.replace(REPORTING, ' '));
				if (back && numOf(p) > numOf(ctx.now.today))
					return REF(horizonRefusal(`last school year's ${label}`));
				if (!back && gone)
					return numOf(ctx.now.today) > numOf(b)
						? REF(horizonRefusal(`next school year's ${label}`))
						: null;
			}
			if (!gone) {
				const d = dispute(S);
				if (d) return REF(d);
				return `Your last day before ${label} is ${fullDate(p)}, and you get out at ${fmtTime(S.last.end)}.`;
			}
			// What the calendar and the bells disagree on, for a day that is over, is not something to count on or to check.
			if (disputeInfo(S)) return null;
			return `Your last day before ${label} was ${fullDate(p)}, and you got out at ${fmtTime(S.last.end)}.`;
		}
	},
	{
		id: 'cal.count_school',
		cues: 'schooldays:4 how:1 many:2 until:2 left:1',
		need: 'schooldays',
		veto: 'since @span @neg',
		render: (ctx) => rCount(ctx, 'school')
	},
	{
		id: 'cal.count_cal',
		cues: 'days:2 how:1 many:2 until:2 long:2',
		need: 'many until',
		veto: 'schooldays since left year lastday @span weeks blockswitch @period minutes minute hours end dismissal start school @neg',
		render: (ctx) => rCount(ctx, 'cal')
	},
	{
		id: 'cal.count_weeks',
		need: 'weeks',
		cues: 'weeks:4 how:1 many:2',
		veto: 'since @span @neg',
		render: (ctx) => rCount(ctx, 'weeks')
	},
	{
		id: 'cal.count_in_span',
		need: 'schooldays',
		cues: 'schooldays:4 how:1 many:2 @span:3',
		req: 'span',
		render(ctx, { span }) {
			const sp = /** @type {Span} */ (span),
				today = ctx.now.today;
			if (numOf(sp.b) < numOf(today))
				return (
					'I can only count forward — ' + (sp.kind === 'week' ? sp.label : sp.label) + ' is over.'
				);
			if (!inCalendar(sp.b)) return REF(horizonRefusal(sp.label));
			const before =
				numOf(sp.a) > numOf(today)
					? schoolDaysTo(today, addDays(sp.a, -1).y, addDays(sp.a, -1).m, addDays(sp.a, -1).d)
					: 0;
			const n = schoolDaysTo(today, sp.b.y, sp.b.m, sp.b.d) - before;
			return `${plural(n, 'school day')} left ${sp.kind === 'week' ? sp.label : 'in ' + sp.label}, not counting today.`;
		}
	},
	{
		id: 'cal.finals_range',
		cues: 'finals:4 when:2 are:1',
		veto: 'grade_mark which time block schooldays many subject',
		render(ctx) {
			const r = runOfType('FINALS', ctx.now.today, true);
			if (!r) return "I don't have finals dates on the schedule yet.";
			return sameDay(r.a, r.b)
				? 'Finals are on ' + fullDate(r.a) + '.'
				: 'Finals are ' + fullDate(r.a) + ' through ' + fullDate(r.b) + '.';
		}
	},
	{
		id: 'cal.finals_times',
		cues: 'finals:4 time:2 start:2 end:1',
		// Finals bells, not "what time does it start": the word "finals" has to be there.
		needAll: ['finals', 'time'],
		veto: 'which many',
		render(ctx) {
			const f = scanType('FINALS', addDays(ctx.now.today, -1), true);
			if (!f) return "I don't have finals dates on the schedule yet.";
			const S = stage(f, ctx.now);
			const d = dispute(S);
			if (d) return REF(d);
			const am = S.find('FINALS_AM'),
				pm = S.find('FINALS_PM');
			if (!am || !pm) return null;
			const times = `the morning final is ${fmtTime(am.start)} to ${fmtTime(am.end)} and the afternoon one is ${fmtTime(pm.start)} to ${fmtTime(pm.end)}`;
			// "Today" or "tomorrow" or a named day that is not a finals day has no final: these are the finals bells.
			const asked = ctx.ents.days[0];
			if (asked && stage(asked, ctx.now).type !== 'FINALS') {
				const r = runOfType('FINALS', ctx.now.today, true);
				return `There are no finals ${onDay(asked, ctx.now)}. Finals are ${r && !sameDay(r.a, r.b) ? fullDate(r.a) + ' through ' + fullDate(r.b) : fullDate(f)}; ${times}.`;
			}
			return cap(times) + '.';
		}
	},
	{
		id: 'cal.finals_which',
		cues: 'finals:3 which:3 subject:2 first:1',
		// "Which is first game design or law and justice" is about two classes, not about the finals.
		needAll: ['finals', 'which subject'],
		render(ctx) {
			const r = runOfType('FINALS', ctx.now.today);
			const titles = [];
			for (let q = r ? r.a : ctx.now.today; r && numOf(q) <= numOf(r.b); q = addDays(q, 1))
				for (const e of eventsFor(dateKey(q.y, q.m, q.d)))
					if (/final exam/i.test(e.t)) titles.push(shortDate(q) + ': ' + e.t);
			if (titles.length) return 'The school calendar lists ' + titles.join('; ') + '.';
			const S = r ? stage(r.a, ctx.now) : null;
			const am = S?.find('FINALS_AM');
			return REF(
				"I don't know which subject each final is" +
					(am
						? ', only that the morning final runs ' + `${fmtTime(am.start)} to ${fmtTime(am.end)}.`
						: '.')
			);
		}
	},
	{
		id: 'cal.block_switch',
		cues: 'blockswitch:4 flip:3 swap:3 normal:2 long:1 last:1 when:1 start:1',
		render(ctx) {
			const r = /** @type {[string,string]} */ (SCHEDULE.dateRanges.customWeeks.BLOCK_SWITCH);
			const a = keyToYMD(r[0]),
				b = keyToYMD(r[1]);
			let ret = null;
			for (let q = addDays(b, 1), i = 0; i < 14; i++, q = addDays(q, 1)) {
				const t = scheduleTypeFor(q.y, q.m, q.d);
				if (/_ODD$|_EVEN$/.test(t)) {
					// "Back to normal" only if it really is the weekday's usual block.
					if (t === /** @type {any} */ (SCHEDULE.defaults)[weekdayOf(q.y, q.m, q.d)])
						ret = { q, t };
					break;
				}
			}
			const was = numOf(b) < numOf(ctx.now.today);
			const back = ret
				? `, and block days are back to normal ${fullDate(ret.q)} — ${typeName(ret.t)}`
				: '';
			return `Odd and even block days ${was ? 'swapped' : 'swap'} from ${mdOnly(a)} through ${mdOnly(b)}${back}.`;
		}
	},
	{
		id: 'cal.summer',
		cues: 'summer:3 start:2 begin:2 vacation:1',
		veto: 'break_range many how',
		render(ctx) {
			const s = /** @type {Brk} */ (breakOf(summerKey(ctx.now.today)));
			let lf = null;
			for (let q = addDays(s.a, -1), i = 0; i < 30; i++, q = addDays(q, -1))
				if (scheduleTypeFor(q.y, q.m, q.d) === 'FINALS') {
					lf = q;
					break;
				}
			// A summer already begun was not "starts": say so, as "when does summer break start" does.
			if (numOf(s.a) < numOf(ctx.now.today)) return `Summer Break started ${fullDate(s.a)}.`;
			return `Summer break starts ${fullDate(s.a)}${lf ? ', and your last final is ' + fullDate(lf) + '.' : '.'}`;
		}
	},
	{
		id: 'cal.year_end',
		cues: 'lastday:4 year:3 left:2 school:1 days:1 many:1',
		need: 'lastday year left',
		veto: 'break_period @brk break_range minutes',
		render(ctx) {
			if (/ (how|many|left) /.test(ctx.text))
				return rCount(ctx, / schooldays /.test(ctx.text) ? 'school' : 'cal');
			// "The last day of school before thanksgiving", "in december", "this week": the last of some stretch, not of
			// the year, and the year's last day is not the answer to it.
			if (
				ctx.ents.days.length ||
				ctx.ents.span ||
				ctx.ents.holiday ||
				/ (before|after|during|between|until|till|by|since|within|through) /.test(ctx.text)
			)
				return null;
			const info = lastDayInfo(ctx.now.today);
			if (!info) return REF("I don't have the last day of school on my calendar yet.");
			if (info === 'unsure') return null;
			// "Last day of school for 7th Grade" is one grade's last day, not the school's.
			if (info.kind === 'grade') return REF(gradeLastDay(info));
			const ld = info.day;
			if (info.past) return 'The last day of school was ' + fullDate(ld) + '.';
			const S = stage(ld, ctx.now);
			const out =
				S.known && S.last && !dispute(S) ? ', and you get out at ' + fmtTime(S.last.end) : '';
			return 'The last day of school is ' + fullDate(ld) + out + '.';
		}
	},
	{
		id: 'cal.holiday',
		cues: '@holiday:5 when:1',
		render(ctx) {
			const h = /** @type {{re:RegExp}} */ (ctx.ents.holiday);
			const o = nextHoliday(ctx.now.today, h.re);
			if (!o) return null;
			const sd = schoolDaysTo(ctx.now.today, o.y, o.m, o.d);
			return `${holidayLabel(o.name)} is ${fullDate(o)}, ${plural(o.days, 'day')} from now — no school that day${/ schooldays /.test(ctx.text) ? ' (' + plural(sd, 'school day') + ' after today).' : '.'}`;
		}
	},
	{
		id: 'event.next',
		cues: 'next:3 upcoming:3 coming:3 event:4 events:4 calendar:4 happening:1 anything:1',
		needAll: ['next upcoming coming', 'event events calendar'],
		veto: '@date @span @period @type @clock nextclass nextbell dayoff noschool break_range',
		render(ctx) {
			if (!hasFeed())
				return "I don't have the school's event calendar on this device yet, so I can't say what's next.";
			// Events that are all another grade band's are not an absence: leave that to the model.
			return (
				factEvents(ctx) ||
				(upcomingEvents(ctx.now.today, 1).length
					? null
					: "I don't see another event on the school calendar.")
			);
		}
	},
	{
		id: 'event.today',
		cues: 'anything:3 happening:3 going:2 events:3 event:3 calendar:3',
		need: 'anything happening events event calendar',
		veto: '@span assembly_type assembly_event',
		req: 'dateOrToday',
		render(ctx, { S }) {
			const now = ctx.now;
			// A day whose hours are in doubt still has a date; name it, or the list has no day.
			const head = S.none ? noSchoolLine(S, now) : S.known && !dispute(S) ? dayLine(S, now) : '';
			if (!hasFeed())
				return join2(
					head,
					"I don't have the school's event calendar on this device yet, so I can't list events."
				);
			const all = eventsFor(dateKey(S.p.y, S.p.m, S.p.d));
			// An event for the other grade band's calendar is not on this student's.
			const evs = all.filter((e) => forMe(e.t));
			const mine = all.length > evs.length ? ' for your grade' : '';
			if (!evs.length)
				return head
					? join2(head, `Nothing else is on the school calendar${mine} that day.`)
					: `Nothing is on the school calendar${mine} for ${fullDate(S.p)}.`;
			const shown = evs.slice(0, 8).map((e) => e.t + (e.time ? ' at ' + e.time : ''));
			const more = evs.length > shown.length ? `; and ${evs.length - shown.length} more` : '';
			return join2(
				head,
				(head ? 'On the school calendar: ' : `On the school calendar for ${fullDate(S.p)}: `) +
					shown.join('; ') +
					more +
					'.'
			);
		}
	},
	{
		id: 'event.yet',
		cues: 'assembly_event:4 yet:2 did:1 is:1 there:1',
		// "Is period 3 over yet on january 22" has "yet" and "is", and no assembly: its keyed-period branch would answer
		// about the assembly block, and its absence line would say there is none, to a question about neither.
		need: 'assembly_event assembly_type',
		// A count or a negation ("how many days until we have no assembly") is not a question this renders.
		veto: 'next upcoming homecoming @span many @neg',
		req: 'dateOrToday',
		render(ctx, sl) {
			const S = sl.S,
				now = ctx.now,
				s = ctx.text;
			// "When is the assembly" asks for the next one, not whether today's schedule has one.
			const named = /\b(winter|spring|fall|summer) /.test(s);
			if ((/ when /.test(s) || (named && S.type !== 'ASSEMBLY')) && !sl.ref.explicit)
				return nextAssembly(ctx);
			if (S.none) return noSchoolLine(S, now);
			const evs = hasFeed()
				? eventsFor(dateKey(S.p.y, S.p.m, S.p.d)).filter((e) => /assembl/i.test(e.t) && forMe(e.t))
				: [];
			const listed = evs.length
				? ' The school calendar lists ' +
					evs.map((e) => e.t + (e.time ? ' at ' + e.time : '')).join('; ') +
					'.'
				: '';
			if (S.type !== 'ASSEMBLY')
				return evs.length
					? `The bell schedule has no assembly block ${S.isToday ? 'today' : onDay(S.p, now)}, but the school calendar lists ${evs
							.map((e) => e.t + (e.time ? ' at ' + e.time : ''))
							.join('; ')}.`
					: `There's no assembly ${S.isToday ? "on today's schedule" : onDay(S.p, now)}.${unsynced('ASSEMBLY') ? UNSYNCED_NOTE : ''}`;
			// 9-12 has one assembly block. The 7/8 day has two "Period 2 / Assembly" blocks; never name one as THE block.
			const blocks = S.real.filter((x) => x.key === 'ASSEMBLY');
			const split = S.real.filter((x) => /_OR_ASSEMBLY/.test(x.key));
			const p = blocks.length === 1 && S.known ? blocks[0] : null;
			const block = p
				? `; the assembly block is ${fmtTime(p.start)} to ${fmtTime(p.end)}`
				: split.length && S.known
					? `; the assembly is in one of the ${split.length === 2 ? 'two' : split.length} "${nameOf(split[0])}" blocks, ${listify(
							split.map((x) => fmtTime(x.start) + ' to ' + fmtTime(x.end)),
							'or'
						)}`
					: '';
			// "Is the assembly during period 3", "do I miss lunch for the assembly": the block set against that period, not
			// the day's kind. A question about "class" or about missing something, with no period named, is for the model.
			const keyed = ctx.ents.cls?.key || ctx.ents.periodKey;
			if (keyed || / (during|miss|skip|instead) /.test(s)) {
				const q = keyed ? S.find(keyed) : null;
				if (!p || !keyed) return null;
				const when = onDay(S.p, now);
				const range = (/** @type {Period} */ x) => `${fmtTime(x.start)} to ${fmtTime(x.end)}`;
				if (!q)
					return `${cap(inlineName(keyed))} doesn't meet ${when} — the assembly block is ${range(p)}.`;
				const meet = p.start < q.end && q.start < p.end;
				return `${cap(inlineName(keyed))} is ${range(q)} and the assembly block is ${range(p)} ${when}, so they ${meet ? 'overlap' : "don't overlap"}.`;
			}
			// The calendar's own time for it can differ from the bell block; say so rather than print both as fact.
			const clash =
				p && evs.some((e) => e.time && evMinutes(e.time) !== null && evMinutes(e.time) !== p.start)
					? " The calendar's time and the bell schedule's assembly block don't match, so check with the school."
					: '';
			// "Does the assembly end at 11:09": check the claim against the block, not the day.
			if (ctx.ents.clock !== null) {
				const asksEnd = ASKS_END.test(s);
				if (!p || asksEnd === ASKS_START.test(s)) return null;
				const at = asksEnd ? p.end : p.start,
					c = ctx.ents.clock;
				return `${c === at ? 'Yes' : 'No'} — the assembly block ${asksEnd ? 'ends' : 'starts'} at ${fmtTime(at)}${c === at ? '' : ', not ' + fmtTime(c)}.${listed}${clash}`;
			}
			// "Did the assembly start", "has it finished": a question about this minute, asked in the past tense.
			// "Is it on now", "am I in the assembly", "is it assembly time" ask about the same minute in the present.
			const asked = / (did|has|have|had) /.test(s);
			const over = / (over|ended|done|finished|happened) /.test(s) || (asked && ASKS_END.test(s));
			const happening =
				RIGHT_NOW.test(s) ||
				IN_NOW.test(s) ||
				/ (is|are) (it|this|that) (the )?assembly_event /.test(s);
			if (
				over ||
				happening ||
				/ (started|begun|already) /.test(s) ||
				(asked && ASKS_START.test(s))
			) {
				// Before, during or after: only a 9-12 day today has a block to measure against.
				if (!S.isToday || !p) return null;
				const m = /** @type {number} */ (S.m);
				const when = `the assembly block is ${fmtTime(p.start)} to ${fmtTime(p.end)}`;
				if (happening && !over && !asked) {
					if (m >= p.start && m < p.end) return `Yes — it's on now; ${when}.${listed}${clash}`;
					if (m >= p.end)
						return `No — the assembly block ended at ${fmtTime(p.end)}.${listed}${clash}`;
				}
				if (m < p.start) return `No — the assembly hasn't started; ${when}.${listed}${clash}`;
				if (m < p.end)
					return over
						? `No — it's still on; ${when}.${listed}${clash}`
						: `Yes — it's on now; ${when}.${listed}${clash}`;
				return `Yes — the assembly block ended at ${fmtTime(p.end)}.${listed}${clash}`;
			}
			// "What's after the assembly" is the next thing on the clock, not whether today has one.
			if (p && / (after|before) /.test(s)) {
				const nx = / after /.test(s)
					? S.real.find((x) => x.start >= p.end)
					: S.real.filter((x) => x.end <= p.start).pop();
				if (nx)
					return `${nameOf(nx)} at ${fmtTime(nx.start)}${S.isToday ? '' : ' ' + onDay(S.p, now)}.`;
			}
			const lead = ctx.has('@yesno') ? 'Yes — ' + soft(dayName(S.p, now)) : cap(dayName(S.p, now));
			// A day that has gone by was an assembly day; the block was, not is.
			return isPast(S, now)
				? `${lead} was an Assembly day${block.replace(' is ', ' was ')}.${listed}${clash}`
				: `${lead} is an Assembly day${block}.${listed}${clash}`;
		}
	},
	{
		id: 'event.named',
		need: 'homecoming graduation prom formal concert game @title',
		veto: '@holiday',
		cues: 'homecoming:4 graduation:4 prom:4 formal:3 concert:3 game:3 @title:4 @claim:8 when:2 is:1',
		render(ctx) {
			// "The christmas parade": the date the word was read as is not a day that was asked about.
			const days = ctx.ents.days.filter((d) => !fromHolidayWord(ctx.raw, d));
			if (days.length !== ctx.ents.days.length) ctx = { ...ctx, ents: { ...ctx.ents, days } };
			const claimed = ctx.claimed;
			// An event named beside a question about the bells ("what time do we get out on winter formal day",
			// "is there school the day of the turkey bowl") is two questions, and the tables know only one.
			// ...and a word beside the title that it does not contain ("winter formal dance") is not understood.
			if (claimed && (claimedWithBells(ctx) || ctx.ents.unknown.length)) return null;
			const words = claimed ? claimed.split(' ') : eventWords(ctx);
			if (!words.length) return REF(noX('game schedules'));
			// "Student of the month", "athlete of the week": a title of its own, whose "month" is no span of days.
			if (!claimed && / of (?:the )?(?:month|week|year) /.test(ctx.text)) return null;
			// A word that is only part of some title ("work" in "Teacher Work Day", "bowl" in "Turkey Bowl") is not a
			// question about that event unless the sentence asks about an event at all: "how does this work" does not.
			if (!claimed && words.length < 2 && ctx.toks.length > 2 && !EVENT_ASK.test(ctx.text))
				return null;
			const label = words.join(' ');
			if (!hasFeed()) return REF("I don't have " + label + ' on my calendar.');
			const { hit, others, partial } = claimed
				? {
						hit: claimedEvent(ctx, claimed),
						others: [],
						partial: false
					}
				: findEvent(ctx, words);
			// An event time is a display string from the feed; joining it to a bell
			// period is the model's job, never a local guess.
			if (ctx.ents.periodKey && (hit || others.length)) return null;
			// Some of the words match something: absence can't be claimed, nor a different event offered as it.
			if (!hit && !others.length && partial) return null;
			// The other grade band's event ("7/8 Turkey Bowl" on a 9-12 app) is no answer to any day or week asked about:
			// "no, not this week" followed by its date, which is this week, would be wrong both ways.
			if (hit && !forMe(hit.ev.t)) return null;
			// A day or a week in the question narrows the answer to it: events that are some other day's are not it.
			const E = ctx.ents,
				win = E.days.length === 1 ? E.days[0] : null;
			if ((hit || others.length) && (win || E.span) && E.days.length < 2) {
				// A week is Monday to Sunday here: Saturday School and the dance are on the weekend of "this week".
				const sp = /** @type {Span} */ (E.span);
				const lo = win ? win.num : numOf(sp.a),
					hi = win ? win.num : numOf(sp.kind === 'week' ? addDays(sp.b, 2) : sp.b);
				const where = win
					? onDay(win, ctx.now)
					: /** @type {Span} */ (E.span).kind === 'week'
						? /** @type {Span} */ (E.span).label
						: 'in ' + /** @type {Span} */ (E.span).label;
				const key = hit ? normTitle(hit.ev.t) : '';
				const inWin = upcomingEvents(ctx.now.today, 2000).filter(
					(x) =>
						x.num >= lo &&
						x.num <= hi &&
						forMe(x.ev.t) &&
						(hit ? normTitle(x.ev.t) === key : words.every((w) => wordRe(w).test(x.ev.t)))
				);
				// A single day with the title on it is described by describeEvent below.
				if (!inWin.length && (!hit || E.span)) {
					const first = hit || others[0];
					return `${ctx.has('@yesno') ? 'No — ' : ''}I don't see ${hit ? hit.ev.t : 'anything like "' + label + '"'} on the school calendar ${where}; the next one listed is ${first.ev.t} on ${fullDate(first)}.`;
				}
				if (E.span && inWin.length) {
					const titles = [...new Map(inWin.map((x) => [normTitle(x.ev.t), x])).values()];
					// "A concert" is not a "retreat" (the same rule findEvent keeps): of another kind, it is listed, not described as it.
					const tail = normTitle(titles[0].ev.t)
						.split(' ')
						.filter((w) => w.length >= 3 && !/\d/.test(w))
						.pop();
					const otherKind =
						!hit &&
						!!tail &&
						KIND_OF_EVENT.test(tail) &&
						!words.includes(tail) &&
						words.some((w) => KIND_OF_EVENT.test(w));
					if (titles.length === 1 && !otherKind)
						return describeEvent({ ...ctx, ents: { ...E, days: [], span: null } }, titles[0]);
					return `The school calendar has ${listify(titles.slice(0, 3).map((x) => x.ev.t + ' (' + fullDate(x) + (x.ev.time ? ' at ' + x.ev.time : '') + ')'))}${titles.length > 3 ? `, plus ${titles.length - 3} more` : ''} ${where}.`;
				}
				if (!hit && inWin.length) {
					const titles = [...new Map(inWin.map((x) => [normTitle(x.ev.t), x])).values()];
					return `The school calendar has ${listify(titles.slice(0, 3).map((x) => x.ev.t + ' (' + fullDate(x) + (x.ev.time ? ' at ' + x.ev.time : '') + ')'))}${titles.length > 3 ? `, plus ${titles.length - 3} more` : ''} ${where}.`;
				}
			}
			if (!hit && others.length)
				return `The school calendar has ${listify(others.slice(0, 3).map((x) => x.ev.t + ' (' + fullDate(x) + (x.ev.time ? ' at ' + x.ev.time : '') + ')'))}${others.length > 3 ? `, plus ${others.length - 3} more` : ''}.`;
			if (!hit) return claimed ? null : REF("I don't see " + label + ' on the school calendar.');
			// The other grade band's event is not this student's answer.
			if (!forMe(hit.ev.t)) return null;
			return describeEvent(ctx, hit);
		}
	}
];
const INTENTS = SPECS.map(compile);

/* ---------- events by name ---------- */

/* Question words that are never part of an event's title. */
const EVENT_SKIP = new Set([
	'event',
	'events',
	'calendar',
	'happening',
	'anything',
	'start',
	'begin',
	'end',
	'date',
	'school'
]);
/** Words that describe a kind of event without telling events apart. */
const EVENT_GENERIC = new Set(
	'game games concert dance show party night event meeting week day program performance'.split(' ')
);
/** The words an event title must contain. A bare "game" names nothing. @param {Ctx} ctx */
function eventWords(ctx) {
	// "The homecoming assembly": "assembly" was retagged as the kind of day or of event, but it is part of the title.
	const words = ctx.toks
		.map((t) => (/^assembly_(?:event|type)$/.test(t) ? 'assembly' : t))
		.filter(
			(t) =>
				// "dc" is the name of a trip: a short word nothing else here knows is part of the title.
				(t.length >= 3 || (t.length === 2 && !isKnownWord(t))) &&
				!FILLER.has(t) &&
				!EVENT_SKIP.has(t) &&
				WD[t] === undefined &&
				MO[t] === undefined &&
				!NEG.test(t) &&
				!/[\d:/_]/.test(t)
		);
	const uniq = [...new Set(words)];
	// "The christmas parade": the word became a date, but it is part of the title all the same.
	if (uniq.length && /\b(?:xmas|christmas)\b/i.test(ctx.raw) && !uniq.includes('christmas'))
		uniq.push('christmas');
	return uniq.length === 1 && uniq[0] === 'game' ? [] : uniq;
}

/** The dates that words like "christmas" are rewritten to: [pattern, month, day]. @type {[RegExp, number, number][]} */
const HOLIDAY_DATE_WORDS = [
	[/\bnew\s+years?\s+eve\b/i, 12, 31],
	[/\b(?:xmas|christmas)\s+eve\b/i, 12, 24],
	[/\b(?:xmas|christmas)\b/i, 12, 25],
	[/\bnew\s+years?\b/i, 1, 1]
];
/** Was this day only "christmas" or "new years" in the question, and not a date that was typed? @param {string} raw @param {Ymd} d */
const fromHolidayWord = (raw, d) =>
	HOLIDAY_DATE_WORDS.some(([re, m, dd]) => re.test(raw) && d.m === m && d.d === dd);
/** @param {string} t */
const normTitle = (t) =>
	t
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();
/** A title's word, with or without an s. @param {string} w */
const wordRe = (w) => new RegExp('\\b' + w.replace(/[^a-z0-9]/g, '') + 's?\\b', 'i');
/** What a question about an event asks: when, what time, is there, a day, a date. */
const EVENT_ASK =
	/ (?:when|time|date|where|happening|calendar|events?|is|are|was|were|there|on|during|next|upcoming|coming|today|tomorrow|tonight|yesterday|week|weekend|schedule|start|end|begin|until|away|many|long|which|what|any) /;

/**
 * Upcoming feed events whose titles contain every word. An exact title wins;
 * otherwise one title is an answer and several are a list, never a pick. A lone
 * title the question names only in part ("the ACT" for "ACT vs SAT Presentation")
 * is listed, not asserted. `partial` means some distinguishing word matched
 * something even though all of them together matched nothing.
 * @param {Ctx} ctx @param {string[]} words
 * @returns {{hit:{y:number,m:number,d:number,num:number,ev:any}|null, others:{y:number,m:number,d:number,num:number,ev:any}[], partial:boolean}}
 */
function findEvent(ctx, words) {
	const reFor = wordRe;
	const all = upcomingEvents(ctx.now.today, 2000);
	// "When does the sports season start" is not answered with the day it ends, nor the reverse.
	const startQ = ctx.toks.some((t) => /^(start|begin)$/.test(t)),
		endQ = ctx.toks.includes('end');
	const opposite = (/** @type {string} */ t) =>
		(startQ && !endQ && /\bend(s|ing)?\b/i.test(t) && !/\b(start|begin)/i.test(t)) ||
		(endQ && !startQ && /\b(start|starts|begin|first day)\b/i.test(t) && !/\bend/i.test(t));
	const named = all.filter((x) => words.every((w) => reFor(w).test(x.ev.t)) && !opposite(x.ev.t));
	// An event the other grade band's calendar owns ("7/8 Turkey Bowl" on a 9-12 app) is not this student's
	// answer, and is not an absence either: with nothing else to go on it is the model's question.
	const hits = named.filter((x) => forMe(x.ev.t));
	if (named.length && !hits.length) return { hit: null, others: [], partial: true };
	const want = words.join(' ');
	const exact = hits.find((x) => normTitle(x.ev.t) === want || normTitle(x.ev.t) === want + 's');
	if (exact) return { hit: exact, others: [], partial: false };
	// Past events are not on the calendar any more, but they are not absent from it either: say nothing
	// rather than "I don't see it", or name a different upcoming event as if it were this one.
	const past = pastEvents(ctx.now.today).filter((x) => words.every((w) => reFor(w).test(x.ev.t)));
	const size = (/** @type {{ev:any}} */ x) => normTitle(x.ev.t).split(' ').length;
	// A past event that names it as closely as the upcoming one does is the one that was meant.
	// ...unless the title comes round again: "Homework Free Night" was on the 16th and is on the 20th.
	if (
		past.some(
			(x) =>
				size(x) <= Math.min(...hits.map(size), Infinity) &&
				!hits.some((h) => normTitle(h.ev.t) === normTitle(x.ev.t))
		)
	)
		return { hit: null, others: [], partial: true };
	const firsts = hits.filter(
		(x, i) => hits.findIndex((y) => normTitle(y.ev.t) === normTitle(x.ev.t)) === i
	);
	if (firsts.length === 1) {
		const titleWords = normTitle(firsts[0].ev.t)
			.split(' ')
			.filter((w) => w.length >= 3 && !FILLER.has(w) && !EVENT_SKIP.has(w) && !/\d/.test(w));
		const mine = new Set(titleWords);
		const isNamed = (/** @type {string} */ w) =>
			words.includes(w) || words.includes(w.replace(/s$/, ''));
		const covered = [...mine].filter(isNamed);
		// What kind of event a title is comes last ("Concert Choir Retreat" is a retreat): naming the rest of
		// it without that is naming another event.
		const head = titleWords.length ? isNamed(titleWords[titleWords.length - 1]) : true;
		// A "concert" asked for is not a "retreat": a title that ends on a different kind of event is another event.
		const tail = titleWords[titleWords.length - 1] || '';
		if (!head && KIND_OF_EVENT.test(tail) && words.some((w) => KIND_OF_EVENT.test(w)))
			return { hit: null, others: [], partial: true };
		const share = mine.size ? covered.length / mine.size : 1;
		// Every word of the title named: it is that event. Part of it: it is listed, as what the calendar has, unless
		// the question names too little of a long title for the listing to mean anything.
		if (share >= 1 || (share >= 0.6 && head)) return { hit: firsts[0], others: [], partial: false };
		// ...and only a title short enough, or named enough, for the listing to be of that event.
		if (share >= 0.3 && (titleWords.length <= 4 || covered.length >= 3))
			return { hit: null, others: firsts, partial: false };
		return { hit: null, others: [], partial: true };
	}
	if (firsts.length) return { hit: null, others: firsts, partial: false };
	const partial =
		past.length > 0 ||
		words.some((w) => !EVENT_GENERIC.has(w) && all.some((x) => reFor(w).test(x.ev.t)));
	return { hit: null, others: [], partial };
}

/** Words that say what kind of event a title is. */
const KIND_OF_EVENT =
	/^(concert|game|dance|assembly|show|play|musical|meeting|night|festival|rally|party|retreat|camp|trip|dinner|tournament|exam|test|conference|workshop|presentation|ceremony|parade|fair|drive|performance|competition|contest|banquet|picnic|clinic|tryouts|auditions|practice|rehearsal|prom|formal|graduation|orientation|tour)$/;

/** Feed events on days that have gone by. @param {Ymd} today */
function pastEvents(today) {
	/** @type {{y:number,m:number,d:number,ev:any}[]} */
	const out = [];
	for (const k of Object.keys(live.events || {})) {
		const d = keyToYMD(k);
		if (numOf(d) < numOf(today)) for (const ev of eventsFor(k)) out.push({ ...d, ev });
	}
	return out;
}

/** The consecutive days a feed title is listed on, around one date (weekends inside are fine). @param {{y:number,m:number,d:number,num:number,ev:any}} hit */
function eventRun(hit) {
	const key = normTitle(hit.ev.t);
	/** @param {Ymd} q */
	const on = (q) => eventsFor(dateKey(q.y, q.m, q.d)).some((e) => normTitle(e.t) === key);
	/** @param {Ymd} from @param {number} step */
	const walk = (from, step) => {
		let edge = from;
		// The feed lists a multi-day event on every calendar day it covers, weekends included, so a gap
		// is where one event ends and the next (with the same title) begins.
		for (let q = addDays(from, step), i = 0; i < 30 && on(q); i++, q = addDays(q, step)) edge = q;
		return edge;
	};
	const a = walk(hit, -1),
		b = walk(hit, 1);
	return { a: { ...a, num: numOf(a) }, b: { ...b, num: numOf(b) } };
}

/**
 * The first event on the calendar that goes by a title the question typed out whole: the title itself, else
 * the title without a grade band in front ("7/8 Turkey Bowl" for "turkey bowl"), and the student's own band first.
 * @param {Ctx} ctx @param {string} claimed
 */
function claimedEvent(ctx, claimed) {
	const all = upcomingEvents(ctx.now.today, 2000);
	const bare = (/** @type {string} */ t) => normTitle(t).replace(/^\d+ \d+ (?=\S+ \S)/, '');
	return (
		all.find((x) => normTitle(x.ev.t) === claimed && forMe(x.ev.t)) ||
		all.find((x) => normTitle(x.ev.t) === claimed) ||
		all.find((x) => bare(x.ev.t) === claimed && forMe(x.ev.t)) ||
		all.find((x) => bare(x.ev.t) === claimed) ||
		null
	);
}

/** Does a question that names a feed event also ask about the school day or a bell? @param {Ctx} ctx */
function claimedWithBells(ctx) {
	const E = ctx.ents;
	return (
		!!(E.periodKey || E.cls?.key || E.type || E.brk || E.clock !== null) ||
		/ (school|dismissal|first|bell|schedule|block|lunch|break|advisory|passing|period_class|class) /.test(
			ctx.text
		) ||
		/ (day of|day after|day before|days after|days before) (the )?claimedevent0 | claimedevent0 day /.test(
			ctx.text
		)
	);
}

/**
 * What the feed says about one event: when it is, its time and place, and, if the question named a day,
 * whether it is on that day. The times are the feed's own display strings, never joined to the bells.
 * @param {Ctx} ctx @param {{y:number,m:number,d:number,num:number,ev:any}} hit
 */
function describeEvent(ctx, hit) {
	const now = ctx.now;
	const key = normTitle(hit.ev.t);
	// A title can recur ("Homework Free Night" on the 10th and the 20th): the question's own day decides which.
	const all = upcomingEvents(now.today, 2000).filter((x) => normTitle(x.ev.t) === key);
	const days = ctx.ents.days;
	const asked = days[0];
	/** @param {{y:number,m:number,d:number,num:number}[]} xs */
	const datesOf = (xs) => [...new Set(xs.map((x) => fullDate(x)))].slice(0, 3);
	// "Is it on wednesday or friday": which of the days it is on, and which it is not.
	if (days.length >= 2) {
		if (days.some((d) => d.num < numOf(now.today))) return null;
		const on = days.filter((d) => all.some((x) => x.num === d.num));
		const off = days.filter((d) => !on.includes(d));
		if (!on.length) {
			const dates = datesOf(all);
			return `${ctx.has('@yesno') ? 'No — ' : ''}${hit.ev.t} isn't on ${listify(off.map(fullDate), 'or')}; the school calendar has it on ${listify(dates)}${all.length > dates.length ? ' and later' : ''}.`;
		}
		if (!off.length) return `${hit.ev.t} is on ${listify(on.map(fullDate))}.`;
		const times = [
			...new Set(all.filter((x) => on.some((d) => d.num === x.num)).map((x) => x.ev.time))
		];
		return `${hit.ev.t} is on ${listify(on.map(fullDate))}${times.length === 1 && times[0] ? ' at ' + times[0] : ''}, but not on ${listify(off.map(fullDate), 'or')}.`;
	}
	if (asked) {
		if (asked.num < numOf(now.today)) return null; // it has gone by; the feed here only looks ahead
		const onAsked = all.find((x) => x.num === asked.num);
		if (!onAsked) {
			const dates = datesOf(all);
			// "Saturday School isn't on Saturday" reads as a contradiction: name the date.
			const when = new RegExp('\\b' + DAYNAME[asked.wd] + '\\b', 'i').test(hit.ev.t)
				? 'on ' + fullDate(asked)
				: onDay(asked, now);
			return `${ctx.has('@yesno') ? 'No — ' : ''}${hit.ev.t} isn't ${when}; the school calendar has it on ${listify(dates)}${all.length > dates.length ? ' and later' : ''}${dates.length === 1 && hit.ev.time ? ' at ' + hit.ev.time : ''}.`;
		}
		hit = onAsked;
	}
	const ev = hit.ev;
	// A title listed in several stretches ("Graduation Tickets on Sale" in two weeks) has more than one end:
	// say each stretch, so the first one is not taken for all of it.
	const runs = asked ? [] : runsOf(all);
	if (runs.length > 1 && runs.length <= 3 && runs[0].a.num !== runs[0].b.num) {
		const span = (/** @type {{a:Ymd&{num:number}, b:Ymd&{num:number}}} */ r) =>
			r.a.num === r.b.num ? fullDate(r.a) : fullDate(r.a) + ' through ' + fullDate(r.b);
		const times = [...new Set(all.map((x) => x.ev.time))];
		const verb = runs.every((r) => r.a.num === r.b.num) ? 'is' : 'runs';
		return `${ev.t} ${verb} ${span(runs[0])}, and again ${listify(runs.slice(1).map(span))}${times.length === 1 && times[0] ? ' (at ' + times[0] + ')' : ''}.`;
	}
	// "World Kindness Week" is listed on each of its days; the first one still ahead is not its date.
	const run = eventRun(hit);
	/** @type {Map<string, Ymd[]>} */
	const times = new Map();
	for (let q = /** @type {Ymd} */ (run.a); numOf(q) <= numOf(run.b); q = addDays(q, 1))
		for (const e of eventsFor(dateKey(q.y, q.m, q.d)))
			if (normTitle(e.t) === key && e.time) times.set(e.time, [...(times.get(e.time) || []), q]);
	const single = run.a.num === run.b.num;
	let where;
	if (single)
		where = `${fullDate(hit)}${ev.time ? ' at ' + ev.time : ''}${ev.loc ? ', ' + ev.loc : ''}`;
	else {
		const ts = [...times.entries()];
		const at =
			ts.length === 1 && ts[0][1].length === run.b.num - run.a.num + 1
				? ' at ' + ts[0][0]
				: ts.length
					? ' (' + ts.map(([t, days]) => `${t} on ${listify(days.map(fullDate))}`).join('; ') + ')'
					: '';
		where = `${fullDate(run.a)} through ${fullDate(run.b)}${at}`;
	}
	const yes = asked && ctx.has('@yesno') ? 'Yes — ' : '';
	// "How many school days until" is a count of school days, which is not the calendar days between.
	const away =
		single && hit.num > numOf(now.today) && / (many|until|long|away) /.test(ctx.text)
			? / schooldays /.test(ctx.text)
				? `, ${plural(schoolDaysTo(now.today, hit.y, hit.m, hit.d), 'school day')} from tomorrow through that day`
				: `, ${plural(dayDiff(now.today, hit), 'day')} from now`
			: '';
	return `${yes}${ev.t} ${single ? 'is' : 'runs'} ${where}${away}.`;
}

/**
 * The stretches of consecutive days a title is listed on, in order. The feed lists a title on each day it covers,
 * and a weekday-only listing has a gap at each weekend, so a gap is not proof of two events: the stretches are said
 * as they are listed.
 * @param {{y:number,m:number,d:number,num:number,ev:any}[]} all the listings of one title, soonest first
 */
function runsOf(all) {
	/** @type {{a:Ymd&{num:number}, b:Ymd&{num:number}}[]} */
	const runs = [];
	for (const x of all.slice(0, 80)) {
		if (runs.some((r) => x.num >= r.a.num && x.num <= r.b.num)) continue;
		runs.push(eventRun(x));
	}
	return runs;
}

/** The assembly's place in the bell tables for a day: one block for 9-12, two shared blocks for 7/8. @param {Stage} S */
function assemblyBlock(S) {
	const one = S.real.filter((x) => x.key === 'ASSEMBLY');
	if (one.length === 1 && S.known)
		return ` The assembly block is ${fmtTime(one[0].start)} to ${fmtTime(one[0].end)}.`;
	const split = S.real.filter((x) => /_OR_ASSEMBLY/.test(x.key));
	return split.length && S.known
		? ` The assembly is in one of the ${split.length === 2 ? 'two' : split.length} "${nameOf(split[0])}" blocks, ${listify(
				split.map((x) => fmtTime(x.start) + ' to ' + fmtTime(x.end)),
				'or'
			)}.`
		: '';
}

/**
 * What the feed says about a day's assemblies, and whether its time disagrees with the bell block. The
 * two sources are not joined: when they differ, both are stated and the student is told to check.
 * @param {Stage} S
 */
function assemblyNotes(S) {
	const evs = hasFeed()
		? eventsFor(dateKey(S.p.y, S.p.m, S.p.d)).filter((e) => /assembl/i.test(e.t) && forMe(e.t))
		: [];
	const listed = evs.length
		? ' The school calendar lists ' +
			evs.map((e) => e.t + (e.time ? ' at ' + e.time : '')).join('; ') +
			'.'
		: '';
	const one = S.real.filter((x) => x.key === 'ASSEMBLY');
	const p = one.length === 1 && S.known ? one[0] : null;
	const clash =
		p && evs.some((e) => e.time && evMinutes(e.time) !== null && evMinutes(e.time) !== p.start)
			? " The calendar's time and the bell schedule's assembly block don't match, so check with the school."
			: '';
	return { listed, clash };
}

const SEASON = /\b(winter|spring|fall|summer)\b/;
/** The feed's assembly named for the season the question names ("Spring Assembly"), or null. @param {Ctx} ctx */
function seasonAssembly(ctx) {
	const season = SEASON.exec(ctx.text)?.[1];
	// Another season's assembly is not this one; only the feed can say which is which.
	return season && hasFeed()
		? upcomingEvents(ctx.now.today, 2000).find(
				(x) =>
					new RegExp(season, 'i').test(x.ev.t) &&
					/assembl/i.test(x.ev.t) &&
					!/schedule/i.test(x.ev.t)
			) || null
		: null;
}

/** "When is the assembly": the next assembly day, or a named one from the feed. @param {Ctx} ctx @returns {string|null} */
function nextAssembly(ctx) {
	const now = ctx.now;
	if (SEASON.test(ctx.text)) {
		const ev = seasonAssembly(ctx);
		return ev ? `${ev.ev.t} is ${fullDate(ev)}${ev.ev.time ? ' at ' + ev.ev.time : ''}.` : null;
	}
	const note = unsynced('ASSEMBLY') ? UNSYNCED_NOTE : '';
	const q = scanType('ASSEMBLY', addDays(now.today, -1), true);
	if (!q) return "I don't see another assembly day on the calendar." + note;
	const S = stage(q, now);
	const d = dispute(S);
	if (d) return d;
	const { clash } = assemblyNotes(S);
	return `${sameDay(q, now.today) ? 'Today' : fullDate(q)} is an Assembly day.${assemblyBlock(S)}${clash}${note}`;
}

/* ---------- B9. match, gate late, render ---------- */

/* The router's thresholds. Exported only so the test harness can sweep them
   and prove the early gates don't depend on them. */
export const tuning = { floor: 4.0, margin: 1.5 };
/** Named near-ties that are worth one question; any other near-tie goes to the network. @type {Record<string,string>} */
const CLARIFY_PAIR = {
	'now.left|day.dismissal': "The period you're in now, or the school day?",
	'cal.count_cal|cal.year_end': 'Until your next day off, or until the last day of school?'
};

/**
 * The first or last class of the day a question names (the next school day when that one has none).
 * Period 0 is a class when it is shown: it is then the first one, as it is everywhere else.
 * @param {Ymd|undefined} asked @param {Now} now @param {'first'|'last'} which @returns {string|null}
 */
function classOfDay(asked, now, which) {
	const S = stage(asked || now.today, now);
	const n = S.none ? nextSchool(S.p) : null;
	// The day after the calendar's last has no class this can name: its table is the default day's.
	const cl = (S.none ? (n && inCalendar(n) ? n : { real: [] }) : S).real.filter((x) =>
		isClassKey(x.key)
	);
	return cl.length ? (which === 'first' ? cl[0] : cl[cl.length - 1]).key : null;
}

/**
 * The period "my next class", "the class I'm in", "my first class" or "my last class" names.
 * "Next" and "current" are about right now; "first" and "last" are about the day the question names.
 * @param {Ctx} ctx @param {Intent} it
 */
function periodRefKey(ctx, it) {
	const now = ctx.now,
		ref = ctx.ents.periodRef;
	if (!ref) return null;
	const asked = ctx.ents.days[0];
	// "My next class", "my first class" on a day the calendar does not hold: whichever class that would be, it is not this table's.
	if (!inCalendar(asked || now.today)) return null;
	if (ref === 'first' || ref === 'last') {
		// The room and teacher of a class do not depend on the day it is asked about the way its time does.
		if (!/^period\.(room|teacher)$/.test(it.id)) return null;
		return classOfDay(asked, now, ref);
	}
	const S = stage(asked || now.today, now);
	if (asked && !S.isToday) return null; // "now" means now
	if (ref === 'current') return S.cur && !S.cur.passing ? S.cur.key : null;
	const m = /** @type {number} */ (S.m);
	// The next thing that is a class, as "what's my next class" counts it: advisory is one, break and lunch are not.
	const nx = S.real.find((x) => x.start > m && !/^(BREAK|LUNCH)$/.test(x.key));
	// Nothing left today: tomorrow's first class is not "my next class", and would read as one later today.
	return nx && (isClassKey(nx.key) || nx.key === 'ADVISORY') ? nx.key : null;
}

/** Fill an intent's slots. `evidence` counts the ones the question filled itself. @param {Intent} it @param {Ctx} ctx */
function slotsFor(it, ctx) {
	const E = ctx.ents,
		now = ctx.now,
		req = it.req;
	/** @type {string[]} */
	const missing = [];
	let evidence = 0;
	const day = E.days[0];
	/** @type {Ref} */
	let ref = { ...now.today, explicit: false, viaType: null, beyond: false };
	if (day)
		ref = { y: day.y, m: day.m, d: day.d, explicit: true, viaType: null, beyond: day.beyond };
	else if (E.span && (req.includes('dateOrToday') || req.includes('dateOrType')))
		missing.push('date');
	else if (E.typeRef && E.type && req.includes('dateOrType')) {
		const q = scanType(E.type, addDays(now.today, -1));
		if (q) ref = { ...q, explicit: true, viaType: E.type, beyond: false };
		else missing.push('type');
	}
	const key = E.periodKey || E.cls?.key || E.anchor || (it.usesRef ? periodRefKey(ctx, it) : null);
	for (const n of req) {
		if (n === 'dateOrToday' || n === 'dateOrType') evidence += ref.explicit ? 1 : 0;
		else if (n === 'date') day ? evidence++ : missing.push(n);
		else if (n === 'period') key ? evidence++ : missing.push(n);
		else if (n === 'clock') E.clock !== null ? evidence++ : missing.push(n);
		else if (n === 'brk') E.brk ? evidence++ : missing.push(n);
		else if (n === 'span') E.span ? evidence++ : missing.push(n);
		else if (n === 'type') E.type ? evidence++ : missing.push(n);
	}
	/** @type {Slots} */
	const sl = {
		ref,
		S: stage(ref, now),
		key,
		clock: E.clock,
		brk: E.brk,
		span: E.span,
		type: E.type
	};
	return { sl, missing, evidence };
}

/** @param {Intent} it @param {Ctx} ctx */
function cueScore(it, ctx) {
	if (ctx.has('@slot') && it.id !== 'period.lunch_slot') return null;
	if (it.veto.some((v) => ctx.has(v))) return null;
	if (it.need && !it.need.some((v) => ctx.has(v))) return null;
	if (!it.needAll.every((g) => g.some((v) => ctx.has(v)))) return null;
	let s = 0,
		hits = 0;
	for (const [t, w] of Object.entries(it.cues))
		if (ctx.has(t)) {
			s += w * (ctx.shout && it.boost.includes(t) ? 1.6 : 1);
			hits++;
		}
	return hits ? s : null;
}

/**
 * Does an intent read one day's bells or kind? Such an answer comes out of this year's tables, so a day the calendar
 * does not hold, said or only meant ("what period is it" once the year is over), has none: the tables' default day is not its.
 * @param {Intent} it
 */
const readsDay = (it) =>
	!!(
		it.inYear ||
		it.bells ||
		it.period ||
		it.nowOnly ||
		it.req.includes('dateOrToday') ||
		it.req.includes('dateOrType')
	);

/**
 * Checks that need the resolved day: no school, a type we don't know, a feed
 * note that contradicts the bells, a period that doesn't meet that day.
 * Returns a reply to send instead, null to carry on, or false for the network.
 * @param {Intent} it @param {Ctx} ctx @param {Slots} sl @param {number} depth
 * @returns {Reply|null|false}
 */
function gateLate(it, ctx, sl, depth) {
	if (readsDay(it) && !inCalendar(sl.S.p))
		return REF(horizonRefusal(mdOnly(sl.S.p) + ', ' + sl.S.p.y));
	if (!(it.bells || it.period)) return null;
	if (it.multi && ctx.ents.days.length >= 2) return null;
	const now = ctx.now,
		S = sl.S;
	if (sl.ref.beyond) return REF(horizonRefusal(mdOnly(S.p) + ', ' + S.p.y));
	if (S.none) {
		const line = noSchoolLine(S, now);
		if (it.nowOnly || sl.ref.viaType || isPast(S, now) || depth > 0) return REF(line);
		const n = nextSchool(S.p);
		if (!n || !inCalendar(n)) return REF(line);
		/** @type {Ref} */
		const ref = { y: n.y, m: n.m, d: n.d, explicit: true, viaType: null, beyond: false };
		const alt = respond(it, ctx, { ...sl, ref, S: stage(ref, now) }, depth + 1);
		return REF(join2(line, alt && alt.kind === 'answer' ? alt.text : ''));
	}
	if (!S.known) return false;
	const di = disputeInfo(S);
	if (di && !isSmallGap(di)) return REF(di.text);
	if (it.period && sl.key && !S.find(sl.key)) {
		const key = sl.key;
		const split = splitPeriod(S, key, now);
		if (split) return ANS(split);
		const kind = article(dayPhrase(S.label));
		if (sl.ref.viaType) return REF("There's no " + inlineName(key) + ' on ' + kind + '.');
		const nm = certain(nextMeetingAfter(key, S.p, now), now);
		const next = nm
			? ` The next one is ${soft(dayName(nm.day, now))} at ${fmtTime(nm.p.start)}.`
			: '';
		return REF(
			`There's no ${inlineName(key)} ${onDay(S.p, now)} — it's ${kind}.${next}${blockNote(S.p, now, S.isBlock)}${finalsNote(S, now)}`
		);
	}
	return null;
}

/**
 * A feed note that puts the end of the day a few minutes from the table's (1:05 PM for 1:03 PM) puts in doubt
 * only the bells that touch that end: what period it is, or what comes next, is not. @param {{kind:string, gap?:number}} di
 */
const isSmallGap = (di) => di.kind === 'time' && (di.gap ?? 99) <= 5;
/** Does a reply say when school ends? @param {string} text @param {Stage} S */
const touchesDismissal = (text, S) =>
	!!S.last &&
	(text.includes(fmtTime(S.last.end)) ||
		/school(?:'s| is)? (?:out|ends?|ended|over)|gets? out|got out|out for the day|dismiss/i.test(
			text
		) ||
		// "63 minutes left in Period 6", asked in the last class: its end is the end of the day.
		(S.cur && !S.cur.passing && S.cur.end === S.last.end && /\b(?:left|until|till)\b/i.test(text)));

/** @param {Intent} it @param {Ctx} ctx @param {Slots} sl @param {number} depth @returns {Reply|null} */
function respond(it, ctx, sl, depth) {
	const late = gateLate(it, ctx, sl, depth);
	if (late === false) return null;
	if (late) return late;
	const out = it.render(ctx, sl);
	if (out === null) return null;
	const reply = typeof out === 'string' ? ANS(out) : out;
	// The bells stand when the feed and the tables are minutes apart on the end of the day, but a reply that says
	// when the day ends does not.
	if (
		reply.kind === 'answer' &&
		(it.bells || it.period) &&
		!(it.multi && ctx.ents.days.length >= 2)
	) {
		const di = !sl.S.none && sl.S.known ? disputeInfo(sl.S) : null;
		if (di && isSmallGap(di) && touchesDismissal(reply.text, sl.S)) return REF(di.text);
	}
	// "(the next one is Friday, April 9)" before the first sync is the next one the tables list, no more.
	return sl.ref.viaType && unsynced(sl.ref.viaType) && reply.kind === 'answer'
		? ANS(reply.text + UNSYNCED_NOTE)
		: reply;
}

/**
 * The intent won but a parameter is missing — the only route from the matcher
 * to a clarifying question.
 * @param {{it:Intent, missing:string[], sl:Slots}} pend @param {Ctx} ctx @returns {Reply|null}
 */
function clarifyFor(pend, ctx) {
	const { it, missing, sl } = pend,
		E = ctx.ents;
	const need = missing[0];
	// A question about something this does not know ("world kindness week" names a class by its "world") is not
	// one to ask "which day?" about: the day is not what is missing.
	if (need !== 'period' && E.unknown.length) return null;
	// "What are the times for assembly days": it is the day's bells that are asked for, and "which period" is not about them.
	if (need === 'period' && E.type) return null;
	if (need === 'period') {
		// "Where is my next class" with none left today: say so, the way "what is my next class" does.
		if (E.periodRef === 'next') {
			// "Next" is about right now: another day's next class is not today's.
			if (E.days.length && !sameDay(E.days[0], ctx.now.today)) return null;
			// Once the year is over there is no class next: the tables' default day is not a day of this calendar.
			if (!inCalendar(ctx.now.today))
				return REF(horizonRefusal(mdOnly(ctx.now.today) + ', ' + ctx.now.today.y));
			const T = stage(ctx.now.today, ctx.now);
			if (T.none || !T.last) return ANS(noSchoolLine(T, ctx.now));
			// An assembly or a final is a block of its own, not one of the classes whose room and teacher are saved:
			// it is still what comes next, and the school is not out.
			const nx = T.real.find(
				(x) => x.start > /** @type {number} */ (T.m) && !/^(BREAK|LUNCH)$/.test(x.key)
			);
			// A "Period 2 / Assembly" block may be the student's Period 2, whose room and teacher may be saved.
			if (
				nx &&
				/^PERIOD_\d_OR_/.test(nx.key) &&
				(roomOf(nx.key.slice(0, 8)) || teacherOf(nx.key.slice(0, 8)))
			)
				return null;
			if (nx)
				return ANS(
					`${nameOf(nx)} is next, at ${fmtTime(nx.start)} — there's no room or teacher saved for it.`
				);
			return ANS(lastBell(T));
		}
		if (E.periodRef === 'current')
			return CLAR("Which period do you mean? During class I'll use the one you're in.");
		if ((it.bells || it.period || it.id === 'period.exists') && sl.ref.explicit && sl.S.none)
			return REF(noSchoolLine(sl.S, ctx.now));
		const c = E.cls;
		if (c?.ambiguous) return CLAR('Did you mean ' + listify(c.among || [], 'or') + '?');
		if (c?.none) {
			// "What time does the movie start" is not a question about a class; a refusal here would be final.
			if (
				!/ (class|classes|have|has|room|teacher|teaches|teaching|where|who|period_class) /.test(
					ctx.text
				)
			)
				return null;
			// "What's mr lee's room": a person it knows nothing about, and a refusal here would be final.
			if (/ (mr|mrs|ms|miss|mister|dr|coach) /.test(ctx.text)) return null;
			// "Do we have school sun": a day it did not catch, not a class.
			if (
				/ school /.test(ctx.text) &&
				!/ (class|classes|room|teacher|teaches|teaching|period_class) /.test(ctx.text)
			)
				return null;
			// A word one letter from "next", "class" or "lunch" is a typo of it before it is the name of a class that is not
			// saved: blaming the student's class names for it would be wrong.
			if (
				E.unknown.some(
					(w) =>
						w.length >= 3 &&
						TYPO_TARGETS.some(
							(t) => t !== w && dlWithin(w, t, t.length >= 6 ? 2 : 1) <= (t.length >= 6 ? 2 : 1)
						)
				)
			)
				return null;
			if (c.generic)
				return CLAR("I don't see a class called that in your saved names. What did you name it?");
			return REF(
				c.known?.length
					? "I don't see that in your class names — your classes are " + listify(c.known) + '.'
					: "I don't have any class names saved yet — you can add them in Settings."
			);
		}
		// "Is it 12:42 yet" names a time, not a period: asking which period would be a non sequitur.
		if (E.clock !== null) return null;
		return CLAR('Which period do you mean?');
	}
	if (need === 'clock') return CLAR("What time? Give me a time like 1:30 and I'll check.");
	if (need === 'brk') return CLAR('Which break — fall, winter, spring or summer?');
	if (need === 'type') return CLAR('Which kind of day — minimum, assembly, block or finals?');
	// "What days off do we have in december" asks for a list this can't give; a "which day" would be a non sequitur.
	if (need === 'date' && E.span && / (dayoff|noschool) /.test(ctx.text)) return null;
	if (need === 'date')
		return CLAR(
			E.span
				? 'Which day ' + E.span.label.replace(/^(?=[A-Z])/, 'in ') + '?'
				: 'Which date do you mean?'
		);
	return null;
}

/** Words the engine reads, that a mistyped one may be: a refusal about a class must not blame the student for them. */
const TYPO_TARGETS = [
	'next',
	'class',
	'classes',
	'period',
	'lunch',
	'room',
	'teacher',
	'today',
	'tomorrow',
	'break',
	'after',
	'before',
	'school',
	'first',
	'last',
	'start',
	'where',
	'what',
	'when',
	'left'
];
/**
 * Whether there is school on the days of a week still to come, from the tables alone: "there's no school next week"
 * (a break) or "there's school every day". null when it is mixed, or when the question is not about school itself.
 * @param {Span} sp @param {Ctx} ctx @returns {string|null}
 */
function weekPresence(sp, ctx) {
	const now = ctx.now;
	if (
		!/ (is|are) there school | do we have school | is there class(?:es)? | have school /.test(
			ctx.text
		)
	)
		return null;
	if (ctx.has('@type') || ctx.ents.clock !== null || ctx.ents.periodKey) return null;
	// A weekend makes "this week" the one that ended or the one that is coming: it is not one of them to answer for.
	if (sp.label === 'this week' && isWeekend(now.today)) return null;
	/** @type {Ymd[]} */
	const days = [];
	for (let q = sp.a, i = 0; i < 5; i++, q = addDays(q, 1))
		if (numOf(q) >= numOf(now.today)) days.push(q);
	if (!days.length || days.some((q) => !inCalendar(q) || afterYear(q))) return null;
	const on = days.filter((q) => !isNoSchool(scheduleTypeFor(q.y, q.m, q.d)));
	// Only the days from today on are looked at, so a week that has begun is answered for the rest of it: "every day
	// this week" would also vouch for the days that are over.
	const begun = days.length < 5;
	// Only Friday is left: "the rest of this week" is today.
	const label = !begun
		? sp.label
		: days.length === 1
			? 'today, the last day of ' + sp.label
			: 'for the rest of ' + sp.label;
	if (!on.length) {
		const brk = breakAt(days[0]);
		const back = nextSchool(days[days.length - 1]);
		const why = brk && days.every((q) => breakAt(q) === brk) ? ` (${breakOf(brk)?.label})` : '';
		return `No — there's no school ${label}${why}.${back ? ' Classes are back ' + fullDate(back) + '.' : ''}`;
	}
	if (on.length === days.length)
		return `Yes — there's school ${days.length === 1 ? '' : 'every day '}${label}.`;
	const off = days.filter((q) => !on.includes(q));
	const wdName = (/** @type {Ymd} */ q) => DAYNAME[weekdayOf(q.y, q.m, q.d)];
	return `${begun ? cap(label) + ', there' : 'There'}'s school ${listify(on.map(wdName))}${begun ? '' : ' ' + label}, but not ${listify(off.map(wdName), 'or')}.`;
}
/** @type {Set<string>|null} */ let CUE_TOKENS = null;
/**
 * Only an utterance with no cue and no entity at all gets the suggestion; one
 * with a cue but no winner is a phrasing the model will understand.
 * @param {Ctx} ctx
 */
function fallthrough(ctx) {
	if (!CUE_TOKENS) CUE_TOKENS = new Set(INTENTS.flatMap((it) => Object.keys(it.cues)));
	const E = ctx.ents;
	const bare =
		!E.days.length &&
		!E.periodKey &&
		E.clock === null &&
		!E.cls?.key &&
		!E.span &&
		!E.brk &&
		!ctx.toks.some((t) => /** @type {Set<string>} */ (CUE_TOKENS).has(t));
	// One stray word is worth a suggestion; a whole sentence in another language (or about something
	// else) is for the model, and a suggestion would be final.
	return bare && ctx.toks.length <= 1
		? CLAR('I didn\'t get that — try "next", "lunch", or "when do I get out".')
		: null;
}

/** Words that name an event, not a bell. */
const EVENT_CUES = ['homecoming', 'graduation', 'prom', 'formal', 'concert', 'game'];
/** Intents that read two dates themselves ("monday or tuesday"). */
const TAKES_TWO_DAYS = new Set(['day.type', 'period.exists', 'day.dismissal', 'day.parity']);
/** Intents for which a named kind of day ("a minimum day") is the thing being asked about. */
const ASKS_TYPE = new Set(['day.type', 'event.yet']);

/**
 * The winner understood a question, but not all of it. Each of these is a case where answering what
 * it did understand would be an answer to a different question, so the model gets it instead.
 * @param {Intent} it @param {Ctx} ctx @param {Slots} sl
 */
function cannotAnswer(it, ctx, sl) {
	const E = ctx.ents,
		s = ctx.text;
	if (E.hand || E.clocks >= 2) return true; // a date or time that could not be read
	if (it.id === 'event.named') return false; // the rest are about the bell tables
	// "Assembly times": when assemblies are, which "there is no assembly on today's schedule" does not say.
	if (
		it.id === 'event.yet' &&
		!ctx.has('@yesno') &&
		/ times? /.test(s) &&
		!/ (what|when|where|which|how|next) /.test(s)
	)
		return true;
	// "Minimum day schedule", "block day times": the bells of a kind of day, not whether today is one.
	if (
		it.id === 'day.type' &&
		E.type &&
		!E.days.length &&
		!ctx.has('@yesno') &&
		/ (schedule|times?|hours|bells?|periods?) /.test(s) &&
		// ("when is the assembly schedule" asks for its date, which is answered)
		!/ (when|next|upcoming|coming) /.test(s)
	)
		return true;
	// "What is the schedule after winter break": a break named as a limit, and an intent that reads no break, would
	// answer for today.
	if (
		E.brk &&
		!it.req.includes('brk') &&
		!E.days.length &&
		!E.span &&
		!E.type &&
		/ (before|after) (?:(?:the|fall|winter|spring|summer) )*break_range /.test(s)
	)
		return true;
	// "Every monday in july": one answer for today or for the next one would stand for all of them.
	if (E.span && E.days.some((d) => d.every !== null) && it.id !== 'period.exists') return true;
	// "When is lunch on the last day of school": the bells of a day this does not look up, and today's are not its.
	if ((it.bells || it.period) && ctx.has('lastday')) return true;
	// "8th grade finals", "7th grade finals": some grade's own days, which the finals this knows are not the grade's.
	if (ctx.has('grade_band') && (ctx.has('finals') || E.type === 'FINALS')) return true;
	// "Is period 3 starting right now", "is it about to end": a moment this does not read, and a yes to it would
	// say a period meets, which is not what was asked.
	if (
		(E.periodKey || E.cls?.key) &&
		E.clock === null &&
		/^(is|are)$/.test(opener(ctx.toks)) &&
		/ (start|begin|end) /.test(s) &&
		!/ (started|ended|over|done|finished|begun|yet|did|has|have|after|before|until|when|what|how|which) /.test(
			s
		)
	)
		return true;
	// "A minimum day before thanksgiving": a range ending at a date, which no single day is an answer to.
	if (
		E.type &&
		/ (before|after) (?!(?:the )?(?:school |class |lunch |advisory |period |assembly_event |it |this |that ))/.test(
			s
		)
	)
		return true;
	// "Before noon", "until 11:30", "after 3": a range or a limit, which no instant is an answer to.
	if (
		it.id !== 'period.at_clock' &&
		/ (before|after|until|since|by|past) \d{1,2}(?::\d\d)? /.test(s)
	)
		return true;
	// "What do I have this afternoon" is a range, not this minute.
	if (it.nowOnly && / (this|the) (morning|afternoon) /.test(s)) return true;
	// "Do I have english this morning", "is period 6 in the afternoon": whether a period is in the morning or the afternoon
	// is a question about the hour it is at, which a yes or a no that ignores it would answer wrongly.
	if (
		(it.period || it.id === 'period.exists') &&
		E.clock === null &&
		/ (morning|afternoon|evening) /.test(s)
	)
		return true;
	// A claimed feed event beside a question for some other intent is two questions.
	if (ctx.claimed) return true;
	// "What time do we get out before summer": a season is a break (or a semester, or a sport) here, and a day's bells
	// that left it out would answer for today.
	if (
		readsDay(it) &&
		!E.brk &&
		!E.cls?.key &&
		// ("The winter assembly" is an event named for its season, which is what that intent asks about.)
		!E.title &&
		!ctx.has('assembly_event') &&
		!ctx.has('assembly_type') &&
		/ (summer|winter|spring|fall|autumn) /.test(s) &&
		!/ (summer|winter|spring|fall|autumn) (break|break_range|vacation) /.test(s)
	)
		return true;

	// "Winter formal day" is a day named after an event; the bell tables know nothing of it.
	if (EVENT_CUES.some((w) => ctx.has(w))) return true;
	// A word nothing here knows ("dance", "pep rally", "picture day") is part of the question.
	if (E.unknown.length) return true;
	// Two classes named in one question ("which is first game design or law and justice") are a comparison of them.
	if (ctx.toks.filter((t) => t.startsWith('classname_')).length >= 2) return true;
	// Two subjects in one clause: "lunch and break" keeps one of them.
	if (new Set([...E.periodKeys, ...(E.cls?.key ? [E.cls.key] : [])]).size >= 2) return true;
	if (E.days.length >= 2 && !TAKES_TWO_DAYS.has(it.id)) return true;
	// A kind of day named but not used: "when do we get out for a minimum day" is not today's bell.
	const takesDay = it.req.includes('dateOrToday') || it.req.includes('dateOrType');
	// (A day that has no school has none, whatever kind of day was asked about: that answer stands when the day was named.)
	if (
		takesDay &&
		E.type &&
		!sl.ref.viaType &&
		!ASKS_TYPE.has(it.id) &&
		!(sl.S.none && sl.ref.explicit)
	)
		return true;
	// "How long until lunch on a block day", "is period 3 over on a minimum day": an intent that reads only this
	// minute (or the day around it) has no slot for a kind of day, and would answer for today.
	if (
		!takesDay &&
		(it.bells || it.nowOnly) &&
		E.typeRef &&
		E.type &&
		!sl.ref.viaType &&
		!ASKS_TYPE.has(it.id)
	)
		return true;
	// "Is lunch the same tomorrow": a comparison of two days, which no single-day answer is.
	if (/ (same|different|differs?|changed?|changes|earlier|later|sooner) /.test(s))
		return it.id !== 'day.first_bell_variance';
	return false;
}

/**
 * Score every intent, then route. Scoring only picks between legal intents. `info.it` is told which intent
 * the question came to: the winner, or the one that wanted a slot the question left empty.
 * @param {Ctx} ctx @param {{it:Intent|null}} [info] @returns {Reply|null}
 */
function resolveOne(ctx, info) {
	/** @type {{it:Intent,s:number,sl:Slots}|null} */ let best = null;
	/** @type {{it:Intent,s:number}|null} */ let second = null;
	/** @type {{it:Intent,s:number,sl:Slots,missing:string[]}|null} */ let pending = null;
	for (const it of INTENTS) {
		const cs = cueScore(it, ctx);
		if (cs === null) continue;
		const { sl, missing, evidence } = slotsFor(it, ctx);
		const s = cs + evidence;
		if (missing.length) {
			if (s >= tuning.floor && (!pending || s > pending.s)) pending = { it, s, sl, missing };
			continue;
		}
		if (!best || s > best.s) {
			second = best;
			best = { it, s, sl };
		} else if (!second || s > second.s) second = { it, s };
	}
	if (info) info.it = best && best.s >= tuning.floor ? best.it : pending ? pending.it : null;
	if (!best || best.s < tuning.floor) return pending ? clarifyFor(pending, ctx) : fallthrough(ctx);
	if (second && best.s - second.s < tuning.margin) {
		const pair =
			CLARIFY_PAIR[best.it.id + '|' + second.it.id] ||
			CLARIFY_PAIR[second.it.id + '|' + best.it.id];
		return pair ? CLAR(pair) : null;
	}
	if (cannotAnswer(best.it, ctx, best.sl)) return null;
	const reply = respond(best.it, ctx, best.sl, 0);
	// "Am I not late" answered "Yes — Period 3 started 6 minutes ago" says yes to the wrong thing: an intent that does
	// not read a negation must not open its answer with a yes or a no to a question that has one.
	if (
		reply &&
		ctx.negCount &&
		!best.it.polar &&
		/^(?:Yes|No|Not yet|Right|Actually|Correct)\b/.test(reply.text)
	)
		return null;
	return reply;
}

/** For the tests: which intent would answer, and with what score. @param {string} q @param {Parts} p */
export function explain(q, p) {
	const ctx = prepare(q, nowOf(p));
	return INTENTS.map((it) => {
		const cs = cueScore(it, ctx);
		if (cs === null) return null;
		const { missing, evidence } = slotsFor(it, ctx);
		return {
			id: it.id,
			s: cs + evidence,
			missing,
			toks: ctx.toks.join(' '),
			flags: [...ctx.flags].join(','),
			unknown: ctx.ents.unknown.join(',')
		};
	})
		.filter(Boolean)
		.sort((a, b) => /** @type {any} */ (b).s - /** @type {any} */ (a).s);
}

/* ---------- B8. clauses ---------- */

/* "Also", "plus", "&" and "+" join questions the way "and" does; "or" does only when a new question starts after it
   ("is it odd or even" is one question, "when is lunch or when do we get out" is two). */
const SPLIT_RE =
	/\s*(?:,\s*(?:and|then|but)\b|\band\b|&|\+|\bthen\b|\balso\b|\bplus\b|\bor\s+(?=(?:what|whats|when|whens|wen|where|who|whos|how|hows|which)\b)|;|\?|[.!]\s+|[.!]$|\n)\s*/i;
const QWORD = /^(what|when|where|who|how|is|are|do|does|did|am|can|will|which)$/;
/** A part that stops on the start of a range ("when is lunch from"), and one that opens on its end ("to on finals day"). */
const RANGE_OPEN = /\b(?:from|between)$/i;
const RANGE_CLOSE = /^to\b/i;
/** A kind of day said as a limit on a day to come: "on the next minimum day". */
const NEXT_KIND =
	/ (?:on|for|during|in|if) (?:the |a |an )?(?:next|upcoming|coming) (?:minimumday|assembly|finals|block|regular|odd|even)\b/;
/** @param {string} part @param {Now} now */
function carriesIntent(part, now) {
	const c = normalise(part, now);
	// "when does it end" is one token once it is read, and still a question of its own.
	if (c.toks.length < 2) return c.toks.includes('itend');
	return c.toks.some((t) => QWORD.test(t) || INTENTS.some((it) => (it.cues[t] || 0) >= 3));
}
/**
 * A fragment too short to be a question, yet naming one ("now and next", "chemistry and where"):
 * folding it into the clause before would answer only half of what was asked.
 * @param {string} part @param {Now} now
 */
function dropsAQuestion(part, now) {
	const c = normalise(part, now);
	return (
		c.toks.some((t) => QWORD.test(t) || INTENTS.some((it) => (it.cues[t] || 0) >= 3)) ||
		// "until school ends" is a second question as surely as "when is lunch" is; folded into the first
		// clause it would turn "how long until lunch" into "how long until lunch ends".
		/^(until|till|before|after|at|by|from|for|since|during)$/.test(c.toks[0] || '') ||
		(c.toks.length >= 2 &&
			c.toks.some((t) => /^(end|ended|start|started|begin|over|done|finish|finished)$/.test(t)))
	);
}

/** @param {string} q @param {Now} now @returns {Ctx} */
function prepare(q, now) {
	const ctx = normalise(q, now);
	ctx.ents = extract(ctx);
	retagSenses(ctx);
	// What the question mentions that nothing here understands: possible class names or events. A word
	// that named a saved class, qualified one ("AP"), or named a holiday is understood.
	const E = ctx.ents;
	const used = E.cls?.used || [];
	E.unknown = unknownWords(ctx).filter(
		(w) => !used.includes(w) && !QUALIFIER.has(w) && !E.holiday?.words.includes(w)
	);
	if (hasFeed() && !ctx.ents.cls?.key) {
		const words = unknownWords(ctx).filter((w) => !GENERIC.has(w) && w.length >= 3);
		if (words.length && !ctx.ents.holiday) {
			const f = findEvent(ctx, words);
			if (f.hit || f.others.length) ctx.ents.title = words.join(' ');
		}
	}
	if (ctx.claimed) E.title = ctx.claimed;
	setFlags(ctx);
	return ctx;
}

/**
 * Split on "and", "then", "also", ";" and "?", keeping a part that carries no intent of its own with the
 * one before it ("break and lunch" stays one clause). A later clause is prepared on its own and keeps the
 * first one as its `lead`: what it may borrow from it is decided once it is known what it asks (see
 * answerClause), never before.
 * @param {string} q @param {Ctx} root @returns {Ctx[]|null|false} null: too many questions; false: one it can't take apart
 */
function splitClauses(q, root) {
	const now = root.now;
	// "Law and Justice" is one class: its "and" is not the start of a second question.
	for (const k of Object.keys(customNames)) {
		const name = String(customNames[k] || '').trim();
		if (!PLABELS[k] || !/\b(?:and|then|also|plus|or)\b|[,;.!?]/i.test(name)) continue;
		const ws = plain(name)
			.split(/[^A-Za-z0-9]+/)
			.filter(Boolean);
		if (ws.length < 2) continue;
		q = q.replace(
			new RegExp('(?<![A-Za-z0-9])' + ws.join('[^A-Za-z0-9]+') + '(?![A-Za-z0-9])', 'gi'),
			ws.join('_')
		);
	}
	const parts = q
		.split(SPLIT_RE)
		.map((x) => x.trim())
		.filter(Boolean);
	if (parts.length < 2) return [root];
	// Nobody asks nine questions at once, and preparing each of nine fragments is not free.
	if (parts.length > 8) return false;
	/** @type {string[]} */
	const merged = [];
	for (const p of parts) {
		// "When is lunch from and to": the "and" joins the two ends of a range, and what follows it ("to on finals
		// day") is the rest of the same question, not a second one.
		if (merged.length && RANGE_OPEN.test(merged[merged.length - 1]) && RANGE_CLOSE.test(p))
			merged[merged.length - 1] += ' ' + p;
		else if (!merged.length || carriesIntent(p, now)) merged.push(p);
		else if (dropsAQuestion(p, now)) return false;
		else merged[merged.length - 1] += ' ' + p;
	}
	if (merged.length === 1) return [root];
	if (merged.length > 2) return null;
	/** @type {Ctx[]} */
	const out = [];
	for (const text of merged) {
		const c = prepare(text, now);
		c.lead = out[0] || null;
		c.shout = root.shout;
		c.tag = root.tag;
		setFlags(c);
		out.push(c);
	}
	return out;
}

/**
 * The answers to several questions, in order, without saying twice what two of them say ("There's no school
 * today" is the answer to both "when is lunch" and "what's after").
 * @param {string[]} outs
 */
function joinOnce(outs) {
	/** @type {string[]} */
	const said = [];
	for (const o of outs)
		for (const sentence of o.split(/(?<=[.!?])\s+/))
			if (!said.includes(sentence)) said.push(sentence);
	return said.join(' ');
}

/** A clause that points back at the one before it: "whats after", "when does it end", "and then". */
const POINTS_BACK =
	/ (after|before|then) | (it|that) (end|start|begin|finish|over|ended|started|in) /;
const WH = /^(what|when|where|who|how|which)$/;
/** A word after which a question word is a relative, not a new question: "the day when", "know what". */
const RELATIVE =
	/^(day|days|time|times|period|periods|week|weeks|know|sure|idea|tell|see|check|find|wonder)$/;
/**
 * Two questions run together with nothing between them ("when is lunch when do we get out"): answering
 * one would read as the answer to both.
 * @param {string[]} toks
 */
function runOn(toks) {
	let n = 0;
	for (let i = 0; i < toks.length; i++)
		if (WH.test(toks[i]) && !RELATIVE.test(toks[i - 1] || '')) n++;
	return n >= 2;
}

/** The period the clause before one names, or "my next class" resolved to its period. @param {Ctx} lead @returns {string|null} */
const leadKey = (lead) =>
	lead.ents.periodKey ||
	lead.ents.cls?.key ||
	(lead.ents.periodRef ? periodRefKey(lead, /** @type {any} */ ({ id: 'period.time' })) : null);

/**
 * Answer one clause. The first stands alone. A later one borrows from the one before it only what it asks
 * for and does not name: a day when it asks about a day ("is there school monday, and what time do we get
 * out"), a class when it asks about a class ("when is chemistry, and where is it"). One that asks about the
 * clock, the next bell or the calendar keeps its own subject: "what's tomorrow's schedule, and how many days
 * until the next day off" is two questions about different days.
 * A day said only after the last question of two ("when is lunch and when do we get out tmrw") is said of both, unless
 * both ask the same thing (then they are two days to compare).
 * @param {Ctx} c @param {boolean} several is it one of several questions
 * @param {{days:Day[], type:string|null, next?:boolean, id:string, key:string}|null} [trail] the day the last of them names, for the first @returns {Reply|null}
 */
function answerClause(c, several, trail = null) {
	const lead = c.lead;
	const E = c.ents;
	// "...and when does it end", "...and when does it start": the thing the clause before it named.
	const back = !!lead && (c.has('itend') || POINTS_BACK.test(c.text));
	const nameless = !E.periodKey && !E.cls?.key;
	const k = lead ? leadKey(lead) : null;
	if (c.has('itend') && k) {
		c.toks = c.toks.map((t) => (t === 'itend' ? 'end' : t));
		E.unknown = E.unknown.filter((w) => w !== 'itend');
		E.periodKey = E.periodKey || k;
		if (!E.periodKeys.includes(k)) E.periodKeys.push(k);
		syncText(c);
		setFlags(c);
	}
	// "It" in "when does early lunch start and when does it end" is early lunch, not the student's own: the lunch the
	// first clause named goes with the key, or the question would be answered from the wrong table.
	const L0 = lead?.ents;
	const lent = back && nameless && k === 'LUNCH' && !E.slot && !!L0?.slot;
	if (lent && L0) {
		// Whatever else the first clause pinned down (a kind of day, a break, a time) is not said again here, and a
		// table read without it would be the wrong day's.
		if (L0.span || L0.type || L0.typeRef || L0.brk || L0.holiday || L0.title || L0.clock !== null)
			return null;
		E.slot = L0.slot;
		if (!E.days.length && !E.span) E.days = L0.days;
	}
	// A day said after the last of two questions is said of both (askEngine). A named lunch is answered here, before the
	// matcher could take it, so it takes the day too, unless the other question is about lunch as well: that is two days.
	if (several && !lead && trail && E.slot && !E.days.length && !E.span && trail.key !== 'LUNCH') {
		if (trail.type) return null;
		E.days = trail.days;
	}
	// The gates ran on the whole message; each of its questions meets them again on its own.
	if (several) {
		const gate = gateEarly(c);
		if (gate === false) return null;
		if (gate) return gate;
	}
	// A named lunch this clause is about, that its own gate did not answer, is not one to answer from the student's lunch.
	if (lent) return null;
	// "...and when does it end": with nothing before it to end, a question.
	if (c.has('itend')) return CLAR("The period you're in now, or the school day?");
	/** @type {{it:Intent|null}} */
	const info = { it: null };
	const alone = resolveOne(c, info);
	if (!lead) {
		const subject = E.periodKey || E.cls?.key || '';
		const takes =
			info.it &&
			// The same question twice about the same thing is two days to compare, not one day said once.
			(info.it.id !== trail?.id || subject !== trail?.key) &&
			info.it.req.some((n) => n === 'dateOrToday' || n === 'dateOrType' || n === 'date');
		if (trail && takes && !E.days.length && !E.span) {
			if (trail.type) {
				// An intent with no slot for a kind of day would answer for today: that is not what was asked. Nor is
				// "the next one" of a kind a day this looks up for a period.
				if (trail.next || !info.it?.req.includes('dateOrType')) return null;
				E.type = trail.type;
				E.typeRef = true;
			} else E.days = trail.days;
			setFlags(c);
			return resolveOne(c);
		}
		return alone;
	}
	const L = lead.ents;
	const need = info.it ? info.it.req : null;
	const takesDay =
		!need || need.some((n) => n === 'dateOrToday' || n === 'dateOrType' || n === 'date');
	const takesClass = !need || need.includes('period');
	let borrowed = false;
	if (takesDay && !E.days.length && !E.span && L.days.length) {
		E.days = L.days;
		borrowed = true;
	}
	if (!E.periodKey && !E.cls?.key) {
		// "...and whats after", "...and when does it end": the clause says it means the one before, whatever it asks.
		const k = leadKey(lead);
		if (k && POINTS_BACK.test(c.text)) {
			E.anchor = k;
			borrowed = true;
		}
		// Otherwise a class is lent only to a question about a class.
		if (takesClass && !E.cls && L.cls) {
			E.cls = L.cls;
			borrowed = true;
		}
	}
	if (!borrowed) return alone;
	setFlags(c);
	return resolveOne(c);
}

/* ---------- B1. entry point ---------- */

/**
 * The minute is floored, so every whole-minute count (14 minutes until, 9 minutes left) is the true time left
 * rounded UP, as the app's own countdown rounds (countdown.spec.js): 13 minutes 1 second is "14 minutes", and is
 * "13:01" in the one answer (what's next) that shows the seconds.
 * @param {Parts} p @returns {Now}
 */
const nowOf = (p) => ({ p, today: { y: p.y, m: p.m, d: p.d }, min: Math.floor(minutesOfDay(p)) });

/**
 * Answer a schedule question offline, or return null to hand it to the model.
 * @param {string} qRaw @param {Parts} p school-time "now", from partsInTZ
 * @returns {Reply|null}
 */
export function askEngine(qRaw, p) {
	const tidied = tidy(String(qRaw || ''));
	// Truncating would answer a different question ("... on a block day" cut off); the model can read it all.
	if (tidied.length > 300) return null;
	// "From and until", "between and through": the two ends of a range, said the way "from and to" is.
	const q = tidied.replace(
		/\b(from|between)(\s+and\s+)(?:until|till|til|through|thru)\b/gi,
		'$1$2to'
	);
	// A word in another script is dropped by normalise(), and what is left would be answered as the whole
	// question ("is there school 明天" is not "is there school today"). A bare number is no question either.
	const plain = q.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
	if (/[\p{L}\p{N}]/u.test(plain.replace(/\p{ASCII}/gu, '')) || !/[a-z]/i.test(plain)) return null;
	// "period -3": the minus sign is not a hyphen, and dropping it would answer period 3.
	if (/(?:^|[\s(])-\s*\d/.test(plain)) return null;
	const now = nowOf(p);
	const ctx = prepare(q, now);
	if (!ctx.toks.length) return null;
	if (offsetFromDate(ctx.text)) return null;
	// A feed title typed out whole may itself contain "and"; it is one thing, not two questions.
	const clauses = ctx.claimed ? [ctx] : splitClauses(q, ctx);
	ctx.apart = Array.isArray(clauses) && clauses.length > 1;
	const early = gateEarly(ctx);
	if (early === false) return null;
	if (early) return early;
	if (clauses === false) return null;
	if (!clauses) return CLAR("That's three questions — pick one and I'll answer it.");
	if (clauses.some((c) => runOn(c.toks))) return null;
	const several = clauses.length > 1;
	/** @type {{days:Day[], type:string|null, next?:boolean, id:string, key:string}|null} */
	let trail = null;
	// Only within one sentence: "when is lunch. when do we get out friday?" are two questions with a day each.
	const oneSentence = !/[.?!;\n]/.test(q.replace(/[.?!\s]+$/, ''));
	if (several && oneSentence) {
		const first = clauses[0].ents,
			last2 = clauses[1].ents;
		// A kind of day said last ("when is period 3 and lunch on finals day") is said of both, as a date is.
		const next = NEXT_KIND.test(clauses[1].text);
		const kind = !last2.days.length && !first.days.length && (last2.typeRef || next) && last2.type;
		if (
			(last2.days.length && !first.days.length) ||
			(kind && !first.type && !first.typeRef && !first.span && !first.brk)
		) {
			/** @type {{it:Intent|null}} */
			const last = { it: null };
			resolveOne(clauses[1], last);
			trail = {
				days: last2.days,
				type: kind || null,
				next,
				id: last.it?.id || '',
				key: last2.periodKey || last2.cls?.key || ''
			};
		}
	}
	const outs = [];
	let kind = /** @type {Kind} */ ('answer');
	for (const c of clauses) {
		const r = answerClause(c, several, c === clauses[0] ? trail : null);
		if (!r) return null; // any unresolved clause sends the whole question to the network
		// One question of several, answered with a question of its own, would hide the other answers.
		if (r.kind === 'clarify') return several ? null : r;
		if (r.kind === 'refuse') kind = 'refuse';
		outs.push(r.text);
	}
	return { text: joinOnce(outs), kind };
}

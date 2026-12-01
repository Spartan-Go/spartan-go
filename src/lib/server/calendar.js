// @ts-nocheck — plain JS, untyped (it began as a standalone serverless function).
// =============================================================================
// Spartan Go — live calendar sync (server route /api/calendar)
//
// Runs SERVER-SIDE: a browser page cannot read the district's calendar directly (the
// browser's CORS rule), and the district's website only answers browsers, so the
// server identifies itself as a normal browser (the User-Agent below).
// (The Edlio iCal *feed* is plain text and answers a server fetch — verified.)
//
// Fetches the LCUSD Edlio iCal (.ics) feed for the requested calendar id and
// returns clean JSON the app already understands:
//
//   { events:    { "MM/DD/YYYY": ["Event title", ...] },
//     overrides: { "MM/DD/YYYY": "MINIMUM" | "ASSEMBLY" | "NONE" | ... } }
//
// Calendar ids (from the LCUSD events page checkboxes):
//   0 District · 1 LCE · 2 LCHS 7/8 · 3 LCHS 9-12 · 4 PCR · 5 PCY · ...
// The app passes ?id=2 (7/8) or ?id=3 (9-12) to match the user's grade.
// =============================================================================

const FEED_BASE = 'https://www.lcusd.net/apps/events/ical/?id=';
/** How long an answer is good for (its Cache-Control max-age), and how long the route keeps and reuses it. */
export const FRESH_SECONDS = 1800;
const ALLOWED = { 0: 'District', 1: 'LCE', 2: 'LCHS 7/8', 3: 'LCHS 9-12', 4: 'PCR', 5: 'PCY' };

// title keyword -> bell schedule type. First match wins; keep conservative so we
// never apply wrong bell times. Ambiguous days (e.g. finals) get NO override and
// just fall back to the regular schedule for that weekday.
// ---------------------------------------------------------------------------
// SCHEDULE CLASSIFICATION
//
// Two layers:
//   1. Deterministic rules — fast, free, and the ONLY thing that can mark a day
//      "no school". Deliberately conservative: a wrong "no school" makes a
//      student miss class, which is the worst failure this app can have.
//   2. Optional LLM pass — for titles the rules can't confidently place
//      (e.g. "Homecoming Assembly", "1st Semester Final Exam Week Schedule").
//      Runs server-side only, batched into ONE call per invocation, and is
//      skipped entirely when no API key is configured.
// ---------------------------------------------------------------------------

// Only these phrases can cancel school. "Holiday" alone must NEVER qualify —
// "Holiday Choral Concert" and "Teacher/Staff Holiday Luncheon" are school days.
const NO_SCHOOL =
	/\b(no school|no classes|no students|not in session|non-?student day|school closed|campus closed|day off)\b/i;
const BREAK_DAY = /\b(winter|spring|fall|summer|thanksgiving)\s+break\b/i;

function digitsIn(s) {
	return new Set((s.match(/[1-6]/g) || []).map(Number));
}
function sameSet(a, b) {
	return a.size === b.size && [...b].every((x) => a.has(x));
}

// Returns { type, confidence } — confidence "high" means don't ask the LLM.
function ruleClassify(title) {
	const t = title.replace(/\\,/g, ',');

	if (NO_SCHOOL.test(t) || BREAK_DAY.test(t)) return { type: 'NONE', confidence: 'high' };
	if (/\bminimum day\b/i.test(t)) return { type: 'MINIMUM', confidence: 'high' };
	if (/\bno block\b/i.test(t) || /\bregular schedule\b/i.test(t))
		return { type: 'REGULAR', confidence: 'high' };

	// Block days — accept ANY order ("Block Day 3,1,5" is the same as 1,3,5).
	if (/\bblock\b/i.test(t)) {
		const d = digitsIn(t);
		if (sameSet(d, new Set([1, 3, 5]))) return { type: 'BLOCK_ODD', confidence: 'high' };
		if (sameSet(d, new Set([2, 4, 6]))) return { type: 'BLOCK_EVEN', confidence: 'high' };
	}
	if (/\bassembly schedule\b/i.test(t)) return { type: 'ASSEMBLY', confidence: 'high' };

	// Ambiguous-but-likely: named assemblies and finals weeks change bell times,
	// but the title alone doesn't prove it. Hand these to the LLM if available.
	if (/\bassembly\b/i.test(t)) return { type: null, confidence: 'ask', hint: 'assembly' };
	if (/\bfinals?\b|\bfinal exam\b/i.test(t))
		return { type: null, confidence: 'ask', hint: 'finals' };
	if (/\bschedule\b/i.test(t) || /\bearly release\b|\bearly dismissal\b/i.test(t))
		return { type: null, confidence: 'ask', hint: 'schedule' };

	return { type: null, confidence: 'none' };
}

// Pull a dismissal time out of a title, e.g. "Early Release 1:05pm" -> "1:05 PM".
function extractNote(title) {
	const m = title.match(
		/(?:early release|early dismissal|dismissal|school ends at|ends at)\s*:?\s*(\d{1,2}:\d{2})\s*([ap])\.?m\.?/i
	);
	if (m) return 'Early release ' + m[1] + ' ' + m[2].toUpperCase() + 'M';
	const p = title.match(/\((\d{1,2}:\d{2})\s*([ap])\.?m\.?\)/i);
	if (p) return 'Dismissal ' + p[1] + ' ' + p[2].toUpperCase() + 'M';
	return null;
}

// Known-title cache. The free GLM tier frequently returns 429 (model busy), so
// these were classified once and baked in. The live LLM call is only needed for
// titles the school invents later — which keeps the app correct even offline.
const SEED_CLASSIFICATIONS = {
	'1st Semester, 7-12 Final Exam Week Schedule | Early Release 1:05pm': 'FINALS',
	'2nd Semester, 7-12 Final Exam Schedule | Early Release 1:05pm': 'FINALS',
	'Final Exam (Periods 1 & 6)': 'FINALS',
	'Final Exam (Periods 1&6)': 'FINALS',
	'Final Exam (Periods 2 & 5)': 'FINALS',
	'Final Exam (Periods 2&5)': 'FINALS',
	'Final Exam (Periods 3 & 4)': 'FINALS',
	'Final Exam (Periods 3&4)': 'FINALS',
	'Finals (1,6)': 'FINALS',
	'Finals (2,5)': 'FINALS',
	'Finals (3,4)': 'FINALS',
	'Finals Week (school ends at 1:03 PM)': 'FINALS',
	'Homecoming Assembly': 'ASSEMBLY',
	'Senior Finals': 'FINALS',
	'Welcome Back Assembly': 'ASSEMBLY',
	'7/8 Musical - Matilda - Assembly': 'ASSEMBLY',
	'Senior  Salute Assembly': 'ASSEMBLY',
	'Senior Salute Assembly': 'ASSEMBLY',
	'Spring Sports Assembly': 'ASSEMBLY',
	'Winter Assembly': 'ASSEMBLY',
	'Winter Sports Assembly': 'ASSEMBLY',
	'Spring Assembly': 'ASSEMBLY'
};

const VALID_TYPES = ['REGULAR', 'BLOCK_ODD', 'BLOCK_EVEN', 'ASSEMBLY', 'MINIMUM', 'FINALS', 'NONE'];

// ---- LLM layer — provider chain lives in _llm.js (shared with summary.js) ----
import { llmConfig, chat } from './llm.js';

async function llmClassify(titles) {
	if (!llmConfig() || !titles.length) return {};
	const prompt =
		`You map US high-school calendar event titles to bell-schedule types.\n` +
		`Allowed types: ${VALID_TYPES.join(', ')}.\n\n` +
		`Rules:\n` +
		`- ASSEMBLY: a school-wide assembly/rally that shifts bell times (e.g. "Homecoming Assembly").\n` +
		`- FINALS: final-exam week schedules, usually with an early release.\n` +
		`- MINIMUM: shortened day.\n` +
		`- BLOCK_ODD: periods 1,3,5 meet. BLOCK_EVEN: periods 2,4,6 meet.\n` +
		`- NONE: no school at all.\n` +
		`- REGULAR: a normal day, OR any event that does NOT change bell times ` +
		`(concerts, rehearsals, luncheons, games, performances, meetings, picture day, deadlines).\n` +
		`When unsure, answer REGULAR. Never invent a type outside the list.\n\n` +
		`Reply with JSON only, mapping each item number to a type, e.g. {"1":"ASSEMBLY","2":"REGULAR"}.\n\n` +
		`Titles:\n` +
		titles.map((t, i) => `${i + 1}. ${t}`).join('\n');

	// Raced and deadline-bounded like every other call. This used to walk the
	// providers one at a time from a random offset, so six slow ones at 9s each
	// could take 54s — far past the 10s a function was allowed on the old host (BUG-API-01).
	const parses = (t) => {
		try {
			return !!JSON.parse(t) && typeof JSON.parse(t) === 'object';
		} catch {
			return false;
		}
	};
	const res = await chat(prompt, { expectJson: true, validate: parses, deadlineMs: 6000 });
	if (!res) return {};
	const json = JSON.parse(res.text);
	const out = {};
	for (const k of Object.keys(json)) {
		const idx = parseInt(k, 10) - 1;
		const type = String(json[k]).toUpperCase().trim();
		if (titles[idx] && VALID_TYPES.includes(type)) out[titles[idx]] = type;
	}
	if (Object.keys(out).length) out.__provider = res.provider;
	return out;
}

function unfold(ics) {
	return ics.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
}
function pad(n) {
	return String(n).padStart(2, '0');
}
function key(y, m, d) {
	return `${pad(m)}/${pad(d)}/${y}`;
}
function unesc(s) {
	// every change below starts from a backslash, so text without one (nearly all of it) only needs trimming
	if (s.indexOf('\\') === -1) return s.trim();
	return s
		.replace(/\\n/gi, ' ')
		.replace(/\\,/g, ',')
		.replace(/\\;/g, ';')
		.replace(/\\\\/g, '\\')
		.trim();
}
function fmt12(hhmm) {
	let h = +hhmm.slice(0, 2);
	const m = hhmm.slice(2, 4);
	const ap = h >= 12 ? 'PM' : 'AM';
	h = h % 12 || 12;
	return m === '00' ? `${h} ${ap}` : `${h}:${m} ${ap}`;
}
/** Whether the `n` characters of `s` from `at` are all digits. @param {string} s @param {number} at @param {number} n */
function digitsAt(s, at, n) {
	if (s.length < at + n) return false;
	for (let i = at; i < at + n; i++) {
		const c = s.charCodeAt(i);
		if (c < 48 || c > 57) return false;
	}
	return true;
}
function ymd(v) {
	// A date as the feed writes it (20261119, or 20261119T133000) starts with its 8 digits, which is also where
	// the pattern below would find them first.
	if (digitsAt(v, 0, 8)) return { y: +v.slice(0, 4), m: +v.slice(4, 6), d: +v.slice(6, 8) };
	const m = v.match(/(\d{4})(\d{2})(\d{2})/);
	return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
}
/** The time of day in a DTSTART value (20261119T133000 -> "1:30 PM"), or null when it has none. @param {string} v */
function timeOf(v) {
	// After 8 digits the first T is the one at 8, so this finds what v.match(/T(\d{2})(\d{2})/) finds
	if (digitsAt(v, 0, 8) && v.charCodeAt(8) === 84 && digitsAt(v, 9, 4))
		return fmt12(v.slice(9, 13));
	const t = v.match(/T(\d{2})(\d{2})/);
	return t ? fmt12(t[1] + t[2]) : null;
}
function minusDay(o) {
	const d = new Date(Date.UTC(o.y, o.m - 1, o.d - 1));
	return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
}
const DAY_MS = 86400000;
/** The day number (days since 1970-01-01, UTC) of a date. @param {{ y: number, m: number, d: number }} o */
const dayNumber = (o) => Date.UTC(o.y, o.m - 1, o.d) / DAY_MS;
/** The most days one event is spread over (a year and a bit), so a wrong end date cannot make the answer huge. */
const MAX_EVENT_DAYS = 370;

// The properties parseICS reads. Every other line of an event (UID, DTSTAMP, CREATED, SEQUENCE, STATUS, ...) is skipped.
const WANTED = new Set(['SUMMARY', 'DTSTART', 'DTEND', 'DURATION', 'LOCATION', 'URL']);

// Reads one event at a time, line by line, without splitting the feed into arrays of lines: on a Worker every
// millisecond of CPU counts (Cloudflare's Free plan allows 10 per request), and the real feed is ~300 KB, ~9,000
// lines, of which only about a third are read. What comes out is exactly what the earlier split-everything version
// produced (calendar.spec.js keeps that version and compares the two on generated feeds).
function parseICS(ics) {
	const out = [];
	const text = unfold(ics);
	const BEGIN = 'BEGIN:VEVENT';
	let from = text.indexOf(BEGIN);
	while (from !== -1) {
		from += BEGIN.length;
		const next = text.indexOf(BEGIN, from); // the next event starts here, so this one cannot reach past it
		const limit = next === -1 ? text.length : next;
		let stop = text.indexOf('END:VEVENT', from);
		if (stop === -1 || stop > limit) stop = limit;
		let summary = '',
			start = null,
			end = null,
			endDateOnly = false,
			durDays = 0,
			time = null,
			loc = null,
			url = null;
		for (let pos = from; pos <= stop;) {
			let nl = text.indexOf('\n', pos);
			if (nl === -1 || nl > stop) nl = stop;
			// a line is the text up to \n, without the \r of a \r\n
			const lineEnd = nl > pos && text.charCodeAt(nl - 1) === 13 ? nl - 1 : nl;
			const colon = text.indexOf(':', pos);
			if (colon !== -1 && colon < lineEnd) {
				let nameEnd = pos; // the name ends at the first ";" (parameters follow) or at the colon
				while (nameEnd < colon && text.charCodeAt(nameEnd) !== 59) nameEnd++;
				// Upper-casing can only make a name longer, so a name of more than 8 characters is never a wanted one
				if (nameEnd - pos <= 8) {
					const k = text.slice(pos, nameEnd).toUpperCase();
					if (WANTED.has(k)) {
						const val = text.slice(colon + 1, lineEnd);
						if (k === 'SUMMARY') summary = unesc(val);
						else if (k === 'DTSTART') {
							start = ymd(val);
							const t = timeOf(val);
							if (t !== null) time = t;
						} else if (k === 'DTEND') {
							end = ymd(val);
							endDateOnly =
								/VALUE=DATE\b/i.test(text.slice(pos, colon)) || /^\s*\d{8}\s*$/.test(val);
						} else if (k === 'DURATION') {
							const m = val.match(/P(?:(\d+)W)?(?:(\d+)D)?/);
							if (m) durDays = +(m[1] || 0) * 7 + +(m[2] || 0);
						} else if (k === 'LOCATION') {
							const l = unesc(val);
							if (l) loc = l;
						} else if (k === 'URL') url = val.trim();
					}
				}
			}
			pos = nl + 1;
		}
		from = next;
		if (!summary || !start) continue;
		// Inclusive last day. A pure-date DTEND is exclusive (RFC 5545) -> step back;
		// a DTEND with a time (Edlio uses ...T235959) is inclusive -> keep as-is.
		let last = start;
		if (end) last = endDateOnly ? minusDay(end) : end;
		else if (durDays > 1) {
			const d = new Date(Date.UTC(start.y, start.m - 1, start.d + durDays - 1));
			last = { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
		}
		if (
			new Date(Date.UTC(last.y, last.m - 1, last.d)) <
			new Date(Date.UTC(start.y, start.m - 1, start.d))
		)
			last = start;
		out.push({ summary, start, last, time, loc, url });
	}
	return out;
}

function detectType(title) {
	const r = ruleClassify(title);
	return r.confidence === 'high' ? r.type : null;
}

/**
 * How long the school's feed gets to answer, headers and the whole text together. Cloudflare puts no time limit of its
 * own on a request a Worker makes (the old host cut a function off at 10 s), so without this a feed that accepts the
 * connection and never answers would hold its reading, and every request that joined it, for ever. Normally the feed
 * answers in well under a second.
 */
export const FEED_TIMEOUT_MS = 8000;

async function fetchFeed(url) {
	const ctl = new AbortController();
	let timer;
	// The clock does not depend on fetch being polite about its signal: when the time is up this rejects at once,
	// and the abort then lets go of the connection.
	const late = new Promise((_, reject) => {
		timer = setTimeout(() => {
			const e = new Error(`the feed did not answer within ${FEED_TIMEOUT_MS / 1000} s`);
			e.name = 'TimeoutError';
			reject(e);
			ctl.abort(e);
		}, FEED_TIMEOUT_MS);
	});
	const read = (async () => {
		const res = await fetch(url, {
			signal: ctl.signal,
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
				Accept: 'text/calendar, text/plain, */*'
			}
		});
		if (!res.ok) throw new Error('HTTP ' + res.status);
		return res.text();
	})();
	// If the clock wins, this read fails later (it was aborted): that must not be reported as unhandled.
	read.catch(() => {});
	try {
		return await Promise.race([read, late]);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * The calendar id a request means: one of the six the school publishes, or 2 (LCHS 7/8) for anything else. Anything
 * else (a missing id, a made-up one) is the same calendar as 2, and the route's cache treats it so. Only the six
 * ids count: a name that Object itself has (constructor, __proto__, toString) used to pass for one.
 * @param {string} requestedId
 */
export function calendarId(requestedId) {
	return Object.hasOwn(ALLOWED, requestedId) ? requestedId : '2';
}

export async function syncFeed(requestedId) {
	const id = calendarId(requestedId);
	const events = {},
		overrides = {},
		notes = {};
	let error = null,
		timedOut = false,
		aiUsed = false,
		aiResolved = 0,
		aiProvider = null;
	try {
		const ics = await fetchFeed(FEED_BASE + id);
		const parsed = parseICS(ics);
		// A 200 is not proof of a calendar: a bot check or error page that the school's server answers with 200, an empty
		// body or junk all used to come out as a good calendar with no days. That answer was cached and sent on, and the
		// phones replaced their saved copy with it, so assemblies and minimum days vanished (the BUG-CAL-05 failure).
		// The two feeds the app reads hold hundreds of events, so an answer with none is not a calendar: it takes the
		// 502 path (never cached, and the phone keeps its saved copy).
		if (parsed.length === 0)
			throw new Error(
				/BEGIN:VCALENDAR/i.test(ics)
					? 'the feed had no events'
					: 'the feed did not look like a calendar'
			);

		// Pass 1 — deterministic rules over every distinct title.
		const decided = {}; // title -> type
		const askList = []; // titles the rules could not confidently place
		for (const t of [...new Set(parsed.map((e) => e.summary))]) {
			const r = ruleClassify(t);
			if (r.confidence === 'high') decided[t] = r.type;
			else if (SEED_CLASSIFICATIONS[t]) decided[t] = SEED_CLASSIFICATIONS[t];
			else if (r.confidence === 'ask') askList.push(t);
		}

		// Pass 2 — one batched LLM call for the leftovers (skipped without a key).
		if (askList.length && llmConfig()) {
			aiUsed = true;
			const guessed = await llmClassify(askList);
			if (guessed.__provider) {
				aiProvider = guessed.__provider;
				delete guessed.__provider;
			}
			for (const t of Object.keys(guessed)) {
				// The model may never cancel school; only rules can do that.
				if (guessed[t] !== 'NONE') {
					decided[t] = guessed[t];
					aiResolved++;
				}
			}
		}

		/** @type {Map<number, string>} the key of each day, made once: the same days come up for many events */
		const keys = new Map();
		/** @type {Map<string, string | null>} the same title comes up on many days: its note is read once */
		const noteOf = new Map();
		for (const ev of parsed) {
			const type = decided[ev.summary] || null;
			let note = noteOf.get(ev.summary);
			if (note === undefined) noteOf.set(ev.summary, (note = extractNote(ev.summary)));
			const lastDay = dayNumber(ev.last);
			for (
				let n = dayNumber(ev.start), count = 0;
				n <= lastDay && count < MAX_EVENT_DAYS;
				n++, count++
			) {
				let k = keys.get(n);
				if (k === undefined) {
					const d = new Date(n * DAY_MS);
					k = key(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
					keys.set(n, k);
				}
				// The same title is listed once a day, however many times the feed repeats it
				const day = events[k] || (events[k] = []);
				if (!day.some((e) => e.t === ev.summary)) {
					const obj = { t: ev.summary };
					if (ev.time) obj.time = ev.time;
					if (ev.loc) obj.loc = ev.loc;
					if (ev.url) obj.url = ev.url;
					day.push(obj);
				}
				// "No school" always wins: it used to lose to whichever event came
				// first, so a closure listed after an assembly was ignored (BUG-API-13).
				if (type === 'NONE') overrides[k] = 'NONE';
				else if (type && type !== 'REGULAR' && !overrides[k]) overrides[k] = type;
				if (note && !notes[k]) notes[k] = note;
			}
		}
	} catch (e) {
		// Bounded: a runtime error (a redirect chain, say) can carry a long string, and this goes into the 502's body.
		error = String(e.message || e).slice(0, 120);
		timedOut = e?.name === 'TimeoutError';
	}
	return {
		status: error ? 502 : 200,
		// Whether the feed ran out of time (the route does not try again for a request that waited on such a reading)
		timedOut,
		// Only a good response may be cached; a 502 used to be edge-cached for 30
		// minutes, so one feed blip stuck around (BUG-API-06).
		cacheControl: error ? 'no-store' : `public, max-age=${FRESH_SECONDS}`,
		body: {
			events,
			overrides,
			notes,
			meta: {
				id,
				calendar: ALLOWED[id],
				error,
				ai: aiUsed,
				aiResolved,
				aiProvider,
				generated: new Date().toISOString()
			}
		}
	};
}

export { parseICS, detectType, ruleClassify, extractNote, llmClassify, SEED_CLASSIFICATIONS };

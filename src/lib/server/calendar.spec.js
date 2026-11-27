/**
 * The school-calendar reader (src/lib/server/calendar.js): what it makes of the feed, and that the faster
 * single-pass parser still reads feeds exactly as the earlier split-everything one did.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import {
	parseICS,
	syncFeed as syncFeedTyped,
	calendarId,
	FEED_TIMEOUT_MS,
	ruleClassify,
	extractNote,
	SEED_CLASSIFICATIONS
} from './calendar.js';

/** The answer of syncFeed, as plain data a test can look into. @param {string} id @returns {Promise<any>} */
const syncFeed = (id) => syncFeedTyped(id);

// ---------------------------------------------------------------------------------------------------------------
// parseICS: what the app reads out of the school's feed
// ---------------------------------------------------------------------------------------------------------------

describe('parseICS', () => {
	it('reads the fields the app uses from a plain event, whatever the line endings', () => {
		const lines = [
			'BEGIN:VCALENDAR',
			'BEGIN:VEVENT',
			'UID:1@x',
			'DTSTART;TZID=US/Pacific:20261119T133000',
			'DTEND;TZID=US/Pacific:20261119T143000',
			'SUMMARY:Choir\\, Winter Concert',
			'LOCATION:Gym',
			'URL:https://example.org/e/1/',
			'END:VEVENT',
			'END:VCALENDAR'
		];
		const want = [
			{
				summary: 'Choir, Winter Concert',
				start: { y: 2026, m: 11, d: 19 },
				last: { y: 2026, m: 11, d: 19 },
				time: '1:30 PM',
				loc: 'Gym',
				url: 'https://example.org/e/1/'
			}
		];
		expect(parseICS(lines.join('\r\n') + '\r\n')).toEqual(want);
		expect(parseICS(lines.join('\n'))).toEqual(want);
	});

	it('joins folded lines, reads names in any case and with parameters, and the last repeat wins', () => {
		const feed = [
			'BEGIN:VEVENT',
			'summary;LANGUAGE=en:Long',
			' title folded',
			'DTSTART;VALUE=DATE:20261101',
			'dtstart;value=date:20261102',
			'END:VEVENT'
		].join('\r\n');
		expect(parseICS(feed)).toEqual([
			{
				summary: 'Longtitle folded', // the fold (a newline and one space) is taken out, nothing else
				start: { y: 2026, m: 11, d: 2 },
				last: { y: 2026, m: 11, d: 2 },
				time: null,
				loc: null,
				url: null
			}
		]);
	});

	it('works out the last day: a date-only end is exclusive, a timed end is not, a duration counts days', () => {
		const ev = (/** @type {string[]} */ ...more) =>
			parseICS(
				['BEGIN:VEVENT', 'SUMMARY:A', 'DTSTART;VALUE=DATE:20261101', ...more, 'END:VEVENT'].join(
					'\n'
				)
			)[0].last;
		expect(ev('DTEND;VALUE=DATE:20261105')).toEqual({ y: 2026, m: 11, d: 4 });
		expect(ev('DTEND:20261105T235959')).toEqual({ y: 2026, m: 11, d: 5 });
		expect(ev('DURATION:P3D')).toEqual({ y: 2026, m: 11, d: 3 });
		expect(ev('DURATION:P1W')).toEqual({ y: 2026, m: 11, d: 7 });
		expect(ev('DURATION:P1D')).toEqual({ y: 2026, m: 11, d: 1 });
		expect(ev('DTEND;VALUE=DATE:20261030')).toEqual({ y: 2026, m: 11, d: 1 }); // ends before it starts: one day
	});

	it('skips an event with no summary or no start, and ignores look-alike names and an alarm inside an event', () => {
		const feed = [
			'BEGIN:VEVENT',
			'DTSTART:20261101',
			'END:VEVENT',
			'BEGIN:VEVENT',
			'SUMMARY:No start',
			'END:VEVENT',
			'BEGIN:VEVENT',
			'X-SUMMARY:nope',
			'SUMMARYX:nope',
			'SUMMARY:Real',
			'DTSTART:20261103',
			'END:VEVENT'
		].join('\n');
		expect(parseICS(feed).map((e) => e.summary)).toEqual(['Real']);
	});

	it('copes with nothing at all, and with an event that never closes', () => {
		expect(parseICS('')).toEqual([]);
		expect(parseICS('BEGIN:VCALENDAR\nEND:VCALENDAR')).toEqual([]);
		expect(parseICS('BEGIN:VEVENT\nSUMMARY:A\nDTSTART:20261101')).toHaveLength(1);
	});
});

// ---------------------------------------------------------------------------------------------------------------
// The single-pass reader against the split-everything one it replaced
// ---------------------------------------------------------------------------------------------------------------

// The earlier parseICS, kept as it was: it splits the feed into events and every event into lines. The reader in
// calendar.js looks at the same text one line at a time to spend less CPU (a Worker on the Free plan gets 10 ms a
// request); these tests hold it to giving the same answer on feeds of every odd shape.
/** @param {string} s */
const refUnesc = (s) =>
	s.replace(/\\n/gi, ' ').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\').trim();
/** @param {string} hhmm */
const refFmt12 = (hhmm) => {
	let h = +hhmm.slice(0, 2);
	const m = hhmm.slice(2, 4);
	const ap = h >= 12 ? 'PM' : 'AM';
	h = h % 12 || 12;
	return m === '00' ? `${h} ${ap}` : `${h}:${m} ${ap}`;
};
/** @param {string} v */
const refYmd = (v) => {
	const m = v.match(/(\d{4})(\d{2})(\d{2})/);
	return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
};
/** @param {{ y: number, m: number, d: number }} o */
const refParts = (o) => {
	const d = new Date(Date.UTC(o.y, o.m - 1, o.d));
	return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
};
/** @param {string} ics */
function refParseICS(ics) {
	/** @type {any[]} */
	const out = [];
	const unfolded = ics.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
	for (const blk of unfolded.split('BEGIN:VEVENT').slice(1)) {
		const body = blk.split('END:VEVENT')[0];
		let summary = '',
			/** @type {any} */ start = null,
			/** @type {any} */ end = null,
			endDateOnly = false,
			durDays = 0,
			/** @type {string | null} */ time = null,
			/** @type {string | null} */ loc = null,
			/** @type {string | null} */ url = null;
		for (const line of body.split(/\r?\n/)) {
			const i = line.indexOf(':');
			if (i < 0) continue;
			const rawKey = line.slice(0, i),
				val = line.slice(i + 1),
				k = rawKey.split(';')[0].toUpperCase();
			if (k === 'SUMMARY') summary = refUnesc(val);
			else if (k === 'DTSTART') {
				start = refYmd(val);
				const t = val.match(/T(\d{2})(\d{2})/);
				if (t) time = refFmt12(t[1] + t[2]);
			} else if (k === 'DTEND') {
				end = refYmd(val);
				endDateOnly = /VALUE=DATE\b/i.test(rawKey) || /^\s*\d{8}\s*$/.test(val);
			} else if (k === 'DURATION') {
				const m = val.match(/P(?:(\d+)W)?(?:(\d+)D)?/);
				if (m) durDays = +(m[1] || 0) * 7 + +(m[2] || 0);
			} else if (k === 'LOCATION') {
				const l = refUnesc(val);
				if (l) loc = l;
			} else if (k === 'URL') url = val.trim();
		}
		if (!summary || !start) continue;
		let last = start;
		if (end) last = endDateOnly ? refParts({ y: end.y, m: end.m, d: end.d - 1 }) : end;
		else if (durDays > 1) last = refParts({ y: start.y, m: start.m, d: start.d + durDays - 1 });
		if (Date.UTC(last.y, last.m - 1, last.d) < Date.UTC(start.y, start.m - 1, start.d))
			last = start;
		out.push({ summary, start, last, time, loc, url });
	}
	return out;
}

/**
 * The earlier way of spreading events over days, one Date at a time. Takes the events a reader found and returns
 * what syncFeed answers, with the rules alone deciding (no AI key in these tests).
 * @param {any[]} events
 */
function refExpand(events) {
	/** @type {Record<string, any[]>} */ const days = {};
	/** @type {Record<string, string>} */ const overrides = {};
	/** @type {Record<string, string>} */ const notes = {};
	/** @type {Record<string, string | null>} */ const decided = {};
	for (const t of new Set(events.map((e) => e.summary))) {
		const r = ruleClassify(t);
		if (r.confidence === 'high') decided[t] = r.type;
		else if (/** @type {Record<string, string>} */ (SEED_CLASSIFICATIONS)[t])
			decided[t] = /** @type {Record<string, string>} */ (SEED_CLASSIFICATIONS)[t];
	}
	const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
	for (const ev of events) {
		const type = decided[ev.summary] || null;
		const note = extractNote(ev.summary);
		const c = new Date(Date.UTC(ev.start.y, ev.start.m - 1, ev.start.d));
		const stop = new Date(Date.UTC(ev.last.y, ev.last.m - 1, ev.last.d));
		for (let n = 0; c <= stop && n < 370; n++, c.setUTCDate(c.getUTCDate() + 1)) {
			const k = `${pad(c.getUTCMonth() + 1)}/${pad(c.getUTCDate())}/${c.getUTCFullYear()}`;
			const obj = /** @type {Record<string, string>} */ ({ t: ev.summary });
			if (ev.time) obj.time = ev.time;
			if (ev.loc) obj.loc = ev.loc;
			if (ev.url) obj.url = ev.url;
			days[k] || (days[k] = []);
			if (!days[k].some((e) => e.t === obj.t)) days[k].push(obj);
			if (type === 'NONE') overrides[k] = 'NONE';
			else if (type && type !== 'REGULAR' && !overrides[k]) overrides[k] = type;
			if (note && !notes[k]) notes[k] = note;
		}
	}
	return { events: days, overrides, notes };
}

/** A small repeatable random source, so a failure can be run again. @param {number} seed */
function rng(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * A feed made of events with every kind of oddity the reader has to agree with the old one about: line endings,
 * folded lines, parameters, any case, repeats, missing and broken fields, text that looks like markup.
 * @param {number} seed
 */
function oddFeed(seed) {
	const rand = rng(seed);
	/** @template T @param {T[]} xs @returns {T} */
	const pick = (xs) => xs[Math.floor(rand() * xs.length)];
	const nl = pick(['\r\n', '\n', '\r\n']);
	const titles = [
		'Winter Break - No School',
		'7-12 Minimum Day (1:03pm)',
		'Block Day 3,1,5',
		'Block Day 2\\,4\\,6',
		'Homecoming Assembly',
		'Senior Finals',
		'Early Release 1:05pm',
		'Holiday Choral Concert',
		'Choir\\; Winter \\\\ Concert\\nsecond line',
		'Café – Très bien 🎉',
		'Mystery Rally',
		'  padded title  '
	];
	const date = () => {
		const y = pick([2025, 2026, 2026, 2026, 2027, 2028, 1999, 2099]);
		const m = pick([1, 2, 3, 6, 9, 11, 12, 12, 13]);
		const d = pick([1, 2, 15, 28, 29, 30, 31, 31, 32]);
		return `${String(y).padStart(4, '0')}${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`;
	};
	const clock = () => `T${pick(['00', '09', '12', '13', '23'])}${pick(['00', '05', '30', '59'])}00`;
	/** @param {string} name */
	const cased = (name) =>
		pick([name, name, name, name.toLowerCase(), name[0] + name.slice(1).toLowerCase()]);
	/** @type {string[]} */
	const events = [];
	const count = 1 + Math.floor(rand() * 14);
	for (let i = 0; i < count; i++) {
		/** @type {string[]} */
		const lines = [];
		const at = date();
		const prop = (/** @type {string} */ name, /** @type {string} */ value) => {
			const params = pick(['', '', '', ';VALUE=DATE', ';TZID=US/Pacific', ';LANGUAGE=en;X=1']);
			lines.push(`${cased(name)}${params}:${value}`);
		};
		if (rand() < 0.5) lines.push(`UID:${i}@example`, 'DTSTAMP:20261101T000000Z', 'SEQUENCE:3');
		if (rand() < 0.92) prop('SUMMARY', pick(titles));
		if (rand() < 0.95) prop('DTSTART', rand() < 0.5 ? at : at + clock());
		if (rand() < 0.5) prop('DTEND', rand() < 0.5 ? date() : date() + clock());
		if (rand() < 0.25)
			prop('DURATION', pick(['P1D', 'P2D', 'P3D', 'P1W', 'P1W2D', 'PT1H', 'P400D']));
		if (rand() < 0.3) prop('LOCATION', pick(['Gym', 'Room\\, 12', '', '  ', 'Café']));
		if (rand() < 0.3)
			prop('URL', pick(['https://example.org/e/1/', ' https://example.org/e/2 ', '']));
		if (rand() < 0.2) prop('SUMMARY', pick(titles)); // a repeat: the last one wins
		if (rand() < 0.2)
			lines.push('X-SUMMARY:nope', 'SUMMARYX:nope', 'DESCRIPTION:a: b; c\\, d', 'CATEGORIES:x');
		if (rand() < 0.1) lines.push('no colon on this line', '');
		if (rand() < 0.1) lines.push('DESCRIPTION:text END:VEVENT SUMMARY:hidden');
		// a long value folded over lines, as the school's feed does
		if (rand() < 0.3) {
			const j = lines.findIndex((l) => /^summary/i.test(l));
			if (j >= 0 && lines[j].length > 14) {
				const cut = 10 + Math.floor(rand() * (lines[j].length - 12));
				lines[j] = lines[j].slice(0, cut) + nl + pick([' ', '\t']) + lines[j].slice(cut);
			}
		}
		if (rand() < 0.15) lines.reverse();
		const closed = rand() < 0.9;
		events.push(['BEGIN:VEVENT', ...lines, ...(closed ? ['END:VEVENT'] : [])].join(nl));
	}
	return [
		rand() < 0.5 ? 'BEGIN:VCALENDAR' + nl + 'VERSION:2.0' + nl : '',
		events.join(nl),
		rand() < 0.5 ? nl + 'END:VCALENDAR' + nl : ''
	].join('');
}

describe('the single-pass reader gives what the split-everything one gave', () => {
	it('on 400 odd feeds', () => {
		for (let seed = 1; seed <= 400; seed++) {
			const feed = oddFeed(seed);
			expect(parseICS(feed), `feed ${seed}`).toEqual(refParseICS(feed));
		}
	});

	it('on the odd corners, one by one', () => {
		const corners = [
			'',
			'BEGIN:VEVENT',
			'BEGIN:VEVENT\r\nSUMMARY:A\r\nDTSTART:20261101\r\nEND:VEVENT',
			'BEGIN:VEVENT\nSUMMARY:A\nDTSTART:20261101\nBEGIN:VEVENT\nSUMMARY:B\nDTSTART:20261102\nEND:VEVENT', // never closed, then another
			'BEGIN:VEVENT\nSUMMARY:A\nDTSTART:20261101\nEND:VEVENT\nSUMMARY:outside\nBEGIN:VEVENT\nSUMMARY:B\nDTSTART:20261102', // text between events
			'BEGIN:VEVENT\nSUMMARY:A END:VEVENT B\nDTSTART:20261101\nEND:VEVENT', // closing text inside a line
			'BEGINBEGIN:VEVENT\nSUMMARY:A\nDTSTART:20261101\nEND:VEVENT',
			'BEGIN:VEVENT\r\r\nSUMMARY:A\r\r\nDTSTART:20261101\r\nEND:VEVENT', // a stray carriage return
			'BEGIN:VEVENT\nSUMMARY:A\nDTSTART:2026-11-01\nEND:VEVENT', // no 8 digits in a row
			'BEGIN:VEVENT\nSUMMARY:A\nDTSTART:x20261101T1330\nEND:VEVENT', // digits that do not start the value
			'BEGIN:VEVENT\nSUMMARY:A\nDTSTART:20261101 T1330\nDTSTART:20261102T0905\nEND:VEVENT', // a time, then a date with none
			'BEGIN:VEVENT\nSUMMARY:A\nDTSTART:20261101T1330\nDTSTART:20261102\nEND:VEVENT', // the time stays, as before
			'BEGIN:VEVENT\nSUMMARY:A\nDTSTART:20261101\nDTEND:  20261103  \nEND:VEVENT',
			'BEGIN:VEVENT\nSUMMARY:A\nDTSTART:20261101\nDTEND;VALUE=DATE:20261103\nDTEND:20261104T000000\nEND:VEVENT',
			'BEGIN:VEVENT\nSUMMARY:A\nDTSTART:20261101\nDURATION:P0D\nDURATION:PT5M\nEND:VEVENT',
			'BEGIN:VEVENT\nsummary:lower\ndtstart;value=date:20261101\nEND:VEVENT',
			'BEGIN:VEVENT\nSUMMARY:\nDTSTART:20261101\nEND:VEVENT', // empty title
			'BEGIN:VEVENT\n:SUMMARY\nSUMMARY:A\nDTSTART:20261101\nEND:VEVENT', // a line that starts with the colon
			'BEGIN:VEVENT\nSUMMARY;X=a:b:c\nDTSTART:20261101\nEND:VEVENT', // colons in the value
			'BEGIN:VEVENT\nSẞUMMARY:A\nDTSTART:20261101\nEND:VEVENT', // a name whose capitals are longer than it
			'BEGIN:VEVENT\nDTﬆART:20261101\nSUMMARY:A\nEND:VEVENT' // a ligature that upper-cases to ST
		];
		for (const feed of corners)
			expect(parseICS(feed), JSON.stringify(feed)).toEqual(refParseICS(feed));
	});

	it('spreads events over days as the one-Date-at-a-time way did (month ends, leap days, years, the 370-day cap)', async () => {
		for (let seed = 1; seed <= 150; seed++) {
			const feed = oddFeed(1000 + seed);
			stubFeed(feed);
			const got = await syncFeed('3');
			const want = refExpand(refParseICS(feed));
			expect(got.body.events, `events of feed ${seed}`).toEqual(want.events);
			expect(got.body.overrides, `overrides of feed ${seed}`).toEqual(want.overrides);
			expect(got.body.notes, `notes of feed ${seed}`).toEqual(want.notes);
		}
		const long = feedOf(
			vevent('Whole Year', 'DTSTART;VALUE=DATE:20280101', ['DTEND;VALUE=DATE:20300101']), // cut off at 370 days
			vevent('Leap', 'DTSTART;VALUE=DATE:20280228', ['DTEND:20280302T235959']),
			vevent('New Year', 'DTSTART;VALUE=DATE:20261230', ['DURATION:P4D'])
		);
		stubFeed(long);
		const got = await syncFeed('3');
		expect(got.body.events).toEqual(refExpand(refParseICS(long)).events);
		expect(Object.keys(got.body.events)).toContain('02/29/2028');
		expect(Object.keys(got.body.events)).toContain('01/02/2027');
		expect(Object.keys(got.body.events)).toHaveLength(370 + 4); // the year's 370 days, and 4 of the New Year event in 2027
	});
});

describe('calendarId', () => {
	it('keeps the six ids the school publishes and sends everything else to calendar 2', () => {
		for (const id of ['0', '1', '2', '3', '4', '5']) expect(calendarId(id)).toBe(id);
		for (const id of ['', '6', '03', ' 3', '3 ', 'x', '-1', '1.5', '2;3', '../3'])
			expect(calendarId(id)).toBe('2');
	});

	it('does not take a name of Object itself for a calendar (they used to reach the feed address)', () => {
		for (const id of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf'])
			expect(calendarId(id)).toBe('2');
	});
});

// ---------------------------------------------------------------------------------------------------------------
// syncFeed
// ---------------------------------------------------------------------------------------------------------------

/** @param {string[]} lines */
const feedOf = (...lines) => 'BEGIN:VCALENDAR\r\n' + lines.join('\r\n') + '\r\nEND:VCALENDAR\r\n';
/** @param {string} summary @param {string} start @param {string[]} [more] */
const vevent = (summary, start, more = []) =>
	['BEGIN:VEVENT', `SUMMARY:${summary}`, start, ...more, 'END:VEVENT'].join('\r\n');

/** @type {string[]} */
let fetched = [];
/** @param {string | (() => Response)} feed */
function stubFeed(feed) {
	fetched = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (/** @type {string} */ url) => {
			fetched.push(String(url));
			return typeof feed === 'function' ? feed() : new Response(feed);
		})
	);
}
beforeEach(() => {
	// no AI key from this machine: the rules alone classify, and nothing goes to the network
	for (const k of Object.keys(process.env))
		if (/^(ZHIPU|GLM|LLM|XIAOMI|MOONSHOT|KIMI|DASHSCOPE|QWEN)_/i.test(k)) vi.stubEnv(k, '');
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

describe('syncFeed', () => {
	const FEED = feedOf(
		vevent('Winter Break - No School', 'DTSTART;VALUE=DATE:20261221', [
			'DTEND;VALUE=DATE:20261224'
		]),
		vevent('7-12 Minimum Day (1:03pm)', 'DTSTART;VALUE=DATE:20261119', [
			'DURATION:P1D',
			'URL:https://example.org/e/2/'
		]),
		vevent('Homecoming Assembly', 'DTSTART;TZID=US/Pacific:20261020T133000', ['LOCATION:Gym']),
		vevent('Block Day 3,1,5', 'DTSTART;VALUE=DATE:20261102'),
		vevent('Block Day 3,1,5', 'DTSTART;VALUE=DATE:20261102'), // listed twice: shown once
		vevent('Early Release 1:05pm', 'DTSTART;VALUE=DATE:20261103'),
		vevent('Holiday Choral Concert', 'DTSTART;VALUE=DATE:20261221'),
		vevent('Senior Finals', 'DTSTART;VALUE=DATE:20261215'),
		vevent('Mystery Rally', 'DTSTART;VALUE=DATE:20261216')
	);

	it('turns the feed into days, overrides and notes exactly as before (a recorded answer)', async () => {
		stubFeed(FEED);
		const r = await syncFeed('3');
		expect(fetched).toEqual(['https://www.lcusd.net/apps/events/ical/?id=3']);
		expect(r.status).toBe(200);
		expect(r.cacheControl).toBe('public, max-age=1800');
		expect(r.body.meta).toMatchObject({ id: '3', calendar: 'LCHS 9-12', error: null, ai: false });
		expect(r.body.overrides).toEqual({
			'12/21/2026': 'NONE', // "no school" always wins, even over a concert listed later that day
			'12/22/2026': 'NONE',
			'12/23/2026': 'NONE',
			'11/19/2026': 'MINIMUM',
			'10/20/2026': 'ASSEMBLY', // not in the rules, but a title the app already knows (SEED_CLASSIFICATIONS)
			'11/02/2026': 'BLOCK_ODD',
			'12/15/2026': 'FINALS'
		});
		expect(r.body.notes).toEqual({
			'11/03/2026': 'Early release 1:05 PM',
			'11/19/2026': 'Dismissal 1:03 PM'
		});
		expect(r.body.events['11/02/2026']).toEqual([{ t: 'Block Day 3,1,5' }]);
		expect(r.body.events['11/19/2026']).toEqual([
			{ t: '7-12 Minimum Day (1:03pm)', url: 'https://example.org/e/2/' }
		]);
		expect(r.body.events['10/20/2026']).toEqual([
			{ t: 'Homecoming Assembly', time: '1:30 PM', loc: 'Gym' }
		]);
		expect(r.body.events['12/21/2026'].map((/** @type {{ t: string }} */ e) => e.t)).toEqual([
			'Winter Break - No School',
			'Holiday Choral Concert'
		]);
		expect(Object.keys(r.body.events)).toHaveLength(9); // a date-only end is the day after the last day
	});

	it('an unknown id is calendar 2, and what is asked is the real feed address with the id, nothing else', async () => {
		stubFeed(FEED);
		for (const id of ['', 'x', 'constructor', '../../etc', '3&x=1', '7']) {
			const r = await syncFeed(id);
			expect(r.body.meta.id).toBe('2');
		}
		expect(new Set(fetched)).toEqual(new Set(['https://www.lcusd.net/apps/events/ical/?id=2']));
	});

	it('a feed that cannot be read is a 502 that must not be cached, and says what went wrong', async () => {
		stubFeed(() => new Response('nope', { status: 503 }));
		const r = await syncFeed('3');
		expect(r.status).toBe(502);
		expect(r.cacheControl).toBe('no-store');
		expect(r.body.meta.error).toBe('HTTP 503');
		expect(r.body.events).toEqual({});
		vi.stubGlobal('fetch', async () => {
			throw new Error('network down');
		});
		expect((await syncFeed('3')).status).toBe(502);
	});

	it('the error text in a 502 is bounded, whatever the runtime wrote into it (a long redirect chain, say)', async () => {
		vi.stubGlobal('fetch', async () => {
			throw new Error(
				'Too many redirects. ' + 'https://www.lcusd.net/apps/events/ical/?id=3 '.repeat(40)
			);
		});
		const r = await syncFeed('3');
		expect(r.status).toBe(502);
		expect(r.body.meta.error.length).toBeLessThanOrEqual(120);
		expect(r.body.meta.error).toMatch(/^Too many redirects\./);
	});

	// A 200 that is not a calendar (a bot check or error page the school's server answers with 200, an empty body,
	// junk) used to come out as a good calendar with no days: cached for 30 minutes and kept for 3 days by the route,
	// and the phones replaced their saved copy with it.
	/** @type {[string, string, string][]} */
	const NOT_A_CALENDAR = [
		[
			'an HTML page (a bot check or an error page with status 200)',
			'<!doctype html><html><body>Just a moment... checking your browser</body></html>',
			'the feed did not look like a calendar'
		],
		['an empty body', '', 'the feed did not look like a calendar'],
		[
			'binary junk',
			String.fromCharCode(...Array.from({ length: 2000 }, (_, i) => (i * 37) % 256)),
			'the feed did not look like a calendar'
		],
		[
			'a very large body that is not a calendar',
			'x'.repeat(24 * 1024 * 1024),
			'the feed did not look like a calendar'
		],
		[
			'a calendar with no events at all',
			'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n',
			'the feed had no events'
		],
		[
			'events with no title or no date',
			feedOf('BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20261119\r\nEND:VEVENT', vevent('No date', '')),
			'the feed had no events'
		]
	];
	for (const [what, body, why] of NOT_A_CALENDAR)
		it(`${what} is a 502 that must not be cached, and says so`, async () => {
			stubFeed(body);
			const r = await syncFeed('3');
			expect(r.status).toBe(502);
			expect(r.cacheControl).toBe('no-store');
			expect(r.body.meta.error).toBe(why);
			expect(r.body.events).toEqual({});
			expect(r.body.overrides).toEqual({});
			expect(r.body.notes).toEqual({});
		});

	it('one event is enough: a short feed, and one without the VCALENDAR lines, are still calendars', async () => {
		for (const body of [
			feedOf(vevent('Minimum Day', 'DTSTART;VALUE=DATE:20261119')),
			vevent('Minimum Day', 'DTSTART;VALUE=DATE:20261119')
		]) {
			stubFeed(body);
			const r = await syncFeed('3');
			expect(r.status).toBe(200);
			expect(r.cacheControl).toBe('public, max-age=1800');
			expect(r.body.overrides).toEqual({ '11/19/2026': 'MINIMUM' });
		}
	});
});

describe('syncFeed: a feed that does not answer in time', () => {
	afterEach(() => {
		vi.useRealTimers();
	});
	const timers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
	/** Runs syncFeed and says, at each moment asked, whether it has finished. */
	function running() {
		/** @type {any} */ let result = null;
		const p = syncFeed('3').then((r) => (result = r));
		return { p, done: () => result !== null, get: () => result };
	}

	it('the time allowed is a few seconds, not minutes', () => {
		expect(FEED_TIMEOUT_MS).toBeGreaterThanOrEqual(5000);
		expect(FEED_TIMEOUT_MS).toBeLessThanOrEqual(10000);
	});

	it('a feed that accepts the request and never answers ends in the 502 answer at FEED_TIMEOUT_MS, and says so', async () => {
		timers();
		// ignores its signal on purpose: the clock must not depend on fetch being polite
		vi.stubGlobal(
			'fetch',
			vi.fn(() => new Promise(() => {}))
		);
		const run = running();
		await vi.advanceTimersByTimeAsync(FEED_TIMEOUT_MS - 1);
		expect(run.done()).toBe(false);
		await vi.advanceTimersByTimeAsync(2);
		await run.p;
		const r = run.get();
		expect(r.status).toBe(502);
		expect(r.cacheControl).toBe('no-store');
		expect(r.timedOut).toBe(true);
		expect(r.body.meta.error).toBe(`the feed did not answer within ${FEED_TIMEOUT_MS / 1000} s`);
		expect(r.body.events).toEqual({});
	});

	it('the request is given a signal, and the signal is aborted when the time is up (the connection is let go)', async () => {
		timers();
		/** @type {AbortSignal | undefined} */ let signal;
		vi.stubGlobal(
			'fetch',
			vi.fn((/** @type {string} */ _u, /** @type {{ signal?: AbortSignal }} */ init) => {
				signal = init.signal;
				return new Promise(() => {});
			})
		);
		const run = running();
		await vi.advanceTimersByTimeAsync(10);
		expect(signal).toBeInstanceOf(AbortSignal);
		expect(signal?.aborted).toBe(false);
		await vi.advanceTimersByTimeAsync(FEED_TIMEOUT_MS);
		await run.p;
		expect(signal?.aborted).toBe(true);
	});

	it('headers that arrive and a text that never ends are cut off the same way', async () => {
		timers();
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({ ok: true, status: 200, text: () => new Promise(() => {}) }))
		);
		const run = running();
		await vi.advanceTimersByTimeAsync(FEED_TIMEOUT_MS + 1);
		await run.p;
		expect([run.get().status, run.get().timedOut]).toEqual([502, true]);
	});

	it('a read that fails after the clock has won is not an unhandled rejection', async () => {
		timers();
		/** @type {unknown[]} */ const unhandled = [];
		const on = (/** @type {unknown} */ e) => unhandled.push(e);
		process.on('unhandledRejection', on);
		try {
			vi.stubGlobal(
				'fetch',
				vi.fn(
					(/** @type {string} */ _u, /** @type {{ signal: AbortSignal }} */ init) =>
						new Promise((_, reject) =>
							init.signal.addEventListener('abort', () =>
								reject(new Error('aborted by the signal'))
							)
						)
				)
			);
			const run = running();
			await vi.advanceTimersByTimeAsync(FEED_TIMEOUT_MS + 1);
			await run.p;
			vi.useRealTimers();
			await new Promise((r) => setTimeout(r, 20)); // give Node its chance to report one
			expect(unhandled).toEqual([]);
			expect(run.get().body.meta.error).toMatch(/did not answer within/);
		} finally {
			process.off('unhandledRejection', on);
		}
	});

	it('a slow feed that still answers in time is read (the limit is not shorter than it says), and leaves no timer behind', async () => {
		timers();
		vi.stubGlobal(
			'fetch',
			vi.fn(
				() =>
					new Promise((resolve) =>
						setTimeout(
							() =>
								resolve(new Response(feedOf(vevent('Minimum Day', 'DTSTART;VALUE=DATE:20261119')))),
							FEED_TIMEOUT_MS - 500
						)
					)
			)
		);
		const run = running();
		await vi.advanceTimersByTimeAsync(FEED_TIMEOUT_MS - 400);
		await run.p;
		expect([run.get().status, run.get().timedOut]).toEqual([200, false]);
		expect(run.get().body.overrides['11/19/2026']).toBe('MINIMUM');
		expect(vi.getTimerCount()).toBe(0);
	});

	it('an ordinary failure is not called a timeout, and leaves no timer behind', async () => {
		timers();
		stubFeed(() => new Response('nope', { status: 503 }));
		const r = await syncFeed('3');
		expect([r.status, r.timedOut, r.body.meta.error]).toEqual([502, false, 'HTTP 503']);
		expect(vi.getTimerCount()).toBe(0);
	});
});

/**
 * The school-calendar reader (src/lib/server/calendar.js): what it makes of the feed, and that the faster
 * single-pass parser still reads feeds exactly as the earlier split-everything one did.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { parseICS, syncFeed as syncFeedTyped, calendarId } from './calendar.js';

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
});

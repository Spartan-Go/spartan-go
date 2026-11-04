/**
 * Pins the facts students rely on. If one of these fails, a student would
 * have seen a wrong bell time — fix the data, not the test.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { DEFAULT_SETTINGS } from './data.js';
import { formatClock, clockParts, longCountdown, partsInTZ } from './time.js';
import {
	buildPeriods,
	realPeriods,
	scheduleTypeFor,
	nextDayOff,
	nextSchoolDay,
	schoolDaysUntil,
	holidayLabel,
	cellLabel,
	fmtTime
} from './engine.js';
import { stageModel, weekStrip } from './home.js';
import { monthGrid } from './calendar.js';
import { askLocal, askFacts } from './ask.js';
import { settings, customNames } from '#lib/state/settings.svelte.js';

const end = (/** @type {number} */ y, /** @type {number} */ m, /** @type {number} */ d) => {
	const r = realPeriods(buildPeriods(y, m, d).periods);
	return fmtTime(r[r.length - 1].end);
};
const find = (
	/** @type {number} */ y,
	/** @type {number} */ m,
	/** @type {number} */ d,
	/** @type {string} */ k
) => buildPeriods(y, m, d).periods.find((p) => p.key === k);
/** A school-time moment as Parts. */
const at = (/** @type {string} */ iso) => partsInTZ(new Date(iso));

beforeEach(() => {
	Object.assign(settings, DEFAULT_SETTINGS);
	for (const k of Object.keys(customNames)) delete customNames[k];
});

describe('day types', () => {
	it('uses the weekday defaults', () => {
		expect(scheduleTypeFor(2026, 11, 2)).toBe('REGULAR'); // Mon
		expect(scheduleTypeFor(2026, 11, 4)).toBe('BLOCK_ODD'); // Wed
		expect(scheduleTypeFor(2026, 11, 5)).toBe('BLOCK_EVEN'); // Thu
		expect(scheduleTypeFor(2026, 11, 6)).toBe('REGULAR'); // Fri is not a block day
	});
	it('applies the hard-coded overrides', () => {
		expect(scheduleTypeFor(2026, 9, 4)).toBe('MINIMUM');
		expect(scheduleTypeFor(2026, 11, 11)).toBe('NONE'); // Veterans Day
		expect(scheduleTypeFor(2026, 12, 16)).toBe('FINALS');
	});
	it('applies breaks', () => {
		expect(scheduleTypeFor(2026, 11, 25)).toBe('FALL_BREAK');
		expect(scheduleTypeFor(2026, 12, 24)).toBe('WINTER_BREAK');
	});
	it('flips odd and even during the January block switch', () => {
		expect(scheduleTypeFor(2027, 1, 6)).toBe('BLOCK_EVEN'); // a Wednesday
		expect(scheduleTypeFor(2027, 1, 7)).toBe('BLOCK_ODD'); // a Thursday
	});
});

describe('bell times (9-12)', () => {
	it('ends regular days at 3:15 and block days at 3:13', () => {
		expect(end(2026, 11, 2)).toBe('3:15 PM');
		expect(end(2026, 11, 4)).toBe('3:13 PM');
	});
	it('ends minimum days and finals at 1:03', () => {
		expect(end(2026, 9, 4)).toBe('1:03 PM');
		expect(end(2026, 12, 16)).toBe('1:03 PM');
	});
	it('has no lunch on a minimum day', () => {
		expect(find(2026, 9, 4, 'LUNCH')).toBeUndefined();
	});
	it('gives 9-12 the late lunch by default and the early one on request', () => {
		const late = find(2026, 11, 2, 'LUNCH');
		expect([fmtTime(late?.start ?? 0), fmtTime(late?.end ?? 0)]).toEqual(['12:42 PM', '1:12 PM']);
		settings.lunchSlot = 'early';
		const early = find(2026, 11, 2, 'LUNCH');
		expect(fmtTime(early?.start ?? 0)).toBe('11:40 AM');
	});
	it('gives 7/8 the early lunch by default', () => {
		settings.grade = 'middleSchool';
		expect(fmtTime(find(2026, 11, 2, 'LUNCH')?.start ?? 0)).toBe('11:40 AM');
	});
	it('hides Period 0 unless it is turned on', () => {
		expect(find(2026, 11, 2, 'PERIOD_0')).toBeUndefined();
		settings.showP0 = true;
		expect(fmtTime(find(2026, 11, 2, 'PERIOD_0')?.start ?? 0)).toBe('7:28 AM');
	});
	it('inserts passing periods between classes', () => {
		const p = buildPeriods(2026, 11, 2).periods;
		expect(p.some((x) => x.passing)).toBe(true);
		for (let i = 1; i < p.length; i++) expect(p[i].start).toBe(p[i - 1].end);
	});
	it('has no periods on a day off', () => {
		expect(buildPeriods(2026, 11, 11).periods).toEqual([]);
	});
});

describe('formatting', () => {
	it('formats 12h and 24h', () => {
		expect(formatClock(915, false)).toBe('3:15 PM');
		expect(formatClock(915, true)).toBe('15:15');
		expect(formatClock(30, false)).toBe('12:30 AM');
	});
	it('counts down in mm:ss, then h:mm', () => {
		expect(clockParts(23.5)).toEqual({ main: '23', sec: '30' });
		expect(clockParts(75)).toEqual({ main: '1:15', sec: '00' });
	});
	it('counts long gaps in days and hours', () => {
		expect(longCountdown(2 * 1440 + 3 * 60)).toEqual({ main: '2d', tail: '03h' });
		expect(longCountdown(45)).toEqual({ main: '45', tail: 'min' });
	});
	it('labels calendar cells readably', () => {
		expect(cellLabel('REGULAR')).toBe('Regular');
		expect(cellLabel('FALL_BREAK')).toBe('Fall');
		expect(cellLabel('SUMMER_BREAK_2027')).toBe('Summer');
	});
	it('strips "no school" boilerplate from holiday names', () => {
		expect(holidayLabel('Veterans Day - No School')).toBe('Veterans Day');
		expect(holidayLabel('No School')).toBe('Next holiday');
		expect(holidayLabel('')).toBe('Next holiday');
	});
});

describe('calendar questions', () => {
	it('finds the next school day from a weekend', () => {
		const n = nextSchoolDay(2026, 10, 31); // Saturday
		expect([n?.m, n?.d, n?.days]).toEqual([11, 2, 2]);
	});
	it('skips a holiday to find the next school day', () => {
		const n = nextSchoolDay(2026, 11, 10);
		expect([n?.m, n?.d]).toEqual([11, 12]); // 11/11 is Veterans Day
	});
	it('finds the next weekday off', () => {
		const off = nextDayOff({ y: 2026, m: 11, d: 3 });
		expect([off?.m, off?.d, off?.days]).toEqual([11, 11, 8]);
	});
	it('counts only instructional days, from tomorrow to the target', () => {
		// Mon 11/2 -> Fri 11/6: Tue..Fri = 4 school days
		expect(schoolDaysUntil({ y: 2026, m: 11, d: 2 }, 2026, 11, 6)).toBe(4);
		// across Veterans Day (Wed 11/11): Mon 11/9 -> Fri 11/13 = Tue,Thu,Fri
		expect(schoolDaysUntil({ y: 2026, m: 11, d: 9 }, 2026, 11, 13)).toBe(3);
	});
});

describe('the Stage', () => {
	it('counts down to first bell before school', () => {
		const M = stageModel(at('2026-11-02T07:52:00-08:00'));
		expect(M.state).toBe('School starts in');
		expect(M.target).toBe(510);
	});
	it('shows the current class mid-period', () => {
		const M = stageModel(at('2026-11-02T09:00:00-08:00'));
		expect([M.state, M.title]).toEqual(['Right now', 'Period 1']);
	});
	it("uses the student's own class name", () => {
		customNames.PERIOD_1 = 'AP Calculus';
		expect(stageModel(at('2026-11-02T09:00:00-08:00')).title).toBe('AP Calculus');
	});
	it('says passing during a passing period', () => {
		const M = stageModel(at('2026-11-02T09:28:00-08:00'));
		expect([M.state, M.title]).toEqual(['Passing to', 'Period 2']);
	});
	it('is done after dismissal', () => {
		expect(stageModel(at('2026-11-02T16:00:00-08:00')).state).toBe('Done for today');
	});
	it('points a weekend at the next school day', () => {
		const M = stageModel(at('2026-10-31T13:00:00-07:00'));
		expect([M.state, M.title]).toEqual(['Next school day', 'Monday']);
		expect(M.away).toBeGreaterThan(0);
	});
});

describe('Home and Calendar summaries', () => {
	it('shows next week on a weekend', () => {
		const w = weekStrip({ y: 2026, m: 10, d: 31 });
		expect(w.days.map((x) => x.d)).toEqual([2, 3, 4, 5, 6]);
	});
	it('marks a weekday holiday in the week strip', () => {
		const w = weekStrip({ y: 2026, m: 11, d: 9 });
		const wed = w.days.find((x) => x.d === 11);
		expect(wed?.off).toBe(true);
		expect(w.hint).toContain('1 off');
	});
	it('counts a month', () => {
		const g = monthGrid({ y: 2026, m: 11, d: 3 }, 2026, 10); // November
		expect(g.title).toBe('November 2026');
		expect(g.stats.off).toBeGreaterThanOrEqual(6); // Veterans Day + Thanksgiving week
		expect(g.cells).toHaveLength(30);
		expect(g.legend.map((l) => l.type)).toContain('FALL_BREAK');
	});
});

describe('Ask', () => {
	const mon9 = at('2026-11-02T09:00:00-08:00');
	it('answers lunch questions locally', () => {
		expect(askLocal('when does lunch end', mon9)).toBe('Lunch ends at 1:12 PM.');
	});
	it('answers next-class questions locally', () => {
		expect(askLocal("what's next", mon9)).toMatch(/^Period 2 at 9:32 AM, in \d+:\d\d\.$/);
	});
	it('answers about the break that was named, not just the next day off', () => {
		// Veterans Day (11/11) comes first; Fall/Thanksgiving Break starts Mon 11/23.
		const a = askLocal('How many school days until Thanksgiving break?', mon9);
		expect(a).toMatch(/starts Mon, Nov 23, 21 days from now \(13 school days after today\)\.$/);
		expect(askLocal('when is winter break', mon9)).toMatch(/starts Mon, Dec 21/);
	});
	it('counts school days when the question asks for school days', () => {
		expect(askLocal('how many school days until the next day off', mon9)).toMatch(
			/is in 9 days\. 6 school days after today\.$/
		);
		expect(askLocal("when's the next day off?", mon9)).toMatch(/is in 9 days\.$/);
	});
	it('hands unusual questions to the model', () => {
		expect(askLocal('is chemistry hard', mon9)).toBeNull();
	});
	it('builds a fact sheet that lists which classes meet each day', () => {
		const f = askFacts(mon9);
		expect(f).toContain('Classes that meet:');
		expect(f).toContain('If the answer is not in these facts');
	});
});

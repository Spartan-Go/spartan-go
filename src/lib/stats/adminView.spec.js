/**
 * The owner's dashboard as pure functions (adminView.js). The summaries here are built by the SERVER's own
 * buildSummary, then sent through JSON like the real answer, so the dashboard and the server cannot drift apart.
 */
import { describe, it, expect } from 'vitest';
import { buildSummary, applyPing, validatePing } from '#lib/server/stats.js';
import { buildSeed } from '#lib/server/statsSeed.js';
import { shiftDate } from '#lib/stats/stats-shared.js';
import {
	readSummary,
	hasCounts,
	fmtDate,
	fmtInt,
	percents,
	about,
	niceScale,
	kpis,
	typicalSchoolDay,
	gradeSplit,
	settingGroups,
	SETTING_GROUPS,
	compareVersions,
	versionAdoption,
	askUsage,
	nameBoard,
	impact,
	isSchoolDay,
	IMPACT_MIN_DAYS,
	IMPACT_CAVEAT
} from './adminView.js';

// 2026-11-14 is a Saturday, so 11-09 is a Monday and the week before it is a plain school week. The server only
// sends COMPLETE days, so the last day in these summaries is 11-14 and the clock says it is already 11-15.
const TODAY = '2026-11-14';

/** A valid ping body; any field can be overridden. @param {Record<string, any>} [o] */
const body = (o = {}) => ({
	v: '2.2',
	first: false,
	band: '78',
	lunch: 'auto',
	p0: false,
	h24: false,
	nav: 'top',
	theme: 'system',
	accent: 'blue',
	wallpaper: false,
	notify: false,
	ondevice: false,
	asks: { instant: 0, ai: 0, device: 0, offline: 0, none: 0 },
	...o
});

/**
 * A summary made the way the server makes it, then sent through JSON and read like the page reads it.
 * @param {Record<string, Record<string, any>[]>} pingsByDay date -> ping bodies
 * @param {{ today?: string, enabled?: boolean, classes?: Record<string, number>, teachers?: Record<string, number>, installs?: number }} [o]
 */
function summaryOf(
	pingsByDay,
	{ today = shiftDate(TODAY, 1), enabled = true, classes, teachers, installs = 0 } = {}
) {
	/** @type {Record<string, any>} */
	const days = {};
	for (const [date, list] of Object.entries(pingsByDay)) {
		for (const b of list) {
			const checked = validatePing(body(b));
			if (!checked.ok) throw new Error('bad test ping ' + checked.reason);
			days[date] = applyPing(days[date], checked.ping);
		}
	}
	const since = Object.keys(days).sort()[0];
	const raw = buildSummary({
		today,
		days,
		enabled,
		classes,
		teachers,
		totals: installs ? { installs, since } : undefined
	});
	const s = readSummary(JSON.parse(JSON.stringify(raw)));
	if (!s) throw new Error('the server summary was not readable');
	return s;
}
/** @param {number} n @param {Record<string, any>} [o] */
const many = (n, o = {}) => Array.from({ length: n }, () => ({ ...o }));

describe('readSummary', () => {
	it('is null for anything that is not a summary', () => {
		for (const x of [null, undefined, 5, 'x', [], {}, { daily: [] }, { today: TODAY }])
			expect(readSummary(x)).toBeNull();
		expect(readSummary({ today: 'tomorrow', daily: [] })).toBeNull();
	});

	it('reads the real server summary', () => {
		const s = summaryOf(
			{ '2026-11-13': many(6, { first: true }), [TODAY]: many(5) },
			{ installs: 6 }
		);
		expect(s.today).toBe('2026-11-15');
		expect(s.through).toBe(TODAY); // the last complete day
		expect(s.collecting).toBe(true);
		expect(s.installs).toBe(6);
		expect(s.daily).toHaveLength(30);
		expect(s.daily.at(-1)).toEqual({ date: TODAY, pings: 5 });
		expect(s.daily.at(-2)).toEqual({ date: '2026-11-13', pings: 6 });
		expect(s.latest7.pings).toBe(11);
		expect(s.latest7.used).toBe(2);
		expect(s.latest7.fields.band).toEqual({ 78: 11 });
		expect(s.minDayPings).toBe(5);
	});

	it('forces damaged numbers into shape and invents nothing', () => {
		const s = readSummary({
			today: TODAY,
			installs: -4,
			collecting: 'yes',
			daily: [
				{ date: '2026-11-13', pings: 2.9, installs: NaN },
				{ date: 'nope', pings: 9 },
				'junk',
				{ date: '2026-11-12', pings: '7', installs: Infinity }
			],
			through: 'yesterday',
			minDayPings: 1,
			latest7: { pings: 'x', band: { 78: 3, evil: -1 }, theme: 'dark' },
			asks: { latest7: { instant: 2.5 } }
		});
		expect(s?.installs).toBe(0);
		expect(s?.collecting).toBe(false); // only a real true counts
		expect(s?.daily).toEqual([
			{ date: '2026-11-12', pings: 0 },
			{ date: '2026-11-13', pings: 2 }
		]);
		expect(s?.through).toBe(TODAY); // not a date: falls back to the day it was given
		expect(s?.minDayPings).toBe(5); // a smaller number is not believed
		expect(s?.latest7.fields.band).toEqual({ 78: 3 });
		expect(s?.latest7.fields.theme).toBeUndefined();
		expect(s?.asks.latest7).toEqual({ instant: 2 });
		expect(s?.classes).toEqual({ k: 5, shown: [], someHidden: false, full: false });
	});

	it('cannot be made to change a prototype by a key called __proto__', () => {
		const s = readSummary(
			JSON.parse(
				'{"today":"2026-11-14","daily":[],"latest7":{"__proto__":{"78":3},"band":{"__proto__":4,"78":1}},' +
					'"asks":{"latest7":{"__proto__":2}},"versions":{"latest7":{"__proto__":1}}}'
			)
		);
		expect(Object.getPrototypeOf(s?.latest7.fields)).toBe(Object.prototype);
		expect(Object.getPrototypeOf(s?.latest7.fields.band)).toBe(Object.prototype);
		expect(Object.getPrototypeOf(s?.asks.latest7)).toBe(Object.prototype);
		expect(/** @type {any} */ ({}).polluted).toBeUndefined();
		expect(s?.latest7.fields.band['78']).toBe(1);
	});

	it('draws a class name only when 5 students share it, whatever the server sent', () => {
		const s = readSummary({
			today: TODAY,
			daily: [],
			classes: {
				k: 5,
				hidden: 1,
				shown: [
					{ name: 'algebra 1', count: 8 },
					{ name: 'ap psychology', count: 4 }, // should never have been sent
					{ name: 'x'.repeat(200), count: 9 },
					{ name: 'band', count: 'many' }
				]
			},
			teachers: { k: 1, hidden: 0, shown: [{ name: 'mr chen', count: 3 }] } // a smaller k is not believed
		});
		expect(s?.classes.shown).toEqual([{ name: 'algebra 1', count: 8 }]);
		expect(s?.classes.someHidden).toBe(true); // the server said so, and three more were left out here
		expect(s?.teachers.shown).toEqual([]);
		expect(s?.teachers.k).toBe(5);
		expect(JSON.stringify(s)).not.toContain('ap psychology');
		expect(JSON.stringify(s)).not.toContain('mr chen');
	});
});

describe('numbers and dates', () => {
	it('formats a date without any time zone moving the day', () => {
		expect(fmtDate('2026-11-14')).toBe('Nov 14');
		expect(fmtDate('2026-11-14', 'weekday')).toBe('Sat, Nov 14');
		expect(fmtDate('2026-01-01', 'long')).toBe('January 1, 2026');
		expect(fmtInt(1284)).toBe('1,284');
		expect(isSchoolDay('2026-11-09')).toBe(true);
		expect(isSchoolDay('2026-11-14')).toBe(false);
		expect(isSchoolDay('2026-11-15')).toBe(false);
	});

	it('percents always add up to 100', () => {
		expect(percents([1, 1, 1])).toEqual([34, 33, 33]);
		expect(percents([44, 38])).toEqual([54, 46]);
		expect(percents([0, 0])).toEqual([0, 0]);
		expect(percents([5])).toEqual([100]);
		for (const c of [
			[7, 3, 3, 1],
			[1, 2, 3, 4, 5],
			[13, 17],
			[99, 1, 1]
		])
			expect(percents(c).reduce((a, b) => a + b, 0)).toBe(100);
	});

	it('rounds "about" sensibly', () => {
		expect([0, 7, 19, 21, 23, 26, 148].map(about)).toEqual([0, 7, 19, 20, 25, 25, 150]);
	});

	it('picks whole-number ticks for the axis', () => {
		expect(niceScale(27)).toEqual({ top: 30, step: 10, ticks: [0, 10, 20, 30] });
		expect(niceScale(3).ticks).toEqual([0, 1, 2, 3]);
		expect(niceScale(0).ticks).toEqual([0, 1]);
		expect(niceScale(100).top).toBe(100);
		expect(niceScale(1284).ticks.every(Number.isInteger)).toBe(true);
		for (const m of [1, 2, 7, 12, 99, 101, 640, 1284, 9999]) {
			const sc = niceScale(m);
			expect(sc.top).toBeGreaterThanOrEqual(m);
			expect(sc.ticks.length).toBeLessThanOrEqual(6);
		}
	});
});

describe('kpis', () => {
	it('reads the latest school day, the average since counting began and the best day', () => {
		const s = summaryOf(
			{
				'2026-11-10': many(10),
				'2026-11-11': many(30),
				'2026-11-12': many(20),
				'2026-11-13': many(30),
				[TODAY]: many(4) // a Saturday
			},
			{ installs: 38 }
		);
		const k = kpis(s);
		expect(k.installs).toEqual({ value: 38, since: '2026-11-10' });
		// the Saturday is skipped: the latest SCHOOL day with counts is the Friday before it
		expect(k.latest).toEqual({ value: 30, date: '2026-11-13' });
		expect(k).not.toHaveProperty('today'); // nothing is "so far today": only finished days are sent
		// counting began 5 days ago (11-10 .. 11-14), so the average is over those 5 days, not 7
		expect(k.average.days).toBe(5);
		expect(k.average.value).toBe((10 + 30 + 20 + 30 + 4) / 5);
		expect(k.best).toEqual({ value: 30, date: '2026-11-13' }); // a tie goes to the most recent day
	});

	it('is calm with nothing counted', () => {
		const s = summaryOf({});
		const k = kpis(s);
		expect(k.latest).toBeNull();
		expect(k.average).toEqual({ value: 0, days: 0 });
		expect(k.best).toBeNull();
		expect(hasCounts(s)).toBe(false);
	});

	it('uses the full 7 days once counting is older than a week', () => {
		const days = Object.fromEntries(
			Array.from({ length: 20 }, (_, i) => [shiftDate(TODAY, -i), many(10)])
		);
		expect(kpis(summaryOf(days)).average).toEqual({ value: 10, days: 7 });
	});
});

describe('the typical school day', () => {
	it('is the middle weekday, leaving out weekends and days with no counts', () => {
		const s = summaryOf({
			'2026-11-05': many(12), // Thu
			'2026-11-06': many(14), // Fri
			'2026-11-07': many(2), // Sat: left out
			'2026-11-09': many(16), // Mon
			'2026-11-10': many(18), // Tue
			// Wed 11-11: nothing counted (a holiday): left out
			'2026-11-12': many(20), // Thu
			'2026-11-13': many(22), // Fri
			[TODAY]: many(1) // Sat: left out
		});
		expect(typicalSchoolDay(s)).toEqual({ value: 17, days: 6 });
	});

	it('is null before any weekday has counts', () => {
		expect(typicalSchoolDay(summaryOf({}))).toBeNull();
		expect(typicalSchoolDay(summaryOf({ [TODAY]: many(3) }))).toBeNull();
	});
});

describe('grade split and settings', () => {
	const s = summaryOf({
		'2026-11-12': [
			...many(4, { band: '78', lunch: 'early', p0: true, theme: 'dark', accent: 'spartan' }),
			...many(2, { band: '912', wallpaper: true })
		]
	});

	it('splits the grade groups with percentages that add up to 100', () => {
		const g = gradeSplit(s);
		expect(g.total).toBe(6);
		expect(g.rows.map((r) => [r.key, r.count, r.pct])).toEqual([
			['78', 4, 67],
			['912', 2, 33]
		]);
	});

	it('lists every setting, in the Settings order, with every option even at zero', () => {
		const groups = settingGroups(s);
		expect(groups.map((g) => g.id)).toEqual([
			'lunch',
			'p0',
			'h24',
			'nav',
			'theme',
			'accent',
			'wallpaper',
			'notify',
			'ondevice'
		]);
		const lunch = groups.find((g) => g.id === 'lunch');
		expect(lunch?.rows.map((r) => [r.label, r.count])).toEqual([
			['Auto', 2],
			['Early', 4],
			['Late', 0]
		]);
		const p0 = groups.find((g) => g.id === 'p0');
		expect(p0?.rows.map((r) => [r.label, r.count])).toEqual([
			['Shown', 4],
			['Hidden', 2]
		]);
		expect(groups.find((g) => g.id === 'wallpaper')?.rows.map((r) => r.count)).toEqual([2, 4]);
		const accent = groups.find((g) => g.id === 'accent');
		expect(accent?.rows).toHaveLength(8);
		expect(accent?.rows.find((r) => r.key === 'spartan')?.count).toBe(4);
		expect(accent?.swatches).toBe(true);
		expect(groups.every((g) => g.total === 6)).toBe(true);
	});

	it('shows a value it has no name for under its own key, never drops it', () => {
		const raw = readSummary({
			today: TODAY,
			daily: [],
			latest7: { lunch: { auto: 2, brunch: 3 } }
		});
		const lunch = settingGroups(/** @type {any} */ (raw)).find((g) => g.id === 'lunch');
		expect(lunch?.rows.at(-1)).toMatchObject({ key: 'brunch', label: 'brunch', count: 3 });
	});

	it('covers exactly the settings a ping carries', () => {
		expect(SETTING_GROUPS.map((g) => g.field).sort()).toEqual(
			['lunch', 'p0', 'h24', 'nav', 'theme', 'accent', 'wallpaper', 'notify', 'ondevice'].sort()
		);
	});
});

describe('versions', () => {
	it('compares dotted versions as numbers: 2.10 is newer than 2.9', () => {
		expect(['2.9', '2.10', '2.2', 'other', '3.0', '2.2.1'].sort(compareVersions)).toEqual([
			'3.0',
			'2.10',
			'2.9',
			'2.2.1',
			'2.2',
			'other'
		]);
	});

	it('finds the newest version, its share, and the split by day', () => {
		const s = summaryOf({
			'2026-11-12': [...many(4, { v: '2.1' }), ...many(1, { v: '2.2' })],
			'2026-11-13': [...many(3, { v: '2.1' }), ...many(2, { v: '2.2' })],
			[TODAY]: many(5, { v: '2.10' })
		});
		const v = versionAdoption(s);
		expect(v.newest).toBe('2.10');
		expect(v.rows.map((r) => [r.key, r.count, r.isNewest])).toEqual([
			['2.10', 5, true],
			['2.2', 3, false],
			['2.1', 7, false]
		]);
		expect(v.newestPct).toBe(33);
		expect(v.rows.reduce((a, r) => a + r.pct, 0)).toBe(100);
		expect(v.byDay).toHaveLength(14);
		expect(v.byDay.at(-1)).toEqual({ date: TODAY, newest: 5, older: 0, total: 5 });
		expect(v.byDay.at(-2)).toEqual({ date: '2026-11-13', newest: 0, older: 5, total: 5 });
	});

	it('is empty and calm with no counts', () => {
		const v = versionAdoption(summaryOf({}));
		expect(v).toMatchObject({ newest: null, total: 0, rows: [], newestPct: 0 });
	});
});

describe('Ask usage', () => {
	it('lists the five outcomes in order, for 7 and for 30 days, counts only', () => {
		const s = summaryOf({
			[TODAY]: [body({ asks: { instant: 6, ai: 2, device: 0, offline: 1, none: 1 } }), ...many(4)],
			'2026-10-25': [
				body({ asks: { instant: 4, ai: 0, device: 0, offline: 0, none: 0 } }),
				...many(4)
			]
		});
		const week = askUsage(s, 'latest7');
		expect(week.rows.map((r) => [r.key, r.count])).toEqual([
			['instant', 6],
			['ai', 2],
			['device', 0],
			['offline', 1],
			['none', 1]
		]);
		expect(week.total).toBe(10);
		expect(week.rows.map((r) => r.label)).toContain('Answered instantly');
		expect(askUsage(s, 'last30').total).toBe(14);
	});
});

describe('class and teacher lists', () => {
	it('words the hidden names with the server k, never says how many, and says when nothing is shared', () => {
		expect(nameBoard({ k: 5, shown: [], someHidden: false, full: false })).toMatchObject({
			state: 'none',
			note: '',
			fullNote: ''
		});
		expect(nameBoard({ k: 5, shown: [], someHidden: true, full: false })).toMatchObject({
			state: 'hidden-only',
			note: ''
		});
		expect(
			nameBoard({ k: 5, shown: [{ name: 'a', count: 5 }], someHidden: true, full: false })
		).toMatchObject({
			state: 'some',
			note: 'Other names are hidden until 5 students share them.'
		});
		expect(
			nameBoard({ k: 8, shown: [{ name: 'a', count: 9 }], someHidden: true, full: false }).note
		).toBe('Other names are hidden until 8 students share them.');
	});

	it('says when the list of names is full, and why that matters', () => {
		const b = nameBoard({ k: 5, shown: [], someHidden: true, full: true });
		expect(b.fullNote).toMatch(/full/);
		expect(b.fullNote).toMatch(/Made-up counts/);
	});

	it('shows only names the server returned, and only from 5 students', () => {
		const s = summaryOf(
			{ [TODAY]: many(5) },
			{
				classes: { 'spanish 2': 6, 'ap psychology': 4, biology: 1 },
				teachers: { 'mrs patel': 7, 'mr chen': 4 }
			}
		);
		expect(s.classes.shown).toEqual([{ name: 'spanish 2', count: 6 }]);
		expect(s.classes.someHidden).toBe(true);
		expect(s.teachers.shown).toEqual([{ name: 'mrs patel', count: 7 }]);
		expect(JSON.stringify(s)).not.toMatch(/ap psychology|biology|mr chen/);
	});
});

describe('impact', () => {
	/** A school week and a half of counts, with Ask and settings, so every sentence can be written. */
	const week = () => {
		/** @type {Record<string, Record<string, any>[]>} */
		const d = {};
		for (const date of [
			'2026-11-03',
			'2026-11-04',
			'2026-11-05',
			'2026-11-06',
			'2026-11-09',
			'2026-11-10'
		])
			d[date] = [
				...many(12, { band: '78', theme: 'dark', accent: 'spartan', notify: true, v: '2.1' }),
				...many(8, {
					band: '912',
					v: '2.2',
					asks: { instant: 3, ai: 1, device: 0, offline: 0, none: 0 }
				})
			];
		return d;
	};

	it('says why there is nothing to write', () => {
		expect(impact(summaryOf({}, { enabled: false }))).toMatchObject({
			ready: false,
			reason: 'off'
		});
		expect(impact(summaryOf({}, { enabled: true }))).toMatchObject({
			ready: false,
			reason: 'empty'
		});
		const few = impact(summaryOf({ '2026-11-12': many(5), '2026-11-13': many(5) }));
		expect(few).toMatchObject({ ready: false, reason: 'few', sentences: [], text: '' });
		expect(IMPACT_MIN_DAYS).toBe(3);
	});

	it('writes 3 to 5 sentences from the numbers, none of them raw data', () => {
		const s = summaryOf(week(), { installs: 31 });
		const r = impact(s);
		expect(r.ready).toBe(true);
		expect(r.sentences.length).toBeGreaterThanOrEqual(3);
		expect(r.sentences.length).toBeLessThanOrEqual(5);
		expect(r.sentences[0]).toBe(
			'About 20 devices open Spartan Go on a typical school day, 60% of them in grades 7 and 8.'
		);
		expect(r.sentences.join(' ')).toContain('It has reached 31 devices since November 3, 2026.');
		expect(r.sentences.join(' ')).toMatch(
			/Ask handled \d+ questions, and \d+% were answered instantly/
		);
		expect(r.sentences.join(' ')).toMatch(
			/\d+% use dark mode, \d+% picked their own accent color, and \d+% turned on class reminders/
		);
		expect(r.sentences.join(' ')).toMatch(/\d+% of recent devices are already on version 2\.2/);
		// the plain-text summary
		expect(r.text.startsWith('Spartan Go: impact summary, as of November 14, 2026\n\n')).toBe(true);
		const lines = r.text.split('\n');
		expect(lines.slice(2, 2 + r.sentences.length)).toEqual(r.sentences);
		// What the numbers are, and are not, travels with the text wherever it is pasted.
		expect(lines.at(-1)).toBe(IMPACT_CAVEAT);
		expect(IMPACT_CAVEAT).toMatch(/devices .* not people/);
		expect(IMPACT_CAVEAT).toMatch(/two devices counts twice/);
		expect(r.text).not.toMatch(/[{}[\]<>]/);
		expect(r.sentences.join(' ')).not.toMatch(/\bstudents\b/); // devices, never "students"
	});

	it('leaves out a sentence it has no numbers for', () => {
		const d = week();
		for (const k of Object.keys(d)) d[k] = d[k].map((p) => ({ ...p, asks: undefined }));
		const r = impact(summaryOf(d, { installs: 31 }));
		expect(r.ready).toBe(true);
		expect(r.sentences.join(' ')).not.toContain('questions');
	});

	it('uses no class or teacher name', () => {
		const s = summaryOf(week(), {
			installs: 31,
			classes: { 'spanish 2': 9 },
			teachers: { 'mrs patel': 9 }
		});
		expect(JSON.stringify(impact(s))).not.toMatch(/spanish|patel/);
	});
});

describe('the seeded fake data, end to end', () => {
	it('shows the class with 6 students and never the class with 4', () => {
		const seed = buildSeed({ today: TODAY });
		const raw = buildSummary({
			today: TODAY,
			days: seed.days,
			totals: seed.totals,
			classes: seed.classes,
			teachers: seed.teachers,
			enabled: true
		});
		const s = /** @type {NonNullable<ReturnType<typeof readSummary>>} */ (
			readSummary(JSON.parse(JSON.stringify(raw)))
		);
		expect(s.classes.shown.map((c) => c.name)).toEqual([
			'algebra 1',
			'english 8',
			'spanish 2',
			'world history'
		]);
		expect(s.classes.someHidden).toBe(true);
		expect(s.teachers.shown.map((c) => c.name)).toEqual(['mrs patel', 'ms garcia', 'mr lopez']);
		expect(JSON.stringify(s)).not.toMatch(
			/ap psychology|biology|robotics|ceramics|mr chen|ms reed|okafor/
		);
		expect(nameBoard(s.classes).note).toBe('Other names are hidden until 5 students share them.');
		expect(s.installs).toBe(30);
		expect(impact(s).ready).toBe(true);
	});
});

/**
 * The minutes-only countdown. The big Home clock, its spoken label and the "in 12 min" in the Next card all come
 * from countdownParts / countdownText / countdownSpoken, so they can never disagree with each other, and none
 * of them shows seconds. Edge cases are pinned on purpose: the number must flip exactly when a real minute
 * boundary passes, never read "0 min" while any time is left, and never show NaN.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { DEFAULT_SETTINGS } from './data.js';
import {
	countdownParts,
	countdownText,
	countdownSpoken,
	bigCountdownParts,
	bigCountdownSpoken,
	lastMinuteSeconds,
	clockParts,
	longCountdown,
	partsInTZ,
	schoolInstant
} from './time.js';
import { stageModel, facts, clockModel, clockName } from './home.js';
import { settings, customNames } from '#lib/state/settings.svelte.js';

const SEC = 1 / 60;

describe('countdownParts: under an hour', () => {
	it('rounds the remaining time UP to the next whole minute', () => {
		expect(countdownParts(12)).toEqual({ main: '12', tail: 'min' });
		expect(countdownParts(11 + 1 / 60)).toEqual({ main: '12', tail: 'min' }); // 11 min 1 s left
		expect(countdownParts(11.5)).toEqual({ main: '12', tail: 'min' });
		expect(countdownParts(11 - SEC)).toEqual({ main: '11', tail: 'min' }); // 10 min 59 s left
	});
	it('flips exactly on the minute boundary', () => {
		expect(countdownParts(5).main).toBe('5');
		expect(countdownParts(5 - 1e-6).main).toBe('5'); // a hair under 5:00 is still the 5th minute
		expect(countdownParts(4 + 1e-6).main).toBe('5'); // a hair over 4:00 is still the 5th minute
		expect(countdownParts(4).main).toBe('4');
	});
	it('forgives the float noise of min + sec / 60', () => {
		// 9:00 minus 8:57:00 is exactly 3, but built from floats it can come out as 3.0000000000000004
		expect(countdownParts(540 - (8 * 60 + 57 + 0 / 60)).main).toBe('3');
		expect(countdownParts(3 + 4e-15).main).toBe('3');
		expect(countdownParts(3 - 4e-15).main).toBe('3');
	});
	it('reads 1 min for the whole last minute, never 0 min before the bell', () => {
		expect(countdownParts(1)).toEqual({ main: '1', tail: 'min' });
		expect(countdownParts(59.9 / 60)).toEqual({ main: '1', tail: 'min' }); // 59.9 s left
		expect(countdownParts(SEC)).toEqual({ main: '1', tail: 'min' }); // 1 s left
		expect(countdownParts(1e-6)).toEqual({ main: '1', tail: 'min' }); // a split second left
		expect(countdownParts(Number.MIN_VALUE)).toEqual({ main: '1', tail: 'min' });
	});
	it('is 0 min at the bell and after it, never negative', () => {
		expect(countdownParts(0)).toEqual({ main: '0', tail: 'min' });
		expect(countdownParts(-0)).toEqual({ main: '0', tail: 'min' });
		expect(countdownParts(-SEC)).toEqual({ main: '0', tail: 'min' });
		expect(countdownParts(-300)).toEqual({ main: '0', tail: 'min' });
	});
	it('stays in minutes through 59 min 59 s', () => {
		expect(countdownParts(59)).toEqual({ main: '59', tail: 'min' });
		expect(countdownParts(59 + SEC)).toEqual({ main: '1h', tail: '00m' }); // 59 min 1 s left: the 60th minute
		expect(countdownParts(58.5)).toEqual({ main: '59', tail: 'min' });
	});
});

describe('countdownParts: an hour or more', () => {
	it('is hours and minutes from exactly 60 minutes', () => {
		expect(countdownParts(60)).toEqual({ main: '1h', tail: '00m' });
		expect(countdownParts(65)).toEqual({ main: '1h', tail: '05m' });
		expect(countdownParts(60 + 4.2)).toEqual({ main: '1h', tail: '05m' }); // 1 h 4 min 12 s left
		expect(countdownParts(125)).toEqual({ main: '2h', tail: '05m' });
		expect(countdownParts(23 * 60 + 59)).toEqual({ main: '23h', tail: '59m' });
	});
	it('pads the minutes to two digits and never the hours', () => {
		expect(countdownParts(61).tail).toBe('01m');
		expect(countdownParts(9 * 60).main).toBe('9h');
		expect(countdownParts(10 * 60 + 30)).toEqual({ main: '10h', tail: '30m' });
	});
});

describe('countdownParts: a day or more', () => {
	it('is days and hours from exactly 24 hours (longCountdown form)', () => {
		expect(countdownParts(1440)).toEqual({ main: '1d', tail: '00h' });
		expect(countdownParts(1440 - SEC)).toEqual({ main: '1d', tail: '00h' }); // 23:59:01 left: the 1440th minute
		expect(countdownParts(1440 + SEC)).toEqual({ main: '1d', tail: '00h' }); // 24:00:01 left
		expect(countdownParts(40 * 60)).toEqual({ main: '1d', tail: '16h' });
		expect(countdownParts(2 * 1440 + 3 * 60)).toEqual({ main: '2d', tail: '03h' });
	});
	it('agrees with longCountdown on the rounded-up minute', () => {
		for (const m of [61, 1439, 1440, 1441, 2500, 100000])
			expect(countdownParts(m)).toEqual(longCountdown(m));
	});
	it('stops at 999d 23h for an absurd value', () => {
		expect(countdownParts(1e12)).toEqual({ main: '999d', tail: '23h' });
		expect(countdownParts(Number.MAX_VALUE)).toEqual({ main: '999d', tail: '23h' });
	});
});

describe('countdownParts: input that is not a time', () => {
	it('treats NaN and infinities as 0 min, so the screen never shows NaN or Infinity', () => {
		for (const bad of [NaN, Infinity, -Infinity, undefined, null, '5', {}]) {
			expect(countdownParts(/** @type {any} */ (bad))).toEqual({ main: '0', tail: 'min' });
			expect(countdownText(/** @type {any} */ (bad))).toBe('0 min');
			expect(countdownSpoken(/** @type {any} */ (bad))).toBe('0 minutes');
		}
	});
});

describe('countdownParts: every second of a school morning', () => {
	it('matches exact integer arithmetic on the clock’s own float (min + sec / 60)', () => {
		// The same subtraction the Stage does: M.target - M.nowMin, with nowMin = hour*60 + min + sec/60.
		const target = 9 * 60 + 15; // a bell at 9:15
		let last = Infinity;
		for (let s = 7 * 3600; s < target * 60; s++) {
			const hour = Math.floor(s / 3600),
				min = Math.floor((s % 3600) / 60),
				sec = s % 60;
			const left = target - (hour * 60 + min + sec / 60);
			const secsLeft = target * 60 - s;
			const want = Math.ceil(secsLeft / 60); // integer seconds: no float noise
			const got = countdownParts(left);
			const gotMins =
				got.tail === 'min' ? +got.main : +got.main.slice(0, -1) * 60 + +got.tail.slice(0, -1);
			if (gotMins !== want) throw new Error(`${hour}:${min}:${sec} wants ${want}, got ${gotMins}`);
			// and it never goes up as time passes
			if (gotMins > last) throw new Error(`went up at ${hour}:${min}:${sec}`);
			last = gotMins;
		}
		expect(last).toBe(1); // the final second still reads 1 min
	});
	it('changes its text exactly once per minute', () => {
		let changes = 0;
		let prev = '';
		for (let s = 0; s < 3600; s++) {
			const t = countdownText(60 - s / 60); // an hour, counting down by the second
			if (t !== prev) changes++;
			prev = t;
		}
		expect(changes).toBe(60); // 1h 00m (the first second), then 59 ... 1: sixty distinct readings
	});
});

describe('countdownText', () => {
	it('is the two parts on one line', () => {
		expect(countdownText(12)).toBe('12 min');
		expect(countdownText(65)).toBe('1h 05m');
		expect(countdownText(40 * 60)).toBe('1d 16h');
		expect(countdownText(0.2)).toBe('1 min');
	});
	it('never carries a colon or seconds', () => {
		for (const m of [0.5, 12, 59.99, 60, 125.5, 1440])
			expect(countdownText(m)).not.toMatch(/:|\bsec/);
	});
});

describe('countdownSpoken: what a screen reader says', () => {
	it('spells the units out and says one for one', () => {
		expect(countdownSpoken(12)).toBe('12 minutes');
		expect(countdownSpoken(1)).toBe('1 minute');
		expect(countdownSpoken(0.3)).toBe('1 minute');
		expect(countdownSpoken(0)).toBe('0 minutes');
		expect(countdownSpoken(60)).toBe('1 hour');
		expect(countdownSpoken(61)).toBe('1 hour 1 minute');
		expect(countdownSpoken(65)).toBe('1 hour 5 minutes');
		expect(countdownSpoken(125)).toBe('2 hours 5 minutes');
		expect(countdownSpoken(1440)).toBe('1 day');
		expect(countdownSpoken(1500)).toBe('1 day 1 hour');
		expect(countdownSpoken(40 * 60)).toBe('1 day 16 hours');
		expect(countdownSpoken(2 * 1440 + 3 * 60)).toBe('2 days 3 hours');
	});
	it('says the same number the digits show', () => {
		for (const m of [0.1, 1, 12, 59, 59.5, 60, 61, 125, 600, 1439, 1440, 1441, 2400, 4500]) {
			const c = countdownParts(m);
			const spoken = countdownSpoken(m);
			const nums = spoken.match(/\d+/g)?.map(Number) ?? [];
			const shown = [c.main, c.tail].map((x) => parseInt(x, 10)).filter((n) => !Number.isNaN(n));
			// 'min' has no number of its own, so the digits are [12]; for 1h 05m they are [1, 5]
			if (c.tail === 'min') expect(nums).toEqual([shown[0]]);
			else if (shown[1] === 0)
				expect(nums).toEqual([shown[0]]); // "1 hour", "1 day": a zero part is left out
			else expect(nums).toEqual(shown);
			expect(spoken).not.toMatch(/\bmin\b|\bh\b|\bd\b|\bm\b/); // spelled out, not abbreviated
		}
	});
});

describe('the old mm:ss function is untouched (the offline Ask engine still uses it)', () => {
	it('clockParts keeps its exact output', () => {
		expect(clockParts(23.5)).toEqual({ main: '23', sec: '30' });
		expect(clockParts(75)).toEqual({ main: '1:15', sec: '00' });
		expect(clockParts(0)).toEqual({ main: '0', sec: '00' });
	});
});

describe('the Facts card: a value that is a figure is flagged, so it is set in the figure face', () => {
	beforeEach(() => {
		Object.assign(settings, DEFAULT_SETTINGS);
		for (const k of Object.keys(customNames)) delete customNames[k];
	});
	/** @param {string} iso */
	const cellsAt = (iso) => {
		const p = partsInTZ(new Date(iso));
		return facts(stageModel(p), { y: p.y, m: p.m, d: p.d });
	};

	it('flags the time of "Out at" and the date of "Summer", never the name of the next class, and a day off only for a date', () => {
		/** @type {Record<string, { flagged: number, plain: number }>} */
		const seen = {};
		for (let day = 0; day < 300; day += 2) {
			const t = Date.UTC(2026, 7, 20 + day, 17, 0, 0); // 10:00 in the morning, school time
			for (const c of cellsAt(new Date(t).toISOString())) {
				const key =
					c.k === 'Next' || c.k === 'Out at' || c.k === 'Summer'
						? c.k
						: /^Next day off$/.test(c.k)
							? c.k
							: 'other';
				const n = (seen[key] ??= { flagged: 0, plain: 0 });
				if (c.num) n.flagged++;
				else n.plain++;
				if (key === 'Out at') expect(c.v, c.v).toMatch(/^\d{1,2}:\d\d [AP]M$/);
				if (key === 'Summer') expect(c.num, c.v).toBe(true); // a date (it needs the live calendar's last day, so it is rare here)
				if (key === 'Next day off') expect(c.num === true, c.v).toBe(/\d/.test(c.v));
			}
		}
		expect(seen['Out at'], 'Out at').toBeDefined();
		expect(seen['Out at'].plain).toBe(0); // a time, always flagged
		expect(seen['Next'].flagged).toBe(0); // a class's name (a student may rename it) is text
		expect(seen['Next day off'], 'a day off is on screen on some days').toBeDefined();
	});

	it('flags the "Summer" date in the model (its last day comes from the live calendar feed, which these tests do not load)', () => {
		const home = readFileSync(new URL('./home.js', import.meta.url), 'utf8');
		const summer = home.slice(home.indexOf("k: 'Summer'"), home.indexOf("k: 'Summer'") + 260);
		expect(summer).toContain('num: true');
	});

	it('flags the "Out at" of the next school day too (a weekend)', () => {
		const sat = cellsAt('2026-11-21T10:00:00-08:00');
		expect(sat.find((c) => c.k === 'Out at')?.num).toBe(true);
	});
});

describe('the Next card: "in 12 min" has no seconds', () => {
	beforeEach(() => {
		Object.assign(settings, DEFAULT_SETTINGS);
		for (const k of Object.keys(customNames)) delete customNames[k];
	});
	/** @param {string} iso */
	const at = (iso) => partsInTZ(new Date(iso));
	/** @param {string} iso */
	const nextFact = (iso) => {
		const p = at(iso);
		const M = stageModel(p);
		const cell = facts(M, { y: p.y, m: p.m, d: p.d }).find((c) => c.k === 'Next');
		return { M, cell };
	};

	it('says the same number as the big clock, with no colon', () => {
		// Wed 2026-11-18 is a Block odd day: look the next period up rather than hard-coding the bell table.
		const { M, cell } = nextFact('2026-11-18T08:41:20-08:00');
		const nxt = M.periods.find((x) => !x.passing && x.start > M.nowMin);
		expect(nxt).toBeTruthy();
		const left = /** @type {NonNullable<typeof nxt>} */ (nxt).start - M.nowMin;
		expect(cell?.w).toContain(' · in ' + countdownText(left));
		expect(cell?.w).not.toMatch(/in \d+:\d\d/); // no "in 12:34"
		expect(cell?.w).toMatch(/in \d+ min|in \d+h \d\dm/);
	});
	it('has a spelled-out twin for a screen reader: the same line, the count in words', () => {
		const { cell } = nextFact('2026-11-18T06:35:00-08:00');
		expect(cell?.w).toMatch(/in \d+h \d\dm/);
		expect(cell?.ws).toMatch(/in \d+ hours? \d+ minutes?/);
		expect(cell?.ws).not.toMatch(/\dh|\dm\b/);
		const mid = nextFact('2026-11-18T10:02:30-08:00').cell;
		expect(mid?.ws).toMatch(/in \d+ minutes?/);
		expect(mid?.ws?.replace(/ minutes?/, ' min')).toBe(mid?.w); // and nothing else differs
	});
	it('counts down by the minute, not the second', () => {
		const a = nextFact('2026-11-18T08:41:01-08:00').cell?.w;
		const b = nextFact('2026-11-18T08:41:59-08:00').cell?.w;
		const c = nextFact('2026-11-18T08:42:01-08:00').cell?.w;
		expect(a).toBe(b); // the same minute, so the same text
		expect(c).not.toBe(b); // the next minute, one less
	});
	it('shows hours and minutes before school starts', () => {
		const { cell } = nextFact('2026-11-18T06:30:00-08:00');
		expect(cell?.w).toMatch(/in \d+h \d\dm/);
	});
});

describe('the Home clock model: what the countdown shows, and when it is urgent', () => {
	beforeEach(() => {
		Object.assign(settings, DEFAULT_SETTINGS);
		for (const k of Object.keys(customNames)) delete customNames[k];
	});
	/** @param {string} iso */
	const model = (iso) => clockModel(stageModel(partsInTZ(new Date(iso))));

	it('a school countdown is whole minutes, rounded up, with the same minute spelled out', () => {
		// Wed 2026-11-18 is a Block odd day; period 2 ends at 10:14
		expect(model('2026-11-18T10:02:30-08:00')).toEqual({
			main: '12',
			tail: 'min',
			spoken: '12 minutes',
			urgent: false,
			hasClock: true
		});
	});
	it('is urgent in the last minute and not before: 2 min is calm, 1 min is the last', () => {
		expect(model('2026-11-18T10:12:10-08:00')).toMatchObject({ main: '2', urgent: false });
		const last = model('2026-11-18T10:13:10-08:00');
		expect(last).toMatchObject({ main: '1', tail: 'min', spoken: '1 minute', urgent: true });
		// five minutes is nowhere near urgent
		expect(model('2026-11-18T10:09:10-08:00')).toMatchObject({ main: '5', urgent: false });
	});
	it('a day off counts hours or days to the first bell and is never urgent', () => {
		// Saturday noon: the next first bell is Monday morning
		const m = model('2026-11-14T12:00:10-08:00');
		expect(m.hasClock).toBe(true);
		expect(m.tail).toMatch(/^\d\dh$/);
		expect(m.urgent).toBe(false);
		// even an away count of one minute is not a bell
		expect(clockModel({ target: null, nowMin: 0, away: 1 }).urgent).toBe(false);
	});
	it('has no countdown after the last bell', () => {
		expect(clockModel({ target: null, nowMin: 900, away: null })).toEqual({
			main: '',
			tail: '',
			spoken: '',
			urgent: false,
			hasClock: false
		});
	});
	it('the timer is named with the time in words, then what it counts to', () => {
		expect(clockName('12 minutes', 'until the bell')).toBe('12 minutes until the bell');
		expect(clockName('1 hour 5 minutes', 'until first bell')).toBe(
			'1 hour 5 minutes until first bell'
		);
		expect(clockName('', 'until the bell')).toBe('until the bell');
	});
});

describe('a day off counts between real instants, across the clock changes', () => {
	beforeEach(() => {
		Object.assign(settings, DEFAULT_SETTINGS);
		for (const k of Object.keys(customNames)) delete customNames[k];
	});
	it('turns a school-zone wall time into the real instant, winter and summer', () => {
		expect(new Date(schoolInstant(2026, 11, 18, 8 * 60 + 30)).toISOString()).toBe(
			'2026-11-18T16:30:00.000Z' // PST, UTC-8
		);
		expect(new Date(schoolInstant(2026, 6, 10, 8 * 60 + 30)).toISOString()).toBe(
			'2026-06-10T15:30:00.000Z' // PDT, UTC-7
		);
		expect(new Date(schoolInstant(2026, 11, 18, 0)).toISOString()).toBe('2026-11-18T08:00:00.000Z');
	});
	it('the day the clocks go forward is 23 hours long, and the day they go back is 25', () => {
		const h = (/** @type {number} */ a, /** @type {number} */ b) => (b - a) / 3600000;
		expect(h(schoolInstant(2027, 3, 14, 0), schoolInstant(2027, 3, 15, 0))).toBe(23);
		expect(h(schoolInstant(2026, 11, 1, 0), schoolInstant(2026, 11, 2, 0))).toBe(25);
		expect(h(schoolInstant(2026, 11, 17, 0), schoolInstant(2026, 11, 18, 0))).toBe(24);
	});
	it('an ordinary weekend is what it was: Saturday noon to Monday 8:30 is 44 hours 30 minutes', () => {
		const p = partsInTZ(new Date('2026-11-14T12:00:00-08:00'));
		const M = stageModel(p);
		expect(M.away).toBe(44.5 * 60);
		expect(clockModel(M)).toMatchObject({ main: '1d', tail: '20h' });
	});
	it('the weekend the clocks go forward is an hour shorter than the wall clocks say', () => {
		// Sat 2027-03-13 12:00 PST to Mon 2027-03-15 8:30 PDT: 43 hours 30 minutes, not 44:30
		const M = stageModel(partsInTZ(new Date('2027-03-13T12:00:00-08:00')));
		expect(M.away).toBe(43.5 * 60);
		expect(clockModel(M)).toMatchObject({ main: '1d', tail: '19h' });
		// and it is right after the change too (Sunday noon, PDT): 20 hours 30 minutes
		const after = stageModel(partsInTZ(new Date('2027-03-14T12:00:00-07:00')));
		expect(after.away).toBe(20.5 * 60);
		expect(clockModel(after)).toMatchObject({ main: '20h', tail: '30m' });
	});
	it('the weekend the clocks go back is an hour longer', () => {
		// Sat 2026-10-31 12:00 PDT to Mon 2026-11-02 8:30 PST: 45 hours 30 minutes
		const M = stageModel(partsInTZ(new Date('2026-10-31T12:00:00-07:00')));
		expect(M.away).toBe(45.5 * 60);
	});
});

describe('the big header countdown: seconds only in the last minute', () => {
	/** minutes left, from whole seconds. @param {number} s */
	const secs = (s) => s / 60;
	/** the text on the screen. @param {number} mins */
	const shown = (mins) => {
		const c = bigCountdownParts(mins);
		return c.main + ' ' + c.tail;
	};

	it('shows exactly what the minutes-only countdown shows while 60 seconds or more remain', () => {
		for (const s of [61, 90, 119, 120, 121, 300, 3599, 3600, 3661, 86400, 100000, 6e6])
			expect(bigCountdownParts(secs(s))).toEqual(countdownParts(secs(s)));
		expect(shown(secs(120))).toBe('2 min');
		expect(shown(secs(61))).toBe('2 min'); // rounded up, as ever
		expect(shown(secs(60))).toBe('1 min'); // exactly a minute is still the minute form
		expect(shown(60)).toBe('1h 00m');
		expect(shown(40 * 60)).toBe('1d 16h');
	});
	it('has no "60 sec": 60 seconds is "1 min", and the first second of the last minute is 59', () => {
		expect(bigCountdownParts(1)).toEqual({ main: '1', tail: 'min' });
		expect(bigCountdownParts(secs(59))).toEqual({ main: '59', tail: 'sec' });
		for (let s = 1; s <= 600; s++) expect(shown(secs(s))).not.toBe('60 sec');
	});
	it('counts the seconds of the last minute, rounded up and capped at 59', () => {
		expect(shown(secs(45))).toBe('45 sec');
		expect(shown(secs(10))).toBe('10 sec');
		expect(shown(secs(9))).toBe('9 sec');
		expect(shown(secs(1))).toBe('1 sec');
		expect(shown(secs(44.2))).toBe('45 sec'); // 44.2 s left: still the 45th second
		expect(shown(secs(59.9))).toBe('59 sec'); // capped, never "60"
		expect(shown(secs(59.0001))).toBe('59 sec');
		expect(shown(secs(58.5))).toBe('59 sec');
		expect(shown(secs(0.4))).toBe('1 sec'); // never 0 while any time is left
		expect(shown(1e-6)).toBe('1 sec');
		expect(shown(Number.MIN_VALUE)).toBe('1 sec');
	});
	it('is 0 min at the bell and after it, never negative, never NaN, never Infinity', () => {
		for (const bad of [0, -0, -SEC, -300, NaN, Infinity, -Infinity, undefined, null, '5', {}]) {
			expect(bigCountdownParts(/** @type {any} */ (bad))).toEqual({ main: '0', tail: 'min' });
			expect(bigCountdownSpoken(/** @type {any} */ (bad))).toBe('0 minutes');
		}
	});
	it('stops at 999d 23h for an absurd value, like the minutes-only count', () => {
		expect(bigCountdownParts(1e12)).toEqual({ main: '999d', tail: '23h' });
		expect(bigCountdownParts(Number.MAX_VALUE)).toEqual({ main: '999d', tail: '23h' });
	});
	it('the exact sequence around the minute, one reading per second, from 125 s to the bell', () => {
		/** @type {string[]} */
		const seq = [];
		for (let s = 125; s >= 0; s--) seq.push(s + 's=' + shown(secs(s)));
		/** @type {string[]} */
		const want = [];
		for (let s = 125; s > 120; s--) want.push(s + 's=3 min'); // 121 to 125 s: the third minute
		for (let s = 120; s > 60; s--) want.push(s + 's=2 min'); // 61 to 120 s
		want.push('60s=1 min'); // exactly a minute: still the minute form
		for (let s = 59; s >= 1; s--) want.push(s + 's=' + s + ' sec'); // the last minute, by the second
		want.push('0s=0 min'); // the bell
		expect(seq).toEqual(want);
	});
	it('changes its text exactly once per second in the last minute, and once per minute before it', () => {
		let changes = 0;
		let prev = '';
		for (let s = 300; s > 0; s--) {
			const t = shown(secs(s));
			if (t !== prev) changes++;
			prev = t;
		}
		// 300 s down to 1 s: "5 min" (300 s only), 4, 3, 2 (each 60 s), then 1 min (60 s, one second), then 59 ... 1 (59 readings)
		expect(changes).toBe(4 + 1 + 59);
	});
	it('matches exact integer arithmetic on the clock’s own float (min + sec / 60), every second of a morning', () => {
		// The same subtraction the Stage does: target - nowMin, nowMin = hour*60 + min + sec/60. Float noise must never
		// move a reading by a second, in either direction (45 s must not read 46 sec; 60 s must not read 59 sec).
		const target = 9 * 60 + 15;
		for (let s = 9 * 3600 + 14 * 60 - 120; s < target * 60; s++) {
			const hour = Math.floor(s / 3600),
				min = Math.floor((s % 3600) / 60),
				sec = s % 60;
			const left = target - (hour * 60 + min + sec / 60);
			const secsLeft = target * 60 - s;
			const want =
				secsLeft > 60
					? Math.ceil(secsLeft / 60) + ' min'
					: secsLeft === 60
						? '1 min'
						: secsLeft + ' sec';
			if (shown(left) !== want)
				throw new Error(`${hour}:${min}:${sec} wants ${want}, got ${shown(left)}`);
		}
		expect(shown(target - (9 * 60 + 14 + 59 / 60))).toBe('1 sec'); // and the last second reads 1 sec
	});
	it('the float noise of a true 60 s is forgiven both ways, and a true 45 s is not 46', () => {
		expect(shown(1 + 4e-15)).toBe('1 min');
		expect(shown(1 - 4e-15)).toBe('1 min');
		expect(shown(0.75 + 4e-15)).toBe('45 sec');
		expect(shown(0.75 - 4e-15)).toBe('45 sec');
		expect(lastMinuteSeconds(1)).toBe(0); // the minute form
		expect(lastMinuteSeconds(1 - 1e-8)).toBe(59);
	});
	it('lastMinuteSeconds is 0 outside the last minute and 1 to 59 inside it', () => {
		for (const m of [1, 1.5, 61, 1e9, 0, -1, NaN, Infinity, undefined, null])
			expect(lastMinuteSeconds(/** @type {any} */ (m))).toBe(0);
		for (let s = 1; s <= 59; s++) expect(lastMinuteSeconds(secs(s))).toBe(s);
	});
	it('the spoken twin says the same number: "45 seconds", "1 second", then minutes as before', () => {
		expect(bigCountdownSpoken(secs(45))).toBe('45 seconds');
		expect(bigCountdownSpoken(secs(2))).toBe('2 seconds');
		expect(bigCountdownSpoken(secs(1))).toBe('1 second');
		expect(bigCountdownSpoken(secs(0.4))).toBe('1 second');
		expect(bigCountdownSpoken(secs(59.9))).toBe('59 seconds');
		expect(bigCountdownSpoken(secs(60))).toBe('1 minute');
		expect(bigCountdownSpoken(secs(61))).toBe('2 minutes');
		expect(bigCountdownSpoken(65)).toBe('1 hour 5 minutes');
		for (let s = 1; s <= 59; s++) {
			const spoken = bigCountdownSpoken(secs(s));
			expect(spoken.match(/\d+/g)).toEqual([String(bigCountdownParts(secs(s)).main)]);
			expect(spoken).not.toMatch(/\bsec\b/); // spelled out, not abbreviated
		}
	});
	it('leaves every minutes-only export exactly as it was (the Next fact, Coming up and the briefing use them)', () => {
		for (const m of [0.2, 0.5, 0.99, 1, 1.5, 59.99, 12, 125.5]) {
			expect(countdownParts(m).tail).not.toBe('sec');
			expect(countdownText(m)).not.toMatch(/sec/);
			expect(countdownSpoken(m)).not.toMatch(/second/);
		}
		expect(countdownText(secs(45))).toBe('1 min');
		expect(countdownSpoken(secs(45))).toBe('1 minute');
	});
});

describe('the Home clock model with seconds', () => {
	beforeEach(() => {
		Object.assign(settings, DEFAULT_SETTINGS);
		for (const k of Object.keys(customNames)) delete customNames[k];
	});
	/** @param {string} iso @param {boolean} [seconds] */
	const model = (iso, seconds = true) =>
		clockModel(stageModel(partsInTZ(new Date(iso))), { seconds });

	it('is minutes only by default: the option is the only way to get seconds', () => {
		// Wed 2026-11-18, Block odd: period 2 ends 10:14:00. At 10:13:15 there are 45 s left.
		const iso = '2026-11-18T10:13:15-08:00';
		expect(clockModel(stageModel(partsInTZ(new Date(iso))))).toEqual({
			main: '1',
			tail: 'min',
			spoken: '1 minute',
			urgent: true,
			hasClock: true
		});
		expect(model(iso, false)).toMatchObject({ main: '1', tail: 'min' });
	});
	it('counts seconds in the last minute: "45 sec", "45 seconds", urgent', () => {
		expect(model('2026-11-18T10:13:15-08:00')).toEqual({
			main: '45',
			tail: 'sec',
			spoken: '45 seconds',
			urgent: true,
			hasClock: true
		});
		expect(model('2026-11-18T10:13:59-08:00')).toMatchObject({
			main: '1',
			tail: 'sec',
			spoken: '1 second'
		});
	});
	it('is urgent for the whole seconds phase and not before it', () => {
		expect(model('2026-11-18T10:12:59-08:00')).toMatchObject({
			main: '2',
			tail: 'min',
			urgent: false
		}); // 61 s
		expect(model('2026-11-18T10:13:00-08:00')).toMatchObject({
			main: '1',
			tail: 'min',
			urgent: true
		}); // 60 s
		for (let s = 1; s <= 59; s++) {
			const t = '2026-11-18T10:13:' + String(60 - s).padStart(2, '0') + '-08:00';
			expect(model(t)).toMatchObject({ main: String(s), tail: 'sec', urgent: true });
		}
	});
	it('the timer name is the seconds in words, then what it counts to', () => {
		const m = model('2026-11-18T10:13:15-08:00');
		expect(clockName(m.spoken, 'until the bell')).toBe('45 seconds until the bell');
		expect(clockName(model('2026-11-18T10:13:59-08:00').spoken, 'until the bell')).toBe(
			'1 second until the bell'
		);
	});
	it('also counts the last minute before the first bell, and never on a day off', () => {
		// 08:29:20 on a school day: 40 s to the first bell (8:30 on a regular day)
		const m = model('2026-11-16T08:29:20-08:00');
		expect(m).toMatchObject({ main: '40', tail: 'sec', spoken: '40 seconds', urgent: true });
		const off = model('2026-11-14T12:00:10-08:00'); // Saturday: hours to Monday, not a bell
		expect(off.tail).toMatch(/^\d\dh$/);
		expect(off.urgent).toBe(false);
	});
	it('after the last bell there is still no countdown', () => {
		expect(clockModel({ target: null, nowMin: 900, away: null }, { seconds: true })).toEqual({
			main: '',
			tail: '',
			spoken: '',
			urgent: false,
			hasClock: false
		});
	});
});

describe('who counts seconds: the Home header does, and only the Home header', () => {
	// clockModel(M) is minutes only; clockModel(M, { seconds: true }) is the header's last-minute seconds. The option is
	// the one switch between them, and a unit test of clockModel cannot see whether a component turns it on, so this
	// reads the callers: dropping the option from the Stage (back to "1 min" for a whole minute) or adding it to any other
	// caller (the Next fact, Coming up, the briefing) fails here.
	const root = new URL('../../', import.meta.url); // src/
	/** @type {string[]} */
	const files = [];
	/** @param {URL} dir */
	const walk = (dir) => {
		for (const e of readdirSync(dir, { withFileTypes: true })) {
			const at = new URL(e.name + (e.isDirectory() ? '/' : ''), dir);
			if (e.isDirectory()) walk(at);
			else if (/\.(svelte|js)$/.test(e.name) && !/\.spec\.js$/.test(e.name))
				files.push(at.pathname);
		}
	};
	walk(root);
	/** every call of clockModel outside its own definition: file and the text of the call */
	const callers = files.flatMap((f) =>
		[...readFileSync(f, 'utf8').matchAll(/\bclockModel\(([^)]*(?:\([^)]*\))?[^)]*)\)/g)]
			.filter(
				(m) =>
					!/^\s*M,\s*\{\s*seconds = false/.test(m[1]) &&
					!/function\s+clockModel/.test(m.input.slice(Math.max(0, m.index - 20), m.index))
			)
			.map((m) => ({ file: f.split('/src/')[1], args: m[1].replace(/\s+/g, ' ').trim() }))
	);
	it('exactly one component calls clockModel, the Stage, and it asks for seconds', () => {
		expect(callers).toEqual([
			{ file: 'lib/components/Stage.svelte', args: 'M, { seconds: true }' }
		]);
	});
	it('the Stage gives its clock model to the clock it draws (not a minutes-only copy)', () => {
		const stage = readFileSync(new URL('lib/components/Stage.svelte', root), 'utf8');
		expect(stage).toMatch(/const clock = \$derived\(clockModel\(M, \{ seconds: true \}\)\)/);
		expect(stage).toMatch(/<StageClock[^>]*\bmain\b/);
	});
});

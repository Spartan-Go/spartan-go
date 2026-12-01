/**
 * The owner's dashboard (/admin), as pure functions: no storage, no network, no clock. The page asks
 * /api/stats/summary and hands the answer to `readSummary`, and everything it draws comes out of the functions
 * below, so every number on the dashboard can be unit-tested (adminView.spec.js).
 *
 * Two rules decide the shape of this file:
 *  - The dashboard shows what the server returned and nothing else. `readSummary` forces the answer into a
 *    known shape (a damaged or older answer still reads as something safe), invents nothing, and re-applies the
 *    5-student rule on the class and teacher lists, so a name the server should have hidden is never drawn.
 *  - Every figure says what it counts. The server adds up "device-days": a phone that opened the app on 3 of the
 *    last 7 days counts 3 times. Shares are shares of those, and the sentences say "about".
 *
 * The server sends only COMPLETE days (up to `through`, yesterday), so nothing here is "today so far".
 */
import { ASK_KEYS, K_THRESHOLD } from '#lib/stats/stats-shared.js';
import { ACCENTS } from '#lib/schedule/data.js';

/** @typedef {Record<string, number>} Tally a map from a value to how many counts had it */
/** @typedef {{ name: string, count: number }} NameCount */
/** @typedef {{ k: number, shown: NameCount[], someHidden: boolean, full: boolean }} NameBoard */
/** @typedef {{ date: string, pings: number }} DayPoint */
/**
 * @typedef {object} Summary
 * @property {string | null} generated when the server built it (ISO)
 * @property {string} today the school's date (YYYY-MM-DD, Los Angeles)
 * @property {string} through the last complete day: every number is up to and including it
 * @property {number} minDayPings a day's settings are used only when at least this many devices were counted
 * @property {boolean} collecting whether the server is counting right now
 * @property {number} installs devices counted for the first time, all time
 * @property {string | null} since the first day of counting
 * @property {DayPoint[]} daily the last 30 complete days, oldest first
 * @property {{ days: number, used: number, pings: number, fields: Record<string, Tally> }} latest7
 * @property {{ latest7: Tally, byDay: { date: string, v: Tally }[] }} versions
 * @property {{ latest7: Tally, last30: Tally }} asks
 * @property {NameBoard} classes
 * @property {NameBoard} teachers
 */

// ---------------------------------------------------------------------------------------------------------------
// Reading the answer
// ---------------------------------------------------------------------------------------------------------------

/** @param {unknown} x @returns {x is Record<string, unknown>} */
const isObj = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
/** A whole number of at least 0, or 0. @param {unknown} n */
const num = (n) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
/** @param {unknown} s @returns {s is string} */
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** A name longer than this is not shown (the server never sends one). */
const MAX_SHOWN_CHARS = 80;

/** @param {unknown} m @returns {Tally} */
function tally(m) {
	if (!isObj(m)) return {};
	return Object.fromEntries(
		Object.entries(m)
			.filter(([k, n]) => k.length <= 24 && num(n) > 0)
			.map(([k, n]) => [k, num(n)])
	);
}

/**
 * Names that enough students share. The server already leaves out the rest; this checks it again, so a name
 * with fewer than 5 students is never drawn even if it arrived by mistake. A left-out name counts as hidden.
 * @param {unknown} raw @returns {NameBoard}
 */
function board(raw) {
	const r = isObj(raw) ? raw : {};
	const k = Math.max(K_THRESHOLD, num(r.k));
	/** @type {NameCount[]} */
	const shown = [];
	let someHidden = r.someHidden === true || num(r.hidden) > 0;
	for (const item of Array.isArray(r.shown) ? r.shown : []) {
		if (!isObj(item) || typeof item.name !== 'string') continue;
		const count = num(item.count);
		if (count >= k && item.name.length > 0 && item.name.length <= MAX_SHOWN_CHARS)
			shown.push({ name: item.name, count });
		else someHidden = true;
	}
	return { k, shown, someHidden, full: r.full === true };
}

/**
 * The summary the server sent, forced into shape. Returns null when it is not a summary at all.
 * @param {unknown} raw @returns {Summary | null}
 */
export function readSummary(raw) {
	if (!isObj(raw) || !Array.isArray(raw.daily) || typeof raw.today !== 'string') return null;
	if (!isDate(raw.today)) return null;
	/** @type {DayPoint[]} */
	const daily = raw.daily
		.filter(isObj)
		.filter((d) => isDate(d.date))
		.map((d) => ({ date: /** @type {string} */ (d.date), pings: num(d.pings) }))
		.sort((a, b) => a.date.localeCompare(b.date));

	const l7 = isObj(raw.latest7) ? raw.latest7 : {};
	// fromEntries, not assignment: a key called "__proto__" becomes a plain entry and cannot change a prototype.
	/** @type {Record<string, Tally>} */
	const fields = Object.fromEntries(
		Object.entries(l7)
			.filter(([k, v]) => !['days', 'used', 'pings'].includes(k) && isObj(v))
			.map(([k, v]) => [k, tally(v)])
	);

	const vs = isObj(raw.versions) ? raw.versions : {};
	const asks = isObj(raw.asks) ? raw.asks : {};
	return {
		generated: typeof raw.generated === 'string' ? raw.generated : null,
		today: raw.today,
		through: isDate(raw.through) ? raw.through : raw.today,
		minDayPings: Math.max(K_THRESHOLD, num(raw.minDayPings)),
		collecting: raw.collecting === true,
		installs: num(raw.installs),
		since: isDate(raw.since) ? raw.since : null,
		daily,
		latest7: { days: num(l7.days) || 7, used: num(l7.used), pings: num(l7.pings), fields },
		versions: {
			latest7: tally(vs.latest7),
			byDay: (Array.isArray(vs.byDay) ? vs.byDay : [])
				.filter(isObj)
				.filter((d) => isDate(d.date))
				.map((d) => ({ date: /** @type {string} */ (d.date), v: tally(d.v) }))
				.sort((a, b) => a.date.localeCompare(b.date))
		},
		asks: { latest7: tally(asks.latest7), last30: tally(asks.last30) },
		classes: board(raw.classes),
		teachers: board(raw.teachers)
	};
}

/**
 * Whether anything at all has been counted: a total, or a day with counts.
 * @param {Summary} s
 */
export const hasCounts = (s) => s.installs > 0 || s.daily.some((d) => d.pings > 0);

// ---------------------------------------------------------------------------------------------------------------
// Numbers and dates
// ---------------------------------------------------------------------------------------------------------------

const INT = new Intl.NumberFormat('en-US');
/** @param {number} n */
export const fmtInt = (n) => INT.format(n);

/**
 * A YYYY-MM-DD date for people. Built on UTC, so no time zone can move the day.
 * @param {string} ymd @param {'short'|'weekday'|'long'} [style]
 */
export function fmtDate(ymd, style = 'short') {
	const [y, m, d] = ymd.split('-').map(Number);
	const at = new Date(Date.UTC(y, m - 1, d));
	/** @type {Intl.DateTimeFormatOptions} */
	const o =
		style === 'long'
			? { month: 'long', day: 'numeric', year: 'numeric' }
			: style === 'weekday'
				? { weekday: 'short', month: 'short', day: 'numeric' }
				: { month: 'short', day: 'numeric' };
	return new Intl.DateTimeFormat('en-US', { ...o, timeZone: 'UTC' }).format(at);
}

/** 0 = Sunday. @param {string} ymd */
export const weekdayOf = (ymd) => {
	const [y, m, d] = ymd.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};
/** @param {string} ymd */
export const isSchoolDay = (ymd) => {
	const w = weekdayOf(ymd);
	return w >= 1 && w <= 5;
};

/**
 * Whole percentages of a list of counts that add up to exactly 100 (largest remainder), so a bar that is
 * split in two never reads 62% and 39%. All zeros when there is nothing to split.
 * @param {number[]} counts @returns {number[]}
 */
export function percents(counts) {
	const total = counts.reduce((a, b) => a + b, 0);
	if (total <= 0) return counts.map(() => 0);
	const raw = counts.map((c) => (c / total) * 100);
	const floor = raw.map(Math.floor);
	let left = 100 - floor.reduce((a, b) => a + b, 0);
	const order = raw
		.map((r, i) => ({ i, frac: r - Math.floor(r) }))
		.sort((a, b) => b.frac - a.frac || a.i - b.i);
	for (const { i } of order) {
		if (left <= 0) break;
		floor[i] += 1;
		left -= 1;
	}
	return floor;
}

/**
 * A round number for a sentence: exact under 20, otherwise to the nearest 5.
 * @param {number} n
 */
export const about = (n) => (n < 20 ? Math.round(n) : Math.round(n / 5) * 5);

/**
 * Clean tick marks for a count axis: whole numbers, at most about five.
 * @param {number} max the biggest value drawn
 * @returns {{ top: number, step: number, ticks: number[] }}
 */
export function niceScale(max) {
	const m = Math.max(1, Math.ceil(max));
	const raw = m / 4;
	const mag = Math.max(1, 10 ** Math.floor(Math.log10(raw)));
	const step =
		[1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw && Number.isInteger(s)) ?? m;
	const top = Math.ceil(m / step) * step;
	return { top, step, ticks: Array.from({ length: top / step + 1 }, (_, i) => i * step) };
}

// ---------------------------------------------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------------------------------------------

/**
 * The four headline numbers. Only complete days are in the series, so none of them is "so far today".
 * @param {Summary} s
 */
export function kpis(s) {
	const days = s.daily;

	// The newest school day that has any counts (a Saturday, a holiday or a day with no counts is skipped).
	/** @type {DayPoint | null} */
	let latest = null;
	for (let i = days.length - 1; i >= 0 && !latest; i--)
		if (days[i].pings > 0 && isSchoolDay(days[i].date)) latest = days[i];

	// The 7-day average only counts days since counting began, so the first week is not dragged down by days
	// when nothing could have been counted.
	const firstCounted = days.find((d) => d.pings > 0)?.date ?? null;
	const week = days.slice(-7).filter((d) => firstCounted !== null && d.date >= firstCounted);
	const weekSum = week.reduce((a, d) => a + d.pings, 0);
	const avgDays = week.length;

	/** @type {DayPoint | null} */
	let best = null;
	for (const d of days) if (d.pings > 0 && (!best || d.pings >= best.pings)) best = d;

	return {
		installs: { value: s.installs, since: s.since },
		latest: latest ? { value: latest.pings, date: latest.date } : null,
		average: { value: avgDays ? weekSum / avgDays : 0, days: avgDays },
		best: best ? { value: best.pings, date: best.date } : null
	};
}

/**
 * The typical school day: the middle value of the weekdays since counting began that had any counts. Weekdays
 * with none are left out (holidays, or no one had the app yet).
 * @param {Summary} s
 * @returns {{ value: number, days: number } | null}
 */
export function typicalSchoolDay(s) {
	const first = s.daily.find((d) => d.pings > 0)?.date;
	if (!first) return null;
	const vals = s.daily
		.filter((d) => d.date >= first && isSchoolDay(d.date) && d.pings > 0)
		.map((d) => d.pings)
		.sort((a, b) => a - b);
	if (!vals.length) return null;
	const mid = Math.floor(vals.length / 2);
	return {
		value: vals.length % 2 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2,
		days: vals.length
	};
}

/**
 * A distribution as rows with counts and whole percentages that add up to 100.
 * @template {{ key: string, label: string }} T
 * @param {T[]} options @param {Tally} counts
 * @returns {{ rows: (T & { count: number, pct: number })[], total: number }}
 */
function rowsOf(options, counts) {
	const known = new Set(options.map((o) => o.key));
	// A value the dashboard has no name for is still shown, under its own key, so nothing is dropped silently.
	const extra = Object.keys(counts)
		.filter((k) => !known.has(k))
		.sort()
		.map((k) => /** @type {T} */ ({ key: k, label: k }));
	const all = [...options, ...extra];
	const cs = all.map((o) => counts[o.key] ?? 0);
	const ps = percents(cs);
	return {
		rows: all.map((o, i) => ({ ...o, count: cs[i], pct: ps[i] })),
		total: cs.reduce((a, b) => a + b, 0)
	};
}

export const GRADE_OPTIONS = [
	{ key: '78', label: 'Grades 7 and 8' },
	{ key: '912', label: 'Grades 9 to 12' }
];

/**
 * Grade split over the last 7 days.
 * @param {Summary} s
 */
export const gradeSplit = (s) => rowsOf(GRADE_OPTIONS, s.latest7.fields.band ?? {});

const cap = (/** @type {string} */ w) => w.charAt(0).toUpperCase() + w.slice(1);
/** @param {string} on @param {string} off */
const onOff = (on, off) => [
	{ key: 'true', label: on },
	{ key: 'false', label: off }
];

/**
 * The settings people chose, in the order the Settings screen lists them. Each is a small group of options.
 * @type {{ id: string, title: string, field: string, options: { key: string, label: string }[], swatches?: boolean }[]}
 */
export const SETTING_GROUPS = [
	{
		id: 'lunch',
		title: 'Lunch',
		field: 'lunch',
		options: [
			{ key: 'auto', label: 'Auto' },
			{ key: 'early', label: 'Early' },
			{ key: 'late', label: 'Late' }
		]
	},
	{ id: 'p0', title: 'Period 0', field: 'p0', options: onOff('Shown', 'Hidden') },
	{ id: 'h24', title: '24-hour time', field: 'h24', options: onOff('On', 'Off') },
	{
		id: 'nav',
		title: 'Navigation',
		field: 'nav',
		options: [
			{ key: 'top', label: 'Top bar' },
			{ key: 'side', label: 'Sidebar' }
		]
	},
	{
		id: 'theme',
		title: 'Theme',
		field: 'theme',
		options: [
			{ key: 'system', label: 'Auto' },
			{ key: 'light', label: 'Light' },
			{ key: 'dark', label: 'Dark' }
		]
	},
	{
		id: 'accent',
		title: 'Accent color',
		field: 'accent',
		swatches: true,
		options: Object.keys(ACCENTS).map((k) => ({ key: k, label: cap(k) }))
	},
	{ id: 'wallpaper', title: 'Wallpaper', field: 'wallpaper', options: onOff('Has one', 'None') },
	{ id: 'notify', title: 'Class reminders', field: 'notify', options: onOff('On', 'Off') },
	{ id: 'ondevice', title: 'On-device AI', field: 'ondevice', options: onOff('Ready', 'Not ready') }
];

/**
 * Every settings group with its counts over the last 7 days.
 * @param {Summary} s
 */
export const settingGroups = (s) =>
	SETTING_GROUPS.map((g) => ({
		...g,
		...rowsOf(g.options, s.latest7.fields[g.field] ?? {})
	}));

/**
 * Dotted versions, newest first: "2.10" is newer than "2.9". Anything that is not a version ("other") goes last.
 * @param {string} a @param {string} b
 */
export function compareVersions(a, b) {
	const ok = (/** @type {string} */ v) => /^\d+(\.\d+)*$/.test(v);
	if (ok(a) !== ok(b)) return ok(a) ? -1 : 1;
	if (!ok(a)) return a.localeCompare(b);
	const pa = a.split('.').map(Number);
	const pb = b.split('.').map(Number);
	for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
		const d = (pb[i] ?? 0) - (pa[i] ?? 0);
		if (d) return d;
	}
	return 0;
}

/**
 * Which app versions people are on: the last 7 days as rows (newest first) and the last 14 days split into
 * "newest" and "older".
 * @param {Summary} s
 */
export function versionAdoption(s) {
	const seen = new Set([
		...Object.keys(s.versions.latest7),
		...s.versions.byDay.flatMap((d) => Object.keys(d.v))
	]);
	const newest = [...seen].filter((v) => /^\d+(\.\d+)*$/.test(v)).sort(compareVersions)[0] ?? null;
	const keys = Object.keys(s.versions.latest7).sort(compareVersions);
	const counts = keys.map((k) => s.versions.latest7[k]);
	const total = counts.reduce((a, b) => a + b, 0);
	const ps = percents(counts);
	return {
		newest,
		total,
		rows: keys.map((k, i) => ({
			key: k,
			label: k === 'other' ? 'Other versions' : k,
			count: counts[i],
			pct: ps[i],
			isNewest: k === newest
		})),
		newestPct: newest && total ? Math.round(((s.versions.latest7[newest] ?? 0) / total) * 100) : 0,
		byDay: s.versions.byDay.map((d) => {
			const all = Object.values(d.v).reduce((a, b) => a + b, 0);
			const n = newest ? (d.v[newest] ?? 0) : 0;
			return { date: d.date, newest: n, older: all - n, total: all };
		})
	};
}

export const ASK_LABELS = /** @type {const} */ ({
	instant: 'Answered instantly',
	ai: 'Answered by AI',
	device: 'Answered by on-device AI',
	offline: 'Offline, not answered',
	none: 'Not answered'
});

/**
 * How Ask questions ended: counts only, never any question.
 * @param {Summary} s @param {'latest7'|'last30'} range
 */
export function askUsage(s, range) {
	return rowsOf(
		ASK_KEYS.map((k) => ({ key: k, label: ASK_LABELS[k] })),
		s.asks[range]
	);
}

/**
 * A class or teacher list as the dashboard words it. `state` is what to show: "none" (nothing shared, or the
 * switch has never been used), "hidden-only" (names exist but none has enough students) or "some". The count of
 * hidden names is never shown, because the server does not send it.
 * @param {NameBoard} b
 */
export function nameBoard(b) {
	const state = b.shown.length ? 'some' : b.someHidden ? 'hidden-only' : 'none';
	const note =
		b.someHidden && b.shown.length
			? `Other names are hidden until ${b.k} students share them.`
			: '';
	const fullNote = b.full
		? 'This list is full, so the names shared by the fewest students are being replaced as new ones arrive. Made-up counts sent to the server can cause this.'
		: '';
	return { ...b, state, note, fullNote };
}

// ---------------------------------------------------------------------------------------------------------------
// Impact
// ---------------------------------------------------------------------------------------------------------------

/** How many school days of counts the Impact card needs before it writes anything. */
export const IMPACT_MIN_DAYS = 3;
/** The line that goes with the sentences wherever they are copied: what the numbers are, and are not. */
export const IMPACT_CAVEAT =
	'These are devices with anonymous counts switched on, not people: one student on two devices counts twice.';

/**
 * Three to five headline sentences made from the numbers, for the owner's resume. No raw data, no names.
 * @param {Summary} s
 * @returns {{ ready: boolean, reason: 'ok'|'off'|'empty'|'few', sentences: string[], text: string }}
 */
export function impact(s) {
	/** @param {'off'|'empty'|'few'} reason */
	const no = (reason) => ({ ready: false, reason, sentences: [], text: '' });
	if (!hasCounts(s)) return no(s.collecting ? 'empty' : 'off');
	const typical = typicalSchoolDay(s);
	if (!typical || typical.days < IMPACT_MIN_DAYS) return no('few');

	/** @type {string[]} */
	const out = [];

	const band = gradeSplit(s);
	const young = band.rows.find((r) => r.key === '78');
	out.push(
		`About ${fmtInt(about(typical.value))} devices open Spartan Go on a typical school day` +
			(band.total > 0 && young ? `, ${young.pct}% of them in grades 7 and 8.` : '.')
	);

	if (s.installs > 0 && s.since)
		out.push(`It has reached ${fmtInt(s.installs)} devices since ${fmtDate(s.since, 'long')}.`);

	const asks = askUsage(s, 'latest7');
	const instant = asks.rows.find((r) => r.key === 'instant');
	if (asks.total >= 10 && instant)
		out.push(
			`In the last 7 days Ask handled ${fmtInt(asks.total)} questions, and ${instant.pct}% were answered instantly on the phone, with no AI.`
		);

	const pick = (/** @type {string} */ field, /** @type {string} */ key) => {
		const t = s.latest7.fields[field] ?? {};
		const all = Object.values(t).reduce((a, b) => a + b, 0);
		return all ? Math.round(((t[key] ?? 0) / all) * 100) : null;
	};
	const dark = pick('theme', 'dark');
	const accent = pick('accent', 'blue');
	const remind = pick('notify', 'true');
	if (dark !== null && accent !== null && remind !== null)
		out.push(
			`Students make it their own: ${dark}% use dark mode, ${100 - accent}% picked their own accent color, and ${remind}% turned on class reminders.`
		);

	const ver = versionAdoption(s);
	if (ver.newest && ver.rows.filter((r) => r.key !== 'other').length >= 2 && ver.total > 0)
		out.push(
			`${ver.newestPct}% of recent devices are already on version ${ver.newest}, the newest update.`
		);

	const sentences = out.slice(0, 5);
	if (sentences.length < 3) return no('few');
	return {
		ready: true,
		reason: 'ok',
		sentences,
		text: `Spartan Go: impact summary, as of ${fmtDate(s.through, 'long')}\n\n${sentences.join('\n')}\n\n${IMPACT_CAVEAT}`
	};
}

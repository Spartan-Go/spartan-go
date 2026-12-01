/**
 * The rules for the usage counts, with no storage and no network, so every one of them is unit-tested
 * (stats.spec.js): checking a ping against the allowlist, adding it into the day's counters, deleting old
 * days, comparing the dashboard key, and building the summary the owner's dashboard reads.
 *
 * Privacy, in code form: a ping is never stored. It is checked, ADDED INTO counters, and dropped. There is no
 * field that could name a phone (no id, no IP, no user agent), and a class or teacher name is only ever a key in
 * a map of counts, shown to the owner only when at least K_THRESHOLD students share it.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import {
	ASK_KEYS,
	ENUMS,
	BOOL_KEYS,
	PING_KEYS,
	MAX_ASK,
	MAX_NAMES,
	VERSION_RE,
	K_THRESHOLD,
	RETENTION_DAYS,
	normaliseName,
	shiftDate,
	isDateKey
} from '#lib/stats/stats-shared.js';

/** One day can hold at most this many different app versions; an extra one is counted as "other". */
export const MAX_VERSIONS = 30;
/**
 * The all-time class and teacher maps hold at most this many different names. This keeps the store small; it is not
 * a defence against made-up names. When a map is full, the name with the fewest students is dropped to make room
 * for a new one, so a flood of made-up names crowds real ones out only while the flood lasts.
 */
export const MAX_DISTINCT_NAMES = 2000;
/**
 * The day's counters and the install total are each kept in this many separate files, and a ping picks one at
 * random. Two pings landing together then rarely write the same file, so a busy moment (the bell) does not make
 * counts fail. Readers add the files up.
 */
export const SHARDS = 8;
/** A day's settings and Ask counts are used in the dashboard only when at least this many devices were counted that day. */
export const MIN_DAY_PINGS = K_THRESHOLD;
/** The dashboard key must be at least this long, or the dashboard stays closed. */
export const MIN_KEY_CHARS = 16;
/** The summary's daily series. */
export const SERIES_DAYS = 30;
/** The summary's distributions cover this many days (today and the 6 before). */
export const WINDOW_DAYS = 7;
/** Version adoption by day. */
export const ADOPTION_DAYS = 14;
/** The newest this many complete days are read in full (versions, settings, Ask counts); older ones only for how many pings and Asks. */
export const DETAIL_DAYS = Math.max(WINDOW_DAYS, ADOPTION_DAYS);

/** @param {unknown} x @returns {x is Record<string, unknown>} */
const isPlain = (x) =>
	typeof x === 'object' &&
	x !== null &&
	!Array.isArray(x) &&
	(Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);

/**
 * @typedef {{ v: string, first: boolean, band: string, lunch: string, p0: boolean, h24: boolean,
 *   nav: string, theme: string, accent: string, wallpaper: boolean, notify: boolean, ondevice: boolean,
 *   asks: Record<string, number>, classes: string[], teachers: string[] }} Ping
 */

/**
 * Check a ping against the allowlist. Strict: a key that is not on the list, a value outside its list, a wrong
 * type or a count that is not a whole number makes the whole ping invalid. The result never echoes the input.
 * Class and teacher strings are normalised; the ones that must be dropped are silently left out.
 * @param {unknown} input
 * @returns {{ ok: true, ping: Ping } | { ok: false, reason: string }}
 */
export function validatePing(input) {
	/** @param {string} reason */
	const fail = (reason) => /** @type {const} */ ({ ok: false, reason });
	if (!isPlain(input)) return fail('not an object');
	const allowed = new Set(PING_KEYS);
	for (const k of Object.keys(input)) if (!allowed.has(k)) return fail('unknown key');

	const v = input.v;
	if (typeof v !== 'string' || !VERSION_RE.test(v)) return fail('v');
	for (const k of BOOL_KEYS) if (typeof input[k] !== 'boolean') return fail(k);
	for (const [k, list] of Object.entries(ENUMS)) {
		const value = input[k];
		if (typeof value !== 'string' || !list.includes(value)) return fail(k);
	}

	/** @type {Record<string, number>} */
	const asks = Object.fromEntries(ASK_KEYS.map((k) => [k, 0]));
	if (input.asks !== undefined) {
		if (!isPlain(input.asks)) return fail('asks');
		for (const [k, n] of Object.entries(input.asks)) {
			if (!ASK_KEYS.includes(/** @type {any} */ (k))) return fail('asks');
			if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) return fail('asks');
			asks[k] = Math.min(n, MAX_ASK);
		}
	}

	/** @type {{ classes: string[], teachers: string[] }} */
	const lists = { classes: [], teachers: [] };
	for (const [key, kind] of /** @type {const} */ ([
		['classes', 'class'],
		['teachers', 'teacher']
	])) {
		const raw = input[key];
		if (raw === undefined) continue;
		if (!Array.isArray(raw) || raw.length > MAX_NAMES) return fail(key);
		const seen = new Set();
		for (const item of raw) {
			if (typeof item !== 'string') return fail(key);
			const name = normaliseName(item, kind);
			if (name && !seen.has(name)) {
				seen.add(name);
				lists[key].push(name);
			}
		}
	}

	return {
		ok: true,
		ping: {
			v,
			first: /** @type {boolean} */ (input.first),
			band: /** @type {string} */ (input.band),
			lunch: /** @type {string} */ (input.lunch),
			p0: /** @type {boolean} */ (input.p0),
			h24: /** @type {boolean} */ (input.h24),
			nav: /** @type {string} */ (input.nav),
			theme: /** @type {string} */ (input.theme),
			accent: /** @type {string} */ (input.accent),
			wallpaper: /** @type {boolean} */ (input.wallpaper),
			notify: /** @type {boolean} */ (input.notify),
			ondevice: /** @type {boolean} */ (input.ondevice),
			asks,
			classes: lists.classes,
			teachers: lists.teachers
		}
	};
}

// ---------------------------------------------------------------------------------------------------------------
// Counters
// ---------------------------------------------------------------------------------------------------------------

/** The fields whose values are counted one by one: each becomes a map from the value to how many pings had it. */
const DISTRIBUTIONS = [
	'v',
	'band',
	'lunch',
	'p0',
	'h24',
	'nav',
	'theme',
	'accent',
	'wallpaper',
	'notify',
	'ondevice'
];

/** A non-negative whole number, or 0. @param {unknown} n */
const count = (n) => (typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0);

/**
 * One day's counters, empty.
 * @returns {{ pings: number, installs: number, asks: Record<string, number> } & Record<string, any>}
 */
export function emptyDaily() {
	/** @type {any} */
	const d = { pings: 0, installs: 0 };
	for (const f of DISTRIBUTIONS) d[f] = {};
	d.asks = Object.fromEntries(ASK_KEYS.map((k) => [k, 0]));
	return d;
}

/**
 * Whatever is stored for a day, forced into the right shape (a damaged or older file still counts), without
 * trusting any key in it.
 * @param {unknown} raw
 */
export function coerceDaily(raw) {
	const d = emptyDaily();
	if (!isPlain(raw)) return d;
	d.pings = count(raw.pings);
	d.installs = count(raw.installs);
	for (const f of DISTRIBUTIONS) {
		const m = raw[f];
		if (!isPlain(m)) continue;
		for (const [k, n] of Object.entries(m)) if (count(n)) d[f][k] = count(n);
	}
	if (isPlain(raw.asks)) for (const k of ASK_KEYS) d.asks[k] = count(raw.asks[k]);
	return d;
}

/** @param {Record<string, number>} map @param {string} key @param {number} [by] */
function bump(map, key, by = 1) {
	map[key] = (Object.hasOwn(map, key) ? map[key] : 0) + by;
}

/**
 * One day's counters from the files it is kept in (see SHARDS): every part forced into shape (as coerceDaily does,
 * without trusting any key in it), then added up. Each part is read straight into the total, with no copy of it
 * made first: the dashboard reads about 250 parts, and on Cloudflare's Free plan a request has 10 ms of CPU.
 * With `totalsOnly` the settings and versions are left out (the pings, installs and Asks are still added): the
 * dashboard only looks at those for its newest days (DETAIL_DAYS).
 * @param {unknown[]} parts
 * @param {boolean} [totalsOnly]
 */
export function mergeDaily(parts, totalsOnly = false) {
	const out = emptyDaily();
	for (const raw of parts) {
		if (!isPlain(raw)) continue;
		out.pings += count(raw.pings);
		out.installs += count(raw.installs);
		if (!totalsOnly)
			for (const f of DISTRIBUTIONS) {
				const m = raw[f];
				if (!isPlain(m)) continue;
				const into = out[f];
				for (const [k, n] of Object.entries(m)) if (count(n)) bump(into, k, count(n));
			}
		if (isPlain(raw.asks)) for (const k of ASK_KEYS) out.asks[k] += count(raw.asks[k]);
	}
	return out;
}

/**
 * Add one valid ping into a day's counters. Returns a new object; the ping itself is not kept.
 * @param {unknown} daily @param {Ping} ping
 */
export function applyPing(daily, ping) {
	const d = coerceDaily(daily);
	d.pings += 1;
	if (ping.first) d.installs += 1;
	for (const f of DISTRIBUTIONS) {
		let key = String(/** @type {any} */ (ping)[f]);
		// A day can only hold so many different versions, so a made-up flood of them cannot grow the file.
		if (f === 'v' && !Object.hasOwn(d.v, key) && Object.keys(d.v).length >= MAX_VERSIONS)
			key = 'other';
		bump(d[f], key);
	}
	for (const k of ASK_KEYS) d.asks[k] += count(ping.asks[k]);
	return d;
}

/**
 * Add names into an all-time map of name -> number of students. Returns a new map. At the distinct-name cap, the
 * name with the fewest students (the oldest of those) is dropped to make room for a new one.
 * @param {unknown} map @param {string[]} names
 * @returns {Record<string, number>}
 */
export function addNames(map, names) {
	/** @type {Record<string, number>} */
	const out = {};
	if (isPlain(map)) for (const [k, n] of Object.entries(map)) if (count(n)) out[k] = count(n);
	let size = Object.keys(out).length;
	for (const name of names) {
		if (Object.hasOwn(out, name)) {
			out[name] += 1;
			continue;
		}
		if (size >= MAX_DISTINCT_NAMES) {
			// Keys keep the order they were added in, so the first one with the lowest count is the oldest of them.
			// A count is never below 1, so the first name with one student is the answer and the search stops there.
			let victim = '';
			let fewest = Infinity;
			for (const k in out) {
				if (out[k] < fewest) {
					fewest = out[k];
					victim = k;
					if (fewest <= 1) break;
				}
			}
			delete out[victim];
			size -= 1;
		}
		out[name] = 1;
		size += 1;
	}
	return out;
}

/**
 * One part of the all-time totals: how many phones have been counted for the first time, and since when.
 * @param {unknown} totals @param {string} today
 */
export function bumpInstalls(totals, today) {
	const t = isPlain(totals) ? totals : {};
	return {
		installs: count(t.installs) + 1,
		since: typeof t.since === 'string' && isDateKey(t.since) ? t.since : today
	};
}

/**
 * The install total from its shard files: the sum, and the earliest day.
 * @param {unknown[]} parts
 */
export function mergeTotals(parts) {
	let installs = 0;
	/** @type {string | null} */
	let since = null;
	for (const raw of parts) {
		const t = isPlain(raw) ? raw : {};
		installs += count(t.installs);
		if (typeof t.since === 'string' && isDateKey(t.since) && (since === null || t.since < since))
			since = t.since;
	}
	return { installs, since };
}

/** The keys of daily files that are past retention. Anything that is not a dated daily key is left alone.
 * @param {string[]} keys @param {string} today @param {number} [days] */
export function expiredDailyKeys(keys, today, days = RETENTION_DAYS) {
	const cutoff = shiftDate(today, -days);
	return keys.filter((k) => {
		const m = /^daily\/(\d{4}-\d{2}-\d{2})(?:\/\d+)?$/.exec(k);
		return m !== null && m[1] < cutoff;
	});
}

// ---------------------------------------------------------------------------------------------------------------
// The dashboard key
// ---------------------------------------------------------------------------------------------------------------

/**
 * Whether the key sent with a request is the owner's key. Both sides are hashed first, so the two buffers are
 * always the same length and the comparison takes the same time whatever is wrong. A key that is not set, is empty
 * or is shorter than MIN_KEY_CHARS never matches, and the answer for "not set", "too short" and "wrong" is the
 * same, so the caller cannot tell them apart. A long random key is what protects the dashboard: wrong guesses are
 * answered at once, because a delay would only hold up the server and could not slow parallel guesses.
 * @param {unknown} provided @param {unknown} expected
 */
export function keyMatches(provided, expected) {
	const a = createHash('sha256')
		.update(typeof provided === 'string' ? provided : '')
		.digest();
	const e = typeof expected === 'string' ? expected : '';
	const b = createHash('sha256').update(e).digest();
	return timingSafeEqual(a, b) && e.length >= MIN_KEY_CHARS;
}

/**
 * Whether a configured dashboard key is long enough to be used at all. Only for a log line: the owner is told in
 * the server log, never in an answer to a request.
 * @param {unknown} expected
 */
export const keyIsUsable = (expected) =>
	typeof expected === 'string' && expected.length >= MIN_KEY_CHARS;

// ---------------------------------------------------------------------------------------------------------------
// The summary
// ---------------------------------------------------------------------------------------------------------------

/** Add `from`'s counts into `into`. @param {Record<string, number>} into @param {Record<string, number>} from */
function mergeCounts(into, from) {
	for (const [k, n] of Object.entries(from)) bump(into, k, n);
}

/**
 * Names that enough students share. A name with fewer than k students is not returned at all, and neither is how
 * many there are: only whether any were left out, so watching the dashboard cannot count them one by one.
 * `full` says the map is at its cap, so the least-shared names are being replaced as new ones arrive.
 * @param {unknown} map @param {number} k
 * @returns {{ shown: { name: string, count: number }[], someHidden: boolean, full: boolean }}
 */
export function topNames(map, k = K_THRESHOLD) {
	const entries = isPlain(map) ? Object.entries(map).filter(([, n]) => count(n)) : [];
	const shown = entries
		.filter(([, n]) => /** @type {number} */ (n) >= k)
		.map(([name, n]) => ({ name, count: /** @type {number} */ (n) }))
		.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
	return {
		shown,
		someHidden: entries.length > shown.length,
		full: entries.length >= MAX_DISTINCT_NAMES
	};
}

/**
 * Everything the owner's dashboard shows, from the counters alone. `days` maps a YYYY-MM-DD date to that day's
 * counters (a missing day is a day with no pings); `totals` is the install total.
 *
 * Only COMPLETE days are used: the days up to yesterday on the Los Angeles clock. Today's counters are still
 * changing, and anyone who read the summary twice around one ping could read that ping's settings off the
 * difference. A finished day never changes again. A day's settings and Ask counts are used only when at least
 * MIN_DAY_PINGS devices were counted that day (its total is always shown), so no day is made of one phone.
 * @param {{ today: string, days: Record<string, unknown>, totals?: unknown, classes?: unknown,
 *   teachers?: unknown, enabled?: boolean, now?: Date }} input
 */
export function buildSummary({ today, days, totals, classes, teachers, enabled = false, now }) {
	/** The last complete day. */
	const through = shiftDate(today, -1);
	/** @type {Map<string, ReturnType<typeof emptyDaily>>} each day is forced into shape once, however many times it is looked at */
	const coerced = new Map();
	/** @param {string} date */
	const day = (date) => {
		let d = coerced.get(date);
		if (d === undefined) {
			d = coerceDaily(Object.hasOwn(days, date) ? days[date] : null);
			coerced.set(date, d);
		}
		return d;
	};
	/** @param {number} n @returns {string[]} the last n complete days, oldest first */
	const lastDates = (n) => Array.from({ length: n }, (_, i) => shiftDate(through, i - (n - 1)));
	/** @param {{ pings: number }} d */
	const usable = (d) => d.pings >= MIN_DAY_PINGS;

	const series = lastDates(SERIES_DAYS).map((date) => ({ date, pings: day(date).pings }));

	const win = emptyDaily();
	let used = 0;
	for (const date of lastDates(WINDOW_DAYS)) {
		const d = day(date);
		if (!usable(d)) continue;
		used += 1;
		win.pings += d.pings;
		for (const f of DISTRIBUTIONS) mergeCounts(win[f], d[f]);
		for (const k of ASK_KEYS) win.asks[k] += d.asks[k];
	}
	/** @type {Record<string, any>} */
	const distributions = {};
	for (const f of DISTRIBUTIONS) if (f !== 'v') distributions[f] = win[f];

	const ask30 = Object.fromEntries(ASK_KEYS.map((k) => [k, 0]));
	for (const date of lastDates(SERIES_DAYS)) {
		const d = day(date);
		if (usable(d)) for (const k of ASK_KEYS) ask30[k] += d.asks[k];
	}

	/** @type {{ days: number, used: number, pings: number } & Record<string, any>} */
	const latest7 = {
		days: WINDOW_DAYS,
		/** how many of those days had enough devices to be used */
		used,
		pings: win.pings,
		...distributions
	};

	const t = mergeTotals([totals]);
	return {
		generated: (now ?? new Date()).toISOString(),
		today,
		/** The last complete day. Everything below is up to and including this day. */
		through,
		collecting: enabled,
		/** Devices counted for the first time up to the end of `through`. Clearing a phone's data counts it again. */
		installs: Math.max(0, t.installs - day(today).installs),
		since: t.since,
		/** One entry per complete day: devices that opened the app that day (at most one ping per phone per day). */
		daily: series,
		/** The last 7 complete days that had enough devices. Each count is a phone-day: a phone that opened the app on 3 of the days counts 3 times. */
		latest7,
		versions: {
			latest7: win.v,
			byDay: lastDates(ADOPTION_DAYS).map((date) => {
				const d = day(date);
				return { date, v: usable(d) ? d.v : {} };
			})
		},
		asks: { latest7: win.asks, last30: ask30 },
		minDayPings: MIN_DAY_PINGS,
		classes: { k: K_THRESHOLD, ...topNames(classes) },
		teachers: { k: K_THRESHOLD, ...topNames(teachers) },
		retentionDays: RETENTION_DAYS
	};
}

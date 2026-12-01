/**
 * FAKE usage counts, for trying the owner's dashboard (/admin) without real data. `npm run stats:seed` writes
 * them into the dev file store (.stats-dev/, see scripts/seed-stats.mjs); nothing here can reach D1 or any other database.
 *
 * It simulates about 30 made-up devices over 30 days. Every ping a device "sends" is built, checked with the
 * server's own validatePing (so the seed can never drift from the real schema) and added into the day's counters
 * with the server's own applyPing, exactly as a real ping would be. Like the real server, it keeps only counters.
 *
 * It is deterministic (a seeded random generator): the same options give the same numbers every time, so a
 * screenshot or a test can rely on them. The class and teacher names are planned by hand, so the 5-student rule
 * is easy to check on the dashboard:
 *
 *   classes shown (5 or more students):  algebra 1 (8), english 8 (7), spanish 2 (6), world history (5)
 *   classes hidden (fewer than 5):       ap psychology (4), biology (3), robotics (2), band (2), ceramics (1)
 *   teachers shown:                      mrs patel (7), ms garcia (6), mr lopez (5)
 *   teachers hidden:                     mr chen (4), ms reed (3), mr okafor (1)
 */
import { ENUMS, ASK_KEYS, laDate, shiftDate } from '#lib/stats/stats-shared.js';
import { validatePing, applyPing, addNames, bumpInstalls } from '#lib/server/stats.js';

/** How many students share each class name, among the devices that chose to share names. */
export const CLASS_PLAN = Object.freeze({
	'algebra 1': 8,
	'english 8': 7,
	'spanish 2': 6,
	'world history': 5,
	'ap psychology': 4,
	biology: 3,
	robotics: 2,
	band: 2,
	ceramics: 1
});
export const TEACHER_PLAN = Object.freeze({
	'mrs patel': 7,
	'ms garcia': 6,
	'mr lopez': 5,
	'mr chen': 4,
	'ms reed': 3,
	'mr okafor': 1
});
/** The version this simulated app is on, oldest to newest. */
const VERSIONS = ['2.0', '2.1', '2.2'];
/** Days with very few students (no school), as month-day. */
const LOW_DAYS = new Set(['11-11', '11-25', '11-26', '11-27']);

/** A small deterministic random generator (mulberry32). @param {number} seed */
export function rng(seed) {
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
 * @template T
 * @param {() => number} r @param {[T, number][]} weighted values with weights
 * @returns {T}
 */
function pick(r, weighted) {
	const total = weighted.reduce((a, [, w]) => a + w, 0);
	let x = r() * total;
	for (const [v, w] of weighted) {
		x -= w;
		if (x < 0) return v;
	}
	return weighted[weighted.length - 1][0];
}

/**
 * Hand the names of a plan out to devices: each name goes to exactly `count` different devices.
 * @param {Readonly<Record<string, number>>} plan @param {number} devices
 * @returns {string[][]} the names for each device
 */
export function assignNames(plan, devices) {
	/** @type {string[][]} */
	const out = Array.from({ length: devices }, () => []);
	let cursor = 0;
	for (const [name, count] of Object.entries(plan)) {
		for (let j = 0; j < Math.min(count, devices); j++) out[(cursor + j) % devices].push(name);
		cursor += count;
	}
	return out;
}

/**
 * Build the fake counters.
 * @param {{ today?: string, days?: number, devices?: number, seed?: number }} [options]
 * @returns {{ today: string, firstDay: string, days: Record<string, any>, totals: any, classes: any, teachers: any,
 *   pings: number, devices: number }}
 */
export function buildSeed({ today = laDate(), days = 30, devices = 30, seed = 20261114 } = {}) {
	const r = rng(seed);
	const dates = Array.from({ length: days }, (_, i) => shiftDate(today, i - (days - 1)));

	// Devices that chose to share class and teacher names: every second one, up to 14.
	const sharing = Array.from({ length: devices }, (_, i) => i % 2 === 0 && i < 28);
	const sharers = sharing.flatMap((s, i) => (s ? [i] : []));
	const classNames = assignNames(CLASS_PLAN, sharers.length);
	const teacherNames = assignNames(TEACHER_PLAN, sharers.length);

	// Version releases: 2.1 came out two weeks ago and phones took up to a week to update; the first four devices
	// (the maker and friends) are already on 2.2, which is not out yet.
	const release21 = Math.max(0, days - 15);
	const release22 = Math.max(0, days - 3);

	const fleet = Array.from({ length: devices }, (_, i) => {
		const firstIdx = i < 6 ? (i < 3 ? 0 : 1) : Math.floor(r() ** 1.5 * Math.max(1, days - 3));
		const s = sharers.indexOf(i);
		return {
			firstIdx,
			weekday: 0.5 + r() * 0.45,
			weekend: 0.05 + r() * 0.25,
			lag: pick(
				r,
				/** @type {[number, number][]} */ ([
					[0, 3],
					[1, 3],
					[2, 2],
					[4, 2],
					[6, 1]
				])
			),
			early: i < 4,
			band: pick(r, [
				['78', 55],
				['912', 45]
			]),
			lunch: pick(r, [
				['auto', 70],
				['early', 15],
				['late', 15]
			]),
			p0: r() < 0.2,
			h24: r() < 0.1,
			nav: pick(r, [
				['top', 80],
				['side', 20]
			]),
			theme: pick(r, [
				['system', 55],
				['dark', 30],
				['light', 15]
			]),
			accent: pick(
				r,
				ENUMS.accent.map(
					(k) => /** @type {[string, number]} */ ([k, k === 'blue' ? 40 : k === 'spartan' ? 14 : 8])
				)
			),
			wallpaper: r() < 0.15,
			notify: r() < 0.35,
			ondevice: r() < 0.08,
			classes: s >= 0 ? classNames[s] : [],
			teachers: s >= 0 ? teacherNames[s] : []
		};
	});

	/** @type {Record<string, any>} */ const daily = {};
	/** @type {Record<string, number>} */ let classes = {};
	/** @type {Record<string, number>} */ let teachers = {};
	/** @type {any} */ let totals = null;
	let pings = 0;
	let started = 0;

	for (const f of fleet) {
		let first = true;
		for (let di = f.firstIdx; di < days; di++) {
			const date = dates[di];
			const [, mm, dd] = date.split('-');
			const dow = new Date(Date.UTC(+date.slice(0, 4), +mm - 1, +dd)).getUTCDay();
			const weekend = dow === 0 || dow === 6;
			let p = weekend ? f.weekend : f.weekday;
			if (LOW_DAYS.has(`${mm}-${dd}`)) p *= 0.15;
			if (di === days - 1) p *= 0.6; // today is not over
			// A device is always counted on the first day it exists.
			if (!first && r() >= p) continue;

			const version =
				f.early && di >= release22
					? VERSIONS[2]
					: di >= release21 + f.lag
						? VERSIONS[1]
						: VERSIONS[0];
			const asks = Object.fromEntries(ASK_KEYS.map((k) => [k, 0]));
			const n = pick(
				r,
				/** @type {[number, number][]} */ ([
					[0, 55],
					[1, 25],
					[2, 12],
					[4, 8]
				])
			);
			for (let q = 0; q < n; q++)
				asks[
					pick(
						r,
						/** @type {[string, number][]} */ ([
							['instant', 66],
							['ai', 14],
							['device', 3],
							['offline', 5],
							['none', 12]
						])
					)
				] += 1;

			const body = {
				v: version,
				first,
				band: f.band,
				lunch: f.lunch,
				p0: f.p0,
				h24: f.h24,
				nav: f.nav,
				theme: f.theme,
				accent: f.accent,
				wallpaper: f.wallpaper,
				notify: f.notify,
				ondevice: f.ondevice,
				asks,
				...(first && f.classes.length ? { classes: f.classes, teachers: f.teachers } : {})
			};
			const checked = validatePing(body);
			if (!checked.ok) throw new Error('seed built an invalid ping: ' + checked.reason);
			daily[date] = applyPing(daily[date], checked.ping);
			pings += 1;
			if (first) {
				started += 1;
				totals = bumpInstalls(totals, date);
				classes = addNames(classes, checked.ping.classes);
				teachers = addNames(teachers, checked.ping.teachers);
			}
			first = false;
		}
	}

	return {
		today,
		firstDay: Object.keys(daily).sort()[0] ?? today,
		days: daily,
		totals,
		classes,
		teachers,
		pings,
		devices: started
	};
}

/**
 * Write the fake counters into a store (only ever the dev file store, from scripts/seed-stats.mjs).
 * @param {import('./statsStore.js').StatsStore} store @param {ReturnType<typeof buildSeed>} seed
 */
export async function writeSeed(store, seed) {
	// One part per day and for the totals is enough: the dashboard adds the parts up (see statsService.js).
	for (const [date, d] of Object.entries(seed.days)) await store.set(`daily/${date}/0`, d);
	if (seed.totals) await store.set('totals/0', seed.totals);
	if (Object.keys(seed.classes).length) await store.set('classes', seed.classes);
	if (Object.keys(seed.teachers).length) await store.set('teachers', seed.teachers);
}

/**
 * Remove every counter from a store.
 * @param {import('./statsStore.js').StatsStore} store
 */
export async function clearStore(store) {
	for (const key of await store.list('')) await store.delete(key);
}

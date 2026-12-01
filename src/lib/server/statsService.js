/**
 * The usage counters, written and read through a StatsStore. This is the only place that decides which files
 * exist:
 *
 *   daily/YYYY-MM-DD/N   part N (0 to 7) of one day's counters (Los Angeles date)
 *   totals/N             part N of the install total: phones counted for the first time, and since when
 *   classes              class name -> how many students (only from phones that opted in)
 *   teachers             teacher name -> how many students (only from phones that opted in)
 *
 * Counters only. A ping is never written anywhere: it is added into these and dropped. A day and the install
 * total are each split into SHARDS parts and a ping adds itself to one chosen at random, so pings that land
 * together (the bell) rarely write the same file; readers add the parts up.
 */
import { laDate, shiftDate } from '#lib/stats/stats-shared.js';
import {
	applyPing,
	addNames,
	bumpInstalls,
	expiredDailyKeys,
	buildSummary,
	mergeDaily,
	mergeTotals,
	DETAIL_DAYS,
	SERIES_DAYS,
	SHARDS
} from '#lib/server/stats.js';

/**
 * Collection is dormant unless the server's STATS_ENABLED is exactly "1".
 * @param {Record<string, string | undefined>} [env]
 */
export const isEnabled = (env = process.env) => env.STATS_ENABLED === '1';

/** The keys one day is kept in. @param {string} date */
export const dailyKeys = (date) => Array.from({ length: SHARDS }, (_, i) => `daily/${date}/${i}`);
/** The keys the install total is kept in. */
export const totalsKeys = () => Array.from({ length: SHARDS }, (_, i) => `totals/${i}`);

/**
 * The most old days' files one ping deletes. Normally one day expires at a time (8 files), so this is never reached;
 * it only keeps the first ping after a long gap from running more database queries than a request is allowed
 * (50 on Cloudflare's Free plan). What is left is deleted by the next day's first pings.
 */
export const MAX_DELETES_PER_PING = 16;

/**
 * Add one valid ping into the counters. The day's part is the one that must succeed (an error here makes the
 * ping fail, so the phone tries again later); the totals and the name counters are best effort. Old days are
 * deleted the first time each part of a new day is created, so it costs nothing on the other pings.
 * @param {import('./statsStore.js').StatsStore} store
 * @param {import('./stats.js').Ping} ping
 * @param {Date} [now]
 * @param {() => number} [random] picks the part; Math.random unless a test says otherwise
 */
export async function recordPing(store, ping, now = new Date(), random = Math.random) {
	const today = laDate(now);
	/** @param {string[]} keys */
	const pick = (keys) => keys[Math.min(keys.length - 1, Math.floor(random() * keys.length))];
	let firstOfDay = false;
	await store.update(pick(dailyKeys(today)), (current) => {
		firstOfDay = current == null;
		return applyPing(current, ping);
	});
	/** @param {() => Promise<unknown>} job */
	const bestEffort = async (job) => {
		try {
			await job();
		} catch {
			/* the day's counters are already saved; losing a name is better than counting the day twice */
		}
	};
	if (ping.first)
		await bestEffort(() => store.update(pick(totalsKeys()), (t) => bumpInstalls(t, today)));
	if (ping.classes.length)
		await bestEffort(() => store.update('classes', (m) => addNames(m, ping.classes)));
	if (ping.teachers.length)
		await bestEffort(() => store.update('teachers', (m) => addNames(m, ping.teachers)));
	if (firstOfDay)
		await bestEffort(async () => {
			const expired = expiredDailyKeys(await store.list('daily/'), today);
			for (const key of expired.slice(0, MAX_DELETES_PER_PING)) await store.delete(key);
		});
}

/**
 * Read the counters and build the summary the dashboard shows. Reads the last SERIES_DAYS complete days and today
 * (today only to take today's installs off the total), a day being up to SHARDS small files.
 * @param {import('./statsStore.js').StatsStore} store
 * @param {{ now?: Date, enabled?: boolean }} [options]
 */
export async function loadSummary(store, { now = new Date(), enabled = false } = {}) {
	const today = laDate(now);
	const dates = Array.from({ length: SERIES_DAYS + 1 }, (_, i) =>
		shiftDate(today, i - SERIES_DAYS)
	);
	// Read by key (never a full listing of the store), all in one call: on Cloudflare that is one database batch,
	// where a query per key would be more than a request is allowed (50 on the Free plan).
	const wanted = [...dates.flatMap(dailyKeys), ...totalsKeys(), 'classes', 'teachers'];
	const got = await store.getMany(wanted);
	/** @type {Record<string, unknown>} */
	const days = {};
	// The summary reads a day's versions and settings only for the newest DETAIL_DAYS complete days. Older days, and
	// today (only its installs are used, to take them off the total), are added up for their counts alone.
	const detailFrom = shiftDate(today, -DETAIL_DAYS);
	for (const date of dates) {
		const parts = dailyKeys(date)
			.map((k) => got.get(k))
			.filter((d) => d != null);
		if (parts.length) days[date] = mergeDaily(parts, date < detailFrom || date >= today);
	}
	const totals = mergeTotals(totalsKeys().map((k) => got.get(k)));
	return buildSummary({
		today,
		days,
		totals,
		classes: got.get('classes') ?? null,
		teachers: got.get('teachers') ?? null,
		enabled,
		now
	});
}

/**
 * The fake counts for trying the dashboard (statsSeed.js). They must be the same shape as real counters,
 * the same every time, safe to write and to remove, and the k = 5 rule must be easy to see in them.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
	buildSeed,
	writeSeed,
	clearStore,
	assignNames,
	rng,
	CLASS_PLAN,
	TEACHER_PLAN
} from './statsSeed.js';
import { createFileStore } from './statsFileStore.js';
import { loadSummary } from './statsService.js';
import { coerceDaily, topNames } from './stats.js';
import { ENUMS, K_THRESHOLD } from '#lib/stats/stats-shared.js';

const TODAY = '2026-11-14';

/** @type {string[]} */
const dirs = [];
afterEach(async () => {
	while (dirs.length)
		await rm(/** @type {string} */ (dirs.pop()), { recursive: true, force: true });
});
async function tmp() {
	const d = await mkdtemp(path.join(tmpdir(), 'spartan-seed-'));
	dirs.push(d);
	return d;
}

describe('buildSeed', () => {
	const seed = buildSeed({ today: TODAY });

	it('is the same every time', () => {
		expect(buildSeed({ today: TODAY })).toEqual(seed);
		expect(buildSeed({ today: TODAY, seed: 7 })).not.toEqual(seed);
		const a = rng(1);
		const b = rng(1);
		expect([a(), a(), a()]).toEqual([b(), b(), b()]);
	});

	it('makes about 30 devices over 30 days, ending today', () => {
		expect(seed.devices).toBe(30);
		expect(seed.totals.installs).toBe(30);
		const dates = Object.keys(seed.days).sort();
		expect(dates).toHaveLength(30);
		expect(dates.at(-1)).toBe(TODAY);
		expect(seed.totals.since).toBe(dates[0]);
		expect(seed.firstDay).toBe(dates[0]);
	});

	it('writes only the counters a real server would: no ids, no per-phone records', () => {
		const keys = new Set(Object.keys(coerceDaily({})));
		for (const d of Object.values(seed.days)) {
			expect(Object.keys(d).sort()).toEqual([...keys].sort());
			expect(d.pings).toBeGreaterThan(0);
		}
		const installs = Object.values(seed.days).reduce((a, d) => a + d.installs, 0);
		expect(installs).toBe(30);
		// every counted value is one the real ping may carry
		for (const d of Object.values(seed.days)) {
			for (const k of Object.keys(d.band)) expect(ENUMS.band).toContain(k);
			for (const k of Object.keys(d.accent)) expect(ENUMS.accent).toContain(k);
			for (const k of Object.keys(d.theme)) expect(ENUMS.theme).toContain(k);
		}
	});

	it('has weekday peaks and weekend dips, and a first day with new devices', () => {
		const sat = seed.days['2026-11-07'].pings;
		const thu = seed.days['2026-11-05'].pings;
		expect(thu).toBeGreaterThan(sat);
		expect(seed.days[Object.keys(seed.days).sort()[0]].installs).toBeGreaterThanOrEqual(3);
	});

	it('moves devices to newer versions over time', () => {
		const vs = (/** @type {string} */ date) => Object.keys(seed.days[date].v);
		expect(vs('2026-10-20')).toEqual(['2.0']);
		expect(vs('2026-11-13')).toContain('2.1');
	});

	it('plans class and teacher names so the 5-student rule is easy to see', () => {
		expect(seed.classes['spanish 2']).toBe(6);
		expect(seed.classes['ap psychology']).toBe(4);
		expect(seed.teachers['mrs patel']).toBe(7);
		expect(seed.teachers['mr chen']).toBe(4);
		expect(seed.classes).toEqual(CLASS_PLAN);
		expect(seed.teachers).toEqual(TEACHER_PLAN);
		const classes = topNames(seed.classes);
		expect(classes.shown.map((c) => c.name)).toEqual([
			'algebra 1',
			'english 8',
			'spanish 2',
			'world history'
		]);
		expect(classes.someHidden).toBe(true);
		expect(classes.shown.every((c) => c.count >= K_THRESHOLD)).toBe(true);
	});
});

describe('assignNames', () => {
	it('gives each name to exactly its number of different devices', () => {
		const out = assignNames({ a: 6, b: 4, c: 1 }, 14);
		for (const [name, n] of Object.entries({ a: 6, b: 4, c: 1 }))
			expect(out.filter((l) => l.includes(name))).toHaveLength(n);
		expect(out.every((l) => new Set(l).size === l.length)).toBe(true);
	});
});

describe('writing and clearing', () => {
	it('writes files the dashboard reads, and clears them again', async () => {
		const dir = await tmp();
		const store = createFileStore(dir);
		await writeSeed(store, seed());
		expect((await readdir(dir)).sort()).toEqual([
			'classes.json',
			'daily',
			'teachers.json',
			'totals'
		]);
		const s = await loadSummary(store, { now: new Date('2026-11-14T20:00:00Z'), enabled: true });
		expect(s.installs).toBe(30);
		expect(s.collecting).toBe(true);
		expect(s.daily).toHaveLength(30);
		expect(s.classes.shown.map((c) => c.name)).toContain('spanish 2');
		expect(JSON.stringify(s)).not.toContain('ap psychology');

		await clearStore(store);
		const empty = await loadSummary(store, { now: new Date('2026-11-14T20:00:00Z') });
		expect(empty.installs).toBe(0);
		expect(empty.daily.every((d) => d.pings === 0)).toBe(true);
		expect(await store.list('')).toEqual([]);
	});

	function seed() {
		return buildSeed({ today: TODAY });
	}
});

describe('the seed script', () => {
	const script = path.resolve(import.meta.dirname, '../../../scripts/seed-stats.mjs');
	/** @param {Record<string, string | undefined>} extra @param {string[]} args */
	const run = (extra, args) =>
		spawnSync(process.execPath, [script, ...args], {
			encoding: 'utf8',
			// no inherited Cloudflare settings: each case says what it has
			env: { PATH: process.env.PATH ?? '', ...extra }
		});

	it('refuses to run inside a Cloudflare build, and writes nothing', async () => {
		for (const env of /** @type {Record<string, string>[]} */ ([
			{ CF_PAGES: '1' },
			{ WORKERS_CI: '1' }
		])) {
			const dir = path.join(await tmp(), 'seed');
			const r = run(env, ['--dir', dir]);
			expect(r.status).toBe(1);
			expect(r.stderr).toContain('will not run in a Cloudflare build');
			await expect(readdir(dir)).rejects.toThrow();
		}
	});

	it('writes only plain files into the folder it was given (even with a Cloudflare token around)', async () => {
		const dir = path.join(await tmp(), 'seed');
		const r = run({ CLOUDFLARE_API_TOKEN: 'test-token-not-real' }, [
			'--dir',
			dir,
			'--today',
			'2026-11-14'
		]);
		expect(r.status, r.stderr).toBe(0);
		expect((await readdir(dir)).sort()).toEqual([
			'.seeded-by-stats-seed',
			'classes.json',
			'daily',
			'teachers.json',
			'totals'
		]);
	});
});

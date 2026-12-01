#!/usr/bin/env node
/**
 * Write 30 days of FAKE usage counts for about 30 made-up devices into the DEV file store, so the owner's
 * dashboard (/admin) can be tried without real data:
 *
 *   npm run stats:seed                        write the fake counts into .stats-dev/
 *   npm run stats:seed -- --clear             remove them again (the dashboard then shows its empty state)
 *   npm run stats:seed -- --dir /some/folder  use another folder (the same one STATS_DEV_DIR gives the dev server)
 *   npm run stats:seed -- --today 2026-11-14 --days 30 --devices 30
 *
 * Then run the dev server against the same folder:
 *   STATS_ENABLED=1 STATS_KEY=dev-dashboard-key npx vite dev
 * and open /admin, with the key dev-dashboard-key (a key must be at least 16 characters).
 *
 * It never touches real data: it only ever writes plain JSON files in a local folder (it imports only the file store,
 * never D1 and never wrangler, so it has no way to reach Cloudflare), it refuses to run inside a Cloudflare build,
 * it marks the folder it wrote, it replaces only a folder it marked itself, and it refuses to write into a folder
 * that has other counts in it unless you pass --force.
 */
import { mkdir, readdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { createFileStore } from '#lib/server/statsFileStore.js';
import {
	buildSeed,
	writeSeed,
	clearStore,
	CLASS_PLAN,
	TEACHER_PLAN
} from '#lib/server/statsSeed.js';
import { laDate, K_THRESHOLD } from '#lib/stats/stats-shared.js';

const MARKER = '.seeded-by-stats-seed';

/** @param {string[]} argv */
function parse(argv) {
	/** @type {Record<string, string | boolean>} */
	const o = {};
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (!a.startsWith('--')) continue;
		const next = argv[i + 1];
		if (next === undefined || next.startsWith('--')) o[a.slice(2)] = true;
		else {
			o[a.slice(2)] = next;
			i++;
		}
	}
	return o;
}

const opts = parse(process.argv.slice(2));
const dir = path.resolve(
	typeof opts.dir === 'string'
		? opts.dir
		: process.env.STATS_DEV_DIR || path.join(process.cwd(), '.stats-dev')
);

// Cloudflare's own build (Pages or Workers Builds) sets one of these. A seed has no business there.
if (process.env.CF_PAGES || process.env.WORKERS_CI) {
	console.error('stats:seed only writes to a local folder and will not run in a Cloudflare build.');
	process.exit(1);
}

const today = typeof opts.today === 'string' ? opts.today : laDate();
if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) {
	console.error('--today must look like 2026-11-14');
	process.exit(1);
}

/** The names of what is in the folder, ignoring the marker. */
const contents = async () => {
	try {
		return (await readdir(dir)).filter((n) => n !== MARKER);
	} catch {
		return [];
	}
};
const marked = async () => {
	try {
		return (await readdir(dir)).includes(MARKER);
	} catch {
		return false;
	}
};

const existing = await contents();
if (existing.length && !(await marked()) && opts.force !== true) {
	console.error(
		`${dir} already holds counts that this script did not write.\n` +
			'It will not mix fake numbers into them. Use another folder with --dir, or pass --force to replace what is there.'
	);
	process.exit(1);
}

const store = createFileStore(dir);
await clearStore(store); // the fake counts it wrote earlier, or (with --force) whatever is there
for (const sub of ['daily', 'totals'])
	await rm(path.join(dir, sub), { recursive: true, force: true });

if (opts.clear === true) {
	await rm(path.join(dir, MARKER), { force: true });
	console.log(`Removed the fake counts from ${dir}. The dashboard will show its empty state.`);
	process.exit(0);
}

const seed = buildSeed({
	today,
	days: Number(opts.days) || 30,
	devices: Number(opts.devices) || 30
});
await mkdir(dir, { recursive: true });
await writeSeed(store, seed);
await writeFile(
	path.join(dir, MARKER),
	'Fake counts written by npm run stats:seed. Safe to delete.\n'
);

const shown = (/** @type {Record<string, number>} */ plan) =>
	Object.entries(plan)
		.filter(([, n]) => n >= K_THRESHOLD)
		.map(([name, n]) => `${name} (${n})`)
		.join(', ');
const hidden = (/** @type {Record<string, number>} */ plan) =>
	Object.entries(plan)
		.filter(([, n]) => n < K_THRESHOLD)
		.map(([name, n]) => `${name} (${n})`)
		.join(', ');

console.log(`Wrote FAKE counts to ${dir}`);
console.log(
	`  ${Object.keys(seed.days).length} days up to ${seed.today}, ${seed.pings} counts from ${seed.devices} made-up devices`
);
console.log(`  classes the dashboard should show:  ${shown(CLASS_PLAN)}`);
console.log(`  classes it should hide:             ${hidden(CLASS_PLAN)}`);
console.log(`  teachers it should show:            ${shown(TEACHER_PLAN)}`);
console.log(`  teachers it should hide:            ${hidden(TEACHER_PLAN)}`);
console.log('Next: STATS_ENABLED=1 STATS_KEY=dev-dashboard-key npx vite dev   (then open /admin)');

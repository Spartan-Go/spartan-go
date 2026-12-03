import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../..');

/** One file of the repo, as text. @param {string} rel */
export const readRepo = (rel) => readFileSync(path.join(root, rel), 'utf8');

/**
 * The README and every guide that used to be part of it (the README was split into these guides: docs/README.md lists them).
 * A pin that says "this sentence is in the docs" names the one file that holds it. A pin that says "this is never said" reads
 * all of them, so moving a paragraph can never make a negative check pass by accident.
 */
export const README_FAMILY = [
	'README.md',
	'docs/architecture.md',
	'docs/ask-and-ai.md',
	'docs/bridge.md',
	'docs/contracts.md',
	'docs/deploying-cloudflare.md',
	'docs/design-notes.md',
	'docs/development.md',
	'docs/home-countdown.md',
	'docs/owner-dashboard.md',
	'docs/release-notes.md',
	'docs/usage-counts.md'
];

/** Other hand-written pages a visitor can read. They are read by the "never says" pins as soon as they exist. */
const ALSO_READ = [
	'CONTRIBUTING.md',
	'SECURITY.md',
	'NOTICE.md',
	'docs/README.md',
	'docs/using-it.md',
	'docs/deploying-netlify.md',
	'docs/images/README.md',
	'scripts/README.md',
	'src/lib/README.md'
];

/** Every file of the family, one string. For checks of structure ("more than 5 code blocks") and of where a sentence is. */
export const familyText = () => README_FAMILY.map(readRepo).join('\n');

/**
 * The family plus every page in ALSO_READ that exists. Only for "never says X" checks: a phrase must not creep in anywhere.
 * `except` leaves pages out, for a check that does not apply to them (the runbook for the old Netlify site is about Netlify
 * from its first line, so a check that "Netlify is only ever called old" skips it and pins its title instead).
 * @param {string[]} [except] repo-relative paths
 */
export const allDocsText = (except = []) =>
	[...README_FAMILY, ...ALSO_READ.filter((f) => existsSync(path.join(root, f)))]
		.filter((f) => !except.includes(f))
		.map(readRepo)
		.join('\n');

const NOT_TEXT = /\.(png|jpe?g|webp|gif|ico|woff2?|pdf)$/i;
const SKIP_DIRS = new Set([
	'node_modules',
	'.git',
	'.svelte-kit',
	'.wrangler',
	'.stats-dev',
	'build',
	'bridge-dist',
	'.netlify'
]);

/** @param {string} dir @returns {string[]} */
function walk(dir) {
	return readdirSync(dir).flatMap((n) => {
		if (SKIP_DIRS.has(n) || /^\.env(\.|$)|^\.dev\.vars$/.test(n)) return [];
		const p = path.join(dir, n);
		return statSync(p).isDirectory() ? walk(p) : [p];
	});
}

/**
 * Every text file the repo holds, as repo-relative paths: the files git tracks plus new files that are not ignored. Without git
 * (a copy of the folder), every file outside the build, package and secret folders. Pictures and fonts are left out.
 * The guards that scan the whole repo (publicSafety.spec.js, publicDocs.spec.js) use this one list.
 */
export function repoTextFiles() {
	const r = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
		cwd: root,
		encoding: 'utf8',
		maxBuffer: 1 << 26
	});
	const names =
		r.status === 0
			? r.stdout.split('\0').filter(Boolean)
			: walk(root).map((f) => path.relative(root, f));
	return names.filter((f) => !NOT_TEXT.test(f) && existsSync(path.join(root, f)));
}

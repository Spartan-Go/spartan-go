/**
 * Nothing private goes public. Every file the repo holds (the files git tracks, and new ones not yet added) is read as
 * text, and none may carry: a path inside someone's home folder, an e-mail address that is not an obvious fake, the name
 * of a private project, the id of the old Netlify site, a key-shaped secret, a sentence that says a key was exposed, or the
 * old example dashboard key. It is a guard for people who add files later: a pasted terminal line, a screenshot note or a
 * test fixture with a real address is the usual way this happens.
 *
 * The forbidden strings are built from pieces (and the site id is held only as a hash), so this file does not contain what
 * it forbids and does not have to be left out of its own scan. A change that adds a name or an address to an allow list below
 * says why, in the list.
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../..');

/** @param {string[]} parts */
const rx = (...parts) => new RegExp(parts.join(''), 'i');
/** @param {string[]} parts */
const join = (...parts) => parts.join('');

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

/** Tracked files plus new files that are not ignored; without git, every file outside the usual build and secret folders. */
function listFiles() {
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

const FILES = listFiles().map((rel) => ({ rel, text: readFileSync(path.join(root, rel), 'utf8') }));

/**
 * Every line that matches, as "file:line  text", for an expectation that prints what it found.
 * @param {RegExp} re
 * @param {(hit: string, file: string, line: string) => boolean} [allowed] true for a match that is fine
 */
function find(re, allowed = () => false) {
	const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
	/** @type {string[]} */
	const out = [];
	for (const { rel, text } of FILES) {
		text.split('\n').forEach((line, i) => {
			for (const m of line.matchAll(g))
				if (!allowed(m[0], rel, line)) out.push(`${rel}:${i + 1}  ${line.trim().slice(0, 120)}`);
		});
	}
	return out;
}

describe('the scan reads the repo it is meant to read', () => {
	it('sees the README, the docs, the code and the config, not an empty list', () => {
		const names = FILES.map((f) => f.rel);
		expect(FILES.length).toBeGreaterThan(200);
		for (const must of ['README.md', 'package.json', 'wrangler.jsonc', 'src/lib/guards/docs.js'])
			expect(names, must).toContain(must);
		expect(names.some((n) => n.startsWith('docs/'))).toBe(true);
	});

	it('does not read the secrets file or the installed packages', () => {
		for (const { rel } of FILES) {
			expect(rel).not.toMatch(/^node_modules\//);
			expect(rel).not.toBe('.dev.vars');
		}
	});
});

describe('no machine-specific or private path', () => {
	it('names no folder in anyone’s home directory', () => {
		const homePaths = [
			rx('\\/Us', 'ers\\/[^\\s/]'),
			rx('\\/ho', 'me\\/[a-z][^\\s/]*\\/'),
			rx('[A-Z]:\\\\Us', 'ers\\\\'),
			rx('~\\/(Downloads|Desktop|Documents|IDK|', 'ai', '-server)')
		];
		for (const re of homePaths) expect(find(re), String(re)).toEqual([]);
	});

	it('names no private project', () => {
		const names = [
			rx('star', 'nexus'),
			rx('\\bai', '-server'),
			rx('glasslab', '-src'),
			rx('star', 'wisp')
		];
		for (const re of names) expect(find(re), String(re)).toEqual([]);
	});
});

describe('no personal e-mail address', () => {
	// Fake addresses used by tests and the docs. Each is on a domain that exists only for examples, or is the sign-off line a
	// coding assistant adds to a commit.
	const FAKE = [
		/@(example\.org|example\.com|school\.org|x\.org)$/i,
		/^noreply@anthropic\.com$/i,
		/@users\.noreply\.github\.com$/i
	];
	/** Not addresses: a type name in an old spec, and `user:pw@host` in a URL test. */
	const NOT_ADDRESS = [['docs/archive/stage-spec.md', join('next.days@', 'next.type')]];

	it('has none outside an allow list of obvious fakes', () => {
		const re = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
		const hits = find(re, (hit, file, line) => {
			if (FAKE.some((f) => f.test(hit))) return true;
			if (NOT_ADDRESS.some(([f, t]) => f === file && hit === t)) return true;
			// `https://user:pw@host`: the part before the @ is a password in a test URL, not an address
			const at = line.indexOf(hit);
			return /:\/\/[^\s/@]*:$/.test(line.slice(0, at));
		});
		expect(hits).toEqual([]);
	});
});

describe('no secret and no identifier of the old hosting', () => {
	// The id of the old Netlify site, kept only as a hash.
	const OLD_NETLIFY_SITE_SHA256 =
		'278cb6fb90369d2196b0d2851948730601f5203b5683f1adccd0f2c58acee2f3';
	const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
	// An id the code needs, or a dummy: the Cloudflare D1 database id (an account-specific id, not a secret: wrangler.jsonc
	// says so), and a dummy id in the config check's own test.
	const UUID_OK = new Set(['wrangler.jsonc', 'src/lib/guards/cfConfig.spec.js']);

	it('never holds the id of the old Netlify site, in any file', () => {
		const hits = find(
			UUID,
			(hit) =>
				createHash('sha256').update(hit.toLowerCase()).digest('hex') !== OLD_NETLIFY_SITE_SHA256
		);
		expect(hits).toEqual([]);
	});

	it('holds no other identifier of that shape outside the two files that need one', () => {
		expect(find(UUID, (_hit, file) => UUID_OK.has(file))).toEqual([]);
	});

	it('holds no key-shaped secret', () => {
		const shapes = [
			/\bsk-[A-Za-z0-9_-]{20,}/,
			/\bgh[pousr]_[A-Za-z0-9]{30,}/,
			/\bgithub_pat_[A-Za-z0-9_]{20,}/,
			/\bAKIA[0-9A-Z]{16}\b/,
			/\bxox[abprs]-[0-9A-Za-z-]{10,}/,
			/\bAIza[0-9A-Za-z_-]{30,}/,
			/\b[0-9a-f]{32}\.[A-Za-z0-9]{12,}\b/,
			/-----BEGIN [A-Z ]*PRIVATE KEY-----/
		];
		for (const re of shapes) expect(find(re), String(re)).toEqual([]);
	});

	it('does not suggest the old example dashboard key, and the example env file says how to make a real one', () => {
		expect(find(new RegExp(join('dev-dashboard-key-', '0123456789')))).toEqual([]);
		const example = FILES.find((f) => f.rel === '.dev.vars.example')?.text ?? '';
		expect(example).toContain('openssl rand -hex 24');
	});

	it('never says a key was exposed (the old Google key is simply deleted)', () => {
		const said = new RegExp(
			join('treat the[^.]{0,60}\\bkey\\b[^.]{0,60}\\bas ', '(exposed|compromised|leaked)'),
			'i'
		);
		const hits = FILES.filter((f) => said.test(f.text.replace(/\s+/g, ' '))).map((f) => f.rel);
		expect(hits).toEqual([]);
	});
});

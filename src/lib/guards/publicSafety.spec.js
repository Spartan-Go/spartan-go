/**
 * Nothing private goes public. Every file the repo holds (the files git tracks, and new ones not yet added) is read as
 * text, and none may carry: a path inside someone's home folder, an e-mail address that is not an obvious fake, the name
 * of a private project, the id of the old Netlify site, a key-shaped secret or a 32-character hex id (the shape of a
 * Cloudflare account id), a sentence that says a key got out, a statement of someone's age or school grade, or the old
 * example dashboard key. It is a guard for people who add files later: a pasted terminal line, a screenshot note or a
 * test fixture with a real address is the usual way this happens.
 *
 * It reads every file in the project folder that git does not ignore, so it also fails for a loose notes file that was
 * never committed (a copied terminal line is enough). Keep such notes outside the project folder, or list the file in
 * .gitignore. A copy of the project made without git (a downloaded ZIP) is read the same way.
 *
 * The forbidden strings are built from pieces (and the site id is held only as a hash), so this file does not contain what
 * it forbids and does not have to be left out of its own scan. A change that adds a name or an address to an allow list below
 * says why, in the list.
 */
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { repoTextFiles } from './docs.js';

const root = path.resolve(import.meta.dirname, '../../..');

/** @param {string[]} parts */
const rx = (...parts) => new RegExp(parts.join(''), 'i');
/** @param {string[]} parts */
const join = (...parts) => parts.join('');

const FILES = repoTextFiles().map((rel) => ({
	rel,
	text: readFileSync(path.join(root, rel), 'utf8')
}));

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
			rx('\\/ho', 'me\\/[a-z]'),
			rx('[A-Z]:\\\\Us', 'ers\\\\'),
			// a tilde, a slash and a name: nothing in the repo has a reason to name a folder in a home directory
			rx('~\\/[A-Za-z.]')
		];
		for (const re of homePaths) expect(find(re), String(re)).toEqual([]);
	});

	it('names no private project', () => {
		const names = [
			rx('star', 'nexus'),
			rx('\\bai', '-server'),
			rx('glasslab', '-src'),
			rx('star', 'wisp'),
			rx('aqua', 'panel'),
			rx('\\bb', 'ys\\b'),
			rx('hel', 'ix'),
			rx('infinite', '-ai')
		];
		for (const re of names) expect(find(re), String(re)).toEqual([]);
	});
});

describe('no personal e-mail address', () => {
	// Fake addresses used by tests and the docs. Each is on a domain that exists only for examples, or is the sign-off line a
	// coding assistant adds to a commit. GitHub's own noreply form (the one with a numeric id and a login) is NOT allowed here
	// on purpose: it identifies a person's account, so it belongs in commit metadata only, never in a file.
	const FAKE = [/@(example\.org|example\.com|school\.org|x\.org)$/i, /^noreply@anthropic\.com$/i];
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

describe('no other way to reach or name a person', () => {
	it('has no address written in a disguise (spelled out, or percent-encoded in a link)', () => {
		const disguised = [
			// (a look-behind, not a long word run in front: that would be slow on the one-line icon file)
			rx('(?<=[\\w.+-])\\s?\\[a', 't\\]\\s?(?=[\\w-])'),
			rx('%', '40'),
			rx('\\(a', 't\\)\\s*[a-z0-9-]+\\s*(\\(dot\\)|\\.)\\s*[a-z]{2,}')
		];
		for (const re of disguised) expect(find(re), String(re)).toEqual([]);
	});

	it('has no telephone number, except the invented one a test uses', () => {
		const phone = /\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/g;
		expect(find(phone, (hit) => hit === '555-123-4567')).toEqual([]);
	});

	it('links to no personal GitHub page: only the project itself and the projects NOTICE.md credits', () => {
		// package-lock.json names the home pages of every package; anything else must be the project or a credit the code needs
		const url = /github\.com\/[A-Za-z0-9-]+/gi;
		const ok = /github\.com\/(Spartan-Go|googlefonts|andrew-paglinawan|480-Design|Kyant0)$/i;
		expect(find(url, (hit, file) => file === 'package-lock.json' || ok.test(hit))).toEqual([]);
	});
});

describe('no secret and no identifier of the old hosting', () => {
	// The id of the old Netlify site, kept only as a hash.
	const OLD_NETLIFY_SITE_SHA256 =
		'278cb6fb90369d2196b0d2851948730601f5203b5683f1adccd0f2c58acee2f3';
	const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
	// An id the code needs, or a dummy: the Cloudflare D1 database id (an account-specific id, not a secret: the deploy guide
	// says so, docs/deploying-cloudflare.md), and a dummy id in the config check's own test.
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
			/-----BEGIN [A-Z ]*PRIVATE KEY-----/,
			// a bare 32-character hex id: the shape of a Cloudflare account id (a hash or a version stamp has no reason to be here)
			/\b[0-9a-f]{32}\b/i
		];
		for (const re of shapes) expect(find(re), String(re)).toEqual([]);
	});

	it('does not suggest the old example dashboard key, and the example env file says how to make a real one', () => {
		expect(find(new RegExp(join('dev-dashboard-key-', '0123456789')))).toEqual([]);
		const example = FILES.find((f) => f.rel === '.dev.vars.example')?.text ?? '';
		expect(example).toContain('openssl rand -hex 24');
	});

	it('never says that a key got out (the old Google key is simply deleted)', () => {
		const said = [
			// the advice to "treat" the old key as something that got out
			new RegExp(
				join('treat the[^.]{0,60}\\bkey\\b[^.]{0,60}\\bas ', '(exposed|compromised|leaked)'),
				'i'
			),
			// a key said to be in the past tense of "leak", "expose" or "compromise"
			new RegExp(
				join(
					'\\bkey\\b[^.]{0,40}\\b(was|were|is|are|been|got|gets) ',
					'(exposed|compromised|leaked)'
				),
				'i'
			),
			// the same words used as a describing word in front of "key"
			new RegExp(
				join('\\b(exposed|compromised|leaked) (a |an |the |our |its )?([a-z]+ ){0,2}key\\b'),
				'i'
			)
		];
		const hits = FILES.filter((f) => said.some((re) => re.test(f.text.replace(/\s+/g, ' ')))).map(
			(f) => f.rel
		);
		expect(hits).toEqual([]);
	});
});

describe('nothing says how old the maker is', () => {
	// The reading level the app's own sentences are written for ("a twelve-year-old would follow it", with digits) is not a
	// statement about a person. It is written from pieces here, so that this file does not hold what it looks for.
	const READING_LEVEL = new Set([
		'docs/release-notes.md',
		'src/lib/stats/privacy.js',
		'src/lib/stats/privacy.spec.js',
		'src/lib/updates/changelog.js',
		'src/lib/updates/release-2-4.spec.js'
	]);

	it('has no age and no school grade given for a person, in any file', () => {
		const age =
			/\b\d{1,2}[- ]years?[- ]old\b|\b(6th|7th|8th|sixth|seventh|eighth)[- ]?graders?\b|\bI(?:'|’)?m \d{1,2}\b|\bI am \d{1,2}\b/gi;
		const hits = find(
			age,
			(hit, file) => hit === join('12 year', ' old') && READING_LEVEL.has(file)
		);
		expect(hits).toEqual([]);
	});
});

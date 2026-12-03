/**
 * The front door of the repo stays true and stays tidy. The README, the docs index, the credits and the folder maps are the first
 * things a newcomer reads, and nothing else checks them: a link that points nowhere, a command that no longer works, an index that
 * forgot a new guide, a folder that has no row in its map, a credit that no longer matches the code. Each test says what it
 * protects. (What the README must keep saying about the two addresses and the bridge is pinned by release-2-4.spec.js; the private
 * details that must never appear are publicSafety.spec.js.)
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { readRepo, repoTextFiles } from './docs.js';

const root = path.resolve(import.meta.dirname, '../../..');
const has = (/** @type {string} */ rel) => existsSync(path.join(root, rel));
/** The entries of a folder, directories and files apart. @param {string} rel */
const entries = (rel) => {
	const names = readdirSync(path.join(root, rel));
	return {
		dirs: names.filter((n) => statSync(path.join(root, rel, n)).isDirectory()),
		files: names.filter((n) => statSync(path.join(root, rel, n)).isFile())
	};
};

const MARKDOWN = repoTextFiles().filter((f) => f.endsWith('.md'));
/** The pages that describe the app as it is now: the historical notes under docs/archive/ are not held to this. */
const LIVE_MARKDOWN = MARKDOWN.filter((f) => !f.startsWith('docs/archive/'));
/** The most lines the README may have: about one screen and a half of reading (it is 111 now, so there is little room to grow). */
const README_MAX_LINES = 115;

/** The ids GitHub gives the headings of a page (what a #anchor link must match). @param {string} text */
function anchorsOf(text) {
	let fence = false;
	/** @type {Set<string>} */
	const out = new Set();
	for (const line of text.split('\n')) {
		if (/^```/.test(line)) fence = !fence;
		const m = !fence && /^#{1,6} (.+)$/.exec(line);
		if (m)
			out.add(
				m[1]
					.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
					.trim()
					.toLowerCase()
					.replace(/[`*]/g, '')
					.replace(/[^\p{L}\p{N} _-]/gu, '')
					.replace(/ /g, '-')
			);
	}
	return out;
}

/** Every link, anchor and picture of a page that points at nothing. @param {string} file */
function brokenIn(file) {
	// code that is shown is not followed
	const text = readRepo(file).replace(/^```[\s\S]*?^```/gm, (b) => b.replace(/[^\n]/g, ' '));
	/** @type {string[]} */
	const out = [];
	const targets = [
		...[...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]),
		...[...text.matchAll(/<img[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1])
	];
	for (const t of targets) {
		if (/^(https?:|mailto:)/.test(t)) continue;
		const [p, a] = t.split('#');
		const target = p ? path.posix.normalize(path.posix.join(path.posix.dirname(file), p)) : file;
		if (!has(target)) out.push(`${file}: ${t} (no such file)`);
		else if (a && target.endsWith('.md') && !anchorsOf(readRepo(target)).has(a))
			out.push(`${file}: ${t} (no such heading)`);
	}
	return out;
}

describe('every link in the docs goes somewhere', () => {
	it('has no link, picture or #anchor in any Markdown page that points at nothing', () => {
		expect(MARKDOWN.length).toBeGreaterThan(20);
		expect(MARKDOWN).toContain('README.md');
		expect(MARKDOWN).toContain('docs/README.md');
		expect(MARKDOWN.flatMap(brokenIn)).toEqual([]);
	});
});

describe('the README', () => {
	const readme = readRepo('README.md');

	it('stays short and friendly: a screen of text, not a manual (the long text is in docs/)', () => {
		const lines = readme.split('\n').length;
		expect(
			lines,
			`README.md is ${lines} lines long and may have at most ${README_MAX_LINES}: it is the first thing a newcomer reads, so ` +
				'keep it short. Put the long explanation in a guide under docs/ and link to it from the README.'
		).toBeLessThanOrEqual(README_MAX_LINES);
		expect(readme).toContain('](docs/README.md)');
	});

	it('describes every picture in words, for people who cannot see it', () => {
		const pictures = [...readme.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
		expect(pictures.length).toBeGreaterThan(0);
		for (const tag of pictures)
			expect(tag, 'every <img> needs alt="..." with a real sentence').toMatch(/\salt="[^"]{12,}"/);
	});

	it('shows the three screenshots, which exist, are small and are not in static/', () => {
		const shown = [...readme.matchAll(/<img[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
		expect(shown.sort()).toEqual([
			'docs/images/calendar-desktop.png',
			'docs/images/home-phone-dark.png',
			'docs/images/home-phone-light.png'
		]);
		for (const s of shown) expect(statSync(path.join(root, s)).size, s).toBeLessThan(200_000);
		// a picture in static/ would be served on the live site and kept by the service worker
		expect(entries('static').files.filter((n) => /\.(png|jpe?g|webp|gif)$/i.test(n))).toEqual([]);
	});

	it('says how to install exactly (npm ci), which Node is enough, and what the one skipped test is', () => {
		// the highest "node >= 22.x" in the lockfile is what an older Node fails on: engine-strict is on in .npmrc
		const lock = JSON.parse(readRepo('package-lock.json'));
		const minors = Object.values(lock.packages)
			.map((p) => /^>=22\.(\d+)/.exec(/** @type {any} */ (p).engines?.node ?? '')?.[1])
			.filter(Boolean)
			.map(Number);
		const need = `22.${Math.max(...minors)}`;
		expect(readRepo('.npmrc')).toContain('engine-strict=true');
		for (const f of ['README.md', 'CONTRIBUTING.md', 'docs/development.md'])
			expect(
				readRepo(f),
				`${f} must say "${need} or newer": the highest Node version any package in package-lock.json asks for is ${need}. ` +
					'After a dependency update changed it, change the number in README.md, CONTRIBUTING.md and docs/development.md.'
			).toContain(`${need} or newer`);
		expect(readme).toContain('EBADENGINE');
		expect(readme).toMatch(/^npm ci$/m);
		expect(readme).not.toMatch(/^npm install$/m);
		expect(readme).toContain('package-lock.json');
		expect(readme).toContain('**1 skipped**');
		expect(readme).toMatch(/run it again/);
		expect(readRepo('CONTRIBUTING.md')).toMatch(/Do not commit `package-lock.json`/);
	});

	it('names the source of the bell times, in the README, the credits and the data file itself', () => {
		expect(readme).toContain("the school's published bell schedule");
		expect(readRepo('NOTICE.md')).toContain("the school's published bell schedule");
		expect(readRepo('src/lib/schedule/data.js')).toContain("school's published bell schedule");
		expect(readme).toContain('Inspired by LCHS Go');
		expect(readme).toContain('Not an official school app');
	});

	it('says what iTeam is by who it is for, and says plainly that no license is chosen (or links the one that is)', () => {
		// the first time iTeam is named, it is named by who it is for
		expect(readme.indexOf('iTeam')).toBe(readme.indexOf('iTeam members and other students'));
		expect(readme).toContain('iTeam members and other students');
		if (has('LICENSE')) {
			expect(readme).not.toContain('No license has been chosen yet');
		} else {
			expect(readme).toContain('No license has been chosen yet');
			expect(readme).toContain('please ask before reusing it');
		}
		expect(readme).toContain('](NOTICE.md)');
	});
});

describe('the credits (NOTICE.md) match what the code says', () => {
	const notice = readRepo('NOTICE.md');

	it('credits both fonts with the copyright lines of the license file that ships', () => {
		const ofl = readRepo('static/licenses/OFL.txt');
		for (const line of [
			'Copyright 2019 The Quicksand Project Authors',
			'Copyright 2014 The Nunito Project Authors'
		]) {
			expect(ofl, line).toContain(line);
			expect(notice, line).toContain(line);
		}
		expect(notice).toContain('SIL Open Font License');
		expect(notice).toContain('](static/licenses/OFL.txt)');
	});

	it('credits the icons as the code and the Settings footer do: the set, CC BY 4.0, a link, and that they were modified', () => {
		expect(readRepo('src/lib/ui/icons.js')).toContain('Solar Icon Set, CC BY 4.0, modified');
		expect(notice).toContain('Solar Icon Set');
		expect(notice).toContain('CC BY 4.0');
		expect(notice).toContain('https://creativecommons.org/licenses/by/4.0/');
		expect(notice).toContain('**modified**');
	});

	it('credits the Apache-2.0 motion numbers and ships the license text the license asks for', () => {
		expect(readRepo('src/lib/ui/glass-interact.js')).toMatch(/AndroidLiquidGlass, Apache-2\.0/);
		expect(notice).toContain('AndroidLiquidGlass');
		expect(notice).toContain('Apache License, Version 2.0');
		expect(notice).toContain('**modified**');
		expect(notice).toContain('](docs/licenses/Apache-2.0.txt)');
		const text = readRepo('docs/licenses/Apache-2.0.txt');
		expect(text).toContain('Apache License');
		expect(text).toContain('Version 2.0, January 2004');
		expect(text).toContain('END OF TERMS AND CONDITIONS');
	});
});

describe('reporting a problem goes to a private place, not to a person', () => {
	it('sends security reports to GitHub private reporting, and keeps public issues for everything else', () => {
		const security = readRepo('SECURITY.md');
		expect(security).toContain('Report a vulnerability');
		expect(security).toContain('private vulnerability reporting');
		expect(security).not.toMatch(/@/);
		const config = readRepo('.github/ISSUE_TEMPLATE/config.yml');
		expect(config).toContain('blank_issues_enabled: false');
		expect(config).toContain('/security/advisories/new');
		expect(config).toContain('/docs/README.md');
	});

	it('has issue forms and a pull request template that point at the contracts', () => {
		for (const f of [
			'.github/PULL_REQUEST_TEMPLATE.md',
			'.github/ISSUE_TEMPLATE/bug.yml',
			'.github/ISSUE_TEMPLATE/idea.yml'
		])
			expect(has(f), f).toBe(true);
		expect(readRepo('.github/PULL_REQUEST_TEMPLATE.md')).toContain('docs/contracts.md');
	});
});

describe('the folders stay tidy, and each map names every entry', () => {
	it('keeps src/lib grouped: only index.js and the map are loose, everything else lives in a folder', () => {
		expect(entries('src/lib').files.sort()).toEqual(['README.md', 'index.js']);
	});

	it('has a row in src/lib/README.md for every folder of src/lib, and none for a folder that is gone', () => {
		const map = readRepo('src/lib/README.md');
		const rows = [...map.matchAll(/^\| `([a-z-]+)\/`/gm)].map((m) => m[1]).sort();
		expect(rows).toEqual(entries('src/lib').dirs.sort());
	});

	it('shows only real folders in the README’s layout, and the ten that matter', () => {
		const tree =
			/## How the code is laid out\s+```\n([\s\S]*?)```/.exec(readRepo('README.md'))?.[1] ?? '';
		const shown = [...tree.matchAll(/^ {2}([a-z-]+)\//gm)].map((m) => m[1]);
		for (const d of shown) expect(has(`src/lib/${d}`), d).toBe(true);
		for (const d of [
			'schedule',
			'state',
			'components',
			'clock',
			'ui',
			'stats',
			'updates',
			'ai',
			'server',
			'guards'
		])
			expect(shown, d).toContain(d);
	});

	it('lists every guide, historical note and picture note in docs/README.md', () => {
		const index = readRepo('docs/README.md');
		const { files } = entries('docs');
		for (const f of files.filter((n) => n.endsWith('.md') && n !== 'README.md'))
			expect(
				index,
				`docs/README.md has no link to docs/${f}: add a row for the new guide`
			).toContain(`](${f})`);
		for (const f of entries('docs/archive').files)
			expect(
				index,
				`docs/README.md has no link to docs/archive/${f}: add a row to "Historical"`
			).toContain(`](archive/${f})`);
		expect(index).toContain('](images/README.md)');
		expect(index).toContain('](licenses/Apache-2.0.txt)');
	});

	it('lists every script in scripts/README.md, and says where dev-with-keys.js is', () => {
		const map = readRepo('scripts/README.md');
		for (const f of entries('scripts').files.filter((n) => /\.(mjs|js)$/.test(n)))
			expect(map, f).toContain(`\`${f}\``);
		expect(has('dev-with-keys.js')).toBe(true);
		expect(map).toContain('`dev-with-keys.js`');
	});
});

describe('what the docs tell a reader to type is real', () => {
	const scripts = Object.keys(JSON.parse(readRepo('package.json')).scripts);

	/**
	 * Each line of a page, and whether it sits inside a ``` block (code that is shown to be copied).
	 * @param {string} file
	 */
	function pageLines(file) {
		let fence = false;
		return readRepo(file)
			.split('\n')
			.map((text, i) => {
				if (/^\s*```/.test(text)) fence = !fence;
				return { at: `${file}:${i + 1}`, text, fence };
			});
	}

	it('names only npm scripts that exist in package.json', () => {
		const unknown = LIVE_MARKDOWN.flatMap((f) =>
			pageLines(f).flatMap(({ at, text }) =>
				[...text.matchAll(/\bnpm run ([a-z][\w:-]*)/g)]
					.filter((m) => !scripts.includes(m[1]))
					.map((m) => `${at}: npm run ${m[1]}`)
			)
		);
		expect(unknown, 'a command the docs name is not a script in package.json').toEqual([]);
	});

	it('names only files and folders that exist, wherever it writes a path of the project in code style', () => {
		const roots = /^(src|docs|scripts|static|bridge|migrations|\.github)\//;
		const missing = LIVE_MARKDOWN.flatMap((f) =>
			pageLines(f)
				.filter((l) => !l.fence)
				.flatMap(({ at, text }) =>
					[...text.matchAll(/`([^`\n]+)`/g)]
						.map((m) =>
							m[1]
								.trim()
								.replace(/[.,;:)]+$/, '')
								.replace(/:\d+(-\d+)?$/, '')
						)
						.filter((t) => roots.test(t) && !/[\s<>*{}$|]/.test(t))
						.filter((t) => !has(t))
						.map((t) => `${at}: ${t}`)
				)
		);
		expect(
			missing,
			'a path the docs name no longer exists: fix the doc, or the move that broke it'
		).toEqual([]);
	});

	it('never tells a newcomer to run npm install in a code block (it is npm ci: it does not rewrite package-lock.json)', () => {
		const hits = LIVE_MARKDOWN.flatMap((f) =>
			pageLines(f)
				.filter((l) => l.fence && /\bnpm (install|i)\b/.test(l.text))
				.map((l) => l.at)
		);
		expect(hits).toEqual([]);
	});

	it('gives every Markdown picture a description', () => {
		const empty = MARKDOWN.flatMap((f) =>
			[...readRepo(f).matchAll(/!\[([^\]]*)\]\(/g)].filter((m) => !m[1].trim()).map(() => f)
		);
		expect(empty).toEqual([]);
	});
});

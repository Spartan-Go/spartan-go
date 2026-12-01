/**
 * What makes /admin private, checked in the files that decide it: not linked from the app, not in the offline
 * copy, noindex in the page and in the host's headers, and no app chrome or calls on it. A test fails if one of
 * them is undone, because docs/privacy.md promises them.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { allDocsText } from './docs.js';

const root = path.resolve(import.meta.dirname, '../../..');
const read = (/** @type {string} */ rel) => readFileSync(path.join(root, rel), 'utf8');

/** Source with its comments taken out, so a sentence that says "never localStorage" is not mistaken for code. @param {string} t */
const code = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** Every file under a folder. @param {string} dir @returns {string[]} */
function walk(dir) {
	return readdirSync(dir).flatMap((n) => {
		const p = path.join(dir, n);
		return statSync(p).isDirectory() ? walk(p) : [p];
	});
}

describe('the service worker', () => {
	const sw = read('static/serviceWorker.js');

	it('does not precache the dashboard', () => {
		const pages = /const PAGES = \[([^\]]*)\]/.exec(sw)?.[1] ?? '';
		expect(pages).toContain("'/settings'"); // the list is the one this test thinks it is
		expect(pages).not.toMatch(/admin/);
		const shell = /const SHELL = \[([^\]]*)\]/.exec(sw)?.[1] ?? '';
		expect(shell).not.toMatch(/admin/);
	});

	it('does not copy a visit to it into the cache either', () => {
		const handler = sw.slice(sw.indexOf("addEventListener('fetch'"));
		const skip = handler.indexOf("'/admin'");
		expect(skip).toBeGreaterThan(-1);
		// the skip comes before anything is fetched or cached
		expect(skip).toBeLessThan(handler.indexOf('respondWith'));
		expect(handler.slice(skip - 80, skip + 120)).toMatch(/return;/);
	});
});

describe('being found', () => {
	it('is not linked from anywhere in the app', () => {
		const files = walk(path.join(root, 'src')).filter(
			(f) =>
				/\.(svelte|js)$/.test(f) &&
				!/\.spec\.js$/.test(f) &&
				!f.includes(`${path.sep}routes${path.sep}admin${path.sep}`)
		);
		expect(files.length).toBeGreaterThan(30);
		for (const f of files) {
			const text = readFileSync(f, 'utf8');
			// a link, a router call or a resolve() to /admin
			expect(text, f).not.toMatch(/(href|goto|resolve)\s*[=(]\s*[{'"`]*\/admin/);
		}
		expect(read('static/manifest.json')).not.toMatch(/admin/);
	});

	it('says noindex in the page', () => {
		expect(read('src/routes/admin/+page.svelte')).toMatch(/<meta name="robots" content="noindex/);
	});

	/**
	 * The rules of the Pages `_headers` file: a path on a line of its own, then the indented `Name: value` lines
	 * under it, up to the next path. Comments and blank lines are skipped.
	 * @returns {Map<string, string[]>}
	 */
	function headerRules() {
		/** @type {Map<string, string[]>} */
		const rules = new Map();
		/** @type {string[] | null} */
		let current = null;
		for (const line of read('_headers').split('\n')) {
			if (!line.trim() || line.trim().startsWith('#')) continue;
			if (/^\s/.test(line)) current?.push(line.trim());
			else rules.set(line.trim(), (current = []));
		}
		return rules;
	}

	it('says noindex and no-store in the host headers, for the page', () => {
		expect(headerRules().get('/admin')).toEqual([
			'X-Robots-Tag: noindex, nofollow',
			'Cache-Control: no-store'
		]);
	});

	it('has no rule for a path under /admin: Pages applies _headers to static files only, and nothing under /admin is one (a Worker answer), so such a rule would be dead text that promises protection it never gives', () => {
		expect([...headerRules().keys()].filter((p) => p.startsWith('/admin/'))).toEqual([]);
		expect(allDocsText()).not.toMatch(/`\/admin\/\*`/);
	});

	it('keeps the service worker file re-checked on every visit', () => {
		expect(headerRules().get('/serviceWorker.js')).toEqual(['Cache-Control: no-cache']);
	});

	it('is not listed in robots.txt (a disallow would hide the noindex from a crawler, and name the path)', () => {
		expect(read('static/robots.txt')).not.toMatch(/admin/i);
	});
});

describe('the page itself', () => {
	const page = read('src/routes/admin/+page.svelte');

	it('asks for the key in a password field and keeps it out of localStorage and the address', () => {
		expect(page).toMatch(/type="password"/);
		expect(code(page)).not.toMatch(/localStorage/);
		const state = code(read('src/lib/state/admin.svelte.js'));
		expect(state).not.toMatch(/localStorage/);
		expect(state).toMatch(/sessionStorage/);
		expect(state).not.toMatch(/document\.cookie/);
	});

	it('has no chart library and no outside request of its own', () => {
		const files = [
			page,
			...walk(path.join(root, 'src/lib/components/admin')).map((f) => readFileSync(f, 'utf8'))
		];
		for (const t of files) {
			expect(t).not.toMatch(/from 'chart\.js|from 'd3|from 'recharts|cdn\.|https?:\/\//);
		}
	});

	it('keeps the app chrome, the calendar sync and the briefing off the dashboard', () => {
		const layout = read('src/routes/+layout.svelte');
		expect(layout).toMatch(/const bare = \$derived\(\/\^\\\/admin/);
		expect(layout).toMatch(/\{#if !bare\}/);
		expect(layout).toMatch(/if \(bare\) return;/);
		// the daily usage count never starts there either
		expect(read('src/lib/state/stats.svelte.js')).toMatch(/startsWith\('\/admin'\)/);
		expect(read('src/lib/components/WhatsNew.svelte')).toMatch(/startsWith\('\/admin'\)/);
	});
});

describe('backdrop-filter pairs', () => {
	it('the dashboard adds no backdrop-filter of its own (it only uses the shared glass and button rules)', () => {
		const files = [
			read('src/routes/admin/+page.svelte'),
			...walk(path.join(root, 'src/lib/components/admin')).map((f) => readFileSync(f, 'utf8'))
		];
		for (const t of files) expect(t).not.toMatch(/backdrop-filter/);
	});

	it('app.css keeps every backdrop-filter in both forms, the prefixed one first', () => {
		const css = read('src/app.css');
		const decls = [...css.matchAll(/^\s*(-webkit-)?backdrop-filter:/gm)].map((m) =>
			m[1] ? 'p' : 'u'
		);
		expect(decls.filter((d) => d === 'p').length).toBe(decls.filter((d) => d === 'u').length);
		// always "p" then "u", never the other way round
		for (let i = 0; i < decls.length; i += 2) expect(decls.slice(i, i + 2)).toEqual(['p', 'u']);
	});
});

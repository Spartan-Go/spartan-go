/**
 * The Cloudflare Pages settings (wrangler.jsonc, _headers, migrations/) and the guard that stops a deploy with a
 * config that is not finished (scripts/cf-check.mjs). None of this talks to Cloudflare.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const read = (/** @type {string} */ rel) => readFileSync(path.join(root, rel), 'utf8');
/** wrangler.jsonc without its comments, as an object. @param {string} text */
const jsonc = (text) =>
	JSON.parse(
		text
			.replace(/\/\*[\s\S]*?\*\//g, '')
			.replace(/^\s*\/\/.*$/gm, '')
			.replace(/,(\s*[}\]])/g, '$1')
	);

describe('wrangler.jsonc', () => {
	const cfg = jsonc(read('wrangler.jsonc'));

	it('is a Pages project that builds into the adapter’s folder, with the Node compatibility flag', () => {
		expect(cfg.name).toMatch(/^[a-z0-9][a-z0-9-]*$/);
		expect(cfg.pages_build_output_dir).toBe('.svelte-kit/cloudflare');
		expect(cfg.compatibility_flags).toContain('nodejs_compat');
		// a real date, not in the future, and late enough that process.env is filled in from settings
		expect(cfg.compatibility_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		expect(cfg.compatibility_date <= new Date().toISOString().slice(0, 10)).toBe(true);
		expect(cfg.compatibility_date >= '2025-04-01').toBe(true);
		// a Pages config has no "main", and the adapter is told it is Pages by the folder above
		expect(cfg.main).toBeUndefined();
		expect(cfg.assets).toBeUndefined();
	});

	it('commits no secret, no account, no setting: counting stays off until the owner turns it on', () => {
		expect(cfg.vars).toBeUndefined();
		expect(cfg.account_id).toBeUndefined();
		expect(cfg.send_metrics).toBe(false);
		const text = JSON.stringify(cfg); // the settings themselves, not the comments about them
		expect(text).not.toMatch(/STATS_ENABLED|STATS_KEY|API_KEY|token/i);
		expect(text).not.toMatch(/"remote"\s*:\s*true/);
	});

	it('binds one D1 database as STATS_DB, with the migrations folder that exists', () => {
		expect(cfg.d1_databases).toHaveLength(1);
		const [db] = cfg.d1_databases;
		expect(db.binding).toBe('STATS_DB');
		expect(db.migrations_dir).toBe('migrations');
		expect(db.preview_database_id).toBeTruthy(); // what `wrangler pages dev` and `d1 ... --local` share
		expect(readdirSync(path.join(root, db.migrations_dir)).sort()).toEqual(['0001_stats.sql']);
	});

	it('keeps the project name in one place: no command, script or doc hard-codes it', () => {
		for (const f of ['package.json', 'scripts/cf-check.mjs', 'vite.config.js'])
			expect(read(f), f).not.toMatch(/--project-name|pages\.dev/);
		// the README says <name> wherever the name goes
		expect(read('README.md')).not.toMatch(/--project-name\s+(?!<name>)[^\s]/);
		expect(read('README.md')).not.toContain(cfg.name + '.pages.dev');
		expect(read('README.md')).not.toMatch(/project create (?!<name>)\S/);
	});
});

describe('the migration', () => {
	it('makes the one table the counters use, and nothing that could hold more than counters', () => {
		const sql = read('migrations/0001_stats.sql').replace(/--.*$/gm, '');
		expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS stats_kv/);
		const columns = [...sql.matchAll(/^\s+(\w+)\s+(TEXT|INTEGER)\b/gm)].map((m) => m[1]);
		expect(columns).toEqual(['key', 'value', 'version']);
		expect(sql.match(/CREATE /g)).toHaveLength(1);
	});
});

describe('the app is built for Pages, not for the old host', () => {
	const pkg = JSON.parse(read('package.json'));

	it('uses the Cloudflare adapter on the 8.x line (the last that builds Pages), pinned exactly', () => {
		expect(pkg.devDependencies['@sveltejs/adapter-cloudflare']).toMatch(/^8\.\d+\.\d+$/);
		expect(pkg.devDependencies.wrangler).toMatch(/^4\.\d+\.\d+$/);
		expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).join()).not.toMatch(
			/adapter-(?:net)lify|@(?:net)lify/
		);
		expect(read('vite.config.js')).toContain("@sveltejs/adapter-cloudflare'");
	});

	it('has deploy scripts that are only commands (no key, no project name, no account) and check first', () => {
		const s = pkg.scripts;
		expect(s['cf:deploy']).toBe(
			'npm run cf:check && npm run build && wrangler pages deploy --branch main'
		);
		expect(s['cf:dev']).toBe('npm run build && wrangler pages dev');
		expect(s['cf:db:local']).toBe('wrangler d1 migrations apply STATS_DB --local');
		for (const k of ['cf:dev', 'cf:db:local', 'cf:check', 'cf:deploy'])
			expect(s[k], k).not.toMatch(/KEY|TOKEN|SECRET|ACCOUNT|--remote/i);
	});

	it('gives the service worker file and the dashboard their headers, and keeps _headers in the project root', () => {
		const headers = read('_headers');
		expect(headers).toMatch(/^\/serviceWorker\.js$/m);
		expect(() => readFileSync(path.join(root, 'static/_headers'))).toThrow(); // the adapter refuses one in static/
		expect(() => readFileSync(path.join(root, '_routes.json'))).toThrow(); // generated by the adapter
	});
});

describe('the pages that are also files (calendar.html)', () => {
	/** Every address that has a page: a folder under src/routes with a +page.svelte, other than the API. @returns {string[]} */
	function pageAddresses() {
		const out = /** @type {string[]} */ ([]);
		/** @param {string} dir @param {string} url */
		const walk = (dir, url) => {
			if (existsSync(path.join(dir, '+page.svelte'))) out.push(url || '/');
			for (const e of readdirSync(dir, { withFileTypes: true }))
				if (e.isDirectory() && e.name !== 'api' && !/[[(]/.test(e.name))
					walk(path.join(dir, e.name), url + '/' + e.name);
		};
		walk(path.join(root, 'src/routes'), '');
		return out;
	}

	it('keeps every page file out of the Worker, so Pages redirects /calendar.html to /calendar (the old host served the page)', () => {
		const pages = pageAddresses();
		expect(pages.sort()).toEqual(['/', '/admin', '/calendar', '/settings']); // the list this test thinks it is
		const listed = JSON.parse(
			'[' +
				(/const PAGE_FILES = \[([^\]]*)\]/.exec(read('vite.config.js'))?.[1] ?? '').replace(
					/'/g,
					'"'
				) +
				']'
		);
		const files = pages.map((p) => (p === '/' ? '/index.html' : p + '.html'));
		expect([...listed].sort()).toEqual([...files].sort());
		// and they are handed to the adapter as exclusions from the Worker, next to everything the adapter excludes itself
		expect(read('vite.config.js')).toMatch(/exclude:\s*\['<all>',\s*\.\.\.PAGE_FILES\]/);
	});
});

describe('npm run cf:check', () => {
	const script = path.join(root, 'scripts/cf-check.mjs');
	/** @param {string} body */
	function check(body) {
		const dir = mkdtempSync(path.join(tmpdir(), 'spartan-cfcheck-'));
		try {
			const file = path.join(dir, 'wrangler.jsonc');
			writeFileSync(file, body);
			return spawnSync(process.execPath, [script, file], { encoding: 'utf8' });
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}

	/** The committed config with its database id set to this (the owner changes it once, so the tests must not care). @param {string} id */
	const withId = (id) =>
		read('wrangler.jsonc').replace(/("database_id"\s*:\s*)"[^"]*"/, `$1"${id}"`);

	it('refuses the placeholder database id, naming the fix, and says nothing is deployed', () => {
		const r = check(withId('REPLACE-WITH-THE-ID-FROM-D1-CREATE'));
		expect(r.status).toBe(1);
		expect(r.stderr).toContain('Not deploying');
		expect(r.stderr).toContain('wrangler d1 create');
	});

	it('passes a config with a database id in place of the placeholder', () => {
		const r = check(withId('11111111-2222-3333-4444-555555555555'));
		expect(r.status, r.stderr).toBe(0);
	});

	it('is not fooled by the placeholder appearing only in a comment', () => {
		const r = check(
			'{\n\t// was REPLACE-WITH-THE-ID-FROM-D1-CREATE\n\t"name": "x-app",\n\t"d1_databases": []\n}\n'
		);
		expect(r.status, r.stderr).toBe(0);
	});

	it('refuses a config with no project name', () => {
		expect(check('{ "d1_databases": [] }').status).toBe(1);
	});
});

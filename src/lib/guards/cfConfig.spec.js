/**
 * The Cloudflare Pages settings (wrangler.jsonc, _headers, migrations/) and the guard that stops a deploy with a
 * config that is not finished (scripts/cf-check.mjs). None of this talks to Cloudflare.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { README_FAMILY, readRepo, familyText, allDocsText } from './docs.js';

const root = path.resolve(import.meta.dirname, '../../..');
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
		// The README names the project once, in a `NAME=` line the owner pastes, and every command says "$NAME". (A `<name>` in a
		// command does not paste: zsh stops with "no such file or directory" and bash quietly uses nothing, so S=https://<name>.pages.dev
		// tests the wrong address.)
		const readme = allDocsText();
		expect(readme).not.toMatch(/--project-name\s+(?!"\$NAME")[^\s]/);
		// The prose may name the live address (the README's first paragraph says both addresses stay up, and the 2.4 release
		// note links to it), but no command or code block may: a block holds `$NAME` or nothing.
		for (const [, block] of readme.matchAll(/```[a-z]*\n([\s\S]*?)```/g))
			expect(block).not.toContain(cfg.name + '.pages.dev');
		// An inline code span is pasted too: one that names the live address must not be a command.
		for (const [, span] of readme.matchAll(/`([^`\n]+)`/g))
			if (span.includes(cfg.name + '.pages.dev'))
				expect(span).not.toMatch(/\b(curl|wrangler|npx)\b|--project-name/);
		expect(readme).not.toMatch(/project create (?!"\$NAME")\S/);
	});

	it('the README sets NAME to the name wrangler.jsonc has, and no command in it holds a <placeholder> that would not paste', () => {
		const readme = familyText();
		const lines = [...read('docs/deploying-cloudflare.md').matchAll(/^[ \t]*NAME=(\S+)/gm)].map(
			(m) => m[1]
		);
		expect(lines.length).toBeGreaterThanOrEqual(2); // the first-deploy step and the checklist
		for (const v of lines) expect(v).toBe(cfg.name);
		// inside every code block: no <angle-bracket> word (a path such as <MM/DD/YYYY> is not in a block)
		const blocks = [...readme.matchAll(/```[a-z]*\n([\s\S]*?)```/g)].map((m) => m[1]);
		expect(blocks.length).toBeGreaterThan(5);
		for (const b of blocks) expect(b).not.toMatch(/<[a-z][a-z -]*>/i);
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

describe('the app is built for Pages by default (the old Netlify host is a second target: netlifyConfig.spec.js)', () => {
	const pkg = JSON.parse(read('package.json'));

	it('uses the Cloudflare adapter on the 8.x line (the last that builds Pages), pinned exactly, for every build that does not say netlify', () => {
		expect(pkg.devDependencies['@sveltejs/adapter-cloudflare']).toMatch(/^8\.\d+\.\d+$/);
		expect(pkg.devDependencies.wrangler).toMatch(/^4\.\d+\.\d+$/);
		expect(read('vite.config.js')).toContain("@sveltejs/adapter-cloudflare'");
		expect(pkg.scripts.build).toBe('vite build'); // no DEPLOY_TARGET: Cloudflare
		expect(pkg.scripts['cf:deploy']).not.toMatch(/netlify/i);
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

	it('refuses to run in a terminal where DEPLOY_TARGET says netlify (the build would not be the Cloudflare one, and an old one would be uploaded)', () => {
		const file = path.join(root, 'wrangler.jsonc');
		const run = (/** @type {string | undefined} */ target) =>
			spawnSync(process.execPath, [script, file], {
				encoding: 'utf8',
				env: { ...process.env, DEPLOY_TARGET: target }
			});
		const bad = run('netlify');
		expect(bad.status).toBe(1);
		expect(bad.stderr).toContain('DEPLOY_TARGET is "netlify"');
		expect(bad.stderr).toContain('unset DEPLOY_TARGET');
		for (const fine of [undefined, '', 'cloudflare', ' Cloudflare '])
			expect(run(fine).stderr, String(fine)).not.toContain('DEPLOY_TARGET');
	});

	it('refuses a config with no project name', () => {
		expect(check('{ "d1_databases": [] }').status).toBe(1);
	});
});

describe('the move: the config, the bridge and every doc agree', () => {
	const cfg = jsonc(read('wrangler.jsonc'));
	const bridge = JSON.parse(read('bridge/config.json'));
	const guide = read('docs/moving-hosts.md');
	// only the 'mentions Netlify only as OLD' check reads this: a negative pin. The Netlify runbook is about the old site from its
	// title on (deployingNetlify.spec.js pins that), so it is the one page that is left out.
	const readme = allDocsText(['docs/deploying-netlify.md']);
	const deploy = read('docs/deploying-cloudflare.md');
	const address = `https://${cfg.name}.pages.dev`;

	it('the Pages project is spartan-go, and the bridge sends students to exactly its address', () => {
		expect(cfg.name).toBe('spartan-go');
		expect(bridge.newOrigin).toBe(address);
		expect(bridge.newOrigin).toBe('https://spartan-go.pages.dev');
	});

	it('every full pages.dev address in the move guide is that one (a wildcard such as *.pages.dev is not an address)', () => {
		const named = [...guide.matchAll(/https?:\/\/[a-z0-9.-]+\.pages\.dev/gi)].map((m) => m[0]);
		expect(named.length).toBeGreaterThan(3);
		expect(new Set(named)).toEqual(new Set([address]));
	});

	it('the database id in wrangler.jsonc is plainly a placeholder until the owner fills it in, and says how', () => {
		const text = read('wrangler.jsonc');
		const id = cfg.d1_databases[0].database_id;
		// either still the placeholder (and then `npm run cf:deploy` refuses, tested below), or a real id the owner pasted
		expect(id === 'REPLACE-WITH-THE-ID-FROM-D1-CREATE' || /^[0-9a-f-]{36}$/.test(id)).toBe(true);
		expect(text).toMatch(
			/Replace with the id that `npx wrangler d1 create spartan-go-stats` prints/
		);
		expect(text).toMatch(/`npm run cf:deploy` stops and says so/);
		// the guide tells the owner the same thing
		expect(guide).toContain('REPLACE-WITH-THE-ID-FROM-D1-CREATE');
		expect(guide).toMatch(/`npm run cf:deploy` refuses to run/);
	});

	it('the guide has ONE ordered checklist, steps 1 to 8, and its detail uses the same numbers', () => {
		const top = guide.slice(
			guide.indexOf('## Move day: the one checklist'),
			guide.indexOf('## The problem')
		);
		expect([...top.matchAll(/^(\d+)\. \*\*/gm)].map((m) => Number(m[1]))).toEqual([
			1, 2, 3, 4, 5, 6, 7, 8
		]);
		// the order the owner asked for
		const order = [
			'First deploy',
			'Check the new site',
			'Keep the old Netlify site',
			'Build the bridge',
			'Draft deploy',
			'Publish',
			'Check the real old address',
			'undo'
		];
		let at = -1;
		for (const word of order) {
			const next = top.indexOf(word);
			expect(next, word).toBeGreaterThan(at);
			at = next;
		}
		const detail = guide.slice(
			guide.indexOf('## The steps, in detail'),
			guide.indexOf('## Undoing it')
		);
		expect([...detail.matchAll(/^\*\*(\d+)\. /gm)].map((m) => Number(m[1]))).toEqual([
			2, 3, 4, 5, 6, 7
		]);
		expect(guide).toContain('## Undoing it (step 8)');
		// only one list of steps: no second "The steps, in order"
		expect(guide).not.toContain('## The steps, in order');
	});

	it('every link from the move guide to the deploy guide points at a heading that exists', () => {
		/** How GitHub makes an anchor from a heading. @param {string} h */
		const slug = (h) =>
			h
				.toLowerCase()
				.replace(/[^a-z0-9 _-]/g, '')
				.replace(/ /g, '-');
		const anchors = new Set([...deploy.matchAll(/^#{1,6} (.+)$/gm)].map((m) => slug(m[1])));
		const links = [...guide.matchAll(/\(deploying-cloudflare\.md#([a-z0-9-]+)\)/g)].map(
			(m) => m[1]
		);
		expect(links).toEqual(['first-deploy-on-cloudflare-pages', 'after-every-deploy-the-checklist']);
		for (const l of links) expect(anchors.has(l), l).toBe(true);
	});

	it('the README mentions Netlify only as the OLD address, and has the bridge section after the deploy it depends on', () => {
		const blocks = readme.split(/\n\s*\n|\n(?=- )/).filter((b) => /netlify/i.test(b));
		expect(blocks.length).toBeGreaterThan(0);
		for (const b of blocks) expect(b, b.slice(0, 80)).toMatch(/\bold\b|used to be/i);
		expect(deploy).toMatch(/^## Deploy on Cloudflare Pages$/m);
		expect(read('docs/bridge.md')).toMatch(/^## Moving to a new address \(the bridge\)$/m);
		expect(read('docs/bridge.md')).toContain('(deploying-cloudflare.md');
		expect(readme).not.toContain('## Moving from Netlify');
		expect(readme).not.toMatch(/see the last section of this file/i);
	});

	it('no page still says the old host cannot be built: the same code builds for it, and the README says so in one sentence', () => {
		const pages = [allDocsText(), read('docs/moving-hosts.md'), read('docs/privacy.md')]
			.join('\n')
			.replace(/\s+/g, ' ');
		for (const stale of [
			/builds only for Cloudflare/i,
			/Netlify build of this code does not exist/i,
			/Netlify adapter and `?netlify\.toml`? are gone/i,
			/`?netlify\.toml`? and (the )?Netlify adapter are gone/i,
			/merged repo cannot/i
		])
			expect(pages.match(stale)?.[0], `a page still says: ${stale}`).toBeUndefined();
		const sentence =
			'The same code also builds for the old address (`DEPLOY_TARGET=netlify`), so an update can be put on both: how, step by step, is in';
		expect(read('README.md').replace(/\s+/g, ' ')).toContain(
			sentence + ' [`docs/deploying-netlify.md`](docs/deploying-netlify.md).'
		);
		expect(read('docs/bridge.md').replace(/\s+/g, ' ')).toContain(
			sentence + ' [`deploying-netlify.md`](deploying-netlify.md).'
		);
	});

	it('the deploy guide says plainly that the CPU limit is not solved, what to watch and what comes next', () => {
		const flat = deploy.replace(/\s+/g, ' ');
		expect(flat).toContain('the one risk that is not solved');
		expect(flat).toContain('error 1102');
		expect(flat).toContain('deployment tail');
		expect(flat).toMatch(/do(es)? not say whether work done after the response/i);
		expect(flat).toMatch(/Workers Paid .{0,80} or a scheduled job/);
		expect(flat).toContain('None of this is proven on Cloudflare itself');
	});

	// The owner's Mac runs zsh, and zsh does NOT treat a "#" after a command as a comment when you paste into the
	// terminal (interactive_comments is off by default): `curl ... # 404` hands "#" and "404" to curl as two more
	// addresses, and `NAME=value  # note` says "command not found: #" and leaves NAME empty. So no line in any command
	// block of the two guides ends in a note; the note goes in the text under the block.
	it('no command in a bash block of the README or the move guide ends in a "# note" (zsh would run it as part of the command)', () => {
		let familyBlocks = 0;
		let guideBlocks = 0;
		for (const [name, text] of [
			...README_FAMILY.map((f) => /** @type {[string, string]} */ ([f, readRepo(f)])),
			['docs/moving-hosts.md', guide]
		]) {
			let inBash = false;
			let blocks = 0;
			for (const [i, line] of text.split('\n').entries()) {
				if (line.startsWith('```')) {
					if (!inBash && line.trim().startsWith('```bash')) blocks++;
					inBash = !inBash && line.trim().startsWith('```bash');
					continue;
				}
				if (!inBash) continue;
				expect(line, `${name}:${i + 1} is a command with a trailing note`).not.toMatch(/\S\s+#\s/);
				expect(line, `${name}:${i + 1} is a comment line inside a block to paste`).not.toMatch(
					/^\s*#/
				);
			}
			if (name === 'docs/moving-hosts.md') guideBlocks += blocks;
			else familyBlocks += blocks;
		}
		expect(
			familyBlocks,
			'the README and its guides have no bash blocks left to check'
		).toBeGreaterThan(2);
		expect(guideBlocks, 'the move guide has no bash blocks left to check').toBeGreaterThan(2);
	});

	it('the Netlify tool folder (.netlify, with the old site state and function bundle) stays out of git', () => {
		const lines = read('.gitignore')
			.split('\n')
			.map((l) => l.trim());
		expect(lines).toContain('.netlify');
	});

	it('the post-deploy line for /api/stats/config ends the line, so the next line is not glued on', () => {
		expect(deploy).toMatch(/^curl -s -A spartan-check \$S\/api\/stats\/config; echo$/m);
	});

	it('the deploy guide says the headers Pages adds were seen only in the local emulator, and has a curl -sI line for them', () => {
		const flat = deploy.replace(/\s+/g, ' ');
		expect(flat).toMatch(/\*\*probably\*\* get/);
		expect(flat).toMatch(/local emulator[^.]*showed/i);
		expect(flat).toMatch(/not been seen on the live site/i);
		expect(deploy).toMatch(
			/curl -sI -A spartan-check \$S\/ \| grep -i -E "access-control-allow-origin\|x-content-type-options\|referrer-policy"/
		);
	});
});

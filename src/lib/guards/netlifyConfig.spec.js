/**
 * The settings that make this one codebase build for the OLD Netlify site as well as for Cloudflare Pages: netlify.toml,
 * its headers (which must say what `_headers` says), the build target switch (scripts/deploy-target.mjs, vite.config.js),
 * the package scripts and pins, and the scripts that check a Netlify build (scripts/netlify-check.mjs, css-check.mjs).
 * None of this talks to Netlify or builds anything; src/lib/server/*.netlify.spec.js test the server routes themselves.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deployTarget, TARGETS } from '../../../scripts/deploy-target.mjs';
import { checkNetlifyBuild } from '../../../scripts/netlify-check.mjs';

const root = path.resolve(import.meta.dirname, '../../..');
const read = (/** @type {string} */ rel) => readFileSync(path.join(root, rel), 'utf8');
const pkg = JSON.parse(read('package.json'));

/** What a file says without its comments. @param {string} t */
const uncommented = (t) => t.replace(/^\s*#.*$/gm, '');

describe('the build target', () => {
	it('is cloudflare unless DEPLOY_TARGET says netlify, in any letter case and with stray spaces', () => {
		expect(TARGETS).toEqual(['cloudflare', 'netlify']);
		expect(deployTarget({})).toBe('cloudflare');
		expect(deployTarget({ DEPLOY_TARGET: '' })).toBe('cloudflare');
		expect(deployTarget({ DEPLOY_TARGET: 'cloudflare' })).toBe('cloudflare');
		expect(deployTarget({ DEPLOY_TARGET: 'netlify' })).toBe('netlify');
		expect(deployTarget({ DEPLOY_TARGET: ' Netlify ' })).toBe('netlify');
	});

	it('stops with a sentence that names the choices when the word is not one of them (a typo never builds for the wrong host)', () => {
		for (const bad of ['netfliy', 'cf', 'pages', 'both', 'netlify,cloudflare'])
			expect(() => deployTarget({ DEPLOY_TARGET: bad }), bad).toThrow(/cloudflare or netlify/);
	});

	it('stops a Netlify build machine that was not told to build for Netlify (it would deploy an empty site)', () => {
		expect(() => deployTarget({ NETLIFY: 'true' })).toThrow(/Netlify build machine/);
		expect(() => deployTarget({ NETLIFY: 'true', DEPLOY_TARGET: 'cloudflare' })).toThrow(
			/NETLIFY=true/
		);
		expect(deployTarget({ NETLIFY: 'true', DEPLOY_TARGET: 'netlify' })).toBe('netlify');
		// and a Cloudflare build anywhere else is not touched by NETLIFY
		expect(deployTarget({ NETLIFY: 'false' })).toBe('cloudflare');
		expect(deployTarget({ CF_PAGES: '1' })).toBe('cloudflare');
	});

	it('vite.config.js loads only the adapter of the target, and the plain `build` script stays the Cloudflare build', () => {
		const config = read('vite.config.js');
		expect(config).not.toMatch(/^import adapter/m); // no adapter is loaded unless it is the one in use
		expect(config).toMatch(/await import\('@sveltejs\/adapter-netlify'\)/);
		expect(config).toMatch(/await import\('@sveltejs\/adapter-cloudflare'\)/);
		expect(config).toMatch(/if \(TARGET === 'netlify'\)/);
		expect(pkg.scripts.build).toBe('vite build');
		expect(pkg.scripts['netlify:build']).toBe('node scripts/netlify-build.mjs');
		expect(read('scripts/netlify-build.mjs')).toMatch(/DEPLOY_TARGET: 'netlify'/);
	});

	it('the Netlify adapter and the Blobs client are pinned exactly (the adapter is the version the old site was built with); Cloudflare keeps its pins', () => {
		expect(pkg.devDependencies['@sveltejs/adapter-netlify']).toBe('7.0.1');
		// the function needs the client at run time, so it is a dependency, not a dev dependency
		expect(pkg.dependencies['@netlify/blobs']).toMatch(/^\d+\.\d+\.\d+$/);
		expect(pkg.devDependencies['@netlify/blobs']).toBeUndefined();
		expect(pkg.devDependencies['@sveltejs/adapter-cloudflare']).toMatch(/^8\.\d+\.\d+$/);
		expect(pkg.devDependencies.wrangler).toMatch(/^4\.\d+\.\d+$/);
	});

	it('has the scripts that check both hosts, and none of them deploys, logs in, or carries an id', () => {
		for (const k of ['netlify:build', 'netlify:check', 'css:check', 'gates'])
			expect(pkg.scripts[k], k).toMatch(/^node scripts\/[a-z-]+\.mjs$/);
		for (const [name, cmd] of Object.entries(pkg.scripts))
			if (/netlify|gates/.test(name))
				expect(String(cmd), name).not.toMatch(
					/netlify (deploy|login|link|init)|--prod|--auth|TOKEN|SITE_ID|[0-9a-f]{8}-[0-9a-f]{4}-/i
				);
		const gates = read('scripts/gates.mjs');
		expect(gates).toMatch(/run', 'netlify:build'/);
		expect(gates).toMatch(/run', 'build'/);
		expect(gates).toMatch(/clock-smoke\.mjs/);
		expect(gates).toMatch(/layout-smoke\.mjs/);
		expect(gates).not.toMatch(/wrangler|netlify (deploy|login)|--prod/);
		// a DEPLOY_TARGET left in the terminal must not decide which host a gates step builds for
		expect(gates).toMatch(/DEPLOY_TARGET: 'cloudflare', \.\.\.env/);
	});
});

describe('netlify.toml', () => {
	const toml = read('netlify.toml');
	const code = uncommented(toml);

	it('builds with `npm run netlify:build`, publishes build/, and sets the target and Node 24', () => {
		expect(code).toMatch(/^\[build\]\n\s*command = "npm run netlify:build"\n\s*publish = "build"/m);
		expect(code).toMatch(/^\[build\.environment\]/m);
		expect(code).toMatch(/^\s*NODE_VERSION = "24"/m);
		expect(code).toMatch(/^\s*DEPLOY_TARGET = "netlify"/m);
	});

	it('has no [functions] section (the adapter registers its own function) and no redirect or plugin that could change the app', () => {
		expect(code).not.toMatch(/^\[functions/m);
		expect(code).not.toMatch(/^\[\[redirects\]\]|^\[\[plugins\]\]|^\[\[edge_functions\]\]/m);
	});

	it('holds no secret, site id or setting: counting stays OFF until the owner turns it on in Netlify', () => {
		expect(code).not.toMatch(/STATS_ENABLED|STATS_KEY|API_KEY|TOKEN|SECRET|SITE_ID/i);
		expect(code).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
	});

	/**
	 * @param {string} text the [[headers]] blocks of netlify.toml
	 * @returns {Map<string, Record<string, string>>} path -> lowercase header name -> value
	 */
	function tomlHeaders(text) {
		/** @type {Map<string, Record<string, string>>} */
		const out = new Map();
		for (const block of text.split(/^\[\[headers\]\]$/m).slice(1)) {
			const path = /^\s*for = "([^"]+)"/m.exec(block)?.[1];
			if (!path) continue;
			/** @type {Record<string, string>} */
			const values = {};
			for (const m of block.matchAll(/^\s*([A-Za-z-]+) = "([^"]*)"/gm))
				if (m[1] !== 'for') values[m[1].toLowerCase()] = m[2];
			out.set(path, values);
		}
		return out;
	}
	/** @param {string} text @returns {Map<string, Record<string, string>>} */
	function fileHeaders(text) {
		/** @type {Map<string, Record<string, string>>} */
		const out = new Map();
		/** @type {Record<string, string> | null} */
		let current = null;
		for (const line of uncommented(text).split('\n')) {
			if (/^\S/.test(line) && !line.startsWith('!')) out.set(line.trim(), (current = {}));
			else if (current && /^\s+[A-Za-z-]+:/.test(line)) {
				const [name, ...rest] = line.trim().split(':');
				current[name.toLowerCase()] = rest.join(':').trim();
			}
		}
		return out;
	}

	it('gives the service worker and the dashboard exactly the headers _headers gives them (the two files agree)', () => {
		const t = tomlHeaders(code);
		const f = fileHeaders(read('_headers'));
		expect([...f.keys()].sort()).toEqual(['/admin', '/serviceWorker.js']);
		for (const [route, values] of f) expect(t.get(route), route).toEqual(values);
		expect(t.get('/serviceWorker.js')).toEqual({ 'cache-control': 'no-cache' });
		expect(t.get('/admin')).toEqual({
			'x-robots-tag': 'noindex, nofollow',
			'cache-control': 'no-store'
		});
	});

	it('spells each header name exactly as _headers does (Netlify warns when one header is set twice in different letter cases)', () => {
		const names = [...uncommented(read('_headers')).matchAll(/^\s+([A-Za-z-]+):/gm)].map(
			(m) => m[1]
		);
		expect(new Set(names)).toEqual(new Set(['Cache-Control', 'X-Robots-Tag']));
		const valueBlocks = code
			.split('[headers.values]')
			.slice(1)
			.map((b) => b.split(/^\s*\[/m)[0]);
		const tomlNames = valueBlocks.flatMap((b) =>
			[...b.matchAll(/^\s*([A-Za-z-]+) = "/gm)].map((m) => m[1])
		);
		expect(tomlNames.length).toBeGreaterThan(0);
		for (const n of tomlNames) expect(names, n).toContain(n);
	});

	it('also covers /admin/* (as the old site did), with the same headers as /admin, and nothing else extra', () => {
		const t = tomlHeaders(code);
		expect([...t.keys()].sort()).toEqual(['/admin', '/admin/*', '/serviceWorker.js']);
		expect(t.get('/admin/*')).toEqual(t.get('/admin'));
	});

	it('does not repeat the adapter’s rule for /_app/immutable/ (it writes that itself), and says why fonts need none', () => {
		expect(code).not.toMatch(/immutable/);
		expect(toml).toMatch(/Fonts \(Quicksand and Nunito\) need no rule here/);
	});
});

describe('files the Netlify build leaves alone or needs left alone', () => {
	it('keeps .netlify (the tool’s folder, with the site link and the function) and build/ out of git', () => {
		const lines = read('.gitignore')
			.split('\n')
			.map((l) => l.trim());
		expect(lines).toContain('.netlify');
		expect(lines).toContain('/build');
	});

	it('does not put _headers or a redirects file in static/ (the adapter refuses them there)', () => {
		expect(existsSync(path.join(root, 'static/_headers'))).toBe(false);
		expect(existsSync(path.join(root, 'static/_redirects'))).toBe(false);
		expect(existsSync(path.join(root, '_redirects'))).toBe(false); // a redirect here would also reach the Cloudflare build
	});

	it('does not touch the service worker, the client code or the stored keys: the app is the same file for both hosts', () => {
		// the server code is the only thing that depends on the host; nothing under src/lib or src/routes pages reads DEPLOY_TARGET
		const hits = [
			'src/routes/+layout.svelte',
			'src/routes/+page.svelte',
			'static/serviceWorker.js'
		].filter((f) => /DEPLOY_TARGET|__DEPLOY|netlify/i.test(read(f)));
		expect(hits).toEqual([]);
	});
});

describe('npm run netlify:check (scripts/netlify-check.mjs)', () => {
	/** @type {Record<string, string>} what a good Netlify build leaves in a folder, by path */
	const GOOD = {
		'netlify.toml': read('netlify.toml'),
		_headers: read('_headers'),
		'build/index.html': '<!doctype html>',
		'build/calendar.html': '<!doctype html>',
		'build/settings.html': '<!doctype html>',
		'build/admin.html': '<!doctype html>',
		'build/serviceWorker.js': '//',
		'build/_headers': read('_headers'),
		'build/_app/version.json': '{}',
		'.netlify/v1/functions/sveltekit-render.mjs':
			'export const config = {"generator": "@sveltejs/adapter-netlify@7.0.1"};',
		'.netlify/v1/server/chunks/netlify.js': "const m = await import('@netlify/blobs');",
		'.netlify/v1/server/chunks/llm.js': "const providers = ['glm'];"
	};

	/**
	 * A project folder with the good files, minus `drop`, plus `extra`, checked.
	 * @param {{ drop?: string[], extra?: Record<string, string>, change?: Record<string, (t: string) => string> }} [o]
	 */
	function check({ drop = [], extra = {}, change = {} } = {}) {
		const dir = mkdtempSync(path.join(tmpdir(), 'spartan-nlcheck-'));
		try {
			const files = { ...GOOD, ...extra };
			for (const [rel, text] of Object.entries(files)) {
				if (drop.includes(rel)) continue;
				const f = path.join(dir, rel);
				mkdirSync(path.dirname(f), { recursive: true });
				writeFileSync(f, change[rel] ? change[rel](text) : text);
			}
			return checkNetlifyBuild(dir);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}

	it('passes a folder that holds a good Netlify build', () => {
		expect(check()).toEqual([]);
	});

	it('names each thing that is wrong, and nothing else', () => {
		const cases = /** @type {[string, Parameters<typeof check>[0], RegExp][]} */ ([
			['no netlify.toml', { drop: ['netlify.toml'] }, /netlify\.toml is missing/],
			[
				'the wrong build command',
				{
					change: {
						// the line itself: the first "npm run netlify:build" in the file is in a comment
						'netlify.toml': (t) =>
							t.replace('command = "npm run netlify:build"', 'command = "npm run build"')
					}
				},
				/command must be "npm run netlify:build"/
			],
			[
				'the wrong publish folder',
				{ change: { 'netlify.toml': (t) => t.replace('publish = "build"', 'publish = "dist"') } },
				/publish must be "build"/
			],
			[
				'no DEPLOY_TARGET',
				{
					change: { 'netlify.toml': (t) => t.replace('DEPLOY_TARGET = "netlify"', 'FOO = "bar"') }
				},
				/DEPLOY_TARGET = "netlify"/
			],
			['no page', { drop: ['build/calendar.html'] }, /build\/calendar\.html is missing/],
			[
				'no service worker',
				{ drop: ['build/serviceWorker.js'] },
				/build\/serviceWorker\.js is missing/
			],
			['no _headers in build', { drop: ['build/_headers'] }, /build\/_headers is missing/],
			[
				'an old _headers in build',
				{ change: { 'build/_headers': (t) => t + '/x\n  A: b\n' } },
				/build\/_headers is not the _headers of this project/
			],
			[
				'no version file (the build did not finish)',
				{ drop: ['build/_app/version.json'] },
				/did not finish/
			],
			[
				'no function',
				{ drop: ['.netlify/v1/functions/sveltekit-render.mjs'] },
				/Netlify adapter did not run/
			],
			[
				'a function from another adapter',
				{ change: { '.netlify/v1/functions/sveltekit-render.mjs': () => 'export default 1' } },
				/not written by @sveltejs\/adapter-netlify 7/
			],
			[
				'a Cloudflare import in the function',
				{ extra: { '.netlify/v1/server/chunks/x.js': "import('cloudflare:workers')" } },
				/not a Netlify build/
			],
			[
				'Gemini code in the function (a stale bundle)',
				{ extra: { '.netlify/v1/server/chunks/old.js': 'const GEMINI_API_KEY = 1' } },
				/stale bundle/
			],
			[
				'no Blobs in the function',
				{ change: { '.netlify/v1/server/chunks/netlify.js': () => 'export {}' } },
				/does not use Netlify Blobs/
			],
			[
				'the tool’s zip of an earlier deploy',
				{ extra: { '.netlify/functions/sveltekit-render.zip': 'zip' } },
				/\.netlify\/functions exists/
			]
		]);
		for (const [name, opts, expected] of cases) {
			const problems = check(opts);
			expect(problems.length, name).toBeGreaterThan(0);
			expect(problems.join('\n'), name).toMatch(expected);
		}
	});

	it('ignores comments, which may name the other host or Gemini, but not code (a /* inside a string is not a comment)', () => {
		const comment =
			'/**\n * nothing here imports cloudflare:workers; Gemini was removed\n */\nexport const a = 1;';
		expect(check({ extra: { '.netlify/v1/server/chunks/c.js': comment } })).toEqual([]);
		expect(
			check({
				extra: {
					'.netlify/v1/server/chunks/c.js': "// import('cloudflare:workers')\nexport const a = 1;"
				}
			})
		).toEqual([]);
		const hidden = "const p = ['/*'];\nimport('cloudflare:workers');\nconst q = ['*/'];";
		expect(check({ extra: { '.netlify/v1/server/chunks/c.js': hidden } }).join()).toMatch(
			/not a Netlify build/
		);
	});

	it('a "/*" inside a // comment does not hide code that comes after it (the comment ends at the line)', () => {
		const sneaky =
			'// a glob like /*\nawait import("cloudflare:workers");\n/* end */\nexport const a = 1;';
		expect(check({ extra: { '.netlify/v1/server/chunks/c.js': sneaky } }).join()).toMatch(
			/not a Netlify build/
		);
	});

	it('ignores source maps (a map quotes comments, such as the one that says Gemini was removed)', () => {
		expect(
			check({
				extra: {
					'.netlify/v1/server/chunks/llm.js.map': '{"sourcesContent":["// Gemini was removed"]}'
				}
			})
		).toEqual([]);
	});

	it('as a command: exit 0 and says nothing was uploaded, or exit 1 and says what is wrong', () => {
		const script = path.join(root, 'scripts/netlify-check.mjs');
		const empty = mkdtempSync(path.join(tmpdir(), 'spartan-nlcheck-'));
		try {
			const bad = spawnSync(process.execPath, [script, empty], { encoding: 'utf8' });
			expect(bad.status).toBe(1);
			expect(bad.stderr).toContain('Not ready for Netlify');
			expect(bad.stderr).toContain('netlify.toml is missing');
		} finally {
			rmSync(empty, { recursive: true, force: true });
		}
	});
});

describe('npm run css:check (scripts/css-check.mjs)', () => {
	const script = path.join(root, 'scripts/css-check.mjs');
	/** @param {string} css @param {string[]} [args] */
	function run(css, args = []) {
		const dir = mkdtempSync(path.join(tmpdir(), 'spartan-csscheck-'));
		try {
			mkdirSync(path.join(dir, 'a/b'), { recursive: true });
			writeFileSync(path.join(dir, 'a/b/x.css'), css);
			return spawnSync(process.execPath, [script, dir, ...args], { encoding: 'utf8' });
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}
	const pair = '.g{-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}';

	it('passes seven of each, in nested folders, and says the counts', () => {
		const r = run(pair.repeat(7));
		expect(r.status).toBe(0);
		expect(r.stdout).toContain('-webkit-backdrop-filter 7, backdrop-filter 7');
	});

	it('fails when the unprefixed one is missing from a rule (the minifier once dropped it), or the count is not the expected one', () => {
		expect(run(pair.repeat(6) + '.g{-webkit-backdrop-filter:blur(8px)}').status).toBe(1);
		expect(run(pair.repeat(6)).status).toBe(1);
		expect(run(pair.repeat(8)).status).toBe(1);
		expect(run(pair.repeat(3), ['3']).status).toBe(0);
	});
});

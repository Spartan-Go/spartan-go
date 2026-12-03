#!/usr/bin/env node
/**
 * `npm run gates`: every check the app has, for BOTH hosts, one after the other. It builds into this folder, starts
 * `vite preview` on two local ports and drives a headless Chrome; it uploads nothing and logs in to nothing.
 *
 *   npm run gates                        everything
 *   npm run gates -- --no-smokes         without the two browser smokes (no Chrome needed)
 *   npm run gates -- --only=netlify      one host's build and checks (the shared checks still run)
 *   LEGACY_HTML=/path/to/legacy-v1.4.html npm run gates   also runs the old-app parity test (git show v1.4:index.html)
 *
 * Shared:      svelte-check, prettier, eslint, the whole vitest run (the Cloudflare specs, and the Netlify specs with
 *              the Netlify host: see vite.config.js).
 * Per host:    the build, the built CSS (7 and 7), no code from the other host in the build, and the two browser smokes
 *              (scripts/clock-smoke.mjs and scripts/layout-smoke.mjs) against `vite preview` of that build.
 *              Netlify also runs `npm run netlify:check`.
 *
 * Each step's output goes to a log file (the folder is printed at the end); a failed step's last lines are shown.
 * Exit code 0 only when every step passed.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { filesMatching } from './netlify-check.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const noSmokes = args.includes('--no-smokes');
const only = args.find((a) => a.startsWith('--only='))?.slice('--only='.length);
if (only && only !== 'cloudflare' && only !== 'netlify') {
	console.error('--only= must be cloudflare or netlify');
	process.exit(2);
}
// Two preview servers and two Chromes are started on these ports; GATES_PORT / GATES_CDP move them if they are taken
// (a second copy of this script running at the same time, for example).
const PORT = Number(process.env.GATES_PORT ?? 4311);
const CDP = Number(process.env.GATES_CDP ?? 9631);
const logDir = mkdtempSync(path.join(tmpdir(), 'spartan-gates-'));
const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

/** @type {{ name: string, ok: boolean, note?: string }[]} */
const results = [];
let n = 0;

/**
 * Run a command, log its output, record pass or fail.
 * @param {string} name @param {string} cmd @param {string[]} cmdArgs @param {Record<string, string>} [env]
 */
function step(name, cmd, cmdArgs, env = {}) {
	return new Promise((resolve) => {
		const file = path.join(
			logDir,
			`${String(++n).padStart(2, '0')}-${name.replace(/[^a-z0-9]+/gi, '-')}.log`
		);
		const out = /** @type {string[]} */ ([]);
		const child = spawn(cmd, cmdArgs, {
			cwd: root,
			// a leftover DEPLOY_TARGET in the terminal must not decide which host a step builds for
			env: { ...process.env, DEPLOY_TARGET: 'cloudflare', ...env }
		});
		child.stdout.on('data', (d) => out.push(String(d)));
		child.stderr.on('data', (d) => out.push(String(d)));
		child.on('error', (e) => out.push(String(e)));
		child.on('close', (code) => {
			const text = out.join('');
			writeFileSync(file, text);
			const ok = code === 0;
			results.push({ name, ok });
			console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
			if (!ok) console.log(text.split('\n').slice(-25).join('\n'));
			resolve(ok);
		});
	});
}

/** A check that is plain code, not a command. @param {string} name @param {() => string | null} fn null = passed */
function inline(name, fn) {
	let problem;
	try {
		problem = fn();
	} catch (e) {
		problem = String(/** @type {Error} */ (e).message);
	}
	results.push({ name, ok: !problem });
	console.log(`${problem ? 'FAIL' : 'PASS'}  ${name}${problem ? '\n      ' + problem : ''}`);
}

/**
 * Serve the last build with `vite preview` and run both browser smokes against it.
 * @param {'cloudflare' | 'netlify'} target @param {number} port @param {number} cdp
 */
async function smokes(target, port, cdp) {
	if (noSmokes) {
		results.push({ name: `${target}: browser smokes`, ok: true, note: 'skipped (--no-smokes)' });
		console.log(`SKIP  ${target}: browser smokes (--no-smokes)`);
		return;
	}
	const preview = spawn(npx, ['vite', 'preview', '--port', String(port), '--strictPort'], {
		cwd: root,
		env: { ...process.env, DEPLOY_TARGET: target },
		stdio: 'ignore'
	});
	try {
		const origin = `http://localhost:${port}`;
		for (let i = 0; i < 60; i++) {
			try {
				if ((await fetch(origin + '/')).ok) break;
			} catch {
				/* not up yet */
			}
			await sleep(500);
		}
		await step(`${target}: clock smoke`, process.execPath, ['scripts/clock-smoke.mjs', origin], {
			CDP_PORT: String(cdp)
		});
		await step(`${target}: layout smoke`, process.execPath, ['scripts/layout-smoke.mjs', origin], {
			CDP_PORT: String(cdp + 1)
		});
	} finally {
		preview.kill();
	}
}

/** Nothing of the other host may be in this host's server code. @param {string} dir @param {RegExp} pattern @param {string} what */
const noneOf = (dir, pattern, what) => () => {
	if (!existsSync(dir)) return `${dir} is missing`;
	const hit = filesMatching(dir, pattern);
	return hit.length ? `${what} is in ${path.relative(root, hit[0])}` : null;
};

console.log(`gates for ${only ?? 'both hosts'}; logs in ${logDir}\n`);

await step('svelte-check (npm run check)', npm, ['run', 'check']);
await step('prettier --check', npx, ['prettier', '--check', '.']);
await step('eslint', npx, ['eslint', '.']);
await step(
	'vitest (all projects)' + (process.env.LEGACY_HTML ? ' with the old-app parity test' : ''),
	npx,
	['vitest', 'run', '--testTimeout=240000']
);

if (only !== 'netlify') {
	await step('cloudflare: build', npm, ['run', 'build']);
	await step('cloudflare: built CSS', process.execPath, [
		'scripts/css-check.mjs',
		'.svelte-kit/cloudflare'
	]);
	inline(
		'cloudflare: no Netlify code in the Worker',
		noneOf(
			path.join(root, '.svelte-kit/output/server'),
			/@netlify\/|adapter-netlify/,
			'Netlify code'
		)
	);
	await smokes('cloudflare', PORT, CDP);
}
if (only !== 'cloudflare') {
	await step('netlify: build (npm run netlify:build)', npm, ['run', 'netlify:build']);
	await step('netlify: ready to deploy (npm run netlify:check)', npm, ['run', 'netlify:check']);
	await step('netlify: built CSS', process.execPath, ['scripts/css-check.mjs', 'build']);
	inline(
		'netlify: no Cloudflare code in the function',
		noneOf(path.join(root, '.netlify/v1'), /cloudflare:workers/, 'a Cloudflare import')
	);
	await smokes('netlify', PORT + 1, CDP + 2);
}

const failed = results.filter((r) => !r.ok);
console.log(
	`\n${results.length - failed.length} of ${results.length} steps passed` +
		(failed.length ? `; failed: ${failed.map((f) => f.name).join(', ')}` : '') +
		`\nlogs: ${logDir}`
);
process.exit(failed.length ? 1 : 0);

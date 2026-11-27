#!/usr/bin/env node
/**
 * End-to-end test of the bridge in a real browser (headless Chrome over the DevTools protocol; Node 24, no packages).
 *
 *   npm run build            # once: the production build of this checkout
 *   node scripts/bridge-e2e.mjs                 # the quick run: the "new address" is `vite preview` of that build
 *   node scripts/bridge-e2e.mjs --new=pages     # the real thing: the "new address" is the build in `wrangler pages dev`
 *
 * It starts and stops everything it needs, and exits 1 when any check fails:
 *   - the bridge, built with `--allow-localhost` into a scratch folder and served by a tiny static server that does what
 *     Netlify does with _redirects and _headers, and logs every request it gets (this is the "old address");
 *   - this checkout's production build, behind a logging proxy (the "new address"), either under `vite preview`
 *     (default) or under `wrangler pages dev` (`--new=pages`): the Pages runtime itself (workerd), with the repo's own
 *     wrangler.jsonc, the page files, _headers and _routes.json of the build, a fake .dev.vars and the local D1 with
 *     migrations/0001_stats.sql applied. Pages answers an unknown path differently from `vite preview` (a "not found"
 *     status with the app's shell, a 308 for /index.html and a trailing slash, JSON for /api), and that is the point.
 *     Nothing in this mode talks to a Cloudflare account: wrangler runs from a scratch copy of the build, with no
 *     login, no token and a scratch config folder, and only `pages dev` and `d1 migrations apply --local` are ever run;
 *   - Chrome, with a fresh browser context (its own storage) for each scenario.
 * A localhost server on one port and another on a different port are different origins, which is all "old address and
 * new address" means to a browser's storage.
 *
 * Scenarios: 1 a full old profile moves; 2 a share link is forwarded unchanged; 3 the installed-app screen (320 and 390
 * wide, light and dark, screenshots); 4 empty storage and storage that throws; 5 the new address already has data;
 * 6 a forged code; 7 a garbage code; 8 the old app is replaced by the bridge on the same port; 9 JavaScript off;
 * 10 an address that is not one of the app's pages still gets its code cleaned; 11 class reminders come over honest;
 * 12 every shape of old bookmark (the four pages, file names, a trailing slash, made-up paths, /api, double slashes, with
 * and without a query, a moved code and a share link) ends on a booted app with the code applied and a clean address bar
 * and history.
 *
 * Environment (all optional):
 *   BRIDGE_E2E_PORT   first of seven ports (default 4531: the new address, its preview or Pages runtime, the old address,
 *                     the old app, two for a tab that cannot leave, and wrangler's inspector with --new=pages)
 *   CDP_PORT          Chrome's DevTools port (default 9931)
 *   CHROME            path to Chrome
 *   SHOTS_DIR         where the screenshots go (default: a temp folder, printed at the end)
 *   OLD_APP_DIR       a project folder holding a BUILT copy of the previous release (main), for scenario 8. Without
 *                     it, scenario 8 uses this checkout's own build as the "old app": the same service worker file.
 * Flags: --new=pages (see above), --build (run the production build first), --only 1,3 (some scenarios), --keep-shots.
 */
import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import {
	cpSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	openSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBridge } from './build-bridge.mjs';
import { destination, encodeCode } from '../bridge/carry.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = Number(process.env.BRIDGE_E2E_PORT || 4531);
const NEW_PORT = P;
const PREVIEW_PORT = P + 1;
const OLD_PORT = P + 2;
const APP_PORT = P + 3;
const HOLD_NEW_PORT = P + 4; // the "new address" of a bridge whose page is held in place (nothing listens there)
const HOLD_OLD_PORT = P + 5; // a bridge that points at it
const INSPECTOR_PORT = P + 6; // wrangler's inspector, with --new=pages only
const CDP = Number(process.env.CDP_PORT || 9931);
const NEW = `http://localhost:${NEW_PORT}`;
const OLD = `http://localhost:${OLD_PORT}`;
const HOLD_NEW = `http://localhost:${HOLD_NEW_PORT}`;
const HOLD_OLD = `http://localhost:${HOLD_OLD_PORT}`;
const CHROME =
	process.env.CHROME ||
	[
		'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
		'/usr/bin/google-chrome',
		'/usr/bin/chromium'
	].find(existsSync);
if (!CHROME) throw new Error('No Chrome found: set CHROME=/path/to/chrome');

const args = process.argv.slice(2);
const onlyArg =
	args.find((a) => a.startsWith('--only=')) ??
	(args.includes('--only') ? '--only=' + args[args.indexOf('--only') + 1] : '');
const wanted = onlyArg ? new Set(onlyArg.slice(7).split(',')) : null;
/** What the "new address" runs on: `vite preview` (the quick default) or the Pages runtime (`wrangler pages dev`). */
const newArg =
	args.find((a) => a.startsWith('--new=')) ??
	(args.includes('--new') ? '--new=' + args[args.indexOf('--new') + 1] : '--new=preview');
const NEW_MODE = newArg.slice(6);
if (NEW_MODE !== 'preview' && NEW_MODE !== 'pages')
	throw new Error(`--new must be "preview" or "pages", not ${JSON.stringify(NEW_MODE)}`);
const PAGES = NEW_MODE === 'pages';
/** Whether scenario `n` (or one lettered part of it, such as 3c) was asked for. @param {string} n */
const want_ = (n) =>
	!wanted ||
	[...wanted].some(
		(w) =>
			w === n ||
			(w.startsWith(n) && /^[a-z]/.test(w.slice(n.length))) ||
			(n.startsWith(w) && /^[a-z]/.test(n.slice(w.length)))
	);
const SHOTS = process.env.SHOTS_DIR || mkdtempSync(path.join(tmpdir(), 'bridge-shots-'));
mkdirSync(SHOTS, { recursive: true });

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
/** Wait until a condition of this script (not of a page) holds, at most `ms`; says whether it did. @param {() => boolean} fn @param {number} [ms] */
async function until(fn, ms = 10000) {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		if (fn()) return true;
		await sleep(100);
	}
	return fn();
}
let passed = 0;
let failed = 0;
/** @param {string} name @param {boolean} pass @param {string} [detail] */
function check(name, pass, detail = '') {
	if (pass) passed++;
	else failed++;
	console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${!pass && detail ? '\n        ' + detail : ''}`);
}

// ---- What a student has. Every value is made up; the "key" is not a real one.
const SECRET = 'fake-owner-key-DO-NOT-USE-0123456789';
const NAMES = {
	PERIOD_1: 'Xylophone Theory 4',
	PERIOD_2: 'Quasar Dynamics',
	PERIOD_3: 'Español Avanzado'
};
const META = {
	PERIOD_1: { room: 'Q42', teacher: 'Ms. Quillfeather' },
	PERIOD_2: { room: 'Zeta9', teacher: 'Mr. Brambleton' }
};
const SETTINGS = {
	grade: 'middleSchool',
	showP0: true,
	h24: true,
	appearance: 'dark',
	lunchSlot: 'early',
	nav: 'side',
	accent: 'teal',
	notify: false,
	notifyMin: '10',
	shareStats: false,
	shareClasses: false
};
const WALLPAPER =
	'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD' + 'FAKEWALLPAPERBYTES'.repeat(20);
const LIVE = JSON.stringify({ grade: 'middleSchool', events: [{ title: 'FORGED-EVENT-IN-FEED' }] });
const FULL_OLD = {
	'spartan.settings': JSON.stringify(SETTINGS),
	'spartan.names': JSON.stringify(NAMES),
	'spartan.meta': JSON.stringify(META),
	'spartan.wallpaper': WALLPAPER,
	'spartan.live': LIVE,
	'spartan.seen': '2.1',
	'spartan.stats': JSON.stringify({ last: '2026-01-01', first: true, classesSent: true }),
	'spartan.brief.2026-11-24': JSON.stringify({ text: 'OLD-BRIEFING-TEXT' }),
	'spartan.adminKey': SECRET
};
const MARKERS = [
	'Xylophone',
	'Quasar',
	'Avanzado',
	'Quillfeather',
	'Brambleton',
	'Q42',
	'Zeta9',
	SECRET,
	'FAKEWALLPAPER',
	'FORGED-EVENT'
];

// ---- Servers
/** Every request that reached either server. @type {{ server: string, method: string, url: string, referer: string, cookie: string, hasBody: boolean }[]} */
const requestLog = [];

/** @param {string} dist the built bridge */
function parseHeaders(dist) {
	/** @type {{ path: string, headers: Record<string, string> }[]} */
	const rules = [];
	const raw = readFileSync(path.join(dist, '_headers'), 'utf8');
	for (const line of raw.split('\n')) {
		if (!line.trim()) continue;
		if (/^\S/.test(line)) rules.push({ path: line.trim(), headers: {} });
		else {
			const i = line.indexOf(':');
			rules[rules.length - 1].headers[line.slice(0, i).trim().toLowerCase()] = line
				.slice(i + 1)
				.trim();
		}
	}
	return rules;
}

const TYPES = /** @type {Record<string, string>} */ ({
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.json': 'application/json',
	'.svg': 'image/svg+xml',
	'.txt': 'text/plain; charset=utf-8'
});

/**
 * What Netlify does with the bridge: a file that exists is served as it is, anything else gets /index.html with a 200
 * (`/* /index.html 200`), and the _headers rules apply.
 * `transform` may change the page on its way out (only the screens that need a tab that stays put use it).
 * @param {string} dist @param {number} port @param {string} label
 */
function startBridgeServer(dist, port, label, transform = (/** @type {string} */ body) => body) {
	const rules = parseHeaders(dist);
	const server = http.createServer((req, res) => {
		requestLog.push({
			server: label,
			method: String(req.method),
			url: String(req.url),
			referer: String(req.headers.referer ?? ''),
			cookie: String(req.headers.cookie ?? ''),
			hasBody: false
		});
		const url = new URL(String(req.url), 'http://x');
		const pathname = decodeURIComponent(url.pathname);
		let file = path.join(dist, pathname);
		if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile())
			file = path.join(dist, 'index.html');
		const headers = /** @type {Record<string, string>} */ ({
			'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream'
		});
		for (const r of rules) {
			const hit = r.path.endsWith('/*')
				? pathname.startsWith(r.path.slice(0, -1))
				: r.path === pathname;
			if (hit || (r.path === '/index.html' && file.endsWith('index.html')))
				Object.assign(headers, r.headers);
		}
		res.writeHead(200, headers);
		res.end(
			file.endsWith('index.html') ? transform(readFileSync(file, 'utf8')) : readFileSync(file)
		);
	});
	return listen(server, port);
}

/**
 * The "new address": the server of this build (vite preview, or wrangler pages dev), behind a proxy that logs every
 * request. `keepHost` passes the browser's own Host header on (Pages builds the address of a redirect from it, so the
 * redirect must name the proxy's port, not the server behind it).
 * @param {number} upstream @param {number} port @param {string} label @param {boolean} [keepHost]
 */
function startProxy(upstream, port, label, keepHost = false) {
	const server = http.createServer((req, res) => {
		requestLog.push({
			server: label,
			method: String(req.method),
			url: String(req.url),
			referer: String(req.headers.referer ?? ''),
			cookie: String(req.headers.cookie ?? ''),
			hasBody: req.method === 'POST'
		});
		const up = http.request(
			{
				host: '127.0.0.1',
				port: upstream,
				path: req.url,
				method: req.method,
				headers: keepHost ? { ...req.headers } : { ...req.headers, host: `127.0.0.1:${upstream}` }
			},
			(r) => {
				res.writeHead(r.statusCode ?? 502, r.headers);
				r.pipe(res);
			}
		);
		up.on('error', () => {
			res.writeHead(502);
			res.end();
		});
		req.pipe(up);
	});
	return listen(server, port);
}

/** @param {http.Server} server @param {number} port @returns {Promise<http.Server>} */
async function listen(server, port) {
	for (let i = 0; i < 40; i++) {
		try {
			await new Promise((res, rej) => {
				server.once('error', rej);
				server.listen(port, () => {
					server.off('error', rej);
					res(0);
				});
			});
			return server;
		} catch (e) {
			if (/** @type {any} */ (e).code !== 'EADDRINUSE') throw e;
			await sleep(250); // the process that had the port is still letting go of it
		}
	}
	throw new Error('port ' + port + ' stays busy');
}
/** @param {http.Server | null} server */
function stop(server) {
	return new Promise((res) => {
		if (!server) return res(0);
		server.closeAllConnections?.();
		server.close(() => res(0));
	});
}

/** @type {import('node:child_process').ChildProcess[]} */
const children = [];
/** @param {string} cwd @param {number} port */
function startPreview(cwd, port) {
	const p = spawn(
		process.execPath,
		[
			path.join(cwd, 'node_modules/vite/bin/vite.js'),
			'preview',
			'--port',
			String(port),
			'--strictPort',
			'--host',
			'127.0.0.1'
		],
		{ cwd, stdio: 'ignore' }
	);
	children.push(p);
	return p;
}
/** @param {import('node:child_process').ChildProcess} p */
async function killAndWait(p) {
	if (p.exitCode === null) {
		const done = new Promise((res) => p.once('exit', res));
		p.kill();
		await Promise.race([done, sleep(5000)]);
	}
	children.splice(children.indexOf(p), 1);
	await sleep(300);
}
/** @param {number} port */
async function waitForHttp(port) {
	for (let i = 0; i < 240; i++) {
		try {
			const r = await fetch(`http://127.0.0.1:${port}/robots.txt`);
			if (r.status < 500) return;
		} catch {
			/* not up yet */
		}
		await sleep(500);
	}
	throw new Error('preview on port ' + port + ' never answered');
}

// ---- The Pages runtime (--new=pages)
/** @type {import('node:child_process').ChildProcess | null} */
let pagesProc = null;
/** @type {string} */ let pagesLog = '';

/**
 * What wrangler may see: no Cloudflare account, token or login, and a scratch config folder, so nothing here can reach
 * (or read) the owner's account. Only the local emulator is ever used.
 * @param {string} dir the scratch folder
 */
function wranglerEnv(dir) {
	const env = { ...process.env };
	for (const k of Object.keys(env))
		if (/^(CLOUDFLARE_|CF_API|CF_ACCOUNT|WRANGLER_API)/i.test(k)) delete env[k];
	return {
		...env,
		XDG_CONFIG_HOME: path.join(dir, 'xdg'),
		WRANGLER_LOG_PATH: path.join(dir, 'wrangler-logs'),
		WRANGLER_SEND_METRICS: 'false',
		CI: '1'
	};
}

/**
 * A scratch project that is what `npm run cf:dev` serves: the repo's own wrangler.jsonc and migrations/, and the build
 * (`.svelte-kit/cloudflare`: the page files, _headers, _routes.json and the Worker entry, which imports
 * `.svelte-kit/cloudflare-tmp/server.js` and the server code in `.svelte-kit/output/server`). A copy, so the repo's own
 * folder never gets a .dev.vars or a .wrangler, and an owner's real .dev.vars is never read.
 * @param {string} dir
 */
function makePagesProject(dir) {
	const built = ['cloudflare', 'cloudflare-tmp', 'output/server'].map((r) =>
		path.join(ROOT, '.svelte-kit', r)
	);
	for (const b of built)
		if (!existsSync(b))
			throw new Error(`${b} is missing: run npm run build first (or pass --build)`);
	mkdirSync(path.join(dir, '.svelte-kit/output'), { recursive: true });
	copyFileSync(path.join(ROOT, 'wrangler.jsonc'), path.join(dir, 'wrangler.jsonc'));
	cpSync(path.join(ROOT, 'migrations'), path.join(dir, 'migrations'), { recursive: true });
	for (const b of built) cpSync(b, path.join(dir, path.relative(ROOT, b)), { recursive: true });
	// Made-up values. STATS_ENABLED is absent, so counting stays off, as it is in a fresh deploy.
	writeFileSync(path.join(dir, '.dev.vars'), 'STATS_KEY=fake-e2e-dashboard-key-0123456789\n');
}

/** Make the local D1 table, as `npm run cf:db:local` does, and start `wrangler pages dev` on `port`. @param {string} dir @param {number} port */
async function startPages(dir, port) {
	const wrangler = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
	if (!existsSync(wrangler)) throw new Error('wrangler is not installed: run npm ci');
	makePagesProject(dir);
	const env = wranglerEnv(dir);
	const state = path.join(dir, 'state');
	const migrate = spawnSync(
		process.execPath,
		[wrangler, 'd1', 'migrations', 'apply', 'STATS_DB', '--local', '--persist-to', state],
		{ cwd: dir, env, encoding: 'utf8' }
	);
	if (migrate.status !== 0)
		throw new Error(
			'the local D1 migration failed:\n' + (migrate.stdout + migrate.stderr).slice(-1500)
		);
	pagesLog = path.join(dir, 'pages-dev.log');
	const log = openSync(pagesLog, 'w');
	// Its own process group, so the whole tree (wrangler and workerd) can be stopped together.
	pagesProc = spawn(
		process.execPath,
		[
			wrangler,
			'pages',
			'dev',
			'--port',
			String(port),
			'--inspector-port',
			String(INSPECTOR_PORT),
			'--persist-to',
			state
		],
		{ cwd: dir, env, stdio: ['ignore', log, log], detached: true }
	);
	for (let i = 0; i < 240; i++) {
		if (pagesProc.exitCode !== null)
			throw new Error(
				'wrangler pages dev stopped early:\n' + readFileSync(pagesLog, 'utf8').slice(-1500)
			);
		try {
			const r = await fetch(`http://127.0.0.1:${port}/robots.txt`);
			if (r.status < 500) return;
		} catch {
			/* not up yet */
		}
		await sleep(500);
	}
	throw new Error('wrangler pages dev never answered on port ' + port);
}

/** Stop wrangler and workerd (the whole group), and wait for the port to be free. */
async function stopPages() {
	const proc = pagesProc;
	pagesProc = null;
	if (!proc || proc.pid === undefined) return;
	for (const signal of /** @type {const} */ (['SIGTERM', 'SIGKILL'])) {
		try {
			process.kill(-proc.pid, signal);
		} catch {
			return; // the group is already gone
		}
		for (let i = 0; i < 10; i++) {
			await sleep(300);
			try {
				process.kill(-proc.pid, 0);
			} catch {
				return;
			}
		}
	}
}
// A script that is stopped from outside (Ctrl-C, a kill) must not leave wrangler, workerd, Chrome or a preview server behind.
for (const sig of /** @type {const} */ (['SIGINT', 'SIGTERM'])) {
	process.on(sig, () => {
		if (pagesProc?.pid !== undefined) {
			try {
				process.kill(-pagesProc.pid, 'SIGKILL');
			} catch {
				/* gone */
			}
		}
		chrome?.kill('SIGKILL');
		for (const c of children) c.kill('SIGKILL');
		process.exit(130);
	});
}

// ---- Chrome and the protocol (the same plumbing as scripts/layout-smoke.mjs)
const profile = mkdtempSync(path.join(tmpdir(), 'bridge-e2e-'));
/** @type {import('node:child_process').ChildProcess | null} */
let chrome = null;
/** @type {WebSocket} */ let sock;
let msgId = 0;
const pending = new Map();
/** @type {((m: any) => void)[]} */ const listeners = [];

async function connect() {
	chrome = spawn(
		CHROME,
		[
			'--headless=new',
			`--remote-debugging-port=${CDP}`,
			`--user-data-dir=${profile}`,
			'--no-first-run',
			'--no-default-browser-check',
			'--disable-background-timer-throttling',
			'--disable-renderer-backgrounding',
			'--hide-scrollbars',
			'about:blank'
		],
		{ stdio: 'ignore' }
	);
	for (let i = 0; i < 120; i++) {
		try {
			const j = await (await fetch(`http://127.0.0.1:${CDP}/json/version`)).json();
			sock = new WebSocket(j.webSocketDebuggerUrl);
			await new Promise((res, rej) => {
				sock.onopen = res;
				sock.onerror = rej;
			});
			sock.onmessage = (m) => {
				const msg = JSON.parse(m.data);
				if (msg.id && pending.has(msg.id)) {
					const p = pending.get(msg.id);
					pending.delete(msg.id);
					msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result);
				} else if (msg.method) for (const l of listeners) l(msg);
			};
			return;
		} catch {
			await sleep(500);
		}
	}
	throw new Error('Chrome did not start');
}
/** @param {string} method @param {object} [params] @param {string} [sessionId] */
const send = (method, params = {}, sessionId) =>
	new Promise((res, rej) => {
		const id = ++msgId;
		const t = setTimeout(
			() => (pending.delete(id), rej(new Error('CDP timeout: ' + method))),
			90000
		);
		pending.set(id, {
			res: (/** @type {any} */ v) => (clearTimeout(t), res(v)),
			rej: (/** @type {any} */ e) => (clearTimeout(t), rej(e))
		});
		sock.send(JSON.stringify({ id, method, params, sessionId }));
	});

/** Page errors of the scenario that is running: uncaught exceptions, console errors, and the bridge's own failed loads. @type {string[]} */
let pageErrors = [];

/**
 * A page in a browser context.
 * @typedef {{ width?: number, height?: number, scheme?: 'light' | 'dark', media?: { name: string, value: string }[], init?: string[], noScript?: boolean, standalone?: boolean }} PageOptions
 */
/** @param {string} contextId @param {PageOptions} [o] */
async function openPage(contextId, o = {}) {
	const {
		width = 390,
		height = 844,
		scheme = 'light',
		media = [],
		noScript = false,
		standalone = false
	} = o;
	let init = o.init ?? [];
	const { targetId } = await send('Target.createTarget', {
		url: 'about:blank',
		browserContextId: contextId
	});
	const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
	/** @type {string[]} */ const requested = [];
	listeners.push((m) => {
		if (m.sessionId !== sessionId) return;
		if (m.method === 'Runtime.exceptionThrown')
			pageErrors.push(
				'exception: ' +
					String(
						m.params?.exceptionDetails?.exception?.description ?? m.params?.exceptionDetails?.text
					).slice(0, 200)
			);
		if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error')
			pageErrors.push(
				'console.error: ' +
					String(m.params.args?.map((a) => a.value ?? a.description).join(' ')).slice(0, 200)
			);
		// A security or script error from the browser (a blocked inline script, a policy violation) is an error. A
		// failed load of the app's own /api calls is not: the preview has no server for them.
		if (m.method === 'Log.entryAdded' && m.params?.entry?.level === 'error') {
			const e = m.params.entry;
			if (e.source !== 'network' || String(e.url ?? '').startsWith(OLD))
				pageErrors.push(`log(${e.source}): ${String(e.text).slice(0, 160)} ${e.url ?? ''}`);
		}
		if (m.method === 'Network.requestWillBeSent') requested.push(m.params.request.url);
	});
	const s = (/** @type {string} */ method, /** @type {object} */ params) =>
		send(method, params, sessionId);
	await s('Page.enable');
	await s('Runtime.enable');
	await s('Log.enable');
	await s('Network.enable');
	await s('Network.setCacheDisabled', { cacheDisabled: true });
	await s('Emulation.setDeviceMetricsOverride', {
		width,
		height,
		deviceScaleFactor: 2,
		mobile: width < 700
	});
	await s('Emulation.setFocusEmulationEnabled', { enabled: true });
	await s('Emulation.setEmulatedMedia', {
		media: 'screen',
		features: [{ name: 'prefers-color-scheme', value: scheme }, ...media]
	});
	if (standalone) {
		// Ask Chrome for the display mode the way the protocol allows. Chrome 158 ignores a display-mode override (the
		// query still answers false: the first check of scenario 3 prints what it said), so the page's own question is
		// answered here as an installed app would: `matchMedia('(display-mode: standalone)').matches` is true.
		await s('Emulation.setEmulatedMedia', {
			media: 'screen',
			features: [
				{ name: 'prefers-color-scheme', value: scheme },
				{ name: 'display-mode', value: 'standalone' }
			]
		});
		init = [
			`(() => { const real = window.matchMedia.bind(window); window.matchMedia = (q) => { const m = real(q); if (/display-mode\\s*:\\s*standalone/.test(String(q))) Object.defineProperty(m, 'matches', { get: () => true }); return m; }; })();`,
			...init
		];
	}
	if (noScript) await s('Emulation.setScriptExecutionDisabled', { value: true });
	for (const source of init) await s('Page.addScriptToEvaluateOnNewDocument', { source });
	const page = {
		targetId,
		sessionId,
		requested,
		s,
		/** @param {string} expr */
		async eval(expr) {
			const r = await s('Runtime.evaluate', {
				expression: expr,
				awaitPromise: true,
				returnByValue: true
			});
			if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500));
			return r.result.value;
		},
		/** @param {string} url */
		async goto(url) {
			const loaded = new Promise((res) => {
				const l = (/** @type {any} */ m) => {
					if (m.sessionId === sessionId && m.method === 'Page.loadEventFired') {
						listeners.splice(listeners.indexOf(l), 1);
						res(0);
					}
				};
				listeners.push(l);
			});
			await s('Page.navigate', { url });
			await Promise.race([loaded, sleep(30000)]);
		},
		/** Wait until the expression is truthy (errors while a page is changing count as "not yet"). @param {string} expr @param {number} [ms] */
		async waitFor(expr, ms = 30000) {
			const end = Date.now() + ms;
			while (Date.now() < end) {
				try {
					if (await page.eval(expr)) return true;
				} catch {
					/* the page is changing */
				}
				await sleep(150);
			}
			return false;
		},
		/** The address bar. */
		async url() {
			const { targetInfos } = await send('Target.getTargets');
			return /** @type {string} */ (
				targetInfos.find((/** @type {any} */ t) => t.targetId === targetId)?.url ?? ''
			);
		},
		/** The addresses in this tab's history. */
		async history() {
			const h = await s('Page.getNavigationHistory');
			return /** @type {string[]} */ (h.entries.map((/** @type {any} */ e) => e.url));
		},
		/** @param {string} file */
		async shot(file) {
			const r = await s('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
			writeFileSync(file, Buffer.from(r.data, 'base64'));
			return file;
		},
		/** A real mouse click on an element. @param {string} selector */
		async click(selector) {
			const r = await page.eval(
				`(() => { const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`
			);
			for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
				await s('Input.dispatchMouseEvent', {
					type,
					x: r.x,
					y: r.y,
					button: 'left',
					clickCount: 1
				});
		},
		async close() {
			await send('Target.closeTarget', { targetId }).catch(() => {});
		}
	};
	return page;
}

/** A browser context of its own: its own storage, caches and workers. */
async function newContext() {
	const { browserContextId } = await send('Target.createBrowserContext');
	return {
		id: browserContextId,
		/** @param {PageOptions} [o] */
		page: (o) => openPage(browserContextId, o),
		/** @param {string} origin */
		async allowClipboard(origin) {
			await send('Browser.grantPermissions', {
				origin,
				permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'],
				browserContextId
			});
		},
		async close() {
			await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
		}
	};
}

/** Put values in an origin's storage (a plain file on that origin: no app code runs). @param {Awaited<ReturnType<typeof openPage>>} page @param {string} origin @param {Record<string, string>} data */
async function seed(page, origin, data) {
	await page.goto(origin + '/robots.txt');
	await page.eval(
		`(() => { localStorage.clear(); for (const [k, v] of Object.entries(${JSON.stringify(data)})) localStorage.setItem(k, v); return true; })()`
	);
}
/** Everything in an origin's storage. @param {Awaited<ReturnType<typeof openPage>>} page */
const dump = (page) =>
	page.eval(
		`(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; })()`
	);

/** The new app has started and has finished moving things around the address bar. @param {Awaited<ReturnType<typeof openPage>>} page @param {string} [origin] */
const appReady = (page, origin = NEW) =>
	page.waitFor(
		`location.origin === ${JSON.stringify(origin)} && !!document.querySelector('.site-header') && location.hash === ''`
	);

const parseJson = (/** @type {string | undefined} */ v) => {
	try {
		return JSON.parse(v ?? 'null');
	} catch {
		return null;
	}
};

/** The code of an address the way the app and the bridge make it. @param {object} payload */
const codeOf = (payload) => encodeURIComponent(encodeCode(payload));

/** Requests that mention anything private. @param {string[]} extra */
function leaks(extra = []) {
	const bad = [];
	for (const r of requestLog) {
		const text = decodeURIComponent(r.url + ' ' + r.referer + ' ' + r.cookie).toLowerCase();
		for (const needle of ['moved=', 'moved%3d', ...MARKERS, ...extra].map((x) => x.toLowerCase()))
			if (text.includes(needle) || (r.url + r.referer).toLowerCase().includes(needle))
				bad.push(`${r.server} ${r.method} ${r.url.slice(0, 80)} (${needle})`);
	}
	return bad;
}

// ---- The scenarios
/** @type {string} */ let distDir;
/** @type {string} */ let scratch;
/** @type {http.Server | null} */ let oldServer = null;
/** @type {http.Server | null} */ let newServer = null;
/** @type {http.Server | null} */ let holdOld = null;

/** The address a student is sent to from the old address, as the page builds it. @param {string} pathAndQuery @param {Record<string, string>} data */
function expectedDestination(pathAndQuery, data, origin = NEW) {
	const u = new URL(pathAndQuery, OLD);
	return destination(origin, u, { getItem: (/** @type {string} */ k) => data[k] ?? null });
}

async function scenario1() {
	console.log('\n1. A profile with full old data moves, and only what it should');
	const ctx = await newContext();
	const page = await ctx.page();
	await seed(page, OLD, FULL_OLD);
	const before = await dump(page);
	requestLog.length = 0;
	await page.goto(OLD + '/calendar?x=1');
	check('1: ends on the new address, on the same page', await appReady(page), await page.url());
	const href = await page.eval('location.href');
	const url = new URL(href);
	check(
		'1: the path survived (the app tidies a query off the address, as it always did)',
		url.pathname === '/calendar',
		href
	);
	const hits = requestLog.filter((r) => r.server === 'new' && r.url.startsWith('/calendar'));
	check(
		'1: the old address sent the new one /calendar?x=1 (path and query kept)',
		hits.some((r) => r.url === '/calendar?x=1'),
		JSON.stringify(hits.map((r) => r.url))
	);

	const now = await dump(page);
	const settings = parseJson(now['spartan.settings']);
	check(
		'1: settings arrived (grade, appearance, nav, accent, lunch, 24h, period 0, reminder lead)',
		settings?.grade === 'middleSchool' &&
			settings?.appearance === 'dark' &&
			settings?.nav === 'side' &&
			settings?.accent === 'teal' &&
			settings?.lunchSlot === 'early' &&
			settings?.h24 === true &&
			settings?.showP0 === true &&
			settings?.notifyMin === '10',
		JSON.stringify(settings)
	);
	check(
		'1: class names and rooms/teachers arrived exactly',
		JSON.stringify(parseJson(now['spartan.names'])) === JSON.stringify(NAMES) &&
			JSON.stringify(parseJson(now['spartan.meta'])) === JSON.stringify(META)
	);
	check(
		'1: counting off and class sharing off stayed off (not reset to the default on)',
		settings?.shareStats === false && settings?.shareClasses === false,
		JSON.stringify(settings)
	);
	check('1: no wallpaper at the new address', !('spartan.wallpaper' in now));
	check(
		'1: no owner key at the new address, in any key',
		!Object.values(now).join('').includes(SECRET) && !('spartan.adminKey' in now)
	);
	check(
		'1: the cached calendar was not carried (the new address has none, or its own)',
		!('spartan.live' in now) || !String(now['spartan.live']).includes('FORGED-EVENT')
	);
	check(
		'1: the usage record, the briefing cache and the old "seen" record were not carried',
		!String(now['spartan.stats'] ?? '').includes('2026-01-01') &&
			!Object.keys(now).some((k) => k === 'spartan.brief.2026-11-24') &&
			now['spartan.seen'] !== '2.1'
	);
	const dark = await page.eval(
		`document.documentElement.dataset.theme + '|' + document.documentElement.dataset.nav + '|' + document.documentElement.dataset.accent`
	);
	check(
		'1: and the app is actually showing them (dark, side nav, teal) on this very load',
		dark === 'dark|side|teal',
		dark
	);

	check(
		'1: the "#moved=" is gone from the address bar',
		!href.includes('moved') && url.hash === '',
		href
	);
	const hist = await page.history();
	check(
		'1: and from every entry of the history',
		hist.every((u) => !u.includes('moved')),
		JSON.stringify(hist)
	);
	// robots.txt is where this test saved the data; the bridge's own page must not be there
	check(
		'1: the old page left no history entry of its own (replaced, not pushed)',
		!hist.some((u) => u.startsWith(OLD) && !u.endsWith('/robots.txt')),
		JSON.stringify(hist)
	);
	const toast = await page.waitFor(
		`(() => { const t = document.querySelector('.toast'); return !!t && !t.hidden && t.textContent.includes('Your settings came over from the old address.'); })()`,
		8000
	);
	check('1: the student is told: "Your settings came over from the old address."', toast);

	const bad = leaks();
	check(
		'1: neither server ever saw "moved=", a class name, a room, a teacher or the key (requests and referrers)',
		bad.length === 0,
		bad.join('\n        ')
	);
	const cookies = requestLog.filter((r) => r.cookie !== '');
	check(
		'1: no request carried a cookie, and the bridge set none',
		cookies.length === 0 && (await page.eval('document.cookie')) === '',
		JSON.stringify(cookies.slice(0, 2))
	);
	const thirdParty = page.requested.filter(
		(u) =>
			!u.startsWith(OLD) && !u.startsWith(NEW) && !u.startsWith('data:') && !u.startsWith('blob:')
	);
	check(
		'1: nothing was requested from any third party',
		thirdParty.length === 0,
		thirdParty.join(' ')
	);

	// The bridge never wrote to or deleted anything at the old address.
	await page.goto(OLD + '/robots.txt');
	const after = await dump(page);
	check(
		'1: the old address still holds exactly what it held (nothing written, nothing deleted)',
		JSON.stringify(after) === JSON.stringify(before)
	);
	check('1: no page errors', pageErrors.length === 0, pageErrors.join(' | '));
	await ctx.close();
}

async function scenario2() {
	console.log('\n2. A share link on the old address is forwarded unchanged');
	/** @param {string} label @param {string} pathAndQuery @param {string} expectUrl what the new address must have been asked for */
	async function run(label, pathAndQuery, expectUrl) {
		const ctx = await newContext();
		const page = await ctx.page();
		await seed(page, OLD, FULL_OLD); // the student's own data must NOT travel with someone else's link
		requestLog.length = 0;
		await page.goto(OLD + pathAndQuery);
		check(
			`2 ${label}: ends on the new address and the app applied the share`,
			await appReady(page),
			await page.url()
		);
		const now = await dump(page);
		const settings = parseJson(now['spartan.settings']);
		const names = parseJson(now['spartan.names']);
		check(
			`2 ${label}: the share's settings and class name are applied`,
			settings?.accent === 'pink' && settings?.nav === 'top' && names?.PERIOD_1 === 'Shared Class',
			JSON.stringify({ settings, names })
		);
		check(
			`2 ${label}: nothing of the student's own data came along (old names, rooms, grade, privacy choices)`,
			Object.keys(names ?? {}).length === 1 &&
				Object.keys(parseJson(now['spartan.meta']) ?? {}).length === 0 &&
				settings?.grade === 'highSchool' &&
				settings?.shareStats === true,
			JSON.stringify(now).slice(0, 300)
		);
		const sent = requestLog.some((r) => r.server === 'new' && r.url === expectUrl);
		check(
			`2 ${label}: the new address was asked for exactly the link's path and query`,
			sent,
			JSON.stringify(
				requestLog
					.filter((r) => r.server === 'new')
					.map((r) => r.url)
					.slice(0, 4)
			)
		);
		check(
			`2 ${label}: none of the student's own data is in any request`,
			leaks().length === 0,
			leaks().join(' | ')
		);
		const hist = await page.history();
		check(
			`2 ${label}: no old-address history entry`,
			!hist.some((u) => u.startsWith(OLD) && !u.endsWith('/robots.txt')),
			JSON.stringify(hist)
		);
		await ctx.close();
	}
	const shared = { s: { accent: 'pink', nav: 'top' }, n: { PERIOD_1: 'Shared Class' }, m: {} };
	const code = encodeURIComponent(encodeCode(shared));
	await run('#import=', `/#import=${code}`, '/');
	// A link made before 2.2 keeps the raw code after a "?" (the "+" arrives as a space in the oldest ones).
	await run('?import=', `/?import=${code}`, `/?import=${code}`);
	await run('#import= on /settings', `/settings#import=${code}`, '/settings');
	// Only the app's own pages keep their path (one trailing slash is tolerated); everything else is sent to "/", with the
	// query. The new address is never asked for the old path (it may answer "not found", or send the browser elsewhere).
	await run('#import= on /calendar/', `/calendar/#import=${code}`, '/calendar');
	await run('#import= on /index.html', `/index.html#import=${code}`, '/');
	await run('?import= on a path that is not a page', `/a/b?import=${code}`, `/?import=${code}`);
	await run('#import= on a double-slash path', `//evil.example#import=${code}`, '/');
	await run(
		'#import= on an /api path, with its query',
		`/api/calendar?x=1#import=${code}`,
		'/?x=1'
	);
}

/** The contrast of the screen's text, measured in the browser. */
const CONTRAST = `(() => {
	const num = (c) => (c.match(/[\\d.]+/g) || []).map(Number);
	const over = (fg, bg) => { const a = fg[3] ?? 1; return [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a)); };
	const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
	const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
	const card = num(getComputedStyle(document.querySelector('#moved')).backgroundColor);
	const out = {};
	for (const [name, sel] of [['title', '#moved h1'], ['lead', '#moved .lead'], ['hint', '#moved .how .hint'], ['row', '#moved .how strong'], ['fine', '#moved .fine']]) {
		const el = document.querySelector(sel);
		out[name] = ratio(over(num(getComputedStyle(el).color), card), card);
	}
	const p = document.querySelector('#open'); const ps = getComputedStyle(p);
	out.primary = ratio(num(ps.color), num(ps.backgroundColor));
	const b = document.querySelector('#copy'); const bs = getComputedStyle(b);
	const tint = over(num(bs.backgroundColor), card);
	out.secondary = ratio(over(num(bs.color), tint), tint);
	return out;
})()`;

async function scenario3() {
	console.log('\n3. The installed app: the screen, no redirect, the link, the copy');
	const data = {
		'spartan.settings': JSON.stringify(SETTINGS),
		'spartan.names': JSON.stringify(NAMES),
		'spartan.meta': JSON.stringify(META),
		'spartan.adminKey': SECRET
	};
	const want = expectedDestination('/calendar?x=1', data);
	for (const [width, height] of want_('3a')
		? [
				[320, 640],
				[390, 844]
			]
		: []) {
		for (const scheme of /** @type {const} */ (['light', 'dark'])) {
			const tag = `${width}-${scheme}`;
			const ctx = await newContext();
			await ctx.allowClipboard(OLD);
			const page = await ctx.page({
				width,
				height,
				scheme,
				standalone: true
			});
			await seed(page, OLD, data);
			requestLog.length = 0;
			await page.goto(OLD + '/calendar?x=1');
			const shown = await page.waitFor(`!document.querySelector('#moved').hidden`, 8000);
			await sleep(2200); // longer than the fallback's delay and any redirect
			check(
				`3 ${tag}: display-mode standalone shows the screen`,
				shown && (await page.eval(`matchMedia('(display-mode: standalone)').matches`))
			);
			check(
				`3 ${tag}: no redirect: still on the old address`,
				(await page.url()).startsWith(OLD + '/calendar?x=1'),
				await page.url()
			);
			check(
				`3 ${tag}: the new address was never asked for anything`,
				requestLog.filter((r) => r.server === 'new').length === 0
			);
			const info = await page.eval(`(() => ({
				title: document.title,
				h1: document.querySelector('#moved h1').textContent,
				goingHidden: document.querySelector('#going').hidden,
				open: document.querySelector('#open').href,
				openText: document.querySelector('#open').textContent,
				copyText: document.querySelector('#copy').textContent.trim(),
				text: document.querySelector('#moved').innerText,
				overflow: document.documentElement.scrollWidth - innerWidth,
				heights: [...document.querySelectorAll('#moved .btn, #moved .btn-primary')].map((b) => Math.round(b.getBoundingClientRect().height)),
				fam: getComputedStyle(document.body).fontFamily,
				bodyBg: getComputedStyle(document.body).backgroundColor,
				cardBg: getComputedStyle(document.querySelector('#moved')).backgroundColor,
				scheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
			}))()`);
			if (tag === '320-light') {
				check(
					'3: the title is "Spartan Go has a new home"',
					info.h1 === 'Spartan Go has a new home' && info.title === 'Spartan Go has a new home'
				);
				check(
					"3: the wording is the owner's",
					info.text.includes('Same app, new address.') &&
						info.text.includes('Your settings come with you.') &&
						info.text.includes(
							'Open it in your browser, then add it to your Home Screen again so you get the new icon.'
						) &&
						info.text.includes('Tap Share, then Add to Home Screen.') &&
						info.text.includes('Open the menu, then tap Install app.'),
					info.text
				);
				check(
					'3: the buttons are "Open the new Spartan Go" and "Copy link"',
					info.openText === 'Open the new Spartan Go' && info.copyText === 'Copy link'
				);
			}
			check(
				`3 ${tag}: the "going" screen is gone, the Open link is a real link to the destination`,
				info.goingHidden && info.open === want,
				`${info.open}\n        want ${want}`
			);
			check(
				`3 ${tag}: the destination has the data after "#moved=" and none of it before`,
				info.open.startsWith(NEW + '/calendar?x=1#moved=') &&
					!info.open.split('#')[0].match(/Xylophone|Quasar|Q42/)
			);
			check(
				`3 ${tag}: no sideways scroll at ${width}px`,
				info.overflow <= 0,
				String(info.overflow)
			);
			check(
				`3 ${tag}: both buttons are at least 44px tall`,
				info.heights.length === 2 && info.heights.every((h) => h >= 44),
				JSON.stringify(info.heights)
			);
			check(
				`3 ${tag}: it follows the system theme (${scheme}) on a flat ground`,
				info.scheme === scheme && info.bodyBg !== info.cardBg,
				JSON.stringify({ bg: info.bodyBg, card: info.cardBg })
			);
			const c = await page.eval(CONTRAST);
			const worst = Math.min(...Object.values(/** @type {Record<string, number>} */ (c)));
			check(
				`3 ${tag}: every text is at least 4.5:1 (lowest ${worst.toFixed(2)})`,
				worst >= 4.5,
				JSON.stringify(c)
			);
			// Focus is visible on the primary button when it is reached by keyboard.
			await page.eval(`document.querySelector('#open').focus()`);
			await page.s('Input.dispatchKeyEvent', {
				type: 'keyDown',
				key: 'Tab',
				code: 'Tab',
				windowsVirtualKeyCode: 9
			});
			await page.s('Input.dispatchKeyEvent', {
				type: 'keyUp',
				key: 'Tab',
				code: 'Tab',
				windowsVirtualKeyCode: 9
			});
			const ring = await page.eval(`getComputedStyle(document.activeElement).boxShadow`);
			check(`3 ${tag}: keyboard focus shows a ring`, ring !== 'none' && ring !== '', ring);
			await page.eval(`document.activeElement && document.activeElement.blur()`);
			const file = await page.shot(path.join(SHOTS, `installed-${tag}.png`));
			console.log('      screenshot: ' + file);
			if (tag === '390-light') {
				// Copy link: a real click, and the clipboard holds the same URL as the Open link.
				await page.click('#copy');
				await sleep(400);
				const clip = await page.eval(`navigator.clipboard.readText()`);
				check(
					'3: Copy link puts exactly the Open link on the clipboard',
					clip === info.open,
					String(clip).slice(0, 120)
				);
				const status = await page.eval(`document.querySelector('#status').textContent`);
				check('3: and says so (a polite status, no toast)', /copied/i.test(status), status);
				await page.shot(path.join(SHOTS, 'installed-390-light-copied.png'));
				// Pressing it again: the text is the same, so it is cleared and set again, which is what makes a screen
				// reader say it a second time.
				await page.eval(
					`(() => { window.__seen = []; new MutationObserver(() => window.__seen.push(document.querySelector('#status').textContent)).observe(document.querySelector('#status'), { childList: true, characterData: true, subtree: true }); return true; })()`
				);
				await page.click('#copy');
				await sleep(400);
				const seen = await page.eval('window.__seen');
				check(
					'3: pressing Copy link a second time clears the status and sets it again (so it is announced again)',
					seen.includes('') && /copied/i.test(seen[seen.length - 1] ?? ''),
					JSON.stringify(seen)
				);
			}
			check(
				`3 ${tag}: no page errors, no policy violations`,
				pageErrors.length === 0,
				pageErrors.join(' | ')
			);
			pageErrors = [];
			await ctx.close();
		}
	}

	if (want_('3b')) {
		// The copy fallbacks: no clipboard API -> the old selection copy; neither -> the link in a field, selected.
		{
			const ctx = await newContext();
			const noApi = `Object.defineProperty(navigator, 'clipboard', { value: undefined }); window.__copied = 0; document.execCommand = (c) => (c === 'copy' ? (window.__copied++, true) : false);`;
			const page = await ctx.page({
				standalone: true,
				init: [noApi]
			});
			await seed(page, OLD, data);
			await page.goto(OLD + '/calendar?x=1');
			await page.waitFor(`!document.querySelector('#moved').hidden`, 8000);
			await page.click('#copy');
			await sleep(300);
			const r = await page.eval(
				`({ n: window.__copied, status: document.querySelector('#status').textContent, field: !document.querySelector('#manual').hidden })`
			);
			check(
				'3: with no clipboard API, Copy link falls back to selecting and copying',
				r.n === 1 && /copied/i.test(r.status) && !r.field,
				JSON.stringify(r)
			);
			await ctx.close();
		}
		{
			const ctx = await newContext();
			const neither = `Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('no')) } }); document.execCommand = () => false;`;
			const page = await ctx.page({
				standalone: true,
				init: [neither]
			});
			await seed(page, OLD, data);
			await page.goto(OLD + '/calendar?x=1');
			await page.waitFor(`!document.querySelector('#moved').hidden`, 8000);
			await page.click('#copy');
			await sleep(300);
			const r = await page.eval(
				`(() => { const f = document.querySelector('#manual'); return { shown: !f.hidden, same: f.value === document.querySelector('#open').href, selected: f.selectionStart === 0 && f.selectionEnd === f.value.length, status: document.querySelector('#status').textContent }; })()`
			);
			check(
				'3: if copying is refused, the link is shown in a field, selected, with a plain instruction',
				r.shown && r.same && r.selected && /select the link/i.test(r.status),
				JSON.stringify(r)
			);
			await page.shot(path.join(SHOTS, 'installed-390-light-manual.png'));
			await ctx.close();
		}
		{
			// iPhone's own flag, with no display-mode media feature.
			const ctx = await newContext();
			const page = await ctx.page({
				init: [`Object.defineProperty(navigator, 'standalone', { value: true });`]
			});
			await seed(page, OLD, data);
			await page.goto(OLD + '/');
			const shown = await page.waitFor(`!document.querySelector('#moved').hidden`, 8000);
			await sleep(1500);
			check(
				'3: navigator.standalone (iPhone) shows the screen too, with no redirect',
				shown && (await page.url()).startsWith(OLD),
				await page.url()
			);
			await ctx.close();
		}
	}
	if (want_('3c')) {
		// What a normal tab shows for the moment before it leaves, and the link that appears if it does not. This
		// bridge's page is held in place (see the server), as a tab would be if it could not get through.
		const holdWant = expectedDestination('/calendar?x=1', data, HOLD_NEW);
		for (const scheme of /** @type {const} */ (['light', 'dark'])) {
			const ctx = await newContext();
			const page = await ctx.page({ scheme });
			await seed(page, HOLD_OLD, data);
			await page.goto(HOLD_OLD + '/calendar?x=1');
			await sleep(2400);
			const r = await page.eval(
				`(() => { const g = document.querySelector('#go'); return { shown: !document.querySelector('#going').hidden, opacity: getComputedStyle(document.querySelector('.fallback')).opacity, href: g.href, text: document.querySelector('#going').innerText }; })()`
			);
			check(
				`3 going-${scheme}: a tab that has not left yet shows the card and, after a moment, the link (with the data)`,
				r.shown && r.opacity === '1' && r.href === holdWant,
				JSON.stringify(r)
			);
			// The link is hidden from the keyboard and from screen readers until it appears, not only invisible: the animation
			// is stepped by hand, so this does not depend on how fast the machine is.
			const reveal = await page.eval(`(() => {
				const el = document.querySelector('.fallback');
				const go = document.querySelector('#go');
				const a = el.getAnimations()[0];
				a.pause();
				const at = (t) => {
					a.currentTime = t;
					go.blur();
					go.focus();
					const cs = getComputedStyle(el);
					return { visibility: cs.visibility, opacity: cs.opacity, focusable: document.activeElement === go };
				};
				return { early: at(0), waiting: at(1000), shown: at(2000) };
			})()`);
			check(
				`3 going-${scheme}: before it appears the link is hidden (not focusable, not read), and then it is shown`,
				reveal.early.visibility === 'hidden' &&
					reveal.early.opacity === '0' &&
					reveal.early.focusable === false &&
					reveal.waiting.visibility === 'hidden' &&
					reveal.waiting.focusable === false &&
					reveal.shown.visibility === 'visible' &&
					reveal.shown.opacity === '1' &&
					reveal.shown.focusable === true,
				JSON.stringify(reveal)
			);
			const file = await page.shot(path.join(SHOTS, `going-390-${scheme}.png`));
			console.log(`      screenshot: ${file}`);
			pageErrors = [];
			await ctx.close();
		}
	}
	check('3: no page errors', pageErrors.length === 0, pageErrors.join(' | '));
}

async function scenario4() {
	console.log('\n4. Empty storage, and storage that throws');
	/** @param {string} label @param {string[]} init @param {Record<string, string> | null} data */
	async function run(label, init, data) {
		const ctx = await newContext();
		const page = await ctx.page({ init });
		if (data) await seed(page, OLD, data);
		requestLog.length = 0;
		await page.goto(OLD + '/settings?a=1');
		check(`4 ${label}: still ends on the new address`, await appReady(page), await page.url());
		const forwarded = requestLog.filter((r) => r.server === 'new' && r.url.startsWith('/settings'));
		check(
			`4 ${label}: forwarded with the path and query and no data`,
			forwarded.some((r) => r.url === '/settings?a=1'),
			JSON.stringify(forwarded.map((r) => r.url))
		);
		check(
			`4 ${label}: no hash on the new address`,
			(await page.eval('location.hash')) === '' &&
				(await page.history()).every((u) => !u.includes('#')),
			JSON.stringify(await page.history())
		);
		const now = await dump(page);
		check(
			`4 ${label}: nothing was applied (no settings, no names, no toast)`,
			!('spartan.names' in now) &&
				!(await page.eval(`!!document.querySelector('.toast:not([hidden])')`))
		);
		check(`4 ${label}: no page errors`, pageErrors.length === 0, pageErrors.join(' | '));
		pageErrors = [];
		await ctx.close();
	}
	// init scripts run on every page of this tab, so they only act on the old address
	const onlyOld = (/** @type {string} */ body) =>
		`if (location.origin === ${JSON.stringify(OLD)}) { ${body} }`;
	await run('empty storage', [], null);
	await run('storage with only keys the bridge ignores', [], {
		'spartan.wallpaper': WALLPAPER,
		'spartan.adminKey': SECRET,
		'spartan.live': LIVE
	});
	await run(
		'getItem throws',
		[onlyOld(`Storage.prototype.getItem = function () { throw new Error('denied'); };`)],
		null
	);
	await run(
		'window.localStorage throws',
		[
			onlyOld(
				`Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } });`
			)
		],
		null
	);
	await run('corrupt values', [], {
		'spartan.settings': '{{{not json',
		'spartan.names': '',
		'spartan.meta': '[1,2,3]'
	});
}

async function scenario5() {
	console.log(
		'\n5. The new address already has saved data (and what does not count as "saved data")'
	);
	// What the student wrote with their own hands counts: their settings, their class names, their rooms and teachers.
	// Any ONE of them stops the move from overwriting it.
	const ownData = /** @type {[string, Record<string, string>][]} */ ([
		[
			'settings and names',
			{
				'spartan.settings': JSON.stringify({ accent: 'pink', nav: 'top', grade: 'highSchool' }),
				'spartan.names': JSON.stringify({ PERIOD_1: 'My Own Class' })
			}
		],
		['only settings', { 'spartan.settings': JSON.stringify({ accent: 'pink' }) }],
		['only class names', { 'spartan.names': JSON.stringify({ PERIOD_1: 'My Own Class' }) }],
		[
			'only rooms and teachers',
			{ 'spartan.meta': JSON.stringify({ PERIOD_1: { room: 'My Room' } }) }
		]
	]);
	for (const [label, own] of ownData) {
		const ctx = await newContext();
		const page = await ctx.page();
		await seed(page, OLD, FULL_OLD);
		await seed(page, NEW, own);
		const before = await dump(page);
		await page.goto(OLD + '/');
		check(`5 ${label}: ends on the new address`, await appReady(page), await page.url());
		await sleep(800);
		const now = await dump(page);
		// The calendar cache refreshes itself from the app's own feed, so it is the one key that may change by itself.
		const unchanged = Object.entries(before).every(
			([k, v]) => k === 'spartan.live' || now[k] === v
		);
		check(
			`5 ${label}: nothing the student already had was overwritten`,
			unchanged,
			JSON.stringify({ before, now }).slice(0, 400)
		);
		check(
			`5 ${label}: none of the old address's names, rooms or settings arrived`,
			!MARKERS.some((m) => JSON.stringify(now).includes(m)) &&
				!('spartan.adminKey' in now) &&
				parseJson(now['spartan.settings'])?.shareStats !== false &&
				parseJson(now['spartan.settings'])?.accent !== 'teal',
			JSON.stringify(now).slice(0, 300)
		);
		check(
			`5 ${label}: no "came over" message`,
			!(await page.eval(
				`!!document.querySelector('.toast:not([hidden])') && document.querySelector('.toast').textContent.includes('came over')`
			))
		);
		const hist = await page.history();
		check(
			`5 ${label}: the address bar and history are still cleaned`,
			hist.every((u) => !u.includes('moved')) && (await page.eval('location.hash')) === '',
			JSON.stringify(hist)
		);
		check(`5 ${label}: no page errors`, pageErrors.length === 0, pageErrors.join(' | '));
		pageErrors = [];
		await ctx.close();
	}

	// What the app (or the student) keeps that is NOT their own settings does not count: a calendar copy is the app's own
	// download, the "What's new" record and the briefing are the app's own notes, and a wallpaper is never moved at all.
	// A student who merely opened the new address first (the likeliest order on the day) must still be moved.
	const notOwn = /** @type {[string, Record<string, string>][]} */ ([
		['only a wallpaper', { 'spartan.wallpaper': 'data:image/jpeg;base64,NEWSIDE-OWN-WALLPAPER' }],
		[
			'only a calendar cache',
			{ 'spartan.live': JSON.stringify({ grade: 'highSchool', events: [] }) }
		],
		[
			'what a plain first visit leaves (calendar copy, seen record, briefing)',
			{
				'spartan.live': JSON.stringify({ grade: 'highSchool', events: [] }),
				'spartan.seen': '2.3',
				'spartan.brief.2026-11-24': JSON.stringify({ text: 'NEW-SIDE-BRIEFING' })
			}
		]
	]);
	for (const [label, own] of notOwn) {
		const ctx = await newContext();
		const page = await ctx.page();
		await seed(page, OLD, FULL_OLD);
		await seed(page, NEW, own);
		const before = await dump(page);
		await page.goto(OLD + '/');
		check(`5 ${label}: ends on the new address`, await appReady(page), await page.url());
		await sleep(800);
		const now = await dump(page);
		const settings = parseJson(now['spartan.settings']);
		check(
			`5 ${label}: the old settings, class names and rooms came over`,
			settings?.accent === 'teal' &&
				settings?.shareStats === false &&
				JSON.stringify(parseJson(now['spartan.names'])) === JSON.stringify(NAMES) &&
				JSON.stringify(parseJson(now['spartan.meta'])) === JSON.stringify(META),
			JSON.stringify(now).slice(0, 300)
		);
		check(
			`5 ${label}: what the new address already kept (wallpaper, calendar copy, seen record, briefing) is untouched`,
			Object.entries(before).every(([k, v]) => k === 'spartan.live' || now[k] === v),
			JSON.stringify({ before, now }).slice(0, 400)
		);
		check(
			`5 ${label}: still nothing else came (no old wallpaper, calendar copy, key or briefing)`,
			!JSON.stringify(now).includes('FAKEWALLPAPER') &&
				!JSON.stringify(now).includes('FORGED-EVENT') &&
				!JSON.stringify(now).includes(SECRET) &&
				!JSON.stringify(now).includes('OLD-BRIEFING-TEXT'),
			JSON.stringify(now).slice(0, 300)
		);
		check(
			`5 ${label}: the student is told the settings came over`,
			await page.waitFor(
				`(() => { const t = document.querySelector('.toast'); return !!t && !t.hidden && t.textContent.includes('came over'); })()`,
				8000
			)
		);
		const hist = await page.history();
		check(
			`5 ${label}: the address bar and history are cleaned`,
			hist.every((u) => !u.includes('moved')) && (await page.eval('location.hash')) === '',
			JSON.stringify(hist)
		);
		check(`5 ${label}: no page errors`, pageErrors.length === 0, pageErrors.join(' | '));
		pageErrors = [];
		await ctx.close();
	}

	// The real thing, not a seeded copy of it: a student (or the owner, checking the new site) opens the new address first
	// and just looks around. Whatever the app writes by itself on the way must not be the student's own three keys, or the
	// old address could never bring anything over afterwards.
	{
		const ctx = await newContext();
		const page = await ctx.page();
		await seed(page, OLD, FULL_OLD);
		await seed(page, NEW, {});
		for (const route of ['/', '/calendar', '/settings']) {
			await page.goto(NEW + route);
			await page.waitFor(`!!document.querySelector('.site-header')`);
			await sleep(2500); // long enough for the app's own calendar sync and briefing to write what they write
		}
		const looked = await dump(page);
		check(
			'5 opened the new address first and only looked: the app saved none of the three own keys itself',
			!('spartan.settings' in looked) &&
				!('spartan.names' in looked) &&
				!('spartan.meta' in looked),
			JSON.stringify(Object.keys(looked))
		);
		// It may have kept a calendar copy and a seen record by now; make sure one of each is there, as on a real phone.
		await page.eval(
			`(() => { localStorage.setItem('spartan.live', ${JSON.stringify(JSON.stringify({ grade: 'highSchool', events: [] }))}); localStorage.setItem('spartan.seen', '2.3'); return true; })()`
		);
		await page.goto(OLD + '/calendar');
		check(
			'5 then the old address: it still moves them (names, rooms and settings arrive)',
			await appReady(page),
			await page.url()
		);
		await sleep(800);
		const now = await dump(page);
		check(
			'5 then the old address: the old settings, class names and rooms are there',
			parseJson(now['spartan.settings'])?.accent === 'teal' &&
				JSON.stringify(parseJson(now['spartan.names'])) === JSON.stringify(NAMES) &&
				JSON.stringify(parseJson(now['spartan.meta'])) === JSON.stringify(META),
			JSON.stringify(now).slice(0, 300)
		);
		check(
			'5 then the old address: the student is told the settings came over',
			await page.waitFor(
				`(() => { const t = document.querySelector('.toast'); return !!t && !t.hidden && t.textContent.includes('came over'); })()`,
				8000
			)
		);
		check(
			'5 then the old address: the address bar is clean',
			(await page.eval('location.hash')) === '' &&
				(await page.history()).every((u) => !u.includes('moved'))
		);
		check('5 opened first: no page errors', pageErrors.length === 0, pageErrors.join(' | '));
		pageErrors = [];
		await ctx.close();
	}
}

async function scenario6() {
	console.log('\n6. A forged code that tries to turn sharing on');
	const forged = codeOf({
		s: { shareStats: true, shareClasses: true, accent: 'pink' },
		n: { PERIOD_1: 'Forged' }
	});
	{
		const ctx = await newContext();
		const page = await ctx.page();
		await page.goto(`${NEW}/#moved=${forged}`);
		check('6 fresh phone: the app loads', await appReady(page), await page.url());
		const s = parseJson((await dump(page))['spartan.settings']);
		check(
			'6 fresh phone: class names are NOT shared (the default stays off), counting is the default, the rest came',
			s?.shareClasses === false && s?.shareStats === true && s?.accent === 'pink',
			JSON.stringify(s)
		);
		await ctx.close();
	}
	{
		const ctx = await newContext();
		const page = await ctx.page();
		await seed(page, NEW, {
			'spartan.settings': JSON.stringify({ shareStats: false, shareClasses: false, accent: 'blue' })
		});
		await page.goto(`${NEW}/#moved=${forged}`);
		check('6 phone with sharing off: the app loads', await appReady(page));
		const s = parseJson((await dump(page))['spartan.settings']);
		check(
			'6 phone with sharing off: stays off and unchanged',
			s?.shareStats === false && s?.shareClasses === false && s?.accent === 'blue',
			JSON.stringify(s)
		);
		await ctx.close();
	}
	{
		// the same lie, told through the bridge by a profile that really has "true": nothing is turned on that was not on
		const ctx = await newContext();
		const page = await ctx.page();
		await seed(page, OLD, {
			'spartan.settings': JSON.stringify({ ...SETTINGS, shareStats: true, shareClasses: true })
		});
		await page.goto(OLD + '/');
		check('6 old profile that had sharing on: arrives', await appReady(page));
		const s = parseJson((await dump(page))['spartan.settings']);
		check(
			'6 old profile that had sharing on: counting stays on, class names must be chosen again (never switched on by a link)',
			s?.shareStats === true && s?.shareClasses === false && s?.accent === 'teal',
			JSON.stringify(s)
		);
		await ctx.close();
	}
	check('6: no page errors', pageErrors.length === 0, pageErrors.join(' | '));
	pageErrors = [];
}

async function scenario7() {
	console.log('\n7. A garbage code');
	const garbage = [
		'!!!not-a-code',
		'',
		encodeURIComponent(btoa('not json')),
		encodeURIComponent(btoa('null')),
		encodeURIComponent(btoa('{}')),
		'%E0%A4%A',
		'a'.repeat(300)
	];
	for (const g of garbage) {
		for (const withData of [false, true]) {
			const ctx = await newContext();
			const page = await ctx.page();
			const own = {
				'spartan.settings': JSON.stringify({ accent: 'pink' }),
				'spartan.names': JSON.stringify({ PERIOD_1: 'Keep Me' })
			};
			if (withData) await seed(page, NEW, own);
			else await page.goto(NEW + '/robots.txt');
			await page.goto(`${NEW}/calendar#moved=${g}`);
			const ok = await appReady(page);
			const now = await dump(page);
			const label = `7 ${JSON.stringify(g.slice(0, 14))} ${withData ? 'with data' : 'fresh'}`;
			check(
				`${label}: the page loads and the bar is clean`,
				ok && (await page.eval('location.hash')) === '',
				await page.url()
			);
			check(
				`${label}: ${withData ? 'nothing lost' : 'nothing saved from it'}`,
				withData
					? now['spartan.settings'] === own['spartan.settings'] &&
							now['spartan.names'] === own['spartan.names']
					: !('spartan.names' in now) && parseJson(now['spartan.settings'])?.accent !== 'pink'
			);
			// A fragment with a broken percent escape makes SvelteKit's own router throw when it looks for an anchor, with
			// or without anything to do with moving (the control below). The page still loads and the bar is still clean.
			const routerOnly = /^exception: URIError: URI malformed/;
			const ours = pageErrors.filter((e) => !(g === '%E0%A4%A' && routerOnly.test(e)));
			check(
				`${label}: no error of ours in the console and no message`,
				ours.length === 0 &&
					!(await page.eval(
						`!!document.querySelector('.toast:not([hidden])') && document.querySelector('.toast').textContent.includes('came over')`
					)),
				ours.join(' | ')
			);
			pageErrors = [];
			await ctx.close();
		}
	}
	{
		// The control: the same broken escape in a fragment that has nothing to do with moving.
		const ctx = await newContext();
		const page = await ctx.page();
		await page.goto(`${NEW}/calendar#other=%E0%A4%A`);
		// No fixed sleep: wait for the app, then for the exception, each for at most 10 seconds.
		await page.waitFor(`!!document.querySelector('.site-header')`, 10000);
		const raised = await until(
			() => pageErrors.some((e) => /URIError: URI malformed/.test(e)),
			10000
		);
		check(
			'7 control: a broken percent escape in any other fragment raises the same router exception (not ours)',
			raised,
			pageErrors.join(' | ')
		);
		pageErrors = [];
		await ctx.close();
	}
}

/**
 * The previous release's service worker is in a phone and its cache holds the old app. The old address's server is then
 * replaced by the bridge, on the same port. `mode` is how the phone notices: 'update' (a window that was open on the old
 * app, as an installed icon is, while the browser re-checks the worker) or 'reload' (a plain visit: the old worker is
 * network-first, so it fetches the bridge's page and the student is sent on before the new worker has even arrived).
 * @param {'update' | 'reload'} mode
 */
async function scenario8(mode) {
	console.log(`\n8. The old app is replaced by the bridge on the same port (${mode})`);
	const appDir = process.env.OLD_APP_DIR || ROOT;
	const home = `http://localhost:${APP_PORT}`;
	const app = startPreview(appDir, APP_PORT);
	await waitForHttp(APP_PORT);

	const ctx = await newContext();
	const page = await ctx.page({ width: 1000, height: 800 });
	await page.goto(home + '/');
	const registered = await page.waitFor(
		`navigator.serviceWorker.getRegistration().then((r) => !!r && !!r.active)`,
		30000
	);
	await page.eval(
		`localStorage.setItem('spartan.names', JSON.stringify({ PERIOD_1: 'Carried By The Bridge' })); localStorage.setItem('spartan.settings', JSON.stringify({ accent: 'orange' })); true`
	);
	const cached = await page.waitFor(
		`caches.keys().then(async (k) => { let n = 0; for (const name of k) n += (await (await caches.open(name)).keys()).length; return n > 3; })`,
		60000
	);
	check(`8 ${mode}: the old app's worker is active and has cached the app`, registered && cached);
	if (!(await page.waitFor(`!!navigator.serviceWorker.controller`, 5000))) {
		await page.s('Page.reload', {}); // the first visit is not controlled until the page has loaded once more
		await page.waitFor(`!!navigator.serviceWorker.controller`, 15000);
	}
	const sw1 = await page.eval(`fetch('/serviceWorker.js').then((r) => r.text())`);
	check(
		`8 ${mode}: the old worker file is the app's (a fetch handler and the spartan-go cache)`,
		/addEventListener\('fetch'/.test(sw1) && sw1.includes('spartan-go-')
	);

	// Replace the old app with the bridge on the same port.
	await killAndWait(app);
	const bridge = await startBridgeServer(distDir, APP_PORT, 'bridge-same-port');
	requestLog.length = 0;
	if (mode === 'update') {
		// The window stays open, as an installed app's does. The browser's own update check finds the new worker, which
		// reloads every window it was controlling.
		await page
			.eval(`navigator.serviceWorker.getRegistration().then((r) => r.update()).then(() => true)`)
			.catch(() => {});
	} else {
		await page.s('Page.reload', {});
	}
	const left = await page.waitFor(`location.origin === ${JSON.stringify(NEW)}`, 60000);
	check(
		`8 ${mode}: the window ends on the new address${mode === 'update' ? ' without being touched' : ''}`,
		left,
		await page.url()
	);
	check(
		`8 ${mode}: and the student's data came with it`,
		await page.waitFor(
			`localStorage.getItem('spartan.names') && localStorage.getItem('spartan.names').includes('Carried By The Bridge')`,
			20000
		)
	);

	// A fresh tab on the old address: once the browser re-checks the worker, the kill switch has replaced it and the
	// caches are empty.
	const probe = await ctx.page({ width: 600, height: 400 });
	await probe.goto(home + '/robots.txt');
	if (mode === 'reload') {
		const still = await probe.eval(
			`navigator.serviceWorker.getRegistrations().then((r) => r.length)`
		);
		console.log(
			`      (the old worker was still registered when the student was sent on: ${still})`
		);
		await probe
			.eval(
				`navigator.serviceWorker.getRegistration().then((r) => r && r.update()).then(() => true)`
			)
			.catch(() => {});
	}
	const clean = await probe.waitFor(
		`Promise.all([navigator.serviceWorker.getRegistrations(), caches.keys()]).then(([r, k]) => r.length === 0 && k.length === 0)`,
		60000
	);
	const state = await probe
		.eval(
			`Promise.all([navigator.serviceWorker.getRegistrations(), caches.keys()]).then(([r, k]) => ({ workers: r.length, caches: k }))`
		)
		.catch(() => null);
	check(`8 ${mode}: the old worker is gone and every cache is empty`, clean, JSON.stringify(state));
	const sw2 = await probe.eval(`fetch('/serviceWorker.js').then((r) => r.text())`);
	check(
		`8 ${mode}: the file at /serviceWorker.js is now the kill switch (no fetch handler)`,
		sw2.includes('skipWaiting') && !/addEventListener\('fetch'/.test(sw2)
	);
	// Visiting again goes straight to the bridge: with no worker it is the plain network, not a cached old app.
	const again = await ctx.page({ width: 600, height: 400 });
	await again.goto(home + '/calendar');
	check(
		`8 ${mode}: a later visit to an old bookmark lands on the new address too`,
		await again.waitFor(`location.origin === ${JSON.stringify(NEW)}`, 30000),
		await again.url()
	);
	check(`8 ${mode}: no page errors`, pageErrors.length === 0, pageErrors.join(' | '));
	pageErrors = [];
	await stop(bridge);
	await ctx.close();
}

async function scenario9() {
	console.log('\n9. JavaScript turned off');
	const html = await (await fetch(OLD + '/calendar?x=1')).text();
	const noscript = [...html.matchAll(/<noscript>([\s\S]*?)<\/noscript>/g)]
		.map((m) => m[1])
		.join('\n');
	check(
		'9: a <noscript> link points at the plain new address (no path, no data)',
		new RegExp(`<a[^>]+href="${NEW.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/"`).test(noscript),
		noscript.slice(0, 300)
	);
	check(
		'9: and a meta refresh does the same, at once',
		html.includes(`<meta http-equiv="refresh" content="0;url=${NEW}/" />`)
	);
	const ctx = await newContext();
	const page = await ctx.page({ noScript: true });
	requestLog.length = 0;
	await page.goto(OLD + '/calendar?x=1');
	const end = await (async () => {
		for (let i = 0; i < 40; i++) {
			const u = await page.url();
			if (u.startsWith(NEW)) return u;
			await sleep(250);
		}
		return await page.url();
	})();
	check(
		'9: a browser with scripts off ends on the plain new address, with no data',
		end === NEW + '/',
		end
	);
	check('9: and nothing about the student was sent', leaks().length === 0, leaks().join(' | '));
	await ctx.close();
	// What shows if the refresh does not happen: the card and its link are the only visible things.
	const ctx2 = await newContext();
	const page2 = await ctx2.page({ noScript: true });
	await page2.goto(HOLD_OLD + '/calendar?x=1');
	await sleep(500);
	// Looked at with the DOM commands, which work with scripts off (the page's own questions would not). A box means the
	// element is shown; no box means it is not.
	const doc = await page2.s('DOM.getDocument', { depth: -1 });
	/** @param {string} selector @returns {Promise<{ shown: boolean, href: string }[]>} */
	const find = async (selector) => {
		const { nodeIds } = await page2.s('DOM.querySelectorAll', {
			nodeId: doc.root.nodeId,
			selector
		});
		const out = [];
		for (const nodeId of nodeIds) {
			const shown = await page2.s('DOM.getBoxModel', { nodeId }).then(
				() => true,
				() => false
			);
			const { attributes } = await page2.s('DOM.getAttributes', { nodeId });
			out.push({ shown, href: attributes[attributes.indexOf('href') + 1] ?? '' });
		}
		return out;
	};
	const [going] = await find('#going');
	const [moved] = await find('#moved');
	const links = (await find('a')).filter((l) => l.shown).map((l) => l.href);
	check(
		'9: with scripts off the two script screens are hidden and the one visible link is the plain new address',
		going?.shown === false &&
			moved?.shown === false &&
			links.length === 1 &&
			links[0] === HOLD_NEW + '/',
		JSON.stringify({ going, moved, links })
	);
	const file = await page2.shot(path.join(SHOTS, 'noscript-390.png'));
	console.log(`      screenshot: ${file}`);
	await ctx2.close();
}

async function scenario10() {
	console.log(
		"\n10. A path that is not one of the app's pages: a code still leaves the address bar"
	);
	// Old bookmarks and typed addresses (/index.html, /calendar.html) and anything else reach the app through the
	// server's fallback. The router has no page for them, so the code must still be cleaned out of the address bar and out
	// of the history entry, whatever kind of code it is (a moved code, a share code after "#", a share code after "?").
	const moved = codeOf({ s: { accent: 'teal' }, n: NAMES, m: META });
	const shared = codeOf({ s: { accent: 'pink' }, n: { PERIOD_1: 'Shared Class Zed' } });
	const kinds = /** @type {[string, string, string][]} */ ([
		['#moved=', '#moved=' + moved, 'Xylophone'],
		['#import=', '#import=' + shared, 'Shared Class Zed'],
		['?import= (made before 2.2)', '?import=' + shared, 'Shared Class Zed']
	]);
	const paths = [
		'/index.html',
		'/calendar.html',
		'/settings.html',
		'/nope',
		'/a/b',
		'/%E2%9C%93',
		'/calendar/'
	];
	const ctx = await newContext();
	for (const [label, suffix, marker] of kinds) {
		for (const p of paths) {
			const page = await ctx.page();
			await seed(page, NEW, {});
			await page.goto(NEW + p + suffix);
			await page.waitFor(`!!document.querySelector('.site-header')`);
			const clean = await page.waitFor(`location.hash === '' && location.search === ''`, 6000);
			const href = await page.eval('location.href');
			const hist = await page.history();
			check(
				`10 ${p} with ${label}: the code is gone from the address bar`,
				clean && !/moved=|import=/.test(href),
				href.slice(0, 120)
			);
			check(
				`10 ${p} with ${label}: and from every history entry`,
				hist.every((u) => !/moved=|import=/.test(u)),
				JSON.stringify(hist).slice(0, 300)
			);
			check(
				`10 ${p} with ${label}: it was still applied (the student's data is there)`,
				JSON.stringify(await dump(page)).includes(marker)
			);
			// Reloading must not import a second time (nothing left in the address to import).
			await page.close();
			pageErrors = [];
		}
	}
	// Through the bridge: an old bookmark of /index.html or /calendar.html ends clean on the new address with the data.
	for (const p of ['/index.html', '/calendar.html']) {
		const c = await newContext();
		const page = await c.page();
		await seed(page, OLD, FULL_OLD);
		await page.goto(OLD + p);
		check(
			`10 the old address ${p}: ends on the new address with the code gone`,
			await appReady(page),
			await page.url()
		);
		check(
			`10 the old address ${p}: on the home page (a file name is not one of the app's pages)`,
			new URL(await page.url()).pathname === '/',
			await page.url()
		);
		const now = await dump(page);
		check(
			`10 the old address ${p}: and the student's names came over`,
			JSON.stringify(parseJson(now['spartan.names'])) === JSON.stringify(NAMES),
			JSON.stringify(now).slice(0, 200)
		);
		check(
			`10 the old address ${p}: and no history entry holds the code`,
			(await page.history()).every((u) => !/moved=|import=/.test(u))
		);
		await c.close();
	}
	await ctx.close();
}

async function scenario11() {
	console.log('\n11. Class reminders: the switch tells the truth at the new address');
	// A browser's permission to send notifications belongs to one address. After a move the new address has none, so a
	// switch that came over "on" would show on and do nothing. It comes over off (and turning it on asks again), unless
	// the new address already has the permission.
	const data = {
		'spartan.settings': JSON.stringify({ ...SETTINGS, notify: true, notifyMin: '10' }),
		'spartan.names': JSON.stringify(NAMES)
	};
	for (const [label, granted] of /** @type {[string, boolean][]} */ ([
		['no permission yet', false],
		['permission already granted', true]
	])) {
		const ctx = await newContext();
		if (granted)
			await send('Browser.grantPermissions', {
				origin: NEW,
				permissions: ['notifications'],
				browserContextId: ctx.id
			});
		const page = await ctx.page();
		await seed(page, OLD, data);
		await page.goto(OLD + '/settings');
		check(`11 ${label}: ends on the new address`, await appReady(page), await page.url());
		// The student is told when a reminder switch they had ON came over OFF (and not otherwise).
		const toastText = await page.eval(
			`(() => { const t = document.querySelector('.toast'); return t && !t.hidden ? t.textContent : ''; })()`
		);
		check(
			`11 ${label}: the toast ${granted ? 'does not mention' : 'says'} that Class reminders are off`,
			String(toastText).includes('Your settings came over from the old address.') &&
				String(toastText).includes('Class reminders are off here: turn them on in Settings.') ===
					!granted,
			String(toastText)
		);
		const permission = await page.eval('Notification.permission');
		check(
			`11 ${label}: the test set the browser up as it says`,
			permission === (granted ? 'granted' : 'default'),
			permission
		);
		await sleep(500);
		const saved = parseJson((await dump(page))['spartan.settings']);
		check(
			`11 ${label}: reminders are ${granted ? 'on' : 'off'} in the saved settings, and the rest came over`,
			saved?.notify === granted && saved?.notifyMin === '10' && saved?.accent === 'teal',
			JSON.stringify(saved)
		);
		const shown = await page.eval(
			`(() => { const row = [...document.querySelectorAll('label')].find((l) => l.textContent.includes('Class reminders')); const sw = row && row.querySelector('[role="switch"], input[type="checkbox"]'); return sw ? (sw.getAttribute('aria-checked') ?? String(sw.checked)) : 'no switch'; })()`
		);
		check(
			`11 ${label}: and the Settings screen shows the switch ${granted ? 'on' : 'off'}`,
			shown === String(granted),
			String(shown)
		);
		check(`11 ${label}: no page errors`, pageErrors.length === 0, pageErrors.join(' | '));
		pageErrors = [];
		await ctx.close();
	}
}

/**
 * Every shape of old bookmark, through the bridge, to the real new address. The rule (bridge/carry.js, targetPath): the
 * app's own pages go to the same page (one trailing slash tolerated), everything else to "/", the query always kept. What
 * the new address does with the other paths was measured on the Pages runtime (docs/moving-hosts.md): a "not found"
 * status, JSON for /api (the app never starts), and, for a path of two slashes, a code left in the address bar. None of
 * those may happen to a student who comes through the bridge.
 */
async function scenario12() {
	console.log(
		'\n12. Every shape of old bookmark ends on a booted app, with the code applied and a clean address bar and history'
	);
	const shareCode = codeOf({
		s: { accent: 'pink', nav: 'top' },
		n: { PERIOD_1: 'Shared Class' },
		m: {}
	});
	/** [the path as it was bookmarked, the page it must end on] */
	const shapes = /** @type {[string, string][]} */ ([
		['/', '/'],
		['/calendar', '/calendar'],
		['/settings', '/settings'],
		['/admin', '/admin'],
		['/calendar/', '/calendar'],
		['/settings/', '/settings'],
		['/admin/', '/admin'],
		['/index.html', '/'],
		['/calendar.html', '/'],
		['/settings.html', '/'],
		['/a/b', '/'],
		['/x%20y/', '/'],
		['/%E2%9C%93', '/'],
		['/nope', '/'],
		['/api/calendar', '/'],
		['//evil.example', '/'],
		['/\\evil.example', '/']
	]);
	const booted = `location.origin === ${JSON.stringify(NEW)} && (!!document.querySelector('.site-header') || /Owner dashboard/.test(document.body.innerText)) && location.hash === ''`;
	for (const [bookmark, lands] of shapes) {
		for (const [kind, query] of /** @type {[string, string][]} */ ([
			['moved', ''],
			['moved', '?x=1'],
			['share', '']
		])) {
			const label = `12 ${bookmark}${query} (${kind})`;
			const ctx = await newContext();
			const page = await ctx.page();
			await seed(page, OLD, FULL_OLD);
			requestLog.length = 0;
			await page.goto(OLD + bookmark + query + (kind === 'share' ? '#import=' + shareCode : ''));
			const ok = await page.waitFor(booted, 30000);
			const now = await dump(page);
			const settings = parseJson(now['spartan.settings']);
			const names = parseJson(now['spartan.names']);
			const finalUrl = new URL(await page.url());
			check(
				`${label}: the app is running on the new address, on ${lands}, with the address bar clean`,
				ok && finalUrl.pathname === lands && finalUrl.hash === '',
				finalUrl.href
			);
			check(
				`${label}: the code was applied`,
				kind === 'moved'
					? names?.PERIOD_1 === NAMES.PERIOD_1 && settings?.accent === 'teal'
					: names?.PERIOD_1 === 'Shared Class' &&
							settings?.accent === 'pink' &&
							Object.keys(names ?? {}).length === 1,
				JSON.stringify({ settings, names }).slice(0, 200)
			);
			const hist = await page.history();
			check(
				`${label}: no history entry holds a code, and none is the old address`,
				hist.every((u) => !/moved=|import=/.test(u)) &&
					!hist.some((u) => u.startsWith(OLD) && !u.endsWith('/robots.txt')),
				JSON.stringify(hist).slice(0, 300)
			);
			const asked = requestLog.filter((r) => r.server === 'new').map((r) => r.url);
			// The first thing the new address is asked for is the visit itself (the app's own /api calls come after it).
			check(
				`${label}: the new address was first asked for ${lands}${query}`,
				asked[0] === lands + query,
				JSON.stringify(asked.slice(0, 5))
			);
			const sent = bookmark.replace('\\', '/');
			if (sent !== lands) {
				check(
					`${label}: and never for the old path ${sent} (the app's own /api calls are not the visit)`,
					!asked.filter((u) => !u.startsWith('/api/')).some((u) => u.split('?')[0] === sent),
					JSON.stringify(asked.slice(0, 5))
				);
			}
			check(`${label}: nothing private in any request`, leaks().length === 0, leaks().join(' | '));
			check(`${label}: no page errors`, pageErrors.length === 0, pageErrors.join(' | '));
			pageErrors = [];
			await ctx.close();
		}
	}
}

// ---- Main
async function run() {
	scratch = mkdtempSync(path.join(tmpdir(), 'bridge-e2e-site-'));
	const config = path.join(scratch, 'config.json');
	writeFileSync(config, JSON.stringify({ newOrigin: NEW }));
	distDir = path.join(scratch, 'dist');
	const built = buildBridge({ config, out: distDir, allowLocalhost: true });
	console.log(
		`bridge built (${(built.total / 1024).toFixed(1)} KB) for ${built.origin}; screenshots in ${SHOTS}`
	);

	if (
		args.includes('--build') ||
		!existsSync(path.join(ROOT, '.svelte-kit/output/client')) ||
		(PAGES && !existsSync(path.join(ROOT, '.svelte-kit/cloudflare')))
	) {
		console.log('building the app (npm run build)...');
		const b = spawnSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'ignore', shell: false });
		if (b.status !== 0) throw new Error('npm run build failed');
	}
	if (PAGES) {
		console.log(
			'the new address runs on the Pages runtime (wrangler pages dev, workerd, local D1)...'
		);
		await startPages(path.join(scratch, 'pages'), PREVIEW_PORT);
	} else {
		console.log('the new address runs on vite preview (use --new=pages for the Pages runtime)');
		startPreview(ROOT, PREVIEW_PORT);
		await waitForHttp(PREVIEW_PORT);
	}
	newServer = await startProxy(PREVIEW_PORT, NEW_PORT, 'new', PAGES);
	oldServer = await startBridgeServer(distDir, OLD_PORT, 'old');
	// A bridge whose new address never answers (for the screens a tab shows while it waits).
	const holdConfig = path.join(scratch, 'config-hold.json');
	writeFileSync(holdConfig, JSON.stringify({ newOrigin: HOLD_NEW }));
	const holdDist = path.join(scratch, 'dist-hold');
	buildBridge({ config: holdConfig, out: holdDist, allowLocalhost: true });
	// The page is served with its two ways of leaving switched off, so the screen a waiting tab shows can be looked at.
	// (A navigation that never finishes also stops a browser from answering the test's questions about the page.)
	holdOld = await startBridgeServer(holdDist, HOLD_OLD_PORT, 'hold-old', (html) =>
		html
			.replace('window.location.replace(', '(window.__held = ')
			.replace('http-equiv="refresh"', 'http-equiv="held"')
	);
	await connect();

	/** @type {[number, () => Promise<void>][]} */
	const list = [
		[1, scenario1],
		[2, scenario2],
		[3, scenario3],
		[4, scenario4],
		[5, scenario5],
		[6, scenario6],
		[7, scenario7],
		[8, async () => (await scenario8('update'), await scenario8('reload'))],
		[9, scenario9],
		[10, scenario10],
		[11, scenario11],
		[12, scenario12]
	];
	for (const [n, fn] of list) {
		if (!want_(String(n))) continue;
		pageErrors = [];
		try {
			await fn();
		} catch (e) {
			failed++;
			console.log(`FAIL  scenario ${n} could not finish: ${e instanceof Error ? e.stack : e}`);
		}
	}
	if (process.env.OLD_APP_DIR)
		console.log(`\n(scenario 8 used the old app from ${process.env.OLD_APP_DIR})`);
	else
		console.log(
			"\n(scenario 8 used this checkout's build as the old app: set OLD_APP_DIR for a build of the previous release)"
		);
}

try {
	await run();
} catch (e) {
	failed++;
	console.log(
		'FAIL  the bridge end-to-end test could not finish: ' + (e instanceof Error ? e.stack : e)
	);
} finally {
	try {
		await send('Browser.close');
	} catch {
		/* already gone */
	}
	chrome?.kill();
	for (const c of children) c.kill();
	await stop(oldServer);
	await stop(newServer);
	await stop(holdOld);
	if (PAGES && failed && pagesLog && existsSync(pagesLog))
		console.log(
			'\n--- the end of the wrangler log ---\n' +
				readFileSync(pagesLog, 'utf8').split('\n').slice(-40).join('\n')
		);
	await stopPages();
	await sleep(500);
	for (const dir of [profile, scratch]) {
		try {
			if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
		} catch {
			/* the temp folder is cleaned by the system anyway */
		}
	}
	if (!args.includes('--keep-shots') && !process.env.SHOTS_DIR) {
		try {
			rmSync(SHOTS, { recursive: true, force: true });
		} catch {
			/* same */
		}
	}
	console.log(
		(failed ? `\n${failed} check(s) FAILED, ${passed} passed` : `\nAll ${passed} checks passed`) +
			` (new address: ${PAGES ? 'Pages runtime' : 'vite preview'})`
	);
	process.exit(failed ? 1 : 0);
}

#!/usr/bin/env node
/**
 * Browser smoke test for the desktop layout (headless Chrome over the DevTools protocol; Node 24, no packages).
 *
 *   npm run build && npx vite preview --port 4311 --strictPort --host 127.0.0.1     # the PRODUCTION build
 *   CDP_PORT=9631 node scripts/layout-smoke.mjs http://127.0.0.1:4311
 *   CHROME="/path/to/chrome" CDP_PORT=9631 node scripts/layout-smoke.mjs http://localhost:5173   # the dev server works too
 *
 * Why it exists: the layout decides itself from the width the page is given (container queries on .page, the stage and
 * the month card), from the window's width and height, and from the pointer, and none of that is visible to a unit
 * test. src/lib/layout.spec.js reads the stylesheets; this measures what a real Chrome draws, in the built app, at
 * 1280x720, 1440x900, 1920x1080 and 2560x1440, in both navigations, with and without a wallpaper, and at the phone
 * sizes (which must not have moved: the phone's own sizes are measured here, and the page-by-page picture diff against
 * the previous build is in the verifier's hands).
 *
 * It checks: the content box at each width tier and its centring (both navs, the Ask pill on its middle, the capsule's
 * edge on the page's, the nav band ending where the page begins); no horizontal scroll at any width from 320 to 2560 on
 * all three pages; the Home hero as a composition (head and countdown side by side, the day bar and the week under
 * them, with and without a wallpaper, the digits never inside a glass card, the reading order intact); the first
 * viewport (at 1280x720 the hero, the day bar and the week above the fold and the facts at least partly; at 1440x900 the
 * briefing begins above it); the type step and the numeral cap; a long period name; the Calendar (cells, the month's
 * name on the middle of its grid, the window-height cell, no collisions at any width); Settings (the page's edge, two
 * columns, the gap between a label and its control, the 40px field); and the phone. Exit code 0 when all pass, 1
 * otherwise. Everything it starts, it stops.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ORIGIN = (process.argv[2] || process.env.ORIGIN || 'http://localhost:4173').replace(
	/\/$/,
	''
);
const PORT = Number(process.env.CDP_PORT || 9333);
const CHROME =
	process.env.CHROME ||
	[
		'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
		'/usr/bin/google-chrome',
		'/usr/bin/chromium'
	].find(existsSync);
if (!CHROME) throw new Error('No Chrome found: set CHROME=/path/to/chrome');

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
/** @param {string} iso */
const at = (iso) => Date.parse(iso + '-08:00'); // school time, PST in November
const MON = at('2026-11-16T10:50:00'); // Monday, Period 3, 50 minutes to the bell

// ---- Chrome and the protocol
const profile = mkdtempSync(join(tmpdir(), 'layout-smoke-'));
const proc = spawn(
	CHROME,
	[
		'--headless=new',
		`--remote-debugging-port=${PORT}`,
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
/** @type {WebSocket} */ let sock;
let msgId = 0;
const pending = new Map();
/** @type {((m: any) => void)[]} */ const listeners = [];
/** Uncaught exceptions and console errors on any page. @type {string[]} */
const pageErrors = [];

async function connect() {
	for (let i = 0; i < 120; i++) {
		try {
			const j = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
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

/**
 * A fresh page (its own browser context, so its storage is empty) with a fake school clock, in a navigation, with or
 * without a wallpaper and a long period name.
 * @param {{ width: number, height: number, path?: string, nav?: 'top' | 'side', photo?: string | null, scheme?: 'light' | 'dark', media?: { name: string, value: string }[], names?: Record<string, string>, time?: number }} o
 */
async function openPage({
	width,
	height,
	path = '/',
	nav = 'top',
	photo = null,
	scheme = 'light',
	media = [],
	names = {},
	time = MON
}) {
	const { browserContextId } = await send('Target.createBrowserContext');
	const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
	const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
	listeners.push((m) => {
		if (m.sessionId !== sessionId) return;
		if (m.method === 'Runtime.exceptionThrown')
			pageErrors.push(
				String(
					m.params?.exceptionDetails?.exception?.description ?? m.params?.exceptionDetails?.text
				).slice(0, 200)
			);
		if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error')
			pageErrors.push(
				'console.error: ' +
					String(m.params.args?.map((a) => a.value ?? a.description).join(' ')).slice(0, 200)
			);
	});
	const s = (/** @type {string} */ method, /** @type {object} */ params) =>
		send(method, params, sessionId);
	await s('Page.enable');
	await s('Runtime.enable');
	await s('Network.enable');
	await s('Network.setCacheDisabled', { cacheDisabled: true });
	await s('Emulation.setDeviceMetricsOverride', {
		width,
		height,
		deviceScaleFactor: 1,
		mobile: width < 700
	});
	await s('Emulation.setEmulatedMedia', {
		media: 'screen',
		features: [{ name: 'prefers-color-scheme', value: scheme }, ...media]
	});
	const page = {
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
		async close() {
			await send('Target.closeTarget', { targetId }).catch(() => {});
			await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
		}
	};
	// The fake clock: Date follows a fixed time, and the app's 1 s interval never fires, so nothing moves while it is measured.
	await s('Page.addScriptToEvaluateOnNewDocument', {
		source: `(() => {
			const RealDate = Date; const base = ${time};
			class FakeDate extends RealDate {
				constructor(...a) { if (a.length === 0) super(base); else super(...a); }
				static now() { return base; }
			}
			globalThis.Date = FakeDate;
			const si = globalThis.setInterval.bind(globalThis);
			globalThis.setInterval = (f, d, ...a) => d === 1000 ? 0 : si(f, d, ...a);
		})();`
	});
	await page.goto(ORIGIN + '/robots.txt');
	await page.eval(`(async () => {
		localStorage.clear();
		localStorage.setItem('spartan.settings', JSON.stringify({ grade: 'highSchool', nav: ${JSON.stringify(nav)} }));
		localStorage.setItem('spartan.seen', '9.9');
		localStorage.setItem('spartan.names', ${JSON.stringify(JSON.stringify(names))});
		const photo = ${JSON.stringify(photo)};
		if (photo) localStorage.setItem('spartan.wallpaper', await (${drawPhoto})(photo));
		return true;
	})()`);
	await page.goto(ORIGIN + path);
	const ready =
		path === '/'
			? `!!document.querySelector('.stage-clock')`
			: path === '/calendar'
				? `!!document.querySelector('.cal-wrap .cell')`
				: `!!document.querySelector('.settings-wrap .input')`;
	if (!(await waitFor(page, ready))) throw new Error(`${path} never appeared`);
	if (photo) await waitFor(page, `!document.querySelector('.stage-time[data-clock-pending]')`);
	await sleep(500);
	return page;
}

/** A 1280x800 calm dark photo, in a canvas, as a JPEG data URL. @param {string} kind */
function drawPhoto(kind) {
	const c = document.createElement('canvas');
	c.width = 1280;
	c.height = 800;
	const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
	const k = g.createLinearGradient(0, 0, 0, 800);
	k.addColorStop(0, kind === 'calm-dark' ? '#26303f' : '#26303f');
	k.addColorStop(1, '#1c2430');
	g.fillStyle = k;
	g.fillRect(0, 0, 1280, 800);
	return Promise.resolve(c.toDataURL('image/jpeg', 0.82));
}

/** @param {{ eval: (e: string) => Promise<any> }} page @param {string} expr */
async function waitFor(page, expr, timeout = 25000) {
	const t0 = Date.now();
	while (Date.now() - t0 < timeout) {
		try {
			if (await page.eval(expr)) return true;
		} catch {
			/* navigating */
		}
		await sleep(60);
	}
	return false;
}

// ---- the checks
let failed = 0;
let passed = 0;
/** @param {string} name @param {boolean} pass @param {string} [detail] */
function check(name, pass, detail = '') {
	if (pass) passed++;
	else failed++;
	console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${!pass && detail ? '  (' + detail + ')' : ''}`);
}
const near = (/** @type {number} */ a, /** @type {number} */ b, tol = 1.5) =>
	Math.abs(a - b) <= tol;

/** The page's measurements, taken in the page. */
const COMMON = `(() => {
	const q = (s) => document.querySelector(s);
	const R = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
	const sidebar = q('.site-sidebar'); const side = !!sidebar && getComputedStyle(sidebar).display !== 'none';
	const hdr = q('.site-header'); const top = !!hdr && getComputedStyle(hdr).display !== 'none';
	const pill = R(q('.ask-fab'));
	const band = q('.nav-band');
	return {
		vw: innerWidth, vh: innerHeight,
		page: R(q('.page')), capsule: top ? R(hdr) : null, sidebar: side ? R(sidebar) : null,
		band: band && side ? R(band) : null,
		pillMid: pill ? pill.l + pill.w / 2 : null,
		pageMax: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--page-max')),
		hscroll: document.documentElement.scrollWidth > innerWidth,
		scrollW: document.documentElement.scrollWidth, docH: document.documentElement.scrollHeight,
		body: parseFloat(getComputedStyle(document.body).fontSize)
	};
})()`;
const HOME = `(() => {
	const q = (s) => document.querySelector(s);
	const R = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
	const fs = (s) => { const e = q(s); return e ? parseFloat(getComputedStyle(e).fontSize) : null; };
	const seq = ['.stage-eyebrow', '.stage-state', '.stage-title', '.stage-meta', '.stage-clock', '.stage-clock-label', '.stage-rail', '.stage-week', '.stage-facts'].map(q);
	let ordered = seq.every(Boolean);
	for (let i = 1; ordered && i < seq.length; i++) ordered = !!(seq[i - 1].compareDocumentPosition(seq[i]) & Node.DOCUMENT_POSITION_FOLLOWING);
	const time = q('.stage-time');
	const heroBlock = q('.stage-week') && q('.stage-week').closest('.stage-plate');
	const split = !!q('.stage-main--split');
	const head = split ? q('.stage-plate--head') : q('.stage-head');
	const stageCols = getComputedStyle(q('.stage')).gridTemplateColumns.split(' ').length;
	return {
		ordered, split, stageCols, areaMain: R(q('.area-main')), head: R(head), time: R(time), clock: R(q('.stage-clock')),
		label: R(q('.stage-clock-label')), rail: R(q('.stage-rail')), week: R(q('.stage-week')), foot: R(heroBlock), facts: R(q('.stage-facts')),
		brief: R(q('.area-ai')), title: R(q('.stage-title')), side: R(q('.stage-side')),
		digitsInGlass: !!(time && time.closest('.glass')), clockStyle: time && time.dataset.clockStyle, ground: time && time.dataset.clockGround,
		titleFs: fs('.stage-title'), metaFs: fs('.stage-meta'), labelFs: fs('.stage-clock-label'), numeralFs: fs('.stage-clock'),
		titleLines: (() => { const t = q('.stage-title'); return t ? Math.round(t.getBoundingClientRect().height / (parseFloat(getComputedStyle(t).fontSize) * parseFloat(getComputedStyle(t).lineHeight) / parseFloat(getComputedStyle(t).fontSize))) : 0; })(),
		numeralInk: (() => { const run = q('.stage-clock [data-run]'); return run ? R(run) : null; })()
	};
})()`;
const CAL = `(() => {
	const q = (s) => document.querySelector(s);
	const R = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
	const cells = [...document.querySelectorAll('.cell:not(.empty)')];
	let collide = 0, clipped = 0;
	for (const c of cells) {
		const d = c.querySelector('.dnum'), n = c.querySelector('.evcount');
		if (d && n) { const rg = document.createRange(); rg.selectNodeContents(d); const a = rg.getBoundingClientRect(), b = n.getBoundingClientRect(); if (a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom) collide++; }
		const l = c.querySelector('.clabel'); if (l && l.scrollWidth > l.clientWidth + 1) clipped++;
	}
	const m = R(q('.cal-head .m')), grid = R(q('.grid'));
	const rows = [...document.querySelectorAll('.cal-wrap .cell')].length;
	const truncated = [...document.querySelectorAll('.dd-mini .row b')].filter((b) => b.scrollWidth > b.clientWidth + 1).length;
	return {
		cols: getComputedStyle(q('.cal-wrap')).gridTemplateColumns.split(' ').length,
		cell: R(cells[0]), collide, clipped, truncated, titleMid: m && m.l + m.w / 2, gridMid: grid && grid.l + grid.w / 2,
		titleFs: parseFloat(getComputedStyle(q('.cal-head .m')).fontSize), ddFs: q('.dd-day') ? parseFloat(getComputedStyle(q('.dd-day')).fontSize) : null,
		grid, main: R(q('.cal-main')), side: R(q('.cal-side')), today: R(q('.cal-today-btn')), prev: R(q('.cal-head .btn')),
		evWraps: [...document.querySelectorAll('.ev-name')].filter((e) => e.getBoundingClientRect().height > 2.3 * parseFloat(getComputedStyle(e).fontSize)).length
	};
})()`;
const SET = `(() => {
	const q = (s) => document.querySelector(s);
	const R = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
	const wrap = q('.settings-wrap');
	const gaps = [...document.querySelectorAll('.setting')].map((r) => {
		const l = r.querySelector('.lbl'), c = r.querySelector('.seg, .switch, .swatches, .btn, .badge, .wall-actions');
		if (!l || !c) return null;
		const a = l.getBoundingClientRect(), b = c.getBoundingClientRect(), d = r.querySelector('.desc'), dd = d ? d.getBoundingClientRect() : a;
		return b.left - Math.max(a.right, dd.right);
	}).filter((x) => x !== null);
	const inp = q('.input');
	return {
		wrap: R(wrap), title: R(q('.set-title')), columns: getComputedStyle(wrap).columnCount, gapMax: Math.max(...gaps),
		input: inp ? { h: inp.getBoundingClientRect().height, fs: parseFloat(getComputedStyle(inp).fontSize), minH: parseFloat(getComputedStyle(inp).minHeight) } : null,
		groups: [...document.querySelectorAll('.settings-wrap > .group')].map((g) => R(g)), docH: document.documentElement.scrollHeight
	};
})()`;

/** The cap of the content box at a window width (the width tiers in src/app.css). @param {number} vw */
const capFor = (vw) => (vw >= 2200 ? 1560 : vw >= 1680 ? 1400 : 1240);
const gutterFor = (/** @type {number} */ vw) => Math.min(20, Math.max(16, vw * 0.05));
const sideCont = (/** @type {number} */ vw) => 16 + (vw <= 900 ? 200 : 220) + 16;

async function run() {
	await connect();
	const SIZES = /** @type {[number, number][]} */ ([
		[1280, 720],
		[1440, 900],
		[1920, 1080],
		[2560, 1440]
	]);

	// 1. the desktop sizes, both navs: the content box, the hero, the first viewport, the type
	for (const nav of /** @type {const} */ (['top', 'side'])) {
		for (const [w, h] of SIZES) {
			const tag = `${w}x${h} ${nav}`;
			const p = await openPage({ width: w, height: h, nav });
			const c = await p.eval(COMMON);
			const cap = capFor(w);
			const g = gutterFor(w);
			const free = nav === 'top' ? w - 2 * g : w - sideCont(w) - g;
			const want = Math.min(cap, free);
			const wantLeft = nav === 'top' ? (w - want) / 2 : sideCont(w) + (free - want) / 2;
			check(
				`${tag}: --page-max is ${cap} and the content box is ${want}px, centred in what the navigation leaves`,
				c.pageMax === cap && near(c.page.w, want) && near(c.page.l, wantLeft),
				JSON.stringify({ pageMax: c.pageMax, w: c.page.w, l: c.page.l, want, wantLeft })
			);
			check(
				`${tag}: the Ask pill is on the content box's middle`,
				near(c.pillMid, c.page.l + c.page.w / 2, 2),
				`pill ${c.pillMid}, page ${c.page.l + c.page.w / 2}`
			);
			if (nav === 'top')
				check(
					`${tag}: the capsule's edge is the content box's edge`,
					near(c.capsule.l, c.page.l, 5) && near(c.capsule.w, c.page.w, 10),
					JSON.stringify({ capsule: c.capsule.l, page: c.page.l })
				);
			else
				check(
					`${tag}: the nav band ends where the page begins, so it never blurs the page`,
					!!c.band && c.band.r <= c.page.l + 0.5,
					`band ${c.band && c.band.r}, page ${c.page.l}`
				);
			check(
				`${tag}: the body role is ${w >= 1680 ? 17 : 15}px (the type step from 1680, the desktop column below)`,
				c.body === (w >= 1680 ? 17 : 15),
				String(c.body)
			);
			check(`${tag}: no horizontal scroll on Home`, !c.hscroll, String(c.scrollW));

			const hm = await p.eval(HOME);
			const composed = hm.areaMain.w >= 640;
			check(
				`${tag}: the stage's column is ${Math.round(hm.areaMain.w)}px, so the hero is ${composed ? 'a composition' : 'one column'}`,
				composed
					? hm.head.r <= hm.time.l + 1 && hm.head.t < hm.time.b && hm.time.t < hm.head.b
					: hm.title.b <= hm.clock.t + 1,
				JSON.stringify({ head: hm.head, time: hm.time })
			);
			check(
				`${tag}: the day bar and the week are under the head and the countdown`,
				hm.rail.t >= Math.max(hm.head.b, hm.time.b - 1) - 2 && hm.week.t >= hm.rail.b,
				JSON.stringify({ rail: hm.rail.t, head: hm.head.b, time: hm.time.b })
			);
			check(
				`${tag}: the reading order is eyebrow, state, title, meta, countdown, label, day bar, week, facts`,
				hm.ordered
			);
			check(
				`${tag}: the title is 56px, the line under it 19, the label 15`,
				hm.titleFs === 56 && hm.metaFs === 19 && hm.labelFs === 15,
				`${hm.titleFs}/${hm.metaFs}/${hm.labelFs}`
			);
			check(
				`${tag}: the numerals are ${w >= 1680 ? 150 : 136}px (the one cap) at the most, and the glass look is chosen`,
				hm.numeralFs <= (w >= 1680 ? 150 : 136) && hm.numeralFs >= 96 && hm.clockStyle === 'glass',
				`${hm.numeralFs} ${hm.clockStyle}`
			);
			if (hm.numeralInk)
				check(
					`${tag}: the numerals sit inside their cell`,
					hm.numeralInk.r <= hm.time.r + 1 && hm.numeralInk.l >= hm.time.l - 1,
					JSON.stringify({ ink: hm.numeralInk, cell: hm.time })
				);
			if (h === 720)
				check(
					`${tag}: at 720 high the hero, the day bar and the week are above the fold and the facts at least partly`,
					hm.foot.b <= h && hm.rail.b <= h && hm.facts.t < h - 24,
					JSON.stringify({ footBottom: hm.foot.b, factsTop: hm.facts.t })
				);
			if (h === 720) {
				// the Ask pill floats over the page by design; at the END of the page it must be clear of the last card
				const end = await p.eval(`(async () => {
					window.scrollTo(0, document.documentElement.scrollHeight);
					await new Promise((r) => setTimeout(r, 300));
					const pill = document.querySelector('.ask-fab').getBoundingClientRect();
					const last = Math.max(...['.area-ai', '.stage-side'].map((s) => document.querySelector(s).getBoundingClientRect().bottom));
					return { pillTop: pill.top, last, hidden: getComputedStyle(document.querySelector('.ask-fab')).visibility === 'hidden' };
				})()`);
				check(
					`${tag}: at the end of the page the last card ends clear of the Ask pill`,
					end.hidden || end.last <= end.pillTop - 4,
					JSON.stringify(end)
				);
			}
			if (h === 900)
				check(
					`${tag}: at 900 high the briefing begins in the first viewport`,
					hm.brief.t < h,
					`brief top ${hm.brief.t}`
				);
			await p.close();

			// the same, with a wallpaper: head card and bare countdown side by side, the foot card under them
			const pw = await openPage({ width: w, height: h, nav, photo: 'calm-dark' });
			const hw = await pw.eval(HOME);
			const cw = hw.areaMain.w >= 640;
			check(
				`${tag} + wallpaper: ${cw ? 'the head card and the bare countdown are side by side' : 'three blocks, in one column'}, and the digits are never inside a glass card`,
				!hw.digitsInGlass &&
					(cw
						? hw.split &&
							hw.head.r <= hw.time.l + 1 &&
							hw.foot.t >= Math.max(hw.head.b, hw.time.b) - 2
						: hw.time.t >= hw.head.b - 1),
				JSON.stringify({
					split: hw.split,
					head: hw.head,
					time: hw.time,
					foot: hw.foot,
					inGlass: hw.digitsInGlass
				})
			);
			check(`${tag} + wallpaper: the reading order is the same`, hw.ordered);
			if (h === 720)
				check(
					`${tag} + wallpaper: at 720 high the foot card (day bar, week) is above the fold and the facts at least partly`,
					hw.foot.b <= h && hw.facts.t < h - 24,
					JSON.stringify({ footBottom: hw.foot.b, factsTop: hw.facts.t })
				);
			if (h === 900)
				check(
					`${tag} + wallpaper: at 900 high the facts are above the fold`,
					hw.facts.t < h,
					`facts top ${hw.facts.t}`
				);
			// one numeral cap: the photo's digits and the flat ground's are within a tenth of each other
			check(
				`${tag}: a wallpaper changes the countdown by less than a tenth (${hm.numeralFs} flat, ${hw.numeralFs} photo, ${hw.clockStyle})`,
				Math.abs(hm.numeralFs - hw.numeralFs) / hm.numeralFs <= 0.1
			);
			check(
				`${tag} + wallpaper: no horizontal scroll`,
				!(await pw.eval(`document.documentElement.scrollWidth > innerWidth`))
			);
			await pw.close();

			// 2. Calendar
			const pc = await openPage({ width: w, height: h, nav, path: '/calendar' });
			const k = await pc.eval(CAL);
			const cc = await pc.eval(COMMON);
			check(`${tag}: no horizontal scroll on the Calendar`, !cc.hscroll, String(cc.scrollW));
			check(
				`${tag}: the Calendar has two columns, cells 76px or more wide with nothing colliding, and no event title cut`,
				k.cols === 2 && k.cell.w >= 76 && k.collide === 0 && k.clipped === 0 && k.truncated === 0,
				JSON.stringify({
					cols: k.cols,
					cell: k.cell && k.cell.w,
					collide: k.collide,
					clipped: k.clipped
				})
			);
			check(
				`${tag}: the month's name is the page title (28px) on the middle of its grid, and larger than the day card's (22)`,
				k.titleFs === 28 && k.ddFs === 22 && near(k.titleMid, k.gridMid, 1.5),
				JSON.stringify({
					titleFs: k.titleFs,
					ddFs: k.ddFs,
					titleMid: k.titleMid,
					gridMid: k.gridMid
				})
			);
			check(
				`${tag}: a day cell follows the window's height (72px to 112px)`,
				k.cell.h >= 72 - 0.5 && k.cell.h <= 112 + 0.5 && (h < 900 ? k.cell.h < 100 : k.cell.h > 90),
				String(k.cell.h)
			);
			check(
				`${tag}: Today is as tall as the arrows (36px)`,
				near(k.today.h, k.prev.h, 1),
				`${k.today.h} / ${k.prev.h}`
			);
			if (h === 720)
				check(
					`${tag}: at 720 high the month's grid ends clear of the bottom edge blur`,
					k.grid.b <= h - 72,
					String(k.grid.b)
				);
			await pc.close();

			// 3. Settings
			const ps = await openPage({ width: w, height: h, nav, path: '/settings' });
			const t = await ps.eval(SET);
			const sc = await ps.eval(COMMON);
			check(`${tag}: no horizontal scroll on Settings`, !sc.hscroll, String(sc.scrollW));
			check(
				`${tag}: Settings is the content box (its title and cards start on its edge), in ${sc.page.w >= 1360 ? 'three' : 'two'} columns`,
				near(t.wrap.l, sc.page.l, 1) &&
					near(t.wrap.w, sc.page.w, 1) &&
					t.columns === (sc.page.w >= 1360 ? '3' : '2') &&
					near(t.title.l, sc.page.l, 1),
				JSON.stringify({
					wrap: t.wrap && [t.wrap.l, t.wrap.w],
					page: [sc.page.l, sc.page.w],
					columns: t.columns
				})
			);
			check(
				`${tag}: no row has a 500px field of nothing between its label and its control, and the page is not 2000px tall`,
				t.gapMax < 420 && t.docH < 2000,
				`gap ${Math.round(t.gapMax)}, page ${t.docH}`
			);
			check(
				`${tag}: a field is 40px high and ${w >= 1680 ? 17 : 15}px on a mouse`,
				!!t.input && near(t.input.h, 40, 1.5) && t.input.fs === (w >= 1680 ? 17 : 15),
				JSON.stringify(t.input)
			);
			// reading order: the first group is above the second in the left column
			check(
				`${tag}: the cards are in two columns, left then right`,
				t.groups[0].l < t.groups[2].l && t.groups[0].t < t.groups[1].t + 1,
				JSON.stringify(t.groups.slice(0, 3).map((x) => x && [Math.round(x.l), Math.round(x.t)]))
			);
			await ps.close();
		}
	}

	// 4. no horizontal scroll at any width from 320 to 2560, in both navs, on all three pages
	for (const nav of /** @type {const} */ (['top', 'side'])) {
		for (const path of ['/', '/calendar', '/settings']) {
			/** @type {string[]} */ const bad = [];
			for (const w of [
				320, 360, 390, 430, 600, 700, 768, 861, 900, 1024, 1100, 1280, 1680, 2200, 2560
			]) {
				const p = await openPage({ width: w, height: w < 700 ? 800 : 900, nav, path });
				const c = await p.eval(COMMON);
				if (c.hscroll) bad.push(`${w}:${c.scrollW}`);
				await p.close();
			}
			check(
				`${nav} nav, ${path}: no horizontal scroll from 320 to 2560`,
				bad.length === 0,
				bad.join(' ')
			);
		}
	}

	// 5. the narrow desktop with a sidebar: Home and the Calendar follow the width the page has, not the window's
	for (const [w, h] of /** @type {[number, number][]} */ ([
		[861, 700],
		[900, 760],
		[1024, 768],
		[1100, 800]
	])) {
		const tag = `${w}x${h} side`;
		const p = await openPage({ width: w, height: h, nav: 'side', path: '/calendar' });
		const k = await p.eval(CAL);
		check(
			`${tag}: Calendar cells never collide (the numeral and the count, the word, the day card's names)`,
			k.collide === 0 && k.clipped === 0 && k.truncated === 0,
			JSON.stringify({
				collide: k.collide,
				clipped: k.clipped,
				truncated: k.truncated,
				cell: k.cell.w
			})
		);
		await p.close();
		const ph = await openPage({ width: w, height: h, nav: 'side' });
		const hm = await ph.eval(HOME);
		const c = await ph.eval(COMMON);
		check(
			`${tag}: Home has ${c.page.w >= 800 ? 'two columns' : 'one column'} for a page ${Math.round(c.page.w)}px wide`,
			hm.stageCols === (c.page.w >= 800 ? 2 : 1),
			`${hm.stageCols} columns`
		);
		check(
			`${tag}: the nav band does not reach the page`,
			!!c.band && c.band.r <= c.page.l + 0.5,
			`band ${c.band && c.band.r}, page ${c.page.l}`
		);
		await ph.close();
	}
	{
		const p = await openPage({ width: 1024, height: 768, nav: 'top' });
		const hm = await p.eval(HOME);
		check(
			'1024x768 top: Home is two columns (a viewport query had made it one), and Today is in the first viewport',
			hm.stageCols === 2 && hm.side.t < 768 && hm.side.b > 400,
			JSON.stringify({ cols: hm.stageCols, side: hm.side })
		);
		await p.close();
	}

	// 6. a long period name never makes the hero taller than three title lines
	{
		const long = 'AP Environmental Science and Society with a very long name that goes on';
		for (const nav of /** @type {const} */ (['top', 'side']))
			for (const [w, h, photo] of /** @type {[number, number, string | null][]} */ ([
				[1280, 720, null],
				[1280, 720, 'calm-dark'],
				[1440, 900, null]
			])) {
				const p = await openPage({ width: w, height: h, nav, photo, names: { PERIOD_3: long } });
				const hm = await p.eval(HOME);
				const t = hm.title;
				check(
					`${w}x${h} ${nav}${photo ? ' + wallpaper' : ''}: a 70-character period name is at most three title lines and stays inside its card`,
					hm.titleLines <= 3 &&
						t.h <= 3 * 44 * 1.05 + 2 * 0.1 * 44 + 2 &&
						!(await p.eval(`document.documentElement.scrollWidth > innerWidth`)),
					`${hm.titleLines} lines, ${t.h}px, ${hm.titleFs}px`
				);
				check(
					`${w}x${h} ${nav}${photo ? ' + wallpaper' : ''}: the long name steps down one rung (44px)`,
					hm.titleFs === 44,
					String(hm.titleFs)
				);
				await p.close();
			}
	}

	// 6b. a wallpaper changes the Settings title and captions into chips and moves no card
	{
		const top = async (/** @type {string | null} */ photo) => {
			const p = await openPage({ width: 1440, height: 900, path: '/settings', photo });
			const r = await p.eval(
				`(() => { const g = document.querySelector('.settings-wrap > .group'); return { card: g.querySelector('.surface').getBoundingClientRect().top, groups: [...document.querySelectorAll('.settings-wrap > .group')].map((x) => x.getBoundingClientRect().top), chip: document.querySelector('.set-title').classList.contains('glass') }; })()`
			);
			await p.close();
			return r;
		};
		const a = await top(null);
		const b = await top('calm-dark');
		check(
			'Settings: setting a wallpaper (the title and the captions become glass chips) moves no card by more than 3px',
			b.chip &&
				!a.chip &&
				b.groups.every(
					(/** @type {number} */ y, /** @type {number} */ i) => Math.abs(y - a.groups[i]) <= 3
				),
			JSON.stringify({ without: a.groups.slice(0, 3), with: b.groups.slice(0, 3) })
		);
	}

	// 7. reduced transparency and more contrast: the composition and the digits hold without glass
	for (const media of [
		[{ name: 'prefers-reduced-transparency', value: 'reduce' }],
		[{ name: 'prefers-contrast', value: 'more' }]
	]) {
		const p = await openPage({ width: 1440, height: 900, media, photo: 'calm-dark' });
		const hm = await p.eval(HOME);
		check(
			`${media[0].name}: the composition and the countdown hold (${hm.clockStyle})`,
			hm.split && hm.head.r <= hm.time.l + 1 && hm.numeralInk && hm.numeralInk.r <= hm.time.r + 1,
			JSON.stringify({ split: hm.split, style: hm.clockStyle })
		);
		await p.close();
	}

	// 8. the phone: the page keeps its own sizes (the picture diff is the verifier's; these are its numbers)
	for (const [w, h] of /** @type {[number, number][]} */ ([
		[320, 568],
		[360, 740],
		[390, 844],
		[430, 932]
	])) {
		const tag = `${w}x${h} phone`;
		const p = await openPage({ width: w, height: h });
		const hm = await p.eval(HOME);
		const c = await p.eval(COMMON);
		const t6 = Math.min(68, Math.max(48, 0.06 * w)); // --font-size-6xl: clamp(3rem, 6vw, 68px)
		check(
			`${tag}: one column in reading order, the hero title is the Hero display rung, the body is 17px`,
			hm.stageCols === 1 &&
				hm.title.b <= hm.clock.t + 1 &&
				near(hm.titleFs, t6, 0.6) &&
				c.body === 17,
			JSON.stringify({ cols: hm.stageCols, titleFs: hm.titleFs, t6, body: c.body })
		);
		check(
			`${tag}: the line under the title is 15px and the label 13px (Secondary text and fine print: the phone's roles)`,
			hm.metaFs === 15 && hm.labelFs === 13,
			`${hm.metaFs}/${hm.labelFs}`
		);
		check(`${tag}: no horizontal scroll`, !c.hscroll, String(c.scrollW));
		await p.close();
		// over a photo the label is a glass chip and keeps the system's 12px on a phone
		const pp = await openPage({ width: w, height: h, photo: 'calm-dark' });
		const hp = await pp.eval(HOME);
		check(
			`${tag} + wallpaper: three blocks in one column, the label chip is 12px`,
			!hp.split ? false : hp.stageCols === 1 && hp.labelFs === 12 && hp.time.t >= hp.head.b - 1,
			JSON.stringify({ split: hp.split, labelFs: hp.labelFs })
		);
		await pp.close();
		const ps = await openPage({ width: w, height: h, path: '/settings' });
		const t = await ps.eval(SET);
		check(
			`${tag}: a Settings field is 44px high and 17px (the iOS zoom guard)`,
			!!t.input && t.input.h >= 43.5 && t.input.fs === 17,
			JSON.stringify(t.input)
		);
		check(`${tag}: Settings is one column`, t.columns === 'auto', t.columns);
		await ps.close();
		const pc = await openPage({ width: w, height: h, path: '/calendar' });
		const k = await pc.eval(CAL);
		check(
			`${tag}: the Calendar is one column and its cells are square, at least 44px high, as before`,
			k.cols === 1 && near(k.cell.h, Math.max(44, k.cell.w), 1.5),
			JSON.stringify({ cols: k.cols, cell: k.cell && [k.cell.w, k.cell.h] })
		);
		await pc.close();
	}

	check(
		'no uncaught page errors and no console errors',
		pageErrors.length === 0,
		pageErrors.join(' | ')
	);
}

try {
	await run();
} catch (e) {
	failed++;
	console.log(
		'FAIL  the layout smoke test could not finish: ' + (e instanceof Error ? e.message : e)
	);
} finally {
	try {
		await send('Browser.close');
	} catch {
		/* already gone */
	}
	proc.kill();
	await sleep(500);
	try {
		rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
	} catch {
		/* the profile is in the temp dir either way */
	}
	console.log(
		failed ? `\n${failed} check(s) FAILED, ${passed} passed` : `\nAll ${passed} checks passed`
	);
	process.exit(failed ? 1 : 0);
}

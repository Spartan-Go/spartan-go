#!/usr/bin/env node
/**
 * Browser smoke test for the desktop layout (headless Chrome over the DevTools protocol; Node 24, no packages).
 *
 *   npm run build && npx vite preview --port 4311 --strictPort --host 127.0.0.1     # the PRODUCTION build
 *   npm run cf:dev -- --port 4311                    # or the same build in workerd, as Cloudflare Pages runs it
 *   CDP_PORT=9631 node scripts/layout-smoke.mjs http://127.0.0.1:4311
 *   CHROME="/path/to/chrome" CDP_PORT=9631 node scripts/layout-smoke.mjs http://localhost:5173   # the dev server works too
 *
 * Why it exists: the layout decides itself from the width the page is given (container queries on .page, the stage and
 * the month card), from the window's width and height, and from the pointer, and none of that is visible to a unit
 * test. src/lib/guards/layout.spec.js reads the stylesheets; this measures what a real Chrome draws, in the built app, at
 * 1280x720, 1440x900, 1920x1080 and 2560x1440, in both navigations, with and without a wallpaper, and at the phone
 * sizes (which must not have moved: the phone's own sizes are measured here, and the page-by-page picture diff against
 * the previous build is in the verifier's hands).
 *
 * It checks: the content box at each width tier and its centring (both navs, the Ask pill on its middle, the capsule's
 * edge on the page's, the nav band ending where the page begins); no horizontal scroll at any width from 320 to 2560 on
 * all three pages; the Home hero as ONE COLUMN at every width (the eyebrow, the head, the numerals on their own row, the
 * caption, the day bar and the week, with and without a wallpaper, the digits never inside a glass card, the reading
 * order intact, the numerals plain ink on the flat ground and as big as Nov 16's); the first
 * viewport (at 1280x720 the hero, the day bar and the week above the fold and the facts at least partly; at 1440x900 the
 * briefing begins above it); the type step and the numeral cap; a long period name; the Calendar (cells, the month's
 * name on the middle of its grid, the window-height cell, no collisions at any width); Settings (the page's edge, two
 * columns, the gap between a label and its control, the 40px field); a tablet with a coarse pointer (a long name, the
 * hero's three lines); the end of each page clear of the Ask pill; a long word in the Today rail; the accent swatch's
 * focus ring; and the phone. Exit code 0 when all pass, 1 otherwise. Everything it starts, it stops.
 *
 * Chrome's own on-device AI card (Settings > Offline) appears in the second page load of a profile that can run it, and
 * it is 125px of page. Every page here gets a LanguageModel of its own (none, or one that can be downloaded), so a run
 * measures the same page on every machine.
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
 * @param {{ width: number, height: number, path?: string, nav?: 'top' | 'side', photo?: string | null, scheme?: 'light' | 'dark', media?: { name: string, value: string }[], names?: Record<string, string>, time?: number, touch?: boolean, ondevice?: 'unavailable' | 'downloadable', settings?: Record<string, unknown>, yourName?: string, tz?: string, requests?: { url: string, body: string }[], ready?: string }} o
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
	time = MON,
	touch = false,
	ondevice = 'unavailable',
	settings = {},
	yourName = '',
	tz = '',
	requests = null,
	ready: readyWhen = ''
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
		mobile: touch || width < 700
	});
	// A tablet: a coarse pointer and no hover, the way an iPad reports them (the desktop column is for a fine pointer)
	if (touch) {
		await s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
		media = [{ name: 'pointer', value: 'coarse' }, { name: 'hover', value: 'none' }, ...media];
	}
	// Only when asked (the name-greeting checks): the phone's own time zone, to show that the school's clock is the one used.
	if (tz) await s('Emulation.setTimezoneOverride', { timezoneId: tz });
	// Only when asked: every request the page makes, with its body, so a check can show that a name never leaves the phone.
	if (requests)
		listeners.push((m) => {
			if (m.sessionId !== sessionId || m.method !== 'Network.requestWillBeSent') return;
			requests.push({ url: m.params.request.url, body: m.params.request.postData ?? '' });
		});
	await s('Emulation.setEmulatedMedia', {
		media: 'screen',
		features: [{ name: 'prefers-color-scheme', value: scheme }, ...media]
	});
	// The page's own on-device model: none, or one that could be downloaded (the Offline card).
	await s('Page.addScriptToEvaluateOnNewDocument', {
		source: `globalThis.LanguageModel = { availability: async () => ${JSON.stringify(ondevice)}, create: async () => { throw new Error('not here'); } };`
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
		/** A screenshot of a rectangle, as base64: two of them are the same when no pixel moved. @param {{ x: number, y: number, width: number, height: number }} clip */
		async shot(clip) {
			const r = await s('Page.captureScreenshot', {
				format: 'png',
				clip: { ...clip, scale: 1 }
			});
			return /** @type {string} */ (r.data);
		},
		/** Typed text, one character at a time, as a keyboard sends it (the field must have the focus). @param {string} text */
		async type(text) {
			for (const ch of text) await s('Input.insertText', { text: ch });
		},
		/** One key press, as a keyboard sends it. @param {string} key @param {number} vk */
		async press(key, vk) {
			for (const type of ['keyDown', 'keyUp'])
				await s('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: vk });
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
		localStorage.setItem('spartan.settings', JSON.stringify({ grade: 'highSchool', nav: ${JSON.stringify(nav)}, ...${JSON.stringify(settings)} }));
		if (${JSON.stringify(yourName)}) localStorage.setItem('spartan.name', ${JSON.stringify(yourName)});
		localStorage.setItem('spartan.seen', '9.9');
		localStorage.setItem('spartan.names', ${JSON.stringify(JSON.stringify(names))});
		const photo = ${JSON.stringify(photo)};
		if (photo) localStorage.setItem('spartan.wallpaper', await (${drawPhoto})(photo));
		return true;
	})()`);
	await page.goto(ORIGIN + path);
	const ready =
		readyWhen ||
		(path === '/'
			? `!!document.querySelector('.stage-clock')`
			: path === '/calendar'
				? `!!document.querySelector('.cal-wrap .cell')`
				: `!!document.querySelector('.settings-wrap .input')`);
	if (!(await waitFor(page, ready))) throw new Error(`${path} never appeared`);
	await sleep(500);
	return page;
}

/** A 1280x800 calm dark photo (or a near-white one), in a canvas, as a JPEG data URL. Both take the plate. @param {string} kind */
function drawPhoto(kind) {
	const c = document.createElement('canvas');
	c.width = 1280;
	c.height = 800;
	const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
	if (kind === 'bright') {
		// a near-white photo (the countdown is on the plate over any photo, calm or not)
		g.fillStyle = '#f2f4f6';
		g.fillRect(0, 0, 1280, 800);
	} else {
		const k = g.createLinearGradient(0, 0, 0, 800);
		k.addColorStop(0, '#26303f');
		k.addColorStop(1, '#1c2430');
		g.fillStyle = k;
		g.fillRect(0, 0, 1280, 800);
	}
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
	const cards = document.querySelectorAll('.stage-plate.glass').length;
	const head = q('.stage-head');
	const stageCols = getComputedStyle(q('.stage')).gridTemplateColumns.split(' ').length;
	return {
		ordered, cards, stageCols, areaMain: R(q('.area-main')), head: R(head), headCard: R(q('.stage-plate')), time: R(time), clock: R(q('.stage-clock')),
		label: R(q('.stage-clock-label')), rail: R(q('.stage-rail')), week: R(q('.stage-week')), foot: R(heroBlock), facts: R(q('.stage-facts')),
		brief: R(q('.area-ai')), title: R(q('.stage-title')), side: R(q('.stage-side')),
		digitsInGlass: !!(time && time.closest('.glass')), clockStyle: time && time.dataset.clockStyle, ground: time && time.dataset.clockGround,
		titleFs: fs('.stage-title'), noteFs: fs('.wk-cell .t'), metaFs: fs('.stage-meta'), labelFs: fs('.stage-clock-label'), numeralFs: fs('.stage-clock'),
		titleLines: (() => { const t = q('.stage-title'); return t ? Math.round(t.getBoundingClientRect().height / (parseFloat(getComputedStyle(t).fontSize) * parseFloat(getComputedStyle(t).lineHeight) / parseFloat(getComputedStyle(t).fontSize))) : 0; })(),
		numeralInk: (() => { const run = q('.stage-clock [data-run]'); return run ? R(run) : null; })()
	};
})()`;
// What the hello line and the caption around it look like (only in the name checks).
const NAMEHERO = `(() => {
	const q = (s) => document.querySelector(s);
	const R = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
	const hello = q('.stage-hello');
	const eb = q('.stage-eyebrow');
	const date = eb ? (hello ? hello.nextElementSibling : eb.querySelector(':scope > span')) : null;
	const cs = hello ? getComputedStyle(hello) : null;
	const ecs = eb ? getComputedStyle(eb) : null;
	const main = q('.stage-main');
	return {
		hello: R(hello), eyebrow: R(eb), date: R(date), state: R(q('.stage-state')), plate: R(hello && hello.closest('.stage-plate')),
		text: hello ? hello.textContent : null,
		eyebrowText: eb ? eb.textContent.replace(/\\s+/g, ' ').trim() : null,
		dateText: date ? date.textContent.trim() : null,
		greetings: main ? (main.textContent.match(/Good (morning|afternoon|evening)/g) || []).length : 0,
		inGlass: !!(hello && hello.closest('.glass')),
		cards: document.querySelectorAll('.stage-plate.glass').length,
		digitsInGlass: !!(q('.stage-time') && q('.stage-time').closest('.glass')),
		over: hello ? hello.scrollWidth > hello.clientWidth + 1 : false,
		tov: cs && cs.textOverflow, lh: cs && parseFloat(cs.lineHeight),
		color: cs && cs.color, ecolor: ecs && ecs.color, fw: cs && cs.fontWeight, tt: cs && cs.textTransform,
		anim: cs && cs.animationName, trans: cs && cs.transitionDuration, userSelect: cs && cs.userSelect,
		media: hello ? hello.querySelectorAll('img,svg,canvas,video,picture').length : 0, bgImg: cs && cs.backgroundImage,
		b: !!(hello && hello.querySelector('b')), script: !!(hello && hello.querySelector('script')),
		hscroll: document.documentElement.scrollWidth > innerWidth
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
		if (b.top > Math.max(a.bottom, dd.bottom) - 2) return null; // a stacked row: the control is under its label
		return b.left - Math.max(a.right, dd.right);
	}).filter((x) => x !== null);
	const inp = q('.input');
	const lab = q('.field label');
	const stackRow = q('.setting.stack');
	const stacked = !!stackRow && getComputedStyle(stackRow).flexDirection === 'column';
	// how far apart the two columns end, above the classes card (the cards cannot be split, so this is what is left)
	const wide = q('.group--wide'); const wt = wide ? wide.getBoundingClientRect().top + scrollY : 0;
	const wl = wrap.getBoundingClientRect().left;
	const before = [...document.querySelectorAll('.settings-wrap > section.group')].filter((g) => g !== wide && g.getBoundingClientRect().top + scrollY < wt).map((g) => ({ l: g.getBoundingClientRect().left, b: g.getBoundingClientRect().bottom + scrollY }));
	const lb = Math.max(0, ...before.filter((g) => g.l < wl + 5).map((g) => g.b)), rb = Math.max(0, ...before.filter((g) => g.l >= wl + 5).map((g) => g.b));
	return {
		stacked, labelFs: lab ? parseFloat(getComputedStyle(lab).fontSize) : null, hole: Math.abs(lb - rb),
		offline: [...document.querySelectorAll('.eyebrow')].some((e) => /offline/i.test(e.textContent)),
		swatchRows: (() => { const rows = {}; for (const b of document.querySelectorAll('.swatch-btn')) { const t = Math.round(b.getBoundingClientRect().top); rows[t] = (rows[t] || 0) + 1; } return Object.values(rows); })(),
		wrap: R(wrap), title: R(q('.set-title')), columns: getComputedStyle(wrap).columnCount, gapMax: Math.max(...gaps),
		input: inp ? { h: inp.getBoundingClientRect().height, fs: parseFloat(getComputedStyle(inp).fontSize), minH: parseFloat(getComputedStyle(inp).minHeight) } : null,
		groups: [...document.querySelectorAll('.settings-wrap > .group')].map((g) => R(g)), docH: document.documentElement.scrollHeight
	};
})()`;

/** The cap of the content box at a window width (the width tiers in src/app.css). @param {number} vw */
const capFor = (vw) => (vw >= 2200 ? 1560 : vw >= 1680 ? 1400 : 1240);
const gutterFor = (/** @type {number} */ vw) => Math.min(20, Math.max(16, vw * 0.05));
// The optional "Your name" field in Settings > Your school is one more row (about 105px) in the two-column page, so every
// page-height ceiling below sits NAME_ROW higher than it did before it (2000, 2300 and 2400 became 2100, 2400 and 2500).
// What they guard is a hole or a runaway page, and the measured margins under the new ceilings are the old margins.
const NAME_ROW = 100;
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
			check(
				`${tag}: the stage's column is ${Math.round(hm.areaMain.w)}px and the hero is ONE column: the head, then the numerals on their own row under it, on the same left edge`,
				hm.head.b <= hm.time.t + 1 &&
					hm.title.b <= hm.clock.t + 1 &&
					near(hm.head.l, hm.time.l, 1) &&
					near(hm.time.w, hm.head.w, 1) &&
					hm.cards === 0,
				JSON.stringify({ head: hm.head, time: hm.time, cards: hm.cards })
			);
			check(
				`${tag}: the caption is directly under the numerals, then the day bar and the week`,
				hm.label.t >= hm.clock.b - 40 &&
					hm.label.t < hm.rail.t &&
					hm.rail.t >= hm.time.b - 2 &&
					hm.week.t >= hm.rail.b,
				JSON.stringify({
					label: hm.label.t,
					clockBottom: hm.clock.b,
					rail: hm.rail.t,
					time: hm.time.b
				})
			);
			check(
				`${tag}: the reading order is eyebrow, state, title, meta, countdown, label, day bar, week, facts`,
				hm.ordered
			);
			check(
				`${tag}: the week strip's notes are ${w >= 1680 ? 13 : 12}px (Fine print: the role, so they step with the column)`,
				hm.noteFs === (w >= 1680 ? 13 : 12),
				String(hm.noteFs)
			);
			check(
				`${tag}: the title is 56px, the line under it 19, the label 15`,
				hm.titleFs === 56 && hm.metaFs === 19 && hm.labelFs === 15,
				`${hm.titleFs}/${hm.metaFs}/${hm.labelFs}`
			);
			check(
				`${tag}: the numerals are plain ink, ${w >= 1680 ? 150 : 136}px (the one cap, Nov 16's size) where the column holds it`,
				hm.numeralFs === (w >= 1680 ? 150 : 136) && hm.clockStyle === 'solid',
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
					`${tag}: at 720 high the hero, the day bar and the week are above the fold and the facts at least partly (one column)`,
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

			// the same, with a wallpaper: the head card, the countdown on its plate and the foot card in one column
			const pw = await openPage({ width: w, height: h, nav, photo: 'calm-dark' });
			const hw = await pw.eval(HOME);
			check(
				`${tag} + wallpaper: three blocks in one column (the head card, the bare countdown, the foot card), and the digits are never inside a glass card`,
				!hw.digitsInGlass &&
					hw.cards === 2 &&
					hw.headCard.b <= hw.time.t + 1 &&
					hw.foot.t >= hw.time.b - 2 &&
					near(hw.headCard.l, hw.foot.l, 1) &&
					near(hw.headCard.w, hw.foot.w, 1),
				JSON.stringify({
					cards: hw.cards,
					head: hw.headCard,
					time: hw.time,
					foot: hw.foot,
					inGlass: hw.digitsInGlass
				})
			);
			check(`${tag} + wallpaper: the reading order is the same`, hw.ordered);
			if (h === 720)
				// one column over a photo is three blocks (two cards and the band between them): the day bar is in the first
				// viewport and the week begins in it, and the facts are under the fold (the side-by-side hero that kept them
				// above it is gone, by the owner's choice of Nov 16's layout)
				check(
					`${tag} + wallpaper: at 720 high the day bar is above the fold and the week begins above it`,
					hw.rail.b <= h && hw.week.t < h,
					JSON.stringify({
						railBottom: hw.rail.b,
						weekTop: hw.week.t,
						footBottom: hw.foot.b,
						factsTop: hw.facts.t
					})
				);
			if (h === 900)
				check(
					`${tag} + wallpaper: at 900 high the facts are above the fold`,
					hw.facts.t < h,
					`facts top ${hw.facts.t}`
				);
			// one numeral cap: the plate's digits and the flat ground's ink are the same size on a desktop
			check(
				`${tag}: a wallpaper does not change the size of the countdown (${hm.numeralFs} flat, ${hw.numeralFs} photo, ${hw.clockStyle}): it is the plate, in ink`,
				Math.abs(hm.numeralFs - hw.numeralFs) <= 1 && hw.clockStyle === 'plate'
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
				`${tag}: no row has a 500px field of nothing between its label and its control, and the page is not ${2000 + NAME_ROW}px tall`,
				t.gapMax < 420 && t.docH < 2000 + NAME_ROW && !t.offline,
				`gap ${Math.round(t.gapMax)}, page ${t.docH}, offline card ${t.offline}`
			);
			check(
				`${tag}: a form label is ${w >= 1680 ? 13 : 12}px (Fine print: the role, so it steps with the column)`,
				t.labelFs === (w >= 1680 ? 13 : 12),
				String(t.labelFs)
			);
			check(
				`${tag}: a field is 40px high and ${w >= 1680 ? 17 : 15}px on a mouse`,
				!!t.input && near(t.input.h, 40, 1.5) && t.input.fs === (w >= 1680 ? 17 : 15),
				JSON.stringify(t.input)
			);
			// the eight accent swatches are one row, or two even ones: a wrap never leaves one, two or three alone
			check(
				`${tag}: the accent swatches are one row of eight or two rows of four, never an orphan`,
				t.swatchRows.length === 1 ? t.swatchRows[0] === 8 : t.swatchRows.join('+') === '4+4',
				t.swatchRows.join('+')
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

	// 6a2. a single long WORD in a period name, on the smallest phones: it breaks inside the column and never pushes the page
	// sideways ("Environmental" is 312px at the phone's 48px, wider than a 320px phone's 288px column, and
	// "Entrepreneurship" is wider than a 390px phone's)
	for (const long of ['AP Environmental Science and Society', 'Entrepreneurship Seminar'])
		for (const [w, h] of /** @type {[number, number][]} */ ([
			[320, 700],
			[340, 740],
			[390, 844]
		])) {
			const p = await openPage({ width: w, height: h, names: { PERIOD_3: long } });
			const m = await p.eval(
				`(() => { const t = document.querySelector('.stage-title'); return { text: t.textContent.trim(), sw: t.scrollWidth, cw: t.clientWidth, doc: document.documentElement.scrollWidth, vw: innerWidth, fs: parseFloat(getComputedStyle(t).fontSize) }; })()`
			);
			check(
				`${w}px phone, "${long}": the title stays inside its column (no sideways scroll, nothing cut)`,
				m.text === long && m.sw <= m.cw + 1 && m.doc <= m.vw,
				JSON.stringify(m)
			);
			await p.close();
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

	// 6c. a tablet (a coarse pointer): the head is half a column there as on a desktop, so a long name is the same three
	// lines, inside its card, with and without a wallpaper (it was ten lines and cut at the card's edge)
	{
		const long = 'Advanced Placement Environmental Science and Society Seminar for Gifted Juniors';
		for (const [w, h] of /** @type {[number, number][]} */ ([
			[768, 1024],
			[1024, 768],
			[1180, 820]
		]))
			for (const photo of /** @type {(string | null)[]} */ ([null, 'calm-dark'])) {
				const tag = `${w}x${h} touch${photo ? ' + wallpaper' : ''}`;
				const p = await openPage({
					width: w,
					height: h,
					touch: true,
					photo,
					names: { PERIOD_3: long }
				});
				const hm = await p.eval(HOME);
				const inside = await p.eval(
					`(() => { const t = document.querySelector('.stage-title'); const c = t.closest('.stage-plate'); const a = t.getBoundingClientRect(), b = c.getBoundingClientRect(); return a.left >= b.left - 0.5 && a.right <= b.right + 0.5 && t.scrollWidth <= t.clientWidth + 1; })()`
				);
				check(
					`${tag}: a 78-character period name is at most three title lines (44px), whole inside its card, and the page does not scroll sideways`,
					hm.titleLines <= 3 &&
						hm.titleFs === 44 &&
						inside &&
						!(await p.eval(`document.documentElement.scrollWidth > innerWidth`)),
					`${hm.titleLines} lines, ${hm.titleFs}px, inside ${inside}`
				);
				check(
					`${tag}: the countdown is under the head, in one column, on a ${Math.round(hm.areaMain.w)}px stage`,
					// (over a photo the head is a glass card with its own padding: the card is what stands on the column's edge)
					(photo ? hm.headCard : hm.head).b <= hm.time.t + 1 &&
						hm.title.b <= hm.clock.t + 1 &&
						near((photo ? hm.headCard : hm.head).l, hm.time.l, 1),
					JSON.stringify({ head: photo ? hm.headCard : hm.head, time: hm.time })
				);
				await p.close();
			}
		// and the normal names stay one line, in a tablet's roles (a bigger phone's: one column)
		const p = await openPage({ width: 1024, height: 768, touch: true });
		const hm = await p.eval(HOME);
		check(
			'1024x768 touch: "Period 3" is one line of the Hero display rung, the line under it Secondary text (15), the label 13 (a tablet is a bigger phone: one column, the phone\'s roles)',
			hm.titleLines === 1 && hm.titleFs > 48 && hm.metaFs === 15 && hm.labelFs === 13,
			JSON.stringify({
				lines: hm.titleLines,
				title: hm.titleFs,
				meta: hm.metaFs,
				label: hm.labelFs
			})
		);
		await p.close();
	}

	// 6d. Settings in a narrow window with the sidebar (a page 700 to 870px wide): two columns, and a column under 420px
	// takes the phone's row; below 700 one column whose rows keep a gap under 420
	for (const [w, h, cols, stacked] of /** @type {[number, number, string, boolean][]} */ ([
		[1024, 768, '2', true],
		[1100, 800, '2', true],
		[1280, 720, '2', false],
		[900, 760, 'auto', false],
		[861, 700, 'auto', false]
	])) {
		const tag = `${w}x${h} side`;
		const p = await openPage({ width: w, height: h, nav: 'side', path: '/settings' });
		const t = await p.eval(SET);
		const c = await p.eval(COMMON);
		check(
			`${tag}: Settings has ${cols === '2' ? 'two columns' : 'one column'} for a page ${Math.round(c.page.w)}px wide, ${stacked ? 'with the phone row in a column under 420px' : 'with a row of label and control'}`,
			t.columns === cols && t.stacked === stacked && !c.hscroll,
			JSON.stringify({ columns: t.columns, stacked: t.stacked, page: c.page.w })
		);
		check(
			`${tag}: no row has a 420px field of nothing between its label and its control${cols === '2' ? ` and the page is under ${2300 + NAME_ROW}px` : ''}`,
			t.gapMax < 420 && (cols !== '2' || t.docH < 2300 + NAME_ROW),
			`gap ${Math.round(t.gapMax)}, page ${t.docH}`
		);
		await p.close();
	}
	// with Chrome's on-device AI card (Settings > Offline) there are five cards before the classes card: the layout holds
	for (const [nav, w, h] of /** @type {['top' | 'side', number, number][]} */ ([
		['top', 1440, 900],
		['side', 1280, 720],
		['side', 1024, 768]
	])) {
		const p = await openPage({
			width: w,
			height: h,
			nav,
			path: '/settings',
			ondevice: 'downloadable'
		});
		const t = await p.eval(SET);
		const c = await p.eval(COMMON);
		check(
			`${w}x${h} ${nav} + the Offline card: two columns, nothing sideways, the page under ${2400 + NAME_ROW}px, the columns no more than 250px apart`,
			t.offline && t.columns === '2' && !c.hscroll && t.docH < 2400 + NAME_ROW && t.hole <= 250,
			JSON.stringify({ offline: t.offline, columns: t.columns, page: t.docH, hole: t.hole })
		);
		await p.close();
	}

	// 6e. the end of a page is clear of the Ask pill: scroll to the end until the page stops growing (the Privacy card's
	// note arrives when the card is scrolled into view, and the page is 70px longer than it first was), then the last
	// element ends above the pill
	for (const nav of /** @type {const} */ (['top', 'side']))
		for (const path of ['/settings', '/calendar'])
			for (const [w, h] of SIZES) {
				const p = await openPage({ width: w, height: h, nav, path });
				/** @type {any} */ let end;
				let last = -1;
				for (let i = 0; i < 6; i++) {
					end = await p.eval(`(async () => {
						window.scrollTo({ top: 1e7, behavior: 'instant' });
						await new Promise((r) => setTimeout(r, 450));
						const pill = document.querySelector('.ask-fab').getBoundingClientRect();
						const page = document.querySelector('.page');
						const kids = [...page.querySelectorAll('.footer, .cal-wrap, .cal-side, .settings-wrap > *')].filter((e) => e.getBoundingClientRect().height);
						const bottom = Math.max(...kids.map((e) => e.getBoundingClientRect().bottom));
						return { pillTop: pill.top, bottom, h: document.documentElement.scrollHeight, y: scrollY, max: document.documentElement.scrollHeight - innerHeight };
					})()`);
					if (end.h === last && end.y >= end.max - 1) break;
					last = end.h;
				}
				check(
					`${w}x${h} ${nav} ${path}: at the end of the page the last element ends 8px or more above the Ask pill`,
					end.bottom <= end.pillTop - 8,
					JSON.stringify(end)
				);
				await p.close();
			}

	// 6f. one long word as a period name does not push the Today rail past its card (a column is never narrower than its
	// longest word unless it says minmax(0, 1fr))
	for (const nav of /** @type {const} */ (['top', 'side'])) {
		const p = await openPage({
			width: 1280,
			height: 720,
			nav,
			names: { PERIOD_3: 'Supercalifragilisticexpialidociousness' }
		});
		const c = await p.eval(COMMON);
		const over = await p.eval(
			`(() => { const r = document.querySelector('.day-rail'); const b = r.getBoundingClientRect(); return [...r.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > b.right + 0.5).length; })()`
		);
		check(
			`1280x720 ${nav}: a 38-letter word as a period name stays inside the Today rail and the page does not scroll sideways`,
			over === 0 && !c.hscroll,
			`${over} boxes past the card, scrollW ${c.scrollW}`
		);
		await p.close();
	}

	// 6g. the accent swatch has a focus ring (a box-shadow on ::after, not an outline): Tab to it and a pixel moves
	for (const [nav, w, h] of /** @type {['top' | 'side', number, number][]} */ ([
		['top', 1440, 900],
		['side', 1024, 768]
	])) {
		const p = await openPage({ width: w, height: h, nav, path: '/settings' });
		const at = async () =>
			p.eval(
				`(() => { const e = document.querySelector('.swatch-btn[aria-checked=true]'); e.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = e.getBoundingClientRect(); return { x: r.left - 14, y: r.top - 14, width: r.width + 28, height: r.height + 28 }; })()`
			);
		await at();
		await sleep(150);
		const before = await p.shot(await at());
		let focused = false;
		for (let i = 0; i < 80 && !focused; i++) {
			await p.press('Tab', 9);
			await sleep(30);
			focused = await p.eval(`document.activeElement.classList.contains('swatch-btn')`);
		}
		await sleep(250);
		const ring = await p.eval(
			`(() => { const e = document.activeElement; return { visible: e.matches(':focus-visible'), shadow: getComputedStyle(e, '::after').boxShadow }; })()`
		);
		const after = await p.shot(await at());
		check(
			`${w}x${h} ${nav}: the accent swatch has a visible focus ring on Tab (a ring on ::after, and its pixels change)`,
			focused && ring.visible && ring.shadow !== 'none' && before !== after,
			JSON.stringify({ focused, ring, same: before === after })
		);
		await p.close();
	}

	// 6h. the plate: over ANY photo (a calm one, or a near-white one) the countdown is in ink on a glass capsule, which is a
	// little smaller than the flat ground's digits only if its own padding makes it (never under 80% of them)
	for (const nav of /** @type {const} */ (['top', 'side']))
		for (const kind of ['calm-dark', 'bright']) {
			const flat = await openPage({ width: 1440, height: 900, nav });
			const pl = await openPage({ width: 1440, height: 900, nav, photo: kind });
			const a = await flat.eval(HOME);
			const b = await pl.eval(HOME);
			check(
				`1440x900 ${nav} + a ${kind} photo: the countdown is on the plate, between 80% and 100% of the flat size (${a.numeralFs} flat, ${b.numeralFs} plate)`,
				b.clockStyle === 'plate' &&
					b.numeralFs <= a.numeralFs + 1 &&
					b.numeralFs >= 0.8 * a.numeralFs,
				`${b.clockStyle}`
			);
			await flat.close();
			await pl.close();
		}

	// 6i. Home with a first name typed in Settings ("Good morning, Maya"). A hello line sits at the top of the caption, only
	// when a name is saved, and nothing else about the hero changes: with no name (none, empty, or a saved value that is not
	// text) every box is where it always was; with a name every box below the line moves by the same amount and keeps its
	// size; a long name, an emoji name and a name that reads right to left stay on one line and never push the page sideways;
	// it is real text in the caption's ink, there is no motion to turn off, and it follows the SCHOOL's clock whatever zone the
	// phone is in. The name is typed into the real field and nothing the page asks for afterwards holds it.
	// (areaMain, facts, brief and side are left out of the no-name comparison: the briefing and the calendar arrive after the
	// page is drawn and change those boxes by themselves, name or no name.)
	const BOXES = ['head', 'headCard', 'time', 'clock', 'label', 'rail', 'week', 'foot', 'title'];
	const sameBox = (/** @type {any} */ a, /** @type {any} */ b, tol = 0.6) =>
		a === b || (!!a && !!b && ['l', 't', 'w', 'h'].every((k) => Math.abs(a[k] - b[k]) <= tol));
	/** A Home page, measured, and closed. @param {Parameters<typeof openPage>[0]} o */
	const homeAt = async (o) => {
		const p = await openPage({ ready: `!!document.querySelector('.stage-eyebrow')`, ...o });
		// wait until two looks, a moment apart, are the same: the briefing and the calendar settle by themselves
		let hm = await p.eval(HOME);
		for (let i = 0; i < 12; i++) {
			await sleep(250);
			const again = await p.eval(HOME);
			const same = JSON.stringify(again) === JSON.stringify(hm);
			hm = again;
			if (same) break;
		}
		const nh = await p.eval(NAMEHERO);
		await p.close();
		return { hm, nh };
	};
	/** The hero's own boxes that must keep their size and their left edge when only the hello line is added. */
	const FOLLOW = ['head', 'title', 'time', 'clock', 'label', 'rail', 'week', 'facts'];
	const HERO_CONFIGS = /** @type {[string, Parameters<typeof openPage>[0]][]} */ ([
		['1280x720 top', { width: 1280, height: 720 }],
		['1280x720 side', { width: 1280, height: 720, nav: 'side' }],
		['1440x900 top', { width: 1440, height: 900 }],
		['1920x1080 side', { width: 1920, height: 1080, nav: 'side' }],
		['2560x1440 top', { width: 2560, height: 1440 }],
		['1280x720 top + wallpaper', { width: 1280, height: 720, photo: 'calm-dark' }],
		['1440x900 side + wallpaper', { width: 1440, height: 900, nav: 'side', photo: 'calm-dark' }],
		['768x1024 tablet', { width: 768, height: 1024, touch: true }],
		['390x844 phone', { width: 390, height: 844 }],
		['360x740 phone', { width: 360, height: 740 }],
		['320x568 phone', { width: 320, height: 568 }],
		['390x844 phone + wallpaper', { width: 390, height: 844, photo: 'calm-dark' }],
		['320x568 phone + wallpaper', { width: 320, height: 568, photo: 'calm-dark' }]
	]);

	// no name: the same boxes as before, no hello line, whatever is saved
	for (const [label, o] of HERO_CONFIGS.filter(([l]) =>
		/1280x720 top$|1280x720 side$|1440x900 side|390x844|320x568|768/.test(l)
	)) {
		const base = await homeAt(o);
		/** @type {string[]} */ const why = [];
		// a saved name with nothing in it (spaces, only hidden characters), and a stray `name` in the settings (the name has a
		// saved item of its own, so the settings' copy of the word is just an unknown field and is never read)
		for (const extra of /** @type {Partial<Parameters<typeof openPage>[0]>[]} */ ([
			{ yourName: '   ' },
			{ yourName: '\u200b\u200d\u200e' },
			{ settings: { name: 'Maya' } },
			{ settings: { name: 12345 } },
			{ settings: { name: { first: 'Maya' } } },
			{ settings: { name: ['Maya'] } }
		])) {
			const v = await homeAt({ ...o, ...extra });
			const moved = BOXES.filter((k) => !sameBox(base.hm[k], v.hm[k]));
			const tag = JSON.stringify(extra);
			if (moved.length) why.push(`${tag} moved ${moved.join(',')}`);
			if (v.nh.hello) why.push(`${tag} drew a hello line`);
			if (v.nh.eyebrowText !== base.nh.eyebrowText) why.push(`${tag} changed the caption`);
			if (!sameBox(v.nh.eyebrow, base.nh.eyebrow) || !sameBox(v.nh.state, base.nh.state))
				why.push(`${tag} moved the caption`);
		}
		check(
			`${label}: with no name (nothing, spaces, only hidden characters, or a stray name field in the settings) Home is exactly the same boxes, with no hello line and the caption as before`,
			!base.nh.hello &&
				/^Good morning\s*·\s*Monday, November 16/.test(base.nh.eyebrowText) &&
				why.length === 0,
			why.join('; ') || base.nh.eyebrowText
		);
	}

	// a name: one quiet line, and nothing else changes except that what is below it moves down together
	/** @type {Record<string, any>} */ const withMaya = {};
	for (const [label, o] of HERO_CONFIGS) {
		const base = await homeAt(o);
		const named = await homeAt({ ...o, yourName: 'Maya' });
		withMaya[label] = named;
		const n = named.nh;
		const wall = !!o.photo;
		const dy = named.hm.head.t - base.hm.head.t; // how far the hello line pushed everything below it
		/** @type {string[]} */ const why = [];
		if (!n.hello) why.push('no hello line');
		else {
			if (n.text !== 'Good morning, Maya') why.push('text ' + JSON.stringify(n.text));
			if (n.greetings !== 1) why.push(`the greeting is said ${n.greetings} times`);
			if (!near(n.hello.h, n.lh, 1)) why.push(`not one line: ${n.hello.h}px high, line ${n.lh}`);
			if (n.inGlass !== wall) why.push(`inGlass ${n.inGlass}`);
			if (n.hello.t < n.plate.t - 0.5 || n.hello.b > n.date.t + 1)
				why.push('not above the date inside the head');
			if (!near(n.hello.l, n.eyebrow.l, 0.6) || !near(n.date.l, n.eyebrow.l, 0.6))
				why.push('not flush with the caption');
			if (n.hello.r > n.eyebrow.r + 1) why.push('wider than the caption');
			if (/Good (morning|afternoon|evening)/.test(n.dateText))
				why.push('the caption still says the greeting');
		}
		if (n.hscroll) why.push('page scrolls sideways');
		// with a wallpaper the foot is its own card and moves like the rest; flat, it is the one plate that holds the whole hero
		// (the head card above), which keeps its top and its width and is taller by exactly what was pushed
		for (const k of wall ? [...FOLLOW, 'foot'] : FOLLOW) {
			const a = base.hm[k];
			const b = named.hm[k];
			if (!a || !b) why.push(`${k} missing`);
			else if (
				!near(b.w, a.w, 0.6) ||
				!near(b.h, a.h, 0.6) ||
				!near(b.l, a.l, 0.6) ||
				!near(b.t - a.t, dy, 1.2)
			)
				why.push(`${k} changed beyond moving by ${Math.round(dy)}`);
		}
		{
			const a = base.hm.headCard;
			const b = named.hm.headCard;
			if (
				!near(b.t, a.t, 0.6) ||
				!near(b.w, a.w, 0.6) ||
				!near(b.l, a.l, 0.6) ||
				!near(b.h - a.h, dy, 1.2)
			)
				why.push('the head card did not grow by what was pushed');
		}
		if (
			n.cards !== base.nh.cards ||
			n.digitsInGlass ||
			named.hm.clockStyle !== base.hm.clockStyle ||
			named.hm.numeralFs !== base.hm.numeralFs
		)
			why.push('the countdown or the cards changed');
		if (!named.hm.ordered) why.push('reading order changed');
		// one line and its gap at most; on a phone the caption often gets a line shorter, so it can also be a little less
		if (n.hello && !(dy >= -(n.hello.h + 9.5) && dy <= n.hello.h + 9.5))
			why.push(`moved things by ${Math.round(dy * 10) / 10}px, a line is ${n.hello.h}`);
		// whatever was above the fold without a name is still above it with one (the day bar and the foot of the hero)
		for (const k of ['rail', 'foot']) {
			const a = base.hm[k];
			const b = named.hm[k];
			const fold = /** @type {number} */ (o.height);
			if (a && b && fold && a.b <= fold && b.b > fold) why.push(`the ${k} fell below the fold`);
		}
		check(
			`${label}: a name adds one quiet line at the top of the caption inside the head; everything below it keeps its size and moves down together, nothing sideways`,
			why.length === 0,
			why.join('; ')
		);
	}
	// the first viewport keeps its main promise with a name: the hero, the day bar and the week above the fold, and the facts
	// begin above it (without a name 38px of them show at 720 high with the top bar; the hello line is 25px of that)
	for (const label of ['1280x720 top', '1280x720 side']) {
		const { hm } = withMaya[label];
		check(
			`${label} + a name: at 720 high the hero, the day bar and the week are still above the fold and the facts begin above it`,
			hm.foot.b <= 720 && hm.rail.b <= 720 && hm.facts.t < 720,
			JSON.stringify({ footBottom: hm.foot.b, factsTop: hm.facts.t })
		);
	}

	// long names, emoji, right to left, markup: one line of the same height, nothing sideways, an ellipsis when it is too wide
	const wide = 'W'.repeat(20);
	const faces = '\u{1F600}'.repeat(20);
	const arabic = '\u{645}\u{631}\u{64A}\u{645}';
	const longNames =
		/** @type {[string, string, Parameters<typeof openPage>[0], boolean, RegExp, string][]} */ ([
			[
				'20 wide letters on a 320px phone',
				wide,
				{ width: 320, height: 568 },
				true,
				/^Good morning, W+$/,
				'320x568 phone'
			],
			[
				'20 wide letters on a 320px phone + wallpaper',
				wide,
				{ width: 320, height: 568, photo: 'calm-dark' },
				true,
				/^Good morning, W+$/,
				'320x568 phone + wallpaper'
			],
			[
				'20 wide letters on a 360px phone',
				wide,
				{ width: 360, height: 740 },
				true,
				/^Good morning, W+$/,
				'360x740 phone'
			],
			[
				'20 wide letters at 1280x720 with the sidebar',
				wide,
				{ width: 1280, height: 720, nav: 'side' },
				false,
				new RegExp(`^Good morning, ${wide}$`),
				'1280x720 side'
			],
			[
				'20 emoji on a 320px phone',
				faces,
				{ width: 320, height: 568 },
				true,
				/^Good morning, \u{1F600}+$/u,
				'320x568 phone'
			],
			[
				'20 emoji at 1280x720',
				faces,
				{ width: 1280, height: 720 },
				false,
				new RegExp(`^Good morning, ${faces}$`, 'u'),
				'1280x720 top'
			],
			[
				'a 34-letter word with no spaces (cut to 20) on a 390px phone',
				'Supercalifragilisticexpialidocious',
				{ width: 390, height: 844 },
				false,
				/^Good morning, Supercalifragilistic$/,
				'390x844 phone'
			],
			[
				'a name that reads right to left on a 390px phone',
				arabic,
				{ width: 390, height: 844 },
				false,
				new RegExp(`^Good morning, ${arabic}$`, 'u'),
				'390x844 phone'
			],
			[
				'markup typed as a name (shown as text) on a 390px phone',
				'<b>Maya</b>',
				{ width: 390, height: 844 },
				false,
				/^Good morning, <b>Maya<\/b>$/,
				'390x844 phone'
			],
			[
				'a name with hidden direction characters and spaces (cleaned) on a 390px phone',
				'\u{202E}  Ma\u{200B}ya   Jones ',
				{ width: 390, height: 844 },
				false,
				/^Good morning, Maya Jones$/,
				'390x844 phone'
			]
		]);
	for (const [label, name, o, over, expected, refLabel] of longNames) {
		const v = await homeAt({ ...o, yourName: name });
		const ref = withMaya[refLabel];
		const n = v.nh;
		/** @type {string[]} */ const why = [];
		if (!n.hello) why.push('no hello line');
		else {
			if (!expected.test(n.text)) why.push('text ' + JSON.stringify(n.text));
			if (!near(n.hello.h, n.lh, 1)) why.push(`not one line: ${n.hello.h}px, line ${n.lh}`);
			if (!near(n.hello.h, ref.nh.hello.h, 0.6))
				why.push(`a different height from a short name: ${n.hello.h} and ${ref.nh.hello.h}`);
			if (n.over !== over) why.push(`cut off: ${n.over}, expected ${over}`);
			if (n.over && n.tov !== 'ellipsis') why.push('too wide with no ellipsis');
			if (n.hello.r > n.eyebrow.r + 1) why.push('wider than the caption');
			if (n.b || n.script) why.push('markup was drawn');
			if (!near(v.hm.time.t, ref.hm.time.t, 14))
				why.push('the countdown is in another place than with a short name');
		}
		if (n.hscroll) why.push('page scrolls sideways');
		check(
			`${label}: one line, same height as a short name, nothing sideways, an ellipsis only if it does not fit`,
			why.length === 0,
			why.join('; ')
		);
	}

	// real text, in the caption's ink, no motion
	for (const [label, o] of /** @type {[string, Parameters<typeof openPage>[0]][]} */ ([
		['light, 390px', { width: 390, height: 844 }],
		['dark, 390px', { width: 390, height: 844, scheme: 'dark' }],
		['light + wallpaper, 390px', { width: 390, height: 844, photo: 'calm-dark' }],
		['dark + wallpaper, 390px', { width: 390, height: 844, scheme: 'dark', photo: 'calm-dark' }],
		['light, 1280px with the sidebar', { width: 1280, height: 720, nav: 'side' }],
		['dark, 1280px with the top bar', { width: 1280, height: 720, scheme: 'dark' }]
	])) {
		const { nh: n } = await homeAt({ ...o, yourName: 'Maya' });
		/** @type {string[]} */ const why = [];
		if (n.text !== 'Good morning, Maya' || n.media !== 0 || n.bgImg !== 'none')
			why.push('not plain text');
		if (n.userSelect === 'none') why.push('cannot be selected');
		if (n.color !== n.ecolor || n.color === 'rgba(0, 0, 0, 0)')
			why.push(`ink ${n.color}, caption ${n.ecolor}`);
		if (n.fw !== '500' || n.tt !== 'none') why.push(`weight ${n.fw}, case ${n.tt}`);
		if (n.anim !== 'none' || parseFloat(n.trans) !== 0) why.push(`moves: ${n.anim} ${n.trans}`);
		check(
			`${label}: the hello line is real selectable text in the caption's own ink, sentence case, with no animation or transition`,
			why.length === 0,
			why.join('; ')
		);
	}
	for (const [label, o] of /** @type {[string, Parameters<typeof openPage>[0]][]} */ ([
		['390px', { width: 390, height: 844 }],
		['1280px', { width: 1280, height: 720 }]
	])) {
		const p = await openPage({
			...o,
			media: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
			yourName: 'Maya'
		});
		const a = await p.eval(NAMEHERO);
		await sleep(600);
		const b = await p.eval(NAMEHERO);
		await p.close();
		check(
			`${label} with reduced motion: the hello line has no animation and does not move`,
			a.anim === 'none' &&
				parseFloat(a.trans) === 0 &&
				sameBox(a.hello, b.hello, 0.01) &&
				sameBox(a.state, b.state, 0.01),
			JSON.stringify({ anim: a.anim, trans: a.trans })
		);
	}

	// the SCHOOL's clock: the phone is in Tokyo (UTC+9), the greeting follows Los Angeles
	for (const [iso, word, tokyo] of /** @type {[string, string, string][]} */ ([
		['2026-11-16T06:30:00', 'Good morning', '23:30 the evening before'],
		['2026-11-16T11:59:00', 'Good morning', '04:59 the next morning'],
		['2026-11-16T12:00:00', 'Good afternoon', '05:00 the next morning'],
		['2026-11-16T17:59:00', 'Good afternoon', '10:59 the next morning'],
		['2026-11-16T18:00:00', 'Good evening', '11:00 the next morning'],
		['2026-11-16T19:30:00', 'Good evening', '12:30 the next day']
	])) {
		const { nh: n } = await homeAt({
			width: 390,
			height: 844,
			time: at(iso),
			tz: 'Asia/Tokyo',
			yourName: 'Maya'
		});
		check(
			`school time ${iso.slice(11, 16)} (${tokyo} in Tokyo, the phone's zone): the hello line says ${word}`,
			n.text === `${word}, Maya` && n.greetings === 1,
			String(n.text)
		);
	}
	// ...and when "morning" becomes "afternoon" (noon) or "afternoon" becomes "evening" (6 PM) nothing moves, even for the widest name
	for (const [a, b] of [
		['2026-11-16T11:59:00', '2026-11-16T12:00:00'],
		['2026-11-16T17:59:00', '2026-11-16T18:00:00']
	]) {
		const before = await homeAt({ width: 320, height: 568, time: at(a), yourName: wide });
		const after = await homeAt({ width: 320, height: 568, time: at(b), yourName: wide });
		check(
			`320px, the widest name: at ${b.slice(11, 16)} the greeting changes (${before.nh.text.split(',')[0]} to ${after.nh.text.split(',')[0]}) and the line and the caption keep their height and place`,
			before.nh.text.split(',')[0] !== after.nh.text.split(',')[0] &&
				sameBox(before.nh.hello, after.nh.hello, 0.01) &&
				sameBox(before.nh.eyebrow, after.nh.eyebrow, 0.01) &&
				sameBox(before.nh.state, after.nh.state, 0.01),
			JSON.stringify({ before: before.nh.hello, after: after.nh.hello })
		);
	}

	// Settings: the field is a plain field like the others
	for (const [label, o] of /** @type {[string, Parameters<typeof openPage>[0]][]} */ ([
		['1280x900 mouse', { width: 1280, height: 900, path: '/settings' }],
		['1920x1080 mouse (three columns)', { width: 1920, height: 1080, path: '/settings' }],
		['390x844 phone', { width: 390, height: 844, path: '/settings' }],
		['320x568 phone', { width: 320, height: 568, path: '/settings' }]
	])) {
		const p = await openPage(o);
		const f = await p.eval(`(() => {
			const q = (s) => document.querySelector(s);
			const i = q('#your-name'); const l = q('label[for="your-name"]'); const d = q('#your-name-d');
			if (!i) return null;
			const r = i.getBoundingClientRect(); const card = i.closest('.group');
			const cs = getComputedStyle(i);
			return { h: r.height, fs: parseFloat(cs.fontSize), w: r.width, cardW: card ? card.getBoundingClientRect().width : 0,
				label: l && l.textContent.trim(), desc: d && d.textContent.replace(/\\s+/g, ' ').trim(),
				caption: card && card.querySelector('h2') && card.querySelector('h2').textContent.trim(),
				inRect: r.left >= 0 && r.right <= innerWidth, hscroll: document.documentElement.scrollWidth > innerWidth,
				describedby: i.getAttribute('aria-describedby'), auto: i.getAttribute('autocomplete') };
		})()`);
		const phone = o.width < 700;
		const px = phone || o.width >= 1680 ? 17 : 15; // the Body role: 17 on a phone and on a big window, 15 on a desktop
		check(
			`${label}: Settings has "Your name (optional)" in Your school, a plain field (${phone ? 44 : 40}px high, ${px}px text), with the sentence that it stays on the phone`,
			!!f &&
				f.label === 'Your name (optional)' &&
				/stays on this phone/.test(f.desc) &&
				f.caption === 'Your school' &&
				f.describedby === 'your-name-d' &&
				f.auto === 'off' &&
				near(f.h, phone ? 44 : 40, 1.5) &&
				f.fs === px &&
				f.inRect &&
				!f.hscroll &&
				f.w <= f.cardW,
			JSON.stringify(f)
		);
		await p.close();
	}

	// ...and typing a name end to end: it changes Home, is saved on the phone, is left out of the share link, and nothing is sent
	{
		/** @type {{ url: string, body: string }[]} */ const requests = [];
		const p = await openPage({ width: 1280, height: 900, path: '/settings', requests });
		const field = `document.querySelector('#your-name')`;
		const saved = () => p.eval(`localStorage.getItem('spartan.name')`);
		// The name has a saved item of its own and is never a field of the settings, so a share link made from the settings cannot hold it.
		const inSettings = () =>
			p.eval(`Object.hasOwn(JSON.parse(localStorage.getItem('spartan.settings') || '{}'), 'name')`);
		const hello = () =>
			p.eval(
				`(() => { const h = document.querySelector('.stage-hello'); return h ? h.textContent : null; })()`
			);
		const goto = async (/** @type {string} */ href, /** @type {string} */ ready) => {
			await p.eval(`document.querySelector('.site-header a[href="${href}"]').click()`);
			await waitFor(p, ready);
			await sleep(200);
		};
		/** @type {Record<string, any>} */ const got = {};
		got.empty = (await p.eval(`${field}.value`)) === '' && (await saved()) === null;
		await p.eval(`${field}.focus()`);
		await p.type('Maya');
		got.typed = await saved();
		got.inSettings = await inSettings();
		await goto('/', `!!document.querySelector('.stage-clock')`);
		got.helloAfterTyping = await hello();
		await goto('/settings', `!!document.querySelector('#your-name')`);
		got.fieldKeeps = await p.eval(`${field}.value`);
		// the share link is made by the real button and shown in its field
		await p.eval(
			`[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Copy share link')).click()`
		);
		await waitFor(p, `!!document.querySelector('#share-link')`);
		got.link = await p.eval(`document.querySelector('#share-link').value`);
		// emptying the field removes the name; too many characters stop at 20; spaces are tidied when you leave
		await p.eval(`${field}.focus(); ${field}.select()`);
		await p.press('Backspace', 8);
		got.cleared = await saved();
		await p.type('A'.repeat(30));
		got.longField = await p.eval(`${field}.value`);
		got.longSaved = await saved();
		await p.eval(`${field}.focus(); ${field}.select()`);
		await p.press('Backspace', 8);
		await p.type('  Zoe   Lee  ');
		await p.eval(`${field}.blur()`);
		got.tidied = await p.eval(`${field}.value`);
		// Backspacing the last letter of a second word must not eat the space before it (the field is yours while you type).
		await p.eval(`${field}.focus(); ${field}.select()`);
		await p.press('Backspace', 1);
		await p.type('Maya K');
		await p.press('Backspace', 1);
		await p.type('im');
		got.twoWords = await p.eval(`${field}.value`);
		await p.eval(`${field}.focus(); ${field}.select()`);
		await p.press('Backspace', 8);
		got.clearedAgain = await saved();
		await goto('/', `!!document.querySelector('.stage-clock')`);
		got.helloAfterClearing = await hello();
		got.caption = await p.eval(
			`document.querySelector('.stage-eyebrow').textContent.replace(/\\s+/g, ' ').trim()`
		);
		await p.close();
		const payload = (() => {
			try {
				return JSON.parse(
					decodeURIComponent(
						escape(atob(decodeURIComponent(String(got.link).split('#import=')[1])))
					)
				);
			} catch {
				return null;
			}
		})();
		check(
			'typing a name in Settings: the field starts empty with nothing saved, saves as you type, and Home says it',
			got.empty &&
				got.typed === 'Maya' &&
				got.inSettings === false &&
				got.helloAfterTyping === 'Good morning, Maya' &&
				got.fieldKeeps === 'Maya',
			JSON.stringify(got)
		);
		check(
			'the share link made after typing a name carries the settings, the classes and the rooms, and not the name',
			!!payload &&
				Object.keys(payload).sort().join() === 'm,n,s' &&
				!('name' in payload.s) &&
				!String(got.link).includes('Maya'),
			String(got.link).slice(0, 80)
		);
		check(
			'emptying the field removes the name from what is saved, a 30-letter paste stops at 20 characters, spaces are tidied when you leave, and Home goes back to the plain caption',
			got.cleared === null &&
				got.longField === 'A'.repeat(20) &&
				got.longSaved === 'A'.repeat(20) &&
				got.tidied === 'Zoe Lee' &&
				got.twoWords === 'Maya Kim' &&
				got.clearedAgain === null &&
				got.helloAfterClearing === null &&
				/^Good morning\s*·\s*Monday/.test(got.caption),
			JSON.stringify(got)
		);
		// (a data: address is the page's own picture, not a request that leaves it)
		const sent = requests.filter((r) => /^https?:/.test(r.url));
		const named = sent.filter((r) => /maya|zoe|aaaaaaaa/i.test(r.url + ' ' + r.body));
		check(
			`nothing the page asked for while the name was typed, shown and cleared (${sent.length} requests, bodies included) holds the name`,
			sent.length > 5 && named.length === 0,
			named.map((r) => r.url).join(' ')
		);
	}

	// 7. reduced transparency and more contrast: the one column and the digits hold without glass
	for (const media of [
		[{ name: 'prefers-reduced-transparency', value: 'reduce' }],
		[{ name: 'prefers-contrast', value: 'more' }]
	]) {
		const p = await openPage({ width: 1440, height: 900, media, photo: 'calm-dark' });
		const hm = await p.eval(HOME);
		check(
			`${media[0].name}: the one column and the countdown hold (${hm.clockStyle})`,
			hm.cards === 2 &&
				hm.headCard.b <= hm.time.t + 1 &&
				hm.numeralInk &&
				hm.numeralInk.r <= hm.time.r + 1,
			JSON.stringify({ cards: hm.cards, style: hm.clockStyle })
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
		const want = Math.min(136, Math.max(64, 0.11 * w)); // --font-size-clock: clamp(64px, 11vw, 136px)
		check(
			`${tag}: the numerals are plain ink at Nov 16's size (${want}px), under the head, on the column's left edge`,
			hm.clockStyle === 'solid' &&
				near(hm.numeralFs, want, 0.6) &&
				hm.head.b <= hm.time.t + 1 &&
				near(hm.head.l, hm.time.l, 1) &&
				near(hm.numeralInk.l, hm.time.l, 1),
			JSON.stringify({ numeralFs: hm.numeralFs, want, style: hm.clockStyle })
		);
		check(`${tag}: no horizontal scroll`, !c.hscroll, String(c.scrollW));
		// the Ask chips scroll sideways: Tab to each one and all of it is inside the row (the browser's own scroll on
		// focus left the fourth chip a quarter showing)
		await p.eval(`document.querySelector('.ask-search input').focus()`);
		/** @type {{ left: number, right: number }[]} */ const chips = [];
		for (let i = 0; i < 6; i++) {
			await p.press('Tab', 9);
			await sleep(150);
			const m = await p.eval(
				`(() => { const a = document.activeElement; if (!a.classList.contains('ask-chip')) return null; const r = a.getBoundingClientRect(), q = a.parentElement.getBoundingClientRect(); return { left: r.left - q.left, right: q.right - r.right }; })()`
			);
			if (m) chips.push(m);
		}
		check(
			`${tag}: Tab to each Ask chip shows all of it inside the sideways row`,
			chips.length >= 3 && chips.every((m) => m.left >= -0.5 && m.right >= -0.5),
			JSON.stringify(chips)
		);
		await p.close();
		// over a photo the label is a glass chip and keeps the system's 12px on a phone
		const pp = await openPage({ width: w, height: h, photo: 'calm-dark' });
		const hp = await pp.eval(HOME);
		check(
			`${tag} + wallpaper: three blocks in one column, the label chip is 12px`,
			hp.cards === 2 && hp.stageCols === 1 && hp.labelFs === 12 && hp.time.t >= hp.headCard.b - 1,
			JSON.stringify({ cards: hp.cards, labelFs: hp.labelFs })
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
		check(
			`${tag}: the accent swatches are one row of eight or two rows of four`,
			t.swatchRows.length === 1 ? t.swatchRows[0] === 8 : t.swatchRows.join('+') === '4+4',
			t.swatchRows.join('+')
		);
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

	// 8. a toast fired while a dialog is open waits for it to close: it covered the dialog's Done button, and the page behind
	// a modal is inert, so it was never announced. (Copying the link behind the Privacy dialog stands in for the async
	// toasts: the on-device AI's "ready", a calendar refresh.)
	{
		const p = await openPage({ width: 390, height: 700, path: '/settings' });
		await p.eval(
			`[...document.querySelectorAll('button')].find((b) => /What is shared/.test(b.textContent)).click()`
		);
		await sleep(500);
		await p.eval(
			`[...document.querySelectorAll('button')].find((b) => /Copy share link/.test(b.textContent)).click()`
		);
		await sleep(900);
		const state = `(() => { const t = document.querySelector('.toast'); return { dialog: !!document.querySelector('dialog[open]'), shown: !t.hidden, text: t.textContent.trim() }; })()`;
		const during = await p.eval(state);
		await p.eval(`document.querySelector('dialog[open] .btn-primary').click()`);
		await sleep(700);
		const after = await p.eval(state);
		check(
			'390x700 phone: a toast fired while a dialog is open is held until it closes, then shown',
			during.dialog && !during.shown && !after.dialog && after.shown && after.text.length > 0,
			JSON.stringify({ during, after })
		);
		await p.close();
	}

	// 8b. ... and one that is already on screen when a dialog opens goes at once: it is in the top layer, above the dialog,
	// and covered the left of Done (the first 38px of it at 1440x900) for the rest of its 3 to 9 s.
	for (const [w, h] of /** @type {[number, number][]} */ ([
		[390, 700],
		[1440, 900]
	])) {
		const p = await openPage({ width: w, height: h, path: '/settings' });
		await p.eval(
			`[...document.querySelectorAll('button')].find((b) => /Copy share link/.test(b.textContent)).click()`
		);
		await sleep(500);
		const before = await p.eval(`!document.querySelector('.toast').hidden`);
		await p.eval(
			`[...document.querySelectorAll('button')].find((b) => /What is shared/.test(b.textContent)).click()`
		);
		await sleep(60);
		const during = await p.eval(
			`(() => { const t = document.querySelector('.toast'); const done = document.querySelector('dialog[open] .btn-primary'); const r = done.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + 4, r.top + r.height / 2); return { dialog: !!document.querySelector('dialog[open]'), toast: !t.hidden, covered: !(hit === done || done.contains(hit)) }; })()`
		);
		check(
			`${w}x${h}: a toast on screen when a dialog opens is gone at once and does not cover Done`,
			before && during.dialog && !during.toast && !during.covered,
			JSON.stringify({ before, during })
		);
		await p.close();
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

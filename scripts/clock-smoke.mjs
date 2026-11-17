#!/usr/bin/env node
/**
 * Browser smoke test for the Home countdown (headless Chrome over the DevTools protocol; Node 24, no packages).
 *
 *   npm run build && npx vite preview --port 4173        # the PRODUCTION build: this is what the test is for
 *   node scripts/clock-smoke.mjs http://localhost:4173
 *   CHROME="/path/to/chrome" CDP_PORT=9333 node scripts/clock-smoke.mjs http://localhost:5173   # the dev server works too
 *
 * Why it exists: the clock reads design tokens back into script (src/lib/tokens.js), and the production minifier
 * respells them (`rgba(...)` becomes `#rrggbbaa`, `780ms` becomes `.78s`). A reader written for the source text
 * passed every unit test and the dev server and still broke the built app: every wallpaper took the plate and every
 * digit change lasted under a millisecond. Nothing in vitest runs a real browser against a real build, so this does.
 *
 * It draws its own test photos in a canvas (no files), fakes the clock (Date, and the 1 s interval the app ticks on,
 * advanced by hand), and checks, in a real Chrome, that: a calm photo gets the glass digits, a bright one the plate,
 * a digit change plays for a third of a second and leaves nothing behind, a page that has just loaded / a hidden
 * tab / a tab just woken never animates, reduced motion is a short cross-fade, the last minute is marked, the plate
 * does not change width at 9 min, and a trip to another page and back leaves the photo inside the digits registered.
 * Exit code 0 when all pass, 1 otherwise. Everything it starts, it stops.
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

// ---- Chrome and the protocol
const profile = mkdtempSync(join(tmpdir(), 'clock-smoke-'));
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
/** Uncaught exceptions on any page. @type {string[]} */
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
 * A fresh page (its own browser context, so its storage is empty) with a fake clock and the hooks the checks read.
 * @param {{ width?: number, height?: number, scheme?: 'light' | 'dark', media?: { name: string, value: string }[], time: number, photo?: string | null, settle?: number }} o
 */
async function openPage({
	width = 1280,
	height = 800,
	scheme = 'light',
	media = [],
	time,
	photo = null,
	settle = 500
}) {
	const { browserContextId } = await send('Target.createBrowserContext');
	const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
	const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
	/** @type {any[]} */ const events = [];
	listeners.push((m) => {
		if (m.sessionId !== sessionId) return;
		events.push(m);
		if (m.method === 'Runtime.exceptionThrown')
			pageErrors.push(
				String(
					m.params?.exceptionDetails?.exception?.description ?? m.params?.exceptionDetails?.text
				).slice(0, 200)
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
		s,
		events,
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
	// The fake clock: Date follows a virtual offset, the app's 1 s interval is captured and ticked by hand
	// (__advance(ms) moves time and ticks once), and every Element.animate call is recorded.
	await s('Page.addScriptToEvaluateOnNewDocument', {
		source: `(() => {
			const RealDate = Date; let virtual = 0; const base = ${time};
			class FakeDate extends RealDate {
				constructor(...a) { if (a.length === 0) super(base + virtual); else super(...a); }
				static now() { return base + virtual; }
			}
			globalThis.Date = FakeDate;
			globalThis.__ticks = [];
			const si = globalThis.setInterval.bind(globalThis);
			globalThis.setInterval = (f, d, ...a) => d === 1000 ? (globalThis.__ticks.push(() => f(...a)), 0) : si(f, d, ...a);
			globalThis.__advance = async (ms) => { virtual += ms; for (const f of globalThis.__ticks) f(); await new Promise((r) => setTimeout(r, 0)); };
			globalThis.__anims = [];
			const an = Element.prototype.animate;
			Element.prototype.animate = function (k, o) { globalThis.__anims.push(typeof o === 'number' ? o : o && o.duration); return an.call(this, k, o); };
			// when the clock first appeared, so a check about "just loaded" can tell a slow machine from a bug
			new MutationObserver((_, mo) => { if (document.querySelector('.stage-clock')) { globalThis.__clockSeen = performance.now(); mo.disconnect(); } }).observe(document, { childList: true, subtree: true });
			globalThis.__blobs = { made: 0, revoked: 0 };
			const mk = URL.createObjectURL, rv = URL.revokeObjectURL;
			URL.createObjectURL = (b) => (globalThis.__blobs.made++, mk.call(URL, b));
			URL.revokeObjectURL = (u) => (globalThis.__blobs.revoked++, rv.call(URL, u));
		})();`
	});
	await page.goto(ORIGIN + '/robots.txt');
	await page.eval(`(async () => {
		localStorage.clear();
		localStorage.setItem('spartan.settings', JSON.stringify({ grade: 'highSchool' }));
		localStorage.setItem('spartan.seen', '9.9');
		const photo = ${JSON.stringify(photo)};
		if (photo) localStorage.setItem('spartan.wallpaper', await (${drawPhoto})(photo));
		return true;
	})()`);
	await page.goto(ORIGIN + '/');
	const ok = await waitFor(page, `!!document.querySelector('.stage-clock')`);
	if (!ok) throw new Error('the clock never appeared');
	if (photo) await waitFor(page, `!document.querySelector('.stage-time[data-clock-pending]')`);
	await sleep(settle);
	return page;
}

/** Draws a 1280x800 test photo in a canvas and returns it as a JPEG data URL (quality .82, like a real choice). @param {string} kind */
function drawPhoto(kind) {
	const c = document.createElement('canvas');
	c.width = 1280;
	c.height = 800;
	const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
	if (kind === 'calm-dark') {
		// a calm, dark, slightly graded ground
		const k = g.createLinearGradient(0, 0, 0, 800);
		k.addColorStop(0, '#26303f');
		k.addColorStop(1, '#1c2430');
		g.fillStyle = k;
		g.fillRect(0, 0, 1280, 800);
	} else if (kind === 'bright') {
		g.fillStyle = '#f2f4f6';
		g.fillRect(0, 0, 1280, 800);
	} else {
		// busy: a fine checkerboard, the most hostile ground there is for glass digits
		for (let y = 0; y < 800; y += 8)
			for (let x = 0; x < 1280; x += 8) {
				g.fillStyle = (x + y) % 16 ? '#101820' : '#e8ecf0';
				g.fillRect(x, y, 8, 8);
			}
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
/** @param {string} name @param {string} why */
const skip = (name, why) => console.log(`SKIP  ${name}  (${why})`);
/** @param {string} name @param {boolean} pass @param {string} [detail] */
function check(name, pass, detail = '') {
	if (!pass) failed++;
	console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`);
}
const STYLE = `document.querySelector('.stage-time').dataset.clockStyle`;
const LABEL = `document.querySelector('.stage-clock').getAttribute('aria-label')`;
const ZONE_ANIMS = `document.getAnimations().filter((a) => { const t = a.effect && a.effect.target; return t && t.closest && t.closest('.stage-time'); }).length`;
const WED = at('2026-11-18T10:02:30'); // Wed, Block odd: 12 min to the 10:14 bell

async function run() {
	await connect();

	// 1. the look: tokens read right in this build
	{
		const p = await openPage({ time: WED, photo: 'calm-dark' });
		check(
			'a calm dark photo gets the glass digits',
			(await p.eval(STYLE)) === 'glass',
			String(await p.eval(STYLE))
		);
		const g = await p.eval(
			`(() => { const z = document.querySelector('.stage-time'); return { img: z.style.getPropertyValue('--ground-img').slice(0, 9), w: z.style.getPropertyValue('--ground-w') }; })()`
		);
		check(
			'the photo inside the digits is a blob: URL, set on the zone',
			g.img === 'url("blob' && !!g.w,
			JSON.stringify(g)
		);
		const roll = await p.eval(
			`(async () => { await new Promise((r) => setTimeout(r, 1300)); await __advance(60000); return __anims.slice(); })()`
		);
		const mx = Math.max(0, ...roll);
		check(
			'the first change plays for a third of a second (the minified .35s token was once read as a fraction of a millisecond)',
			roll.length >= 3 && mx >= 200 && mx <= 400,
			`${roll.length} animations, longest ${mx} ms`
		);
		await sleep(250);
		const mid = await p.eval(
			`({ ghosts: document.querySelectorAll('.stage-time .ghost, .stage-time [data-ghost]').length, rolling: document.querySelectorAll('.stage-time [data-rolling]').length })`
		);
		check(
			'mid-change the outgoing glyph and the rolling slots exist',
			mid.ghosts > 0 && mid.rolling > 0,
			JSON.stringify(mid)
		);
		await sleep(1400);
		const end = await p.eval(
			`({ ghosts: document.querySelectorAll('.stage-time .ghost, .stage-time [data-ghost]').length, rolling: document.querySelectorAll('.stage-time [data-rolling]').length, anims: ${ZONE_ANIMS}, label: ${LABEL} })`
		);
		check(
			'afterwards nothing is left behind',
			end.ghosts === 0 && end.rolling === 0 && end.anims === 0,
			JSON.stringify(end)
		);
		check('and the spoken label is the new minute', /^11 minutes/.test(end.label), end.label);
		await p.close();
	}

	// 1b. the glass digits' paint, which only a real font in a real browser can show
	{
		const p = await openPage({ time: at('2026-11-18T10:00:30'), photo: 'calm-dark' }); // 14 min, a 4 in it
		await sleep(1300);
		// Every character the countdown sets, as a copy of a real glass digit (so it has the real CSS): the ink the font
		// draws must lie inside the box background-clip: text paints, or the fill is cut off in a vertical line while the
		// edge (a copy that is not clipped) goes on round it. Nunito's 4 passed its box by 2.9px at 150px.
		const ink = await p.eval(`(async () => {
			await document.fonts.load('800 100px Nunito');
			const run = document.querySelector('.stage-clock:not(.clock-probe) [data-run]');
			const model = run.querySelector('.g:not(.ghost)');
			const cv = document.createElement('canvas').getContext('2d');
			const cs = getComputedStyle(model);
			cv.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
			cv.letterSpacing = '0px';
			const rows = [];
			for (const ch of '0123456789 mindhs') {
				const g = model.cloneNode(false);
				g.textContent = ch; g.dataset.ch = ch;
				g.style.position = 'absolute'; g.style.visibility = 'hidden';
				model.parentElement.append(g);
				rows.push({ ch, over: cv.measureText(ch).actualBoundingBoxRight - g.getBoundingClientRect().width, fs: parseFloat(cs.fontSize) });
				g.remove();
			}
			const worst = rows.reduce((a, b) => (b.over > a.over ? b : a));
			// and the room costs no layout: each slot is exactly as wide as its glyph's advance, as it was without it
			const slots = [...run.querySelectorAll('[data-slot]')].map((el) => {
				const g = el.querySelector('.g'), s = getComputedStyle(el), gs = getComputedStyle(g);
				const inner = el.getBoundingClientRect().width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
				return Math.abs(inner - (g.getBoundingClientRect().width + parseFloat(gs.marginRight)));
			});
			return { look: document.querySelector('.stage-time').dataset.clockStyle, worst: worst.ch, over: worst.over, fs: worst.fs, drift: Math.max(...slots) };
		})()`);
		check(
			'every glass digit paints all of its ink (no glyph passes its paint box)',
			ink.look === 'glass' && ink.over <= 0,
			`${ink.look}, worst ${JSON.stringify(ink.worst)} ${ink.over.toFixed(2)}px at ${ink.fs}px`
		);
		check(
			'and the room for it takes nothing from the layout (slot width = the glyph advance)',
			ink.drift < 0.01,
			`${ink.drift.toFixed(4)}px`
		);
		// While a slot rolls, the outgoing digit must still be drawn: it is its own ::before, and the glass edge's
		// "hide the ::before while rolling" once matched it too, so every leaving digit vanished on the first frame.
		const leaving = await p.eval(`(async () => {
			await __advance(60000); // 14 min to 13: the 4 leaves
			return [...document.querySelectorAll('.stage-time .g.ghost')].map((g) => ({ ch: g.dataset.ch, shown: getComputedStyle(g, '::before').display !== 'none', w: g.getBoundingClientRect().width }));
		})()`);
		check(
			'in the glass look the outgoing digit is drawn while it leaves',
			leaving.length > 0 && leaving.every((/** @type {any} */ g) => g.shown && g.w > 20),
			JSON.stringify(leaving)
		);
		await p.close();
	}

	// 2. the plate on a bright photo and on a busy one
	for (const kind of ['bright', 'busy']) {
		const p = await openPage({ time: WED, photo: kind });
		const plate = await p.eval(`!!document.querySelector('.stage-time .glass.plate-clock')`);
		check(
			`a ${kind} photo gets the plate`,
			(await p.eval(STYLE)) === 'plate' && plate,
			String(await p.eval(STYLE))
		);
		await p.close();
	}

	// 3. no wallpaper: solid, and it still changes
	{
		const p = await openPage({ time: WED });
		check('no wallpaper: the solid look', (await p.eval(STYLE)) === 'solid');
		const roll = await p.eval(
			`(async () => { await new Promise((r) => setTimeout(r, 1300)); await __advance(60000); return __anims.slice(); })()`
		);
		check(
			'solid digits animate too',
			roll.length > 0 && Math.max(...roll) >= 200 && Math.max(...roll) <= 400,
			`longest ${Math.max(0, ...roll)} ms`
		);
		await p.close();
	}

	// 4. when it must not animate
	{
		const p = await openPage({ time: WED, photo: 'calm-dark', settle: 0 });
		// the page has just loaded: its clock is younger than the quiet period (1200 ms)
		const r = await p.eval(
			`(async () => { globalThis.__anims.length = 0; const age = performance.now() - globalThis.__clockSeen; await __advance(60000); return { n: __anims.length, age }; })()`
		);
		if (r.age > 1100)
			skip(
				'a change right after load never animates',
				`this machine took ${Math.round(r.age)} ms to get here`
			);
		else
			check(
				'a change right after load never animates',
				r.n === 0,
				`${r.n} animations at ${Math.round(r.age)} ms`
			);
		await p.close();
	}
	{
		const p = await openPage({ time: WED, photo: 'calm-dark' });
		await sleep(1400);
		const hidden = await p.eval(`(async () => {
			Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true });
			globalThis.__anims.length = 0;
			await __advance(60000);
			return __anims.length;
		})()`);
		check('a hidden tab never animates', hidden === 0, `${hidden} animations`);
		const woke = await p.eval(`(async () => {
			Object.defineProperty(document, 'visibilityState', { get: () => 'visible', configurable: true });
			document.dispatchEvent(new Event('visibilitychange'));
			globalThis.__anims.length = 0;
			await __advance(60000);
			return __anims.length;
		})()`);
		check('a tab that has just woken catches up without a roll', woke === 0, `${woke} animations`);
		await sleep(1700);
		const later = await p.eval(
			`(async () => { globalThis.__anims.length = 0; await __advance(60000); return __anims.length; })()`
		);
		check('and the next minute animates again', later > 0, `${later} animations`);
		await p.close();
	}

	// 5. reduced motion: a short cross-fade
	{
		const p = await openPage({
			time: WED,
			photo: 'calm-dark',
			media: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
		});
		const roll = await p.eval(
			`(async () => { await new Promise((r) => setTimeout(r, 1300)); await __advance(60000); return __anims.slice(); })()`
		);
		check(
			'reduced motion is a 150 ms cross-fade, nothing longer',
			roll.length > 0 && roll.every((/** @type {number} */ d) => d === 150),
			JSON.stringify(roll)
		);
		await p.close();
	}

	// 6. the last minute is marked, in the label as well as the class
	{
		const p = await openPage({ time: at('2026-11-18T10:12:10'), photo: 'calm-dark' });
		const before = await p.eval(
			`({ urgent: document.querySelector('.stage-clock').classList.contains('urgent'), label: ${LABEL} })`
		);
		await p.eval(`__advance(60000)`);
		const after = await p.eval(
			`({ urgent: document.querySelector('.stage-clock').classList.contains('urgent'), label: ${LABEL} })`
		);
		check(
			'2 min is not urgent, 1 min is',
			!before.urgent && after.urgent && /^1 minute /.test(after.label),
			`${before.label} -> ${after.label}`
		);
		await p.close();
	}

	// 7. the plate keeps the width of a two-digit minute at 9 min (it must not snap narrower while the digits move)
	{
		const p = await openPage({ time: at('2026-11-18T10:04:10'), photo: 'bright' });
		await sleep(1400);
		const w10 = await p.eval(
			`document.querySelector('.plate-clock').getBoundingClientRect().width`
		);
		await p.eval(`__advance(60000)`);
		const w9 = await p.eval(`document.querySelector('.plate-clock').getBoundingClientRect().width`);
		const txt = await p.eval(`document.querySelector('.stage-clock').textContent.trim()`);
		check(
			'the plate capsule does not change width from 10 min to 9 min',
			Math.abs(w10 - w9) < 0.51 && /^9\s*min/.test(txt),
			`${w10} -> ${w9}, "${txt}"`
		);
		await p.close();
	}

	// 7b. a change that interrupts another one: nothing is left behind, and the second one is not cut short
	{
		const p = await openPage({ time: WED, photo: 'calm-dark' });
		await sleep(1400);
		await p.eval(`__advance(60000)`);
		await sleep(250);
		await p.eval(`__advance(60000)`);
		await sleep(120);
		const mid = await p.eval(
			`({ rolling: document.querySelectorAll('.stage-time [data-rolling]').length, anims: ${ZONE_ANIMS} })`
		);
		check(
			'a second change 250 ms into the first is playing, not cut short',
			mid.rolling > 0 && mid.anims > 0,
			JSON.stringify(mid)
		);
		await sleep(900);
		const end = await p.eval(
			`({ ghosts: document.querySelectorAll('.stage-time .ghost, .stage-time [data-ghost]').length, rolling: document.querySelectorAll('.stage-time [data-rolling]').length, anims: ${ZONE_ANIMS}, label: ${LABEL} })`
		);
		check(
			'and when it ends nothing is left behind',
			end.ghosts === 0 && end.rolling === 0 && end.anims === 0 && /^10 minutes/.test(end.label),
			JSON.stringify(end)
		);
		await p.close();
	}

	// 7c. "1h 00m" to "59 min" on a phone (a new size, maybe a new look): the card below must not jump
	{
		const p = await openPage({
			width: 360,
			height: 780,
			time: at('2026-11-16T07:30:59'),
			photo: 'calm-dark'
		});
		await sleep(1400);
		const top = `(() => { const c = [...document.querySelectorAll('.stage-plate')].pop(); return c.getBoundingClientRect().top; })()`;
		const before = await p.eval(top);
		await p.eval(`__advance(1000)`);
		const first = await p.eval(top);
		const txt = await p.eval(`document.querySelector('.stage-clock').textContent.trim()`);
		check(
			'a new frame (1h 00m to 59 min) does not make the card below jump in the first frame',
			Math.abs(first - before) < 1.5 && /^59\s*min/.test(txt),
			`${before} -> ${first}, "${txt}"`
		);
		await sleep(900);
		const after = await p.eval(
			`(${top}) > 0 && document.getAnimations().filter((a) => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('.stage-time')).length`
		);
		check('and it settles with no animation left', after === 0, String(after));
		await p.close();
	}

	// 8. a trip to another page and back leaves the photo registered inside the digits
	{
		const p = await openPage({ time: WED, photo: 'calm-dark' });
		const ground = `(() => { const z = document.querySelector('.stage-time'); return z.style.getPropertyValue('--ground-y'); })()`;
		await p.eval(`document.querySelector('a[href="/calendar"]').click()`);
		await waitFor(p, `location.pathname === '/calendar'`);
		await sleep(600);
		await p.eval(`document.querySelector('a[href="/"]').click()`);
		await waitFor(p, `!!document.querySelector('.stage-clock')`);
		await sleep(900); // the page's entrance slide is ~350 ms
		const shown = await p.eval(ground);
		// what a measurement at rest gives: scroll a pixel and back (the action re-reads on scroll)
		await p.eval(
			`(async () => { scrollTo(0, 1); await new Promise((r) => setTimeout(r, 120)); scrollTo(0, 0); await new Promise((r) => setTimeout(r, 200)); return true; })()`
		);
		const fresh = await p.eval(ground);
		check(
			'after Home > Calendar > Home the photo inside the digits is where a fresh measurement puts it',
			shown === fresh,
			`${shown} vs ${fresh}`
		);
		await p.close();
	}

	// 9. text at phone widths. Quicksand and Nunito are wider than the face these labels were fitted to, so a label that
	// used to fit one line wraps, and a column that used to hold a word does not. Nothing may end on a lone word, and no
	// word may run out of its column; the checks read the real layout, in the real fonts, at the widths that matter.
	{
		// words per line, in reading order, ignoring the screen-reader copy
		const LINES = `(el) => {
			const rows = new Map(); const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
			while ((n = tw.nextNode())) {
				if (n.parentElement && n.parentElement.closest('.sr')) continue;
				const re = /\\S+/g; let m;
				while ((m = re.exec(n.textContent))) {
					const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
					const b = r.getBoundingClientRect(); if (!b.width) continue;
					const k = Math.round(b.top / 4); rows.set(k, (rows.get(k) || 0) + 1);
				}
			}
			return [...rows.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
		}`;
		/** No line but the only one may hold a single word. @param {number[]} rows */
		const noStub = (rows) => rows.length <= 1 || rows[rows.length - 1] >= 2;
		const COLS = 'document.querySelectorAll(".wk-strip .t, .wk-strip .d")';

		// Home, 375, with a wallpaper: the eyebrow is a 295px card, and "Monday, November 16" is the date that left "16" alone
		{
			const p = await openPage({
				width: 375,
				height: 812,
				time: at('2026-11-16T10:50:00'),
				photo: 'calm-dark'
			});
			const eb = await p.eval(
				`(${LINES})(document.querySelector('.stage-eyebrow > span:first-child'))`
			);
			check(
				'the greeting and date in the wallpaper card never end on a lone word (375)',
				noStub(eb),
				JSON.stringify(eb)
			);
			await p.close();
		}
		// Home, glass card, 390 and 375: "Minimum" is the widest word in the week strip
		for (const w of [390, 375]) {
			const p = await openPage({ width: w, height: 812, time: WED, photo: 'calm-dark' });
			const out = await p.eval(
				`[...${COLS}].filter((e) => e.scrollWidth > e.clientWidth + 0.5).map((e) => e.textContent.trim() + ' ' + e.scrollWidth + '/' + e.clientWidth)`
			);
			check(
				`no week-strip label runs out of its column on the glass card (${w})`,
				out.length === 0,
				out.join(', ')
			);
			await p.close();
		}
		// Home, no wallpaper, 375 and 320: the facts' second lines
		for (const w of [375, 320]) {
			const p = await openPage({ width: w, height: 812, time: WED });
			const rows = await p.eval(
				`[...document.querySelectorAll('.fcell .w')].map((e) => (${LINES})(e))`
			);
			check(
				`no fact's second line ends on a lone word (${w})`,
				rows.every(noStub),
				JSON.stringify(rows)
			);
			await p.close();
		}
		// Settings, 390: the row labels, and the update log's titles
		{
			const p = await openPage({ width: 390, height: 844, time: WED });
			await p.eval(`document.querySelector('a[href="/settings"]').click()`);
			await waitFor(
				p,
				`location.pathname === '/settings' && !!document.querySelector('.setting .lbl')`
			);
			await sleep(500);
			const rows = await p.eval(
				`[...document.querySelectorAll('.setting .lbl')].map((e) => [e.textContent.trim(), (${LINES})(e)])`
			);
			const stubs = rows
				.filter((/** @type {any} */ r) => !noStub(r[1]))
				.map((/** @type {any} */ r) => r[0]);
			check(
				'no settings row label ends on a lone word (390)',
				stubs.length === 0,
				stubs.join(', ')
			);
			await p.eval(
				`[...document.querySelectorAll('button')].find((b) => /update log/i.test(b.closest('.setting')?.textContent || ''))?.click()`
			);
			await waitFor(p, `!!document.querySelector('.log-title')`);
			await sleep(400);
			// a title that fits two lines comfortably must be shown whole, cut neither across nor down (one that never could ends in an ellipsis, by design)
			const cut = await p.eval(`(() => {
				const cv = document.createElement('canvas').getContext('2d');
				return [...document.querySelectorAll('.log-title')].filter((e) => {
					const cs = getComputedStyle(e);
					cv.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
					const natural = cv.measureText(e.textContent.trim()).width;
					return natural <= e.clientWidth * 1.8 && (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 0.5);
				}).map((e) => e.textContent.trim());
			})()`);
			check(
				'no update-log title that fits two lines is cut short (390)',
				cut.length === 0,
				cut.join(', ')
			);
			await p.close();
		}
		// Calendar, 320: the "Live" chip's sentence
		{
			const p = await openPage({ width: 320, height: 700, time: WED });
			await p.eval(`document.querySelector('a[href="/calendar"]').click()`);
			await waitFor(p, `location.pathname === '/calendar'`);
			await sleep(700);
			const chip = await p.eval(
				`(() => { const e = document.querySelector('.cal-status'); return e ? (${LINES})(e) : null; })()`
			);
			if (chip === null)
				skip(
					'the calendar status chip never ends on a lone word (320)',
					'no chip: the calendar is not live here'
				);
			else
				check(
					'the calendar status chip never ends on a lone word (320)',
					noStub(chip),
					JSON.stringify(chip)
				);
			await p.close();
		}
	}

	check('no uncaught page errors', pageErrors.length === 0, pageErrors.join(' | '));
}

try {
	await run();
} catch (e) {
	failed++;
	console.log('FAIL  the smoke test could not finish: ' + (e instanceof Error ? e.message : e));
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
	console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
	process.exit(failed ? 1 : 0);
}

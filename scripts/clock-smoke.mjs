#!/usr/bin/env node
/**
 * Browser smoke test for the Home countdown (headless Chrome over the DevTools protocol; Node 24, no packages).
 *
 *   npm run build && npx vite preview --port 4173        # the PRODUCTION build: this is what the test is for
 *   npm run cf:dev -- --port 4173                        # or the same build in workerd, as Cloudflare Pages runs it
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
 * It also walks the last minute second by second (61 s, 60 s, 59 s, 30 s, 10 s, 9 s, 1 s: the text, the spoken label, the
 * urgent flag, one roll per step that leaves nothing behind, and no change of size or place at "2 min" to "59 sec"),
 * and checks the numerals with NO wallpaper (plain two-tone ink, as on Nov 16: the first unit in the primary ink, the next
 * in the secondary ink, same size), light and dark: the look, the contrast of both inks against the ground (read from the
 * real pixels of a screenshot, in the page's own canvas), that they are plain (no gradient, rim or shadow, as drawn),
 * the size at every width, the one-column layout, the roll on the flat ground (and that it leaves exactly the settled
 * picture), and the ink fallbacks. Exit code 0 when all pass, 1 otherwise. Everything it starts, it stops.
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
 * @param {{ width?: number, height?: number, scheme?: 'light' | 'dark', media?: { name: string, value: string }[], time: number, photo?: string | null, settle?: number, dpr?: number }} o
 */
async function openPage({
	width = 1280,
	height = 800,
	scheme = 'light',
	media = [],
	time,
	photo = null,
	settle = 500,
	dpr = 1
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
		deviceScaleFactor: dpr,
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
const GROUND = `document.querySelector('.stage-time').dataset.clockGround`;
/** The countdown as the eye reads it ("59 sec"): the glyphs of the real clock, not the hidden measuring copies. */
const TEXT = `document.querySelector('.stage-clock').textContent.replace(/\\s+/g, ' ').trim()`;
const URGENT = `document.querySelector('.stage-clock').classList.contains('urgent')`;
/** What a change leaves behind, and where the clock sits (a change of size or place would show here). */
const LEFT = `({ ghosts: document.querySelectorAll('.stage-time .ghost, .stage-time [data-ghost]').length, rolling: document.querySelectorAll('.stage-time [data-rolling]').length, anims: document.getAnimations().filter((a) => { const t = a.effect && a.effect.target; return a.animationName !== 'stageBreathe' && t && t.closest && t.closest('.stage-time'); }).length })`;
const PLACE = `(() => { const c = document.querySelector('.stage-clock'); const l = document.querySelector('.stage-clock-label').getBoundingClientRect(); return { fs: getComputedStyle(c).fontSize, labelTop: Math.round(l.top * 10) / 10, zoneH: Math.round(document.querySelector('.stage-time').getBoundingClientRect().height * 10) / 10 }; })()`;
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
			ink.drift < 0.02, // one layout unit is 1/64 px: the zone is a fraction of the column, so its left edge is not a whole pixel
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

	// 3. no wallpaper: plain two-tone ink on the flat ground, and it still changes
	{
		const p = await openPage({ time: WED });
		check(
			'no wallpaper: the solid ink look, on the flat ground',
			(await p.eval(STYLE)) === 'solid' && (await p.eval(GROUND)) === 'flat',
			`${await p.eval(STYLE)} / ${await p.eval(GROUND)}`
		);
		const roll = await p.eval(
			`(async () => { await new Promise((r) => setTimeout(r, 1300)); await __advance(60000); return __anims.slice(); })()`
		);
		check(
			'flat ink numerals animate too',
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
		// 10:12:10 is 110 s before the bell ("2 min"); a minute later 50 s remain: the seconds, urgent
		check(
			'2 min is not urgent, the last minute is (and it counts seconds: 50 seconds)',
			!before.urgent &&
				/^2 minutes /.test(before.label) &&
				after.urgent &&
				/^50 seconds /.test(after.label),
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

	// 10. THE LAST MINUTE, by the second. Wed 2026-11-18, Block odd: the 10:14:00 bell. The page opens at 10:12:58 (62 s
	// left, "2 min") and the fake clock is walked 61 s, 60 s, 59 s, then jumps to 30, 10, 9 and 1 s. Each reading: the
	// text, the spoken label, the urgent flag; each change plays ONCE and leaves nothing behind; and the numerals never
	// change size or place at the step from minutes to seconds (the size is taken from the wider of "min" and "sec").
	/**
	 * @param {string} name what the walk is on, for the report
	 * @param {{ width?: number, height?: number, scheme?: 'light' | 'dark', photo?: string | null }} o
	 */
	async function secondsWalk(name, { width = 1280, height = 800, scheme = 'light', photo = null }) {
		const p = await openPage({ width, height, scheme, time: at('2026-11-18T10:12:58'), photo });
		await sleep(1400); // past the quiet period of a fresh page (1200 ms)
		const look = String(await p.eval(STYLE));
		const rest = [];
		/** @type {{ left: number, text: string, label: string, urgent: boolean, plays: number, again: number, leftBehind: any }[]} */
		const rows = [];
		const walk = [
			[61, 1000], // 62 s -> 61 s: still "2 min", nothing may animate
			[60, 1000], // "1 min": exactly a minute is still the minute form
			[59, 1000], // "59 sec"
			[30, 29000], // a jump into the middle of the seconds
			[10, 20000], // "10 sec"
			[9, 1000], // "9 sec": the tens digit leaves
			[1, 8000] // "1 sec"
		];
		rest.push({ at: '62 s', ...(await p.eval(PLACE)), text: String(await p.eval(TEXT)) });
		for (const [left, step] of walk) {
			await p.eval(`globalThis.__anims.length = 0`);
			await p.eval(`__advance(${step})`);
			await sleep(150);
			const plays = await p.eval(`__anims.length`);
			await sleep(1000);
			rows.push({
				left,
				text: String(await p.eval(TEXT)),
				label: String(await p.eval(LABEL)),
				urgent: !!(await p.eval(URGENT)),
				plays,
				again: await p.eval(`__anims.length`), // nothing may start a second batch of its own
				leftBehind: await p.eval(LEFT)
			});
			rest.push({ at: left + ' s', ...(await p.eval(PLACE)), text: rows[rows.length - 1].text });
		}
		const row = (/** @type {number} */ l) =>
			/** @type {(typeof rows)[number]} */ (rows.find((r) => r.left === l));
		const where = `${name} (${look})`;
		check(
			`${where}: 61 s left is still "2 min", and nothing animates because nothing changed`,
			row(61).text === '2 min' &&
				row(61).plays === 0 &&
				/^2 minutes until/.test(row(61).label) &&
				!row(61).urgent,
			`"${row(61).text}", ${row(61).plays} animations, ${row(61).label}`
		);
		check(
			`${where}: exactly 60 s left is "1 min" (there is no "60 sec"), urgent`,
			row(60).text === '1 min' && row(60).urgent && /^1 minute until/.test(row(60).label),
			`"${row(60).text}", urgent ${row(60).urgent}, ${row(60).label}`
		);
		check(
			`${where}: the first second of the last minute is "59 sec", spoken "59 seconds until the bell", urgent`,
			row(59).text === '59 sec' && row(59).urgent && row(59).label === '59 seconds until the bell',
			`"${row(59).text}", urgent ${row(59).urgent}, ${row(59).label}`
		);
		check(
			`${where}: 30 s, 10 s, 9 s and 1 s read "30 sec", "10 sec", "9 sec", "1 sec" and are urgent`,
			[30, 10, 9, 1].every((l) => row(l).text === l + ' sec' && row(l).urgent),
			[30, 10, 9, 1].map((l) => row(l).text).join(', ')
		);
		check(
			`${where}: the label says "1 second until the bell" at the last second, and the timer stays one element`,
			row(1).label === '1 second until the bell' &&
				(await p.eval(
					`document.querySelectorAll('[role=timer]').length === 1 && !document.querySelector('[role=timer]').closest('[aria-live]') && !document.querySelector('[role=timer]').hasAttribute('aria-live')`
				)),
			row(1).label
		);
		const changed = rows.filter((r) => r.left !== 61);
		check(
			`${where}: every change plays once, a roll of a third of a second at most, and leaves nothing behind`,
			changed.every(
				(r) =>
					r.plays > 0 &&
					r.again === r.plays &&
					r.leftBehind.ghosts === 0 &&
					r.leftBehind.rolling === 0 &&
					r.leftBehind.anims === 0
			),
			changed.map((r) => `${r.left}s:${r.plays}/${r.again}`).join(' ')
		);
		check(
			`${where}: the numerals do not change size at "2 min" to "59 sec" or at "10 sec" to "9 sec"`,
			rest.every((r) => r.fs === rest[0].fs),
			[...new Set(rest.map((r) => r.fs))].join(' vs ')
		);
		check(
			`${where}: and nothing around the clock moves (the label and the zone keep their place at every step)`,
			rest.every(
				(r) => Math.abs(r.labelTop - rest[0].labelTop) < 1 && Math.abs(r.zoneH - rest[0].zoneH) < 1
			),
			rest.map((r) => `${r.at}:${r.labelTop}/${r.zoneH}`).join(' ')
		);
		await p.close();
	}
	await secondsWalk('desktop, no wallpaper', {});
	await secondsWalk('desktop, no wallpaper, dark', { scheme: 'dark' });
	await secondsWalk('phone 360, no wallpaper', { width: 360, height: 780 });
	await secondsWalk('phone 390, calm photo', { width: 390, height: 844, photo: 'calm-dark' });
	await secondsWalk('desktop, bright photo (plate)', { photo: 'bright' });

	// 10b. the first step INTO the seconds, caught mid-roll: the old and the new text are never two readable numbers
	// (a change of several glyphs dissolves as a group), and a reading that changes by one digit is a single glyph's roll
	{
		const p = await openPage({ time: at('2026-11-18T10:13:00'), photo: null });
		await sleep(1400);
		await p.eval(`globalThis.__anims.length = 0`);
		await p.eval(`__advance(1000)`); // 60 s -> 59 s: "1 min" to "59 sec": five glyphs change at once
		await sleep(150);
		const group = await p.eval(`__anims.length`);
		await sleep(1000);
		await p.eval(`globalThis.__anims.length = 0`);
		await p.eval(`__advance(1000)`); // 59 s -> 58 s: one digit
		await sleep(150);
		const one = await p.eval(`__anims.length`);
		check(
			'a step of one digit ("59 sec" to "58 sec") animates fewer glyphs than the step from "1 min" to "59 sec"',
			group > one && one > 0,
			`${group} then ${one} animations`
		);
		await p.close();
	}

	// 10c. reduced motion in the seconds: a 150 ms cross-fade every second, never more
	{
		const p = await openPage({
			time: at('2026-11-18T10:13:20'),
			media: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
		});
		await sleep(1400);
		const d = await p.eval(
			`(async () => { __anims.length = 0; await __advance(1000); await new Promise((r) => setTimeout(r, 200)); return { d: __anims.slice(), left: ${LEFT} }; })()`
		);
		check(
			'reduced motion in the last minute is a 150 ms cross-fade, and nothing is left',
			d.d.length > 0 &&
				d.d.every((/** @type {number} */ x) => x === 150) &&
				d.left.ghosts === 0 &&
				d.left.rolling === 0,
			JSON.stringify(d)
		);
		await p.close();
	}

	// 10d. the plate keeps its width from "10 sec" to "9 sec" (the capsule must not snap narrower while the digits slide)
	{
		const p = await openPage({ time: at('2026-11-18T10:13:49'), photo: 'bright' }); // 11 s left
		await sleep(1400);
		const w = `document.querySelector('.plate-clock').getBoundingClientRect().width`;
		await p.eval(`__advance(1000)`); // 10 sec
		await sleep(900);
		const w10 = await p.eval(w);
		await p.eval(`__advance(1000)`); // 9 sec
		const w9 = await p.eval(w);
		const txt = await p.eval(TEXT);
		check(
			'the plate capsule does not change width from 10 sec to 9 sec',
			Math.abs(w10 - w9) < 0.51 && txt === '9 sec',
			`${w10} -> ${w9}, "${txt}"`
		);
		await p.close();
	}

	// 11. THE NUMERALS WITH NO WALLPAPER. The look, the contrast of both inks as DRAWN (not as the tokens say: the real
	// pixels of a screenshot, read back in the page's own canvas), that they are plain, the size, the roll, and the fallbacks.
	/**
	 * The contrast of the main digits and of the tail against the ground, at their weakest point. Two screenshots of the
	 * clock's zone: the real one, and the same layout with every digit drawn plain (main black, tail grey, no shadow, no
	 * effect) on white, which is the mask of where the digits are. The mask is eroded by 3 px so the glyphs' anti-aliased
	 * fringe is not counted; what is left is the body of the glyph.
	 * @param {Awaited<ReturnType<typeof openPage>>} p
	 */
	async function digitContrast(p) {
		const box = await p.eval(
			`(() => { const r = document.querySelector('.stage-time').getBoundingClientRect(); const f = document.querySelector('.stage-clock:not(.clock-probe)').getBoundingClientRect(); const y = Math.max(0, Math.floor(r.top + scrollY) - 40), x = Math.max(0, Math.floor(r.left) - 40); return { x, y, width: Math.ceil(r.width) + 80, height: Math.ceil(r.height) + 80, faceTop: Math.floor(f.top + scrollY) - y, faceBottom: Math.ceil(f.bottom + scrollY) - y, zoneLeft: Math.floor(r.left) - x, zoneRight: Math.ceil(r.right) - x }; })()`
		);
		const shot = async () =>
			(
				await p.s('Page.captureScreenshot', {
					format: 'png',
					clip: { x: box.x, y: box.y, width: box.width, height: box.height, scale: 1 }
				})
			).data;
		// The ground is the page's --bg (the body itself is transparent; the colour is on <html>), read BEFORE the mask is
		// applied: the ground fades with a transition, so a read right after the mask is taken off is still its white.
		const ground = await p.eval(
			`(() => { const e = document.createElement('i'); e.style.background = 'var(--bg)'; document.body.append(e); const c = getComputedStyle(e).backgroundColor; e.remove(); return c.match(/[\\d.]+/g).map(Number).slice(0, 3); })()`
		);
		const real = await shot();
		await p.eval(`(() => {
			const st = document.createElement('style'); st.id = 'smoke-mask';
			st.textContent = 'html, body, .stage-time { background: #fff !important; } body { visibility: hidden !important; } .stage-time, .stage-time * { visibility: visible !important; } .clock-probe-box { display: none !important; } .stage-clock-label, .stage-clock-label * { visibility: hidden !important; } .stage-clock .run { filter: none !important; } .stage-clock .g { color: #000 !important; text-shadow: none !important; background: none !important; } .stage-clock [data-part=tail] .g { color: #808080 !important; } .stage-time, .stage-time * { animation: none !important; }';
			document.head.append(st);
		})()`);
		await sleep(150);
		const mask = await shot();
		await p.eval(`document.getElementById('smoke-mask').remove()`);
		return p.eval(`(async () => {
			const load = async (b64) => { const i = new Image(); i.src = 'data:image/png;base64,' + b64; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height); };
			const A = await load(${JSON.stringify(real)}), M = await load(${JSON.stringify(mask)});
			const w = A.width, h = A.height;
			const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
			const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
			const bg = ${JSON.stringify(ground)};
			const gl = lum(bg[0], bg[1], bg[2]);
			const ratio = (l) => (Math.max(l, gl) + 0.05) / (Math.min(l, gl) + 0.05);
			const R = 3; // erosion, px
			const kind = (i) => { const v = M.data[i]; return v < 60 ? 1 : v > 100 && v < 160 ? 2 : 0; };
			// spread: the most a body pixel's channel differs from the glyph's other body pixels (0 for one flat colour)
			const out = { main: { n: 0, min: 99, lo: [255, 255, 255], hi: [0, 0, 0], spread: 0 }, tail: { n: 0, min: 99, lo: [255, 255, 255], hi: [0, 0, 0], spread: 0 }, edge: 99, shadow: 0 };
			for (let y = R; y < h - R; y++) for (let x = R; x < w - R; x++) {
				const k = kind((y * w + x) * 4);
				if (!k) continue;
				let inner = true;
				for (let dy = -R; dy <= R && inner; dy++) for (let dx = -R; dx <= R; dx++) if (kind(((y + dy) * w + x + dx) * 4) !== k) { inner = false; break; }
				const j = (y * w + x) * 4;
				const r = ratio(lum(A.data[j], A.data[j + 1], A.data[j + 2]));
				const o = k === 1 ? out.main : out.tail;
				if (inner) {
					o.n++; if (r < o.min) o.min = r;
					for (let c = 0; c < 3; c++) { if (A.data[j + c] < o.lo[c]) o.lo[c] = A.data[j + c]; if (A.data[j + c] > o.hi[c]) o.hi[c] = A.data[j + c]; }
				}
				else if (k === 1 && r < out.edge) out.edge = r;
			}
			for (const o of [out.main, out.tail]) o.spread = Math.max(0, ...[0, 1, 2].map((c) => o.hi[c] - o.lo[c]));
			// a shadow: ink (anything that is not the ground) 4 or more px away from every glyph, inside the line box, where
			// the mask is plain white (the mask has the caption hidden, so the label is not mistaken for it)
			// (the margin of the shot belongs to the page's other cards, not to the clock: only the zone's own columns are read)
			const B = ${JSON.stringify(box.faceTop)}, E = ${JSON.stringify(box.faceBottom)}, ZL = ${JSON.stringify(box.zoneLeft)}, ZR = ${JSON.stringify(box.zoneRight)};
			for (let y = Math.max(B, 4); y < Math.min(E, h - 4); y++) for (let x = Math.max(ZL, 4); x < Math.min(ZR, w - 4); x++) {
				const j = (y * w + x) * 4;
				if (M.data[j] < 200) continue;
				if (Math.max(Math.abs(A.data[j] - bg[0]), Math.abs(A.data[j + 1] - bg[1]), Math.abs(A.data[j + 2] - bg[2])) <= 2) continue;
				let near = false;
				for (let dy = -4; dy <= 4 && !near; dy++) for (let dx = -4; dx <= 4; dx++) if (M.data[((y + dy) * w + x + dx) * 4] < 200) { near = true; break; }
				if (!near) out.shadow++;
			}
			out.ground = bg.slice(0, 3).join(',');
			return out;
		})()`);
	}
	for (const scheme of /** @type {const} */ (['light', 'dark'])) {
		const p = await openPage({ time: WED, scheme });
		await sleep(600);
		const look = `${await p.eval(STYLE)}/${await p.eval(GROUND)}`;
		const c = await digitContrast(p);
		check(`no wallpaper, ${scheme}: plain ink on the flat ground`, look === 'solid/flat', look);
		check(
			`no wallpaper, ${scheme}: the first unit (the primary ink) holds at least 7:1 against the ground at its weakest point (as drawn)`,
			c.main.n > 2000 && c.main.min >= 7,
			`${c.main.min.toFixed(2)}:1 over ${c.main.n} px of body, ground rgb(${c.ground})`
		);
		check(
			`no wallpaper, ${scheme}: the next unit (the secondary ink, "min") holds at least 4.5:1 too`,
			c.tail.n > 1000 && c.tail.min >= 4.5,
			`${c.tail.min.toFixed(2)}:1 over ${c.tail.n} px`
		);
		// plain: every glyph is one flat colour, so the drawn pixels of a digit's body are all (about) the same, whatever
		// the position inside it; a gradient, a sheen or a rim would spread them
		check(
			`no wallpaper, ${scheme}: the digits are plain (one flat colour each: no gradient, no rim, no shadow, as drawn)`,
			c.main.spread <= 3 && c.tail.spread <= 3 && c.shadow === 0,
			`main spread ${c.main.spread}, tail spread ${c.tail.spread}, shadow pixels ${c.shadow}`
		);
		await p.close();
	}

	// 11a. THE LAST MINUTE ON THE FLAT GROUND. The digits turn to the accent, and the tail (the secondary ink) breathes, as it
	// always did (stageBreathe, 1 to 0.82): the lightest ink at its faintest must still hold 3:1 (large text). Every
	// breathing animation is frozen at its midpoint, the lowest it reaches, and the tail is measured THERE.
	for (const scheme of /** @type {const} */ (['light', 'dark'])) {
		const p = await openPage({ time: at('2026-11-18T10:13:30'), scheme }); // 30 s before the bell
		await sleep(700);
		const state = await p.eval(
			`({ text: ${TEXT}, urgent: ${URGENT}, look: ${STYLE} + '/' + ${GROUND}, breathing: document.getAnimations().filter((a) => a.animationName === 'stageBreathe').length })`
		);
		await p.eval(
			`(() => { for (const a of document.getAnimations()) if (a.animationName === 'stageBreathe') { a.pause(); a.currentTime = a.effect.getTiming().duration / 2; } })()`
		);
		await sleep(100);
		const c = await digitContrast(p);
		check(
			`flat ink, ${scheme}, last minute ("30 sec"): plain ink, urgent, and the "sec" tail breathes`,
			state.text === '30 sec' && state.urgent && state.look === 'solid/flat' && state.breathing > 0,
			JSON.stringify(state)
		);
		check(
			`flat ink, ${scheme}, last minute: at the lowest point of the breathing, the "sec" tail and the accent digits hold at least 3:1 (as drawn)`,
			c.tail.n > 1000 && c.tail.min >= 3 && c.main.n > 2000 && c.main.min >= 3,
			`tail ${c.tail.min.toFixed(2)}:1 over ${c.tail.n} px, digits ${c.main.min.toFixed(2)}:1 over ${c.main.n} px`
		);
		await p.close();
	}

	// 11a2. THE SIZE ON THE FLAT GROUND: the token (clamp(64px, 11vw, 136px), 150px from 1680: the hero numeral of Nov 16), or
	// what the column holds of the widest text, whichever is less, at every width from 320 to 2560. Both units are the same
	// size, and one number serves every text of a width: the size of "1d 19h", "27 min" and "45 sec" is the same.
	for (const [w, h] of /** @type {[number, number][]} */ ([
		[320, 700],
		[360, 740],
		[390, 844],
		[430, 932],
		[768, 1024],
		[1024, 768],
		[1280, 720],
		[1440, 900],
		[1680, 1000],
		[1920, 1080],
		[2560, 1300]
	])) {
		const p = await openPage({ width: w, height: h, time: WED });
		await sleep(600);
		const m = await p.eval(`(() => {
			const z = document.querySelector('.stage-time');
			const e = document.createElement('i'); e.style.fontSize = 'var(--font-size-clock)'; document.body.append(e);
			const hero = parseFloat(getComputedStyle(e).fontSize); e.remove();
			const fs = (el) => parseFloat(getComputedStyle(el).fontSize);
			const c = document.querySelector('.stage-clock:not(.clock-probe)');
			return { look: z.dataset.clockStyle + '/' + z.dataset.clockGround, fs: fs(c), fit: parseFloat(z.style.getPropertyValue('--clock-fit-glass')), hero, main: fs(c.querySelector('[data-part=main] .g')), tail: fs(c.querySelector('[data-part=tail] .g')), over: document.documentElement.scrollWidth > innerWidth };
		})()`);
		check(
			`no wallpaper at ${w} wide: the numerals are min(${m.hero.toFixed(1)}px token, ${m.fit}px the column holds), both units the same size, no sideways scroll`,
			m.look === 'solid/flat' &&
				Math.abs(m.fs - Math.min(m.hero, m.fit)) < 0.01 &&
				m.main === m.fs &&
				m.tail === m.fs &&
				!m.over,
			JSON.stringify(m)
		);
		await p.close();
	}

	// 11b. the roll on the flat ground, light and dark: it plays and cleans up, with none of the photo's registration
	// running (no --ground-* properties, no blob: URL, no photo measured)
	for (const scheme of /** @type {const} */ (['light', 'dark'])) {
		const p = await openPage({ time: WED, scheme });
		await sleep(1400);
		const roll = await p.eval(
			`(async () => { await __advance(60000); await new Promise((r) => setTimeout(r, 250)); const mid = { ghosts: document.querySelectorAll('.stage-time .ghost, .stage-time [data-ghost]').length, rolling: document.querySelectorAll('.stage-time [data-rolling]').length }; return { mid, anims: __anims.slice() }; })()`
		);
		await sleep(1400);
		const end = await p.eval(
			`({ left: ${LEFT}, label: ${LABEL}, zone: [...['--ground-img', '--ground-x', '--ground-y', '--ground-w', '--ground-h']].map((n) => document.querySelector('.stage-time').style.getPropertyValue(n)).join(''), blobs: globalThis.__blobs.made })`
		);
		check(
			`flat ink, ${scheme}: the roll plays for a third of a second (a ghost and a rolling slot exist mid-change)`,
			roll.mid.ghosts > 0 &&
				roll.mid.rolling > 0 &&
				Math.max(0, ...roll.anims) >= 200 &&
				Math.max(0, ...roll.anims) <= 400,
			JSON.stringify({ mid: roll.mid, longest: Math.max(0, ...roll.anims) })
		);
		check(
			`flat ink, ${scheme}: afterwards nothing is left behind, and the photo machinery never ran`,
			end.left.ghosts === 0 &&
				end.left.rolling === 0 &&
				end.left.anims === 0 &&
				end.zone === '' &&
				end.blobs === 0 &&
				/^11 minutes/.test(end.label),
			JSON.stringify(end)
		);
		await p.close();
	}

	// 11b2. THE ROLL HAS NO SEAMS. Nunito is a variable font, whose glyphs are built from overlapping contours, and a
	// -webkit-text-stroke draws every contour: while a glyph rolled in or the old one left, the rim was such a stroke, and the
	// 5 showed a triangle, the 9 a line inside it and the e a rectangle for the 350ms of the change (settled frames were
	// clean, their rim being a stroked copy BEHIND the glyph). A rolling or leaving glyph has no rim now, and it fades in
	// over 120ms when the glyph settles. The same holds with reduced motion, where nothing rolls but the new glyph
	// cross-fades: an opacity animation makes the glyph a stacking context, which paints the stroked copy over the glyph's
	// own fill (the same seams again, in 90 to 120ms of the 150), so the slot holds its rim back for the fade (data-fading).
	// Proved as drawn: "1 min" to "59 sec" changes every glyph at once; the change is frozen at 60, 120, 200 and 300ms (30,
	// 90 and 120ms of the 150 with reduced motion; every animation paused and seeked, at 2x), and each frame is taken
	// twice, as it is and with every rim removed (the copies behind the glyphs hidden, every stroke 0). A rim is a bright
	// line, so the two must not differ by more than rendering noise. The noise is edge jitter: the outline of a glyph
	// that is moving is rasterised at a sub-pixel offset that depends on how the animation was seeked, and under load the
	// two shots of one frame differed by 265 pixels (at most 23 of 255 in a channel) in a dotted line along the 'n'. So
	// the comparison counts (n) every pixel that differs by more than 12 in a channel, which may be edge jitter (up to
	// 1000; the old stroke differed over 3100 to 27000, in every frame), and (inner) those further than 3 device pixels
	// from any edge of the rim-less picture, which is where a seam is (up to 60; jitter is 0 there, the old seams 190 and
	// more).
	/**
	 * How two screenshots of the same size (base64 PNG) differ: `n` pixels by more than 12 in some channel, `inner` of
	 * those more than 3 device pixels away from any edge of the second picture (an edge: it changes by more than 10
	 * from the next pixel across or down).
	 * @param {Awaited<ReturnType<typeof openPage>>} p @param {string} a @param {string} b
	 * @returns {Promise<{ n: number, inner: number }>}
	 */
	const differing = (p, a, b) =>
		p.eval(`(async () => {
			const load = async (b64) => { const i = new Image(); i.src = 'data:image/png;base64,' + b64; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0); return { d: g.getImageData(0, 0, i.width, i.height).data, w: i.width, h: i.height }; };
			const A = await load(${JSON.stringify(a)}), B = await load(${JSON.stringify(b)});
			const w = A.w, h = A.h, x = A.d, y = B.d;
			const edge = new Uint8Array(w * h);
			for (let r = 0; r < h - 1; r++) for (let c = 0; c < w - 1; c++) {
				const i = (r * w + c) * 4, right = i + 4, down = i + w * 4;
				for (let k = 0; k < 3; k++) if (Math.abs(y[i + k] - y[right + k]) > 10 || Math.abs(y[i + k] - y[down + k]) > 10) { edge[r * w + c] = 1; break; }
			}
			const near = new Uint8Array(w * h);
			for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) if (edge[r * w + c])
				for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const rr = r + dy, cc = c + dx; if (rr >= 0 && rr < h && cc >= 0 && cc < w) near[rr * w + cc] = 1; }
			let n = 0, inner = 0;
			for (let p = 0; p < w * h; p++) {
				const i = p * 4;
				if (Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])) > 12) { n++; if (!near[p]) inner++; }
			}
			return { n, inner };
		})()`);
	for (const reduce of [false, true])
		for (const [w, h] of /** @type {[number, number][]} */ ([
			[1440, 900],
			[390, 844]
		]))
			for (const scheme of /** @type {const} */ (['light', 'dark']))
				for (const ground of /** @type {const} */ (['photo'])) {
					const where = `${w}px, ${ground} ground, ${scheme}${reduce ? ', reduced motion' : ''}`;
					const p = await openPage({
						width: w,
						height: h,
						scheme,
						dpr: 2,
						time: at('2026-11-18T10:13:00'),
						photo: ground === 'photo' ? 'calm-dark' : null,
						media: reduce ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : []
					});
					await sleep(1400);
					const look = `${await p.eval(STYLE)}/${await p.eval(GROUND)}`;
					await p.eval(`__advance(1000)`); // "1 min" to "59 sec": 5 9 s e c arrive, 1 m i n leave
					await sleep(30);
					await p.eval(`document.getAnimations().forEach((a) => { try { a.pause(); } catch {} })`);
					const box = await p.eval(
						`(() => { const r = document.querySelector('.stage-time').getBoundingClientRect(); return { x: Math.max(0, Math.floor(r.left) - 30), y: Math.max(0, Math.floor(r.top + scrollY) - 30), width: Math.ceil(r.width) + 60, height: Math.ceil(r.height) + 60 }; })()`
					);
					const shot = async () =>
						(await p.s('Page.captureScreenshot', { format: 'png', clip: { ...box, scale: 1 } }))
							.data;
					/** @type {{ t: number, rolling: number, fading: number, ghosts: number, strokes: number, rims: number, n: number, inner: number }[]} */
					const frames = [];
					for (const t of reduce ? [30, 90, 120] : [60, 120, 200, 300]) {
						await p.eval(
							`document.getAnimations().forEach((a) => { try { a.currentTime = ${t}; } catch {} })`
						);
						await sleep(180);
						const info = await p.eval(
							`({ rolling: document.querySelectorAll('.stage-time [data-rolling]').length, fading: document.querySelectorAll('.stage-time [data-fading]').length, ghosts: document.querySelectorAll('.stage-time .g.ghost').length, strokes: [...document.querySelectorAll('.stage-time .g')].filter((g) => parseFloat(getComputedStyle(g).webkitTextStrokeWidth) > 0).length, rims: [...document.querySelectorAll('.stage-time .glyph:is([data-rolling], [data-fading]) .g:not(.ghost)')].filter((g) => getComputedStyle(g, '::before').opacity !== '0').length })`
						);
						const drawn = await shot();
						await p.eval(`(() => {
							const st = document.createElement('style'); st.id = 'smoke-norim';
							st.textContent = '.stage-time .g:not(.ghost)::before { display: none !important; } .stage-time .g { -webkit-text-stroke: 0 !important; }';
							document.head.append(st);
						})()`);
						await sleep(120);
						const bare = await shot();
						await p.eval(`document.getElementById('smoke-norim').remove()`);
						frames.push({ t, ...info, ...(await differing(p, drawn, bare)) });
					}
					check(
						`${where}: the change frozen at ${reduce ? '30, 90 and 120' : '60, 120, 200 and 300'}ms draws no rim on a ${reduce ? 'fading' : 'rolling'} or leaving glyph (the same pixels, within edge noise, with every rim removed, so no seam)`,
						look === `glass/${ground}` &&
							frames.every(
								(f) =>
									(reduce ? f.fading >= 4 && f.rolling === 0 : f.rolling >= 4 && f.fading === 0) &&
									f.ghosts >= 3 &&
									f.strokes === 0 &&
									f.rims === 0 &&
									f.n <= 1000 &&
									f.inner <= 60
							),
						look + ' ' + JSON.stringify(frames)
					);
					await p.close();
				}
	// ... and, in a change that is not frozen, the rim is hidden while the glyphs roll, fades in over 120ms (not at once) when
	// they settle, and with reduced motion is hidden for the 150ms cross-fade and then simply there (a transition of 0);
	// afterwards nothing is left marked
	for (const ground of /** @type {const} */ (['photo']))
		for (const reduce of [false, true]) {
			const p = await openPage({
				time: at('2026-11-18T10:13:00'),
				photo: ground === 'photo' ? 'calm-dark' : null,
				media: reduce ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : []
			});
			await sleep(1400);
			await p.eval(`__advance(1000)`);
			// the rim of every settled-or-settling glyph, sampled through the 350ms roll and the 120ms fade
			const samples = await p.eval(`(async () => {
				const rim = () => [...document.querySelectorAll('.stage-clock:not(.clock-probe) [data-run] .g:not(.ghost)')].map((g) => +getComputedStyle(g, '::before').opacity);
				const out = [];
				const t0 = performance.now();
				while (performance.now() - t0 < 900) { out.push({ t: Math.round(performance.now() - t0), min: Math.min(...rim()), max: Math.max(...rim()) }); await new Promise((r) => setTimeout(r, 12)); }
				return out;
			})()`);
			const rest = await p.eval(
				`({ rolling: document.querySelectorAll('.stage-time [data-rolling], .stage-time [data-fading]').length, ghosts: document.querySelectorAll('.stage-time .ghost, .stage-time [data-ghost]').length, text: ${TEXT} })`
			);
			const partial = samples.filter(
				(/** @type {{ min: number, max: number }} */ x) => x.min > 0.02 && x.max < 0.98
			);
			// the first moments of the change: with motion every changed glyph has no rim; with reduced motion too
			const heldAtFirst = samples[0].min === 0;
			check(
				reduce
					? `${ground} ground, reduced motion: the rim is held back while the new glyphs cross-fade (no seams) and then appears at once, with no fade (a transition of 0)`
					: `${ground} ground: the rim is hidden while the glyphs roll, partway for a moment as they settle, and full by the end`,
				rest.rolling === 0 &&
					rest.ghosts === 0 &&
					rest.text === '59 sec' &&
					heldAtFirst &&
					(reduce
						? partial.length === 0 && samples.at(-1).min === 1 && samples.at(-1).max === 1
						: samples[0].max === 0 &&
							partial.length >= 2 &&
							samples.at(-1).min === 1 &&
							samples.at(-1).max === 1),
				JSON.stringify({
					n: samples.length,
					partial: partial.length,
					first: samples[0],
					last: samples.at(-1),
					rest
				})
			);
			await p.close();
		}

	// 11b1. THE FLAT ROLL LEAVES EXACTLY THE SETTLED PICTURE, AND DRAWS NO RIM. The numerals are plain ink, so there is no
	// stroke to show a seam (that is the photo's glass digits' business, below): what has to hold is that no glyph or
	// outgoing copy is stroked at any moment of the change, and that when it ends the clock is, pixel for pixel, what a page
	// that has just loaded at the new time draws (no ghost, no blur, no offset left behind). "1 min" to "59 sec" changes
	// every glyph at once.
	for (const scheme of /** @type {const} */ (['light', 'dark']))
		for (const [w, h] of /** @type {[number, number][]} */ ([
			[1440, 900],
			[390, 844]
		])) {
			const t0 = at('2026-11-18T10:13:00');
			const p = await openPage({ width: w, height: h, scheme, dpr: 2, time: t0 });
			await sleep(1400);
			await p.eval(`__advance(1000)`);
			const strokes = await p.eval(`(async () => {
				let worst = 0, glyphs = 0;
				const t = performance.now();
				while (performance.now() - t < 500) {
					for (const g of document.querySelectorAll('.stage-clock:not(.clock-probe) .g')) { glyphs++; worst = Math.max(worst, parseFloat(getComputedStyle(g).webkitTextStrokeWidth) || 0, parseFloat(getComputedStyle(g, '::before').webkitTextStrokeWidth) || 0); }
					await new Promise((r) => setTimeout(r, 20));
				}
				return { worst, glyphs };
			})()`);
			await sleep(700);
			// the tail breathes in the last minute (a 2.4s loop that began at load): both pages are held at the same point of it
			const still = `document.getAnimations().forEach((a) => { if (a.animationName === 'stageBreathe') { a.pause(); a.currentTime = 0; } })`;
			await p.eval(still);
			await sleep(60);
			const box = await p.eval(
				`(() => { const r = document.querySelector('.stage-clock:not(.clock-probe)').getBoundingClientRect(); return { x: Math.max(0, Math.floor(r.left) - 20), y: Math.max(0, Math.floor(r.top + scrollY) - 20), width: Math.ceil(r.width) + 40, height: Math.ceil(r.height) + 40 }; })()`
			);
			const settled = (
				await p.s('Page.captureScreenshot', { format: 'png', clip: { ...box, scale: 1 } })
			).data;
			const text = await p.eval(TEXT);
			await p.close();
			const q = await openPage({ width: w, height: h, scheme, dpr: 2, time: t0 + 1000 });
			await sleep(1400);
			await q.eval(still);
			await sleep(60);
			const fresh = (
				await q.s('Page.captureScreenshot', { format: 'png', clip: { ...box, scale: 1 } })
			).data;
			const d = await differing(q, settled, fresh);
			await q.close();
			check(
				`${w}px ${scheme}, flat ink, "1 min" to "59 sec": nothing is stroked while it rolls, and afterwards the clock is what a fresh page draws (${d.n} differing pixels)`,
				text === '59 sec' && strokes.glyphs > 0 && strokes.worst === 0 && d.n === 0,
				JSON.stringify({ text, strokes, d })
			);
		}

	// 11c. the plain ink fallbacks: reduced transparency, more contrast and forced colors are solid ink on the flat
	// ground (as before), and a wallpaper under them is the plate (as before)
	for (const [what, media] of /** @type {[string, { name: string, value: string }[]][]} */ ([
		['reduced transparency', [{ name: 'prefers-reduced-transparency', value: 'reduce' }]],
		['more contrast', [{ name: 'prefers-contrast', value: 'more' }]],
		['forced colors', [{ name: 'forced-colors', value: 'active' }]]
	])) {
		const p = await openPage({ time: WED, media });
		const flat = String(await p.eval(STYLE));
		await p.close();
		const q = await openPage({ time: WED, media, photo: 'calm-dark' });
		const photo = String(await q.eval(STYLE));
		await q.close();
		check(
			`${what}: no wallpaper is plain ink digits, a wallpaper is the plate`,
			flat === 'solid' && photo === 'plate',
			`${flat}, ${photo}`
		);
	}

	// 11d. the layout: the hero is ONE COLUMN at every width (as on Nov 16): the eyebrow, the state, the day's name, the
	// schedule line, then the numerals on their own row under them, the caption directly under the numerals, then the day
	// bar. No glass card, the label is plain text (not a chip), the numerals start on the column's left edge, and nothing
	// is beside the head. The schedule line is one line where it fits, and where it does not it never ends in a lone word
	// and never breaks inside a time.
	for (const [w, h] of /** @type {[number, number][]} */ ([
		[320, 700],
		[340, 740],
		[390, 844],
		[768, 1024],
		[1280, 720],
		[1440, 900],
		[1920, 1080],
		[2560, 1300]
	])) {
		const p = await openPage({ width: w, height: h, time: at('2026-11-28T13:05:00') }); // a Saturday: the longest schedule line
		await sleep(600);
		const lay = await p.eval(`(() => {
			const z = document.querySelector('.stage-time'), l = document.querySelector('.stage-clock-label');
			const run = document.querySelector('.stage-clock:not(.clock-probe) [data-run]').getBoundingClientRect(), zr = z.getBoundingClientRect();
			const r = (q) => document.querySelector(q).getBoundingClientRect();
			const head = r('.stage-head'), meta = document.querySelector('.stage-meta'), mr = meta.getBoundingClientRect(), rail = r('.stage-rail'), lr = l.getBoundingClientRect(), eb = r('.stage-eyebrow');
			// the schedule line's words, each with the top of the line it is on (a no-break space is a space to \\S)
			const words = [];
			const tw = document.createTreeWalker(meta, NodeFilter.SHOW_TEXT);
			for (let n = tw.nextNode(); n; n = tw.nextNode()) {
				const re = /\\S+/g; let m;
				while ((m = re.exec(n.data))) { const rg = document.createRange(); rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length); const b = rg.getBoundingClientRect(); if (b.width) words.push({ w: m[0], t: Math.round(b.top) }); }
			}
			const tops = [...new Set(words.map((x) => x.t))].sort((a, b) => a - b);
			const onLast = words.filter((x) => x.t === tops[tops.length - 1]).map((x) => x.w);
			// a time split across two lines: "AM" or "PM" first on a line after a line that ended in the hour and minute
			const split = words.some((x, i) => i > 0 && /^(AM|PM)$/.test(x.w) && words[i - 1].t !== x.t && /^\\d{1,2}:\\d{2}$/.test(words[i - 1].w)) || words.some((x, i) => i + 1 < words.length && x.w.startsWith('\u2013') && words[i + 1].t !== x.t);
			return { chip: l.classList.contains('glass'), cards: document.querySelectorAll('.stage-plate.glass').length, ground: z.dataset.clockGround, left: Math.round(run.left - zr.left), edge: Math.round(zr.left - head.left), order: eb.bottom <= head.top + 1 && head.bottom <= zr.top + 1 && zr.bottom <= rail.top + 1 && mr.bottom <= zr.top + 1, caption: lr.top >= run.bottom - 40 && lr.top < rail.top, lines: tops.length, onLast, split, overflowX: document.documentElement.scrollWidth > innerWidth };
		})()`);
		check(
			`no wallpaper at ${w}: one column in reading order (eyebrow, head, numerals, caption, day bar), no glass card, a plain-text label, the numerals on the column's left edge`,
			!lay.chip &&
				lay.cards === 0 &&
				lay.ground === 'flat' &&
				lay.order &&
				lay.caption &&
				lay.edge === 0 &&
				lay.left <= 20 &&
				!lay.overflowX,
			JSON.stringify(lay)
		);
		check(
			`no wallpaper at ${w}: the schedule line is ${lay.lines === 1 ? 'one line' : lay.lines + ' lines'}, never a lone last word and never a time (or a range of two) split in two`,
			(lay.lines === 1 || lay.onLast.length >= 2) && !lay.split,
			JSON.stringify({ lines: lay.lines, onLast: lay.onLast, split: lay.split })
		);
		await p.close();
	}

	// 12. the "until the bell" chip over a photo follows glass/chips (7px 14px, xs, tap weight, no extra shadow), and the
	// last minute is a ring, not a heavier weight
	{
		const p = await openPage({ time: at('2026-11-18T10:13:30'), photo: 'calm-dark' });
		const c = await p.eval(`(() => {
			const l = document.querySelector('.stage-clock-label'); const s = getComputedStyle(l);
			return { pad: s.paddingTop + ' ' + s.paddingRight, fs: s.fontSize, fw: s.fontWeight, shadow: s.boxShadow, outline: s.outlineStyle + ' ' + s.outlineWidth, urgent: l.classList.contains('urgent') };
		})()`);
		check(
			'the label chip over a photo: padding 7px 14px, 15px on a desktop (the hero label role; 12px on a phone, scripts/layout-smoke.mjs), weight 600, no shadow, and the last minute draws a 1.5px ring (1px on a 1x screen)',
			c.pad === '7px 14px' &&
				c.fs === '15px' &&
				c.fw === '600' &&
				c.shadow === 'none' &&
				c.urgent &&
				/^solid 1(\.5)?px$/.test(c.outline),
			JSON.stringify(c)
		);
		await p.close();
	}

	// 13. the Settings section captions are Regular glass chips as well: padding 7px 14px and no shadow of their own, and
	// they keep their own eyebrow type (the shared chip rule sets neither the size nor the weight)
	{
		const p = await openPage({ time: WED, photo: 'calm-dark' });
		await p.goto(ORIGIN + '/settings');
		const there = await waitFor(p, `!!document.querySelector('h2.eyebrow.glass.plate-chip')`);
		const c = there
			? await p.eval(`(() => {
				const e = document.querySelector('h2.eyebrow.glass.plate-chip'); const s = getComputedStyle(e);
				return { pad: s.paddingTop + ' ' + s.paddingRight + ' ' + s.paddingBottom + ' ' + s.paddingLeft, shadow: s.boxShadow, caps: s.textTransform, fw: s.fontWeight, radius: parseFloat(s.borderTopLeftRadius) >= e.getBoundingClientRect().height / 2 };
			})()`)
			: null;
		check(
			'a Settings section caption over a photo: padding 7px 14px, no shadow, still the eyebrow type (caps), still a pill',
			!!c &&
				c.pad === '7px 14px 7px 14px' &&
				c.shadow === 'none' &&
				c.caps === 'uppercase' &&
				c.radius,
			JSON.stringify(c)
		);
		await p.close();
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

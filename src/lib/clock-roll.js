/**
 * THE CHANGE ANIMATION of the Home countdown: when the text changes (once a minute in class, once an hour or day
 * on a day off) only the glyphs that changed move. The old glyph drops away and dissolves, the new one arrives
 * from above on the design system's spring, inside a soft window the line box is the middle of. Glass digits
 * also melt (a blur and a threshold that merges the two glyphs like drops); ink digits (plate, solid) get the
 * same roll with a small stretch. A change of several glyphs at once, or of the whole frame (a new size or look),
 * does not roll glyph by glyph: it dissolves as a group, so two readable numbers are never on screen together.
 *
 * WHAT IT DOES NOT DO: it never decides what the text is. Svelte has already put the final text in the DOM
 * (src/lib/components/ClockDigits.svelte) before this runs, so the resting state is always the correct one, and
 * every animation here is only a decoration over it: animations use `fill: backwards`, so when they end, are
 * cancelled, or are not supported, the element is simply at rest. Nothing is left stuck, doubled or invisible.
 * Whether it plays at all (a fresh page, a hidden tab and a tab just woken do not) is src/lib/clock-gate.js.
 *
 *   before()   called just before the DOM updates: puts away the old layout and settles any change in flight
 *   after()    called once it has: works out which slots changed (glyphDiff) and plays them
 *
 * Moving parts, all removed at the end: an outgoing copy of each changed glyph (class `ghost`, aria-hidden, so
 * a screen reader never hears it), a ghost slot for a slot that left the line, a ghost of the whole old face
 * when the frame changed, `data-rolling` (the window mask and will-change) on the slots that move (`data-fading`, which only
 * holds the glass rim back, on the slots that cross-fade under reduced motion). Nothing else
 * is touched, and no unchanged glyph moves unless the width of the line itself changed ("9 min" to "10 min"),
 * in which case it slides to its new place instead of jumping (the same trick as FLIP: measure before and
 * after, play the difference). When the frame changes, the zone's height and the label are FLIPped too, so the
 * card below does not jump.
 *
 * SCRUBBABLE: every motion is a Web Animation (element.animate), so a test harness can pause them all with
 * document.getAnimations() and set any currentTime. For glass digits the position is carried by two
 * registered custom properties (--rx, --ry, --gy, see app.css) because the same numbers move the photo inside
 * the glyph the opposite way, which keeps the photo still while the glyph moves. The melt is a constant
 * `filter: url(#clock-melt)` animation on the slot plus a CSS blur() animation on each glyph: no script runs
 * per frame.
 *
 * Cost: layout is read twice per change (before and after), never per frame. Ink digits animate only
 * translate, scale, opacity and blur (compositor properties); glass digits also move custom properties, on one
 * to six elements, for a third of a second. At rest there is no filter, no will-change, no observer on this
 * module's side and no timer.
 *
 * GLASS DIGITS ARE ANIMATED IN CHROMIUM ONLY. The photo is painted by `background-clip: text` on the glyph's own
 * box, and WebKit has a history of dropping or mis-painting that on an element that is also being composited,
 * filtered or faded (and it is unverified here, with no Safari or Firefox to look at). So on any other browser a
 * glass digit just changes, instantly: the text is right and nothing is at risk. Plate and solid digits animate
 * everywhere (nothing clips to text there).
 */
import { glyphDiff, hasGlyphChange } from '#lib/clock-glyphs.js';
import { shouldPlay } from '#lib/clock-gate.js';
import {
	rollPlan,
	slideFrames,
	glyphTracks,
	faceTracks,
	meltFilter,
	MELT,
	FALL,
	STRETCH
} from '#lib/clock-motion.js';
import { parseDuration } from '#lib/tokens.js';

/**
 * What this browser can do. Checked once. Each missing feature only removes a flourish, never the roll:
 *   animate      Web Animations on elements (everything modern): without it nothing animates and the text just changes.
 *   chromium     the same presence test glass-lens.js uses (`navigator.userAgentData`): glass digits animate here only.
 *   registered   @property custom properties that animate (Chrome 85): glass digits need them to hold the photo still.
 *   goo          a reference filter on an HTML element (the melt): Chromium only here. Safari and Firefox draw SVG
 *                filters on HTML differently (and have dropped whole filter lists over a url() before).
 *   reduced      the media query for prefers-reduced-motion.
 */
function features() {
	const css = typeof CSS !== 'undefined' ? CSS : null;
	const chromium = typeof navigator !== 'undefined' && 'userAgentData' in navigator;
	return {
		animate: typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function',
		chromium,
		registered: !!css && typeof css.registerProperty === 'function',
		goo: chromium && !!css?.supports?.('filter', `url(#${MELT.id})`),
		reduced: '(prefers-reduced-motion: reduce)'
	};
}
/** @type {ReturnType<typeof features> | null} */
let FX = null;

/** The hidden <svg> the melt filter lives in; created the first time a glass digit changes, and kept (it costs nothing). */
function ensureMeltDefs() {
	if (document.getElementById(MELT.id)) return;
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	svg.setAttribute('width', '0');
	svg.setAttribute('height', '0');
	svg.setAttribute('style', 'position:absolute');
	svg.setAttribute('aria-hidden', 'true');
	svg.setAttribute('focusable', 'false');
	// Parsed from our own constant markup (no user data in it).
	svg.innerHTML = '<defs>' + meltFilter() + '</defs>';
	document.body.appendChild(svg);
}

/** The zone's custom properties that place the photo inside the glass digits (src/lib/glass-ground.js). */
const GROUND_PROPS = ['--ground-img', '--ground-x', '--ground-y', '--ground-w', '--ground-h'];

/**
 * @typedef {{ x: number, y: number, ox: number, oy: number, w: number, h: number, color: string, el: HTMLElement }} Geo
 *   x, y: the slot's top-left on screen; ox, oy: the same inside the run; w, h: its box; color: the glyph's ink
 *   at the moment (empty for glass digits, which have none)
 * @typedef {{ face: DOMRect, zone: DOMRect, labelTop: number, clone: HTMLElement, ground: [string, string][] }} FaceSnap
 *   the old face of the clock (the capsule, if any, and its digits), as it was drawn: a copy and where it was
 * @typedef {{ rr: DOMRect, fs: number, look: string, padX: number, padY: number, slots: Map<string, Geo>, frame: FaceSnap | null }} Layout
 * @typedef {{ anims: Animation[], ghosts: HTMLElement[], slots: HTMLElement[], timer: ReturnType<typeof setTimeout> | 0, done: boolean }} Live
 */

/**
 * @param {HTMLElement} run  the `.run` element of a ClockDigits
 */
export function createRoller(run) {
	FX ??= features();
	const born = performance.now();
	let shownAt = -Infinity;
	let alive = true;
	/** @type {import('#lib/clock-glyphs.js').GlyphCell[] | null} */
	let last = null;
	/** @type {Layout | null} */
	let snap = null;
	/** @type {Live | null} */
	let live = null;

	const onVisible = () => {
		if (document.visibilityState === 'visible') shownAt = performance.now();
	};
	document.addEventListener('visibilitychange', onVisible);

	const look = () => run.closest('.stage-clock')?.getAttribute('data-clock-style') ?? 'solid';

	/** The old face as drawn: its place, a copy of it, and what places the photo inside it. */
	function snapFace() {
		const face = /** @type {HTMLElement | null} */ (run.closest('.clock-face'));
		const zone = /** @type {HTMLElement | null} */ (run.closest('.stage-time'));
		if (!face || !zone) return null;
		const label = zone.querySelector('.stage-clock-label');
		return {
			face: face.getBoundingClientRect(),
			zone: zone.getBoundingClientRect(),
			labelTop: label ? label.getBoundingClientRect().top : 0,
			clone: /** @type {HTMLElement} */ (face.cloneNode(true)),
			ground: /** @type {[string, string][]} */ (
				GROUND_PROPS.map((n) => [n, zone.style.getPropertyValue(n)])
			)
		};
	}

	/** Where every slot is, on screen and in the run. Slots in the middle of leaving (data-ghost) are not slots. */
	function measure() {
		const rr = run.getBoundingClientRect();
		const cs = getComputedStyle(run);
		/** @type {Layout} */
		const l = {
			rr,
			fs: parseFloat(cs.fontSize) || 0,
			look: look(),
			padX: 0,
			padY: 0,
			slots: new Map(),
			frame: null
		};
		for (const el of /** @type {NodeListOf<HTMLElement>} */ (
			run.querySelectorAll('[data-slot]:not([data-ghost])')
		)) {
			if (!l.padX) {
				const s = getComputedStyle(el);
				l.padX = parseFloat(s.paddingLeft) || 0;
				l.padY = parseFloat(s.paddingTop) || 0;
			}
			// Rects, not offsetLeft/offsetTop: those are rounded to whole pixels, and a glyph that starts half a pixel
			// off its old place shimmers on the first frame (the line is centred, so its slots sit on fractions).
			const r = el.getBoundingClientRect();
			const g = el.querySelector('.g:not(.ghost)');
			l.slots.set(el.dataset.key ?? '', {
				x: r.left,
				y: r.top,
				ox: r.left - rr.left,
				oy: r.top - rr.top,
				w: r.width,
				h: r.height,
				// The ink the glyph is drawn in right now, so its outgoing copy keeps it when the colour is about to
				// change under it ("2 min" to "1 min" turns the digits to the accent colour; the leaving 2 stays itself).
				color: g && l.look !== 'glass' ? getComputedStyle(g).color : '',
				el
			});
		}
		return l;
	}

	/** End the change now: stop every animation, remove everything it added. Safe to call at any time, any number of times. */
	function finish(/** @type {Live | null} */ l = live) {
		// Once only: a cancelled animation settles its `finished` promise a few microtasks later, and by then the next
		// change may have taken the same slots over (it must keep its own data-rolling).
		if (!l || l.done) return;
		l.done = true;
		if (l.timer) clearTimeout(l.timer);
		for (const a of l.anims) {
			try {
				a.cancel();
			} catch {
				/* already gone */
			}
		}
		for (const g of l.ghosts) g.remove();
		for (const s of l.slots) {
			s.removeAttribute('data-rolling');
			s.removeAttribute('data-fading');
		}
		if (live === l) live = null;
	}

	/** @param {string} name */
	const token = (name) => getComputedStyle(run).getPropertyValue(name).trim();

	/**
	 * @param {import('#lib/clock-glyphs.js').GlyphDiff} d
	 * @param {Layout} was
	 * @param {import('#lib/clock-glyphs.js').GlyphCell[]} prev
	 */
	function play(d, was, prev) {
		if (!alive || !FX?.animate) return;
		if (
			!shouldPlay({
				hidden: document.visibilityState === 'hidden',
				now: performance.now(),
				born,
				shownAt
			})
		)
			return;
		finish();
		const now = measure();
		if (!now.rr.width || !now.fs || !now.slots.size) return;

		const reduced = matchMedia(FX.reduced).matches;
		const glass = now.look === 'glass';
		// Glass digits animate in Chromium only (see the header): anywhere else the text has already changed, and that
		// is all. The same goes for a change that leaves a glass look behind (its old face would be animated).
		if ((glass || was.look === 'glass') && !(FX.chromium && FX.registered)) return;

		// The text of a duration token is respelled by the production minifier (350ms is written .35s there), so it
		// is parsed as a time in either unit; parseFloat of it read a fraction of a millisecond in the built app.
		const ms = parseDuration(token('--clock-roll-ms')) || 350;
		const easeOf = {
			spring: token('--ease-spring') || 'ease-out',
			ease: token('--ease') || 'ease-in-out',
			steady: 'linear'
		};
		// How much a glyph blurs at the top of its roll: ink digits a little (it keeps two crisp numerals from
		// reading as a double exposure), glass digits as much as the melt needs.
		const px0 = (/** @type {string} */ name, /** @type {number} */ d) =>
			parseFloat(token(name)) || d;
		const blur = glass ? px0('--clock-melt', 8) : px0('--clock-blur', 3);

		/** The frame (font size or look) changed with the text, so no glyph has a counterpart. */
		const reframed = Math.abs(now.fs - was.fs) > 0.5 || now.look !== was.look;

		/** @type {{ el: HTMLElement, g: HTMLElement, old: import('#lib/clock-glyphs.js').GlyphCell, geo: Geo, dx: number, dy: number, x: number }[]} */
		const change = [];
		/** @type {{ el: HTMLElement, g: HTMLElement, x: number }[]} */
		const enter = [];
		/** @type {{ ch: string, part: string, geo: Geo, fs: number, x: number }[]} */
		const leave = [];
		/** @type {{ g: HTMLElement, el: HTMLElement, dx: number, dy: number }[]} */
		const slide = [];

		const cur = (/** @type {HTMLElement} */ el) =>
			/** @type {HTMLElement | null} */ (el.querySelector('.g:not(.ghost)'));
		const prevCell = new Map(prev.map((c) => [c.key, c]));

		if (reframed) {
			// Every new glyph enters; the old ones are not taken apart, the whole old face is held and dissolved as one.
			for (const geo of now.slots.values()) {
				const g = cur(geo.el);
				if (g) enter.push({ el: geo.el, g, x: geo.x });
			}
		} else {
			for (const key of d.changed) {
				const a = was.slots.get(key);
				const b = now.slots.get(key);
				const g = b && cur(b.el);
				const c = prevCell.get(key);
				if (a && b && g && c)
					change.push({ el: b.el, g, old: c, geo: a, dx: a.x - b.x, dy: a.y - b.y, x: b.x });
			}
			for (const key of d.entering) {
				const b = now.slots.get(key);
				const g = b && cur(b.el);
				if (b && g) enter.push({ el: b.el, g, x: b.x });
			}
			for (const key of d.leaving) {
				const a = was.slots.get(key);
				const c = prevCell.get(key);
				if (a && c) leave.push({ ch: c.ch, part: c.part, geo: a, fs: was.fs, x: a.x });
			}
			for (const key of d.same) {
				const a = was.slots.get(key);
				const b = now.slots.get(key);
				const g = b && cur(b.el);
				if (a && b && g && (Math.abs(a.x - b.x) > 0.5 || Math.abs(a.y - b.y) > 0.5))
					slide.push({ g, el: b.el, dx: a.x - b.x, dy: a.y - b.y });
			}
		}

		// Left to right, so several digits ripple in reading order.
		const movers = [
			...change.map((m) => ({ m, k: 'change' })),
			...enter.map((m) => ({ m, k: 'enter' })),
			...leave.map((m) => ({ m, k: 'leave' }))
		].sort((p, q) => p.m.x - q.m.x);
		if (!movers.length && !slide.length) return;

		// One glyph rolls (and, in glass, melts like a drop). Several glyphs, or a new frame, dissolve as a group:
		// no melt (it merges neighbouring blobs into numbers that are not there: "20" to "19" read "18"), no ripple,
		// and a short travel, so the old and the new text are never two readable numbers on screen together.
		const group = reframed || movers.length > 1;
		const goo = glass && FX.goo && !reduced && !group;
		if (goo) ensureMeltDefs();
		const travelIn = group
			? token('--clock-travel-group') || '0.18em'
			: token('--clock-travel-in') || '0.5em';
		const travelOut = group ? travelIn : token('--clock-travel-out') || '0.34em';
		// Glass digits are not stretched: the photo inside a glyph is painted by the glyph's own box, so scaling it
		// would move the photo, and the photo stays still.
		const stretch = glass ? 1 : STRETCH;

		const plan = rollPlan({
			count: movers.length,
			reduced,
			dur: ms,
			stagger: group ? 0 : undefined
		});
		const delayOf = new Map(movers.map((p, i) => [p.m, plan.delays[i]]));

		/** @type {Live} */
		const l = { anims: [], ghosts: [], slots: [], timer: 0, done: false };
		live = l;
		/** @param {Element} el @param {import('#lib/clock-motion.js').Track[]} tracks */
		const animate = (el, tracks) => {
			for (const k of tracks)
				l.anims.push(
					el.animate(k.frames, {
						duration: k.dur,
						delay: k.delay,
						easing: easeOf[k.ease],
						fill: k.fill
					})
				);
		};
		/**
		 * A slot that changes, for as long as the change lasts. With motion it is `data-rolling` (the window mask, will-change,
		 * the rim held back). With reduced motion nothing moves, so it is not rolling, but the new glyph still cross-fades
		 * (an opacity animation), and a glyph that is fading is a stacking context just as one with will-change is: its rim
		 * copy would paint over its own fill and show the font's overlapping contours as seams. So the slot is
		 * `data-fading`, which holds the rim back and does nothing else (app.css).
		 * @param {HTMLElement} el
		 */
		const mark = (el) => {
			if (l.slots.includes(el)) return;
			el.setAttribute(reduced ? 'data-fading' : 'data-rolling', '');
			l.slots.push(el);
		};
		const px = (/** @type {number} */ n) => Math.round(n * 100) / 100 + 'px';
		/** @param {'in' | 'out' | 'slot'} role @param {number} delay @param {string} travel */
		const tracks = (role, delay, travel) =>
			glyphTracks({
				role,
				glass,
				goo,
				reduced,
				dir: FALL,
				dur: plan.dur,
				delay,
				travel,
				blur,
				stretch
			});

		/** An outgoing copy of a character, in a slot or held where it was. @param {string} ch @param {string} color */
		const makeGhost = (ch, color) => {
			const g = document.createElement('span');
			g.className = 'g ghost';
			g.setAttribute('aria-hidden', 'true');
			// Drawn from data-ch by a pseudo-element (app.css), so the outgoing copy is never part of the clock's text.
			g.dataset.ch = ch;
			if (color) g.style.color = color;
			return g;
		};

		/** An outgoing copy of a character, held where it was (its old place on the screen) while it dissolves. */
		const hold = (
			/** @type {import('#lib/clock-glyphs.js').GlyphCell} */ c,
			/** @type {Geo} */ geo,
			/** @type {number} */ fs,
			/** @type {number} */ delay
		) => {
			const wrap = document.createElement('span');
			wrap.className = 'glyph';
			wrap.setAttribute('data-slot', '');
			wrap.setAttribute('data-ghost', '');
			wrap.setAttribute('data-part', c.part);
			wrap.setAttribute('aria-hidden', 'true');
			const left = geo.x - now.rr.left;
			const top = geo.y - now.rr.top;
			wrap.style.cssText =
				`left:${px(left)};top:${px(top)};width:${px(geo.w)};height:${px(geo.h)};font-size:${px(fs)};` +
				`--slot-x:${px(left + now.padX)};--slot-y:${px(top + now.padY)}`;
			const g = makeGhost(c.ch, geo.color);
			wrap.append(g);
			run.append(wrap);
			l.ghosts.push(wrap);
			mark(wrap);
			animate(wrap, tracks('slot', delay, travelOut));
			animate(g, tracks('out', delay, travelOut));
		};

		for (const { m, k } of movers) {
			const delay = delayOf.get(m) ?? 0;
			if (k === 'leave') {
				const o = /** @type {(typeof leave)[number]} */ (m);
				hold({ key: '', ch: o.ch, part: /** @type {any} */ (o.part) }, o.geo, o.fs, delay);
				continue;
			}
			const o = /** @type {(typeof change)[number] | (typeof enter)[number]} */ (m);
			mark(o.el);
			// The melt covers the slot for as long as the old and the new glyph overlap.
			animate(o.el, tracks('slot', delay, travelIn));
			if ('old' in o) {
				if (Math.abs(o.dx) > 0.5 || Math.abs(o.dy) > 0.5) {
					// The slot has moved (the line got wider or narrower): the old copy stays where it was seen and
					// dissolves there, and the new glyph slides in, so the two never ride over each other.
					hold(o.old, o.geo, was.fs, delay);
				} else {
					// The outgoing copy lives in the slot, under the same window mask.
					const ghost = makeGhost(o.old.ch, o.geo.color);
					o.el.append(ghost);
					l.ghosts.push(ghost);
					animate(ghost, tracks('out', delay, travelOut));
				}
				slideSlot(o.el, o.dx, o.dy);
			}
			animate(o.g, tracks('in', delay + plan.lag, travelIn));
		}
		for (const s of slide) {
			// Reduced motion does not slide, so a slot that only moved has nothing to hold its rim back for.
			if (!reduced) mark(s.el);
			slideSlot(s.el, s.dx, s.dy);
		}

		/** A slot whose place changed starts where it was and slides to where it is. */
		function slideSlot(
			/** @type {HTMLElement} */ el,
			/** @type {number} */ dx,
			/** @type {number} */ dy
		) {
			if (reduced || (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5)) return;
			// An even ease over the whole change, not the spring: the line closing up or opening out starts slowly, so
			// the neighbours do not run into a glyph that is still dissolving, and it is settled when the new glyphs are.
			l.anims.push(
				el.animate(slideFrames(glass, { x: px(dx), y: px(dy) }, { x: '0px', y: '0px' }), {
					duration: plan.dur,
					easing: easeOf.ease,
					fill: 'backwards'
				})
			);
		}

		// The frame changed (a new size or look): hold a copy of the whole old face where it was and dissolve it, and
		// FLIP the height of the zone and the label under it, so the card below does not jump.
		if (reframed && was.frame) holdFace(was.frame);

		/** @param {FaceSnap} f */
		function holdFace(f) {
			const zone = /** @type {HTMLElement | null} */ (run.closest('.stage-time'));
			if (!zone) return;
			const zr = zone.getBoundingClientRect();
			const c = f.clone;
			// A picture of the old face, not a second clock: nothing in it is a timer, a slot or a name.
			c.setAttribute('aria-hidden', 'true');
			c.classList.add('clock-ghost-face');
			for (const e of c.querySelectorAll('[data-run],[data-slot],[data-key],[role],[aria-label]'))
				for (const a of ['data-run', 'data-slot', 'data-key', 'role', 'aria-label'])
					e.removeAttribute(a);
			const clock = /** @type {HTMLElement | null} */ (c.querySelector('.stage-clock'));
			if (clock) clock.style.fontSize = px(was.fs);
			c.style.cssText +=
				`;position:absolute;left:${px(f.face.left - zr.left)};top:${px(f.face.top - zr.top)};` +
				`width:${px(f.face.width)};min-width:0;max-width:none;margin:0;box-sizing:border-box;pointer-events:none`;
			// The photo inside old glass digits is placed by the zone's properties, which already hold the new values.
			for (const [n, v] of f.ground) if (v) c.style.setProperty(n, v);
			zone.append(c);
			l.ghosts.push(c);
			animate(c, faceTracks({ reduced, dir: FALL, dur: plan.dur, travel: travelOut, blur }));
			if (reduced) return;
			const dh = f.zone.height - zr.height;
			if (Math.abs(dh) > 0.5)
				l.anims.push(
					zone.animate([{ height: px(f.zone.height) }, { height: px(zr.height) }], {
						duration: plan.dur,
						easing: easeOf.ease,
						fill: 'backwards'
					})
				);
			const label = zone.querySelector('.stage-clock-label');
			const dy = label ? f.labelTop - label.getBoundingClientRect().top : 0;
			if (label && Math.abs(dy) > 0.5)
				l.anims.push(
					label.animate([{ translate: `0 ${px(dy)}` }, { translate: '0 0' }], {
						duration: plan.dur,
						easing: easeOf.ease,
						fill: 'backwards'
					})
				);
		}

		// The change is over when every animation is. A timer backs that up (a hidden tab or a cancelled animation
		// never resolves), so a ghost can never outlive the change by more than a moment.
		Promise.all(l.anims.map((a) => a.finished.catch(() => {}))).then(() => finish(l));
		const guard = () => {
			// Someone paused the animations to look at them (DevTools, a test): leave them be and look again later.
			if (l.anims.some((a) => a.playState === 'paused')) l.timer = setTimeout(guard, 1000);
			else finish(l);
		};
		l.timer = setTimeout(guard, plan.total + 400);
	}

	return {
		/** Just before the DOM changes: settle any change in flight and put the layout away. */
		before() {
			finish();
			snap = measure();
			snap.frame = snapFace();
		},
		/**
		 * Just after: play what changed. The animation starts in a microtask, once Svelte has also applied whatever
		 * the new text triggers (a new font size, a new look), and still before the next paint, so the new
		 * glyphs are never seen at rest first.
		 * @param {import('#lib/clock-glyphs.js').GlyphCell[]} cells
		 * @param {boolean} still  true while the clock is being held (not shown yet, or a hidden measuring copy)
		 */
		after(cells, still) {
			const prev = last;
			const was = snap;
			last = cells;
			snap = null;
			if (!prev || !was || still) return;
			const d = glyphDiff(prev, cells);
			if (!hasGlyphChange(d)) return;
			queueMicrotask(() => play(d, was, prev));
		},
		/** End any change at once (the clock is going away). */
		settle: () => finish(),
		destroy() {
			alive = false;
			document.removeEventListener('visibilitychange', onVisible);
			finish();
		}
	};
}

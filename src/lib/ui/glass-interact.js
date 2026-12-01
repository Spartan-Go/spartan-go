// @ts-nocheck
/* VENDORED, logic unchanged. Source: ~/design-handoff/handoff/interactive-glass/glass-interact.js
   (the maker's design system v19, "Press glass", hand-off dated 2026-10-24). Pairs with glass-interact.css in this folder.
   Do not edit the logic here: re-copy the file instead. This header, the ts-nocheck line (the module is not written
   against this repo's strict checkJs) and Prettier's formatting are the only differences. */
/**
 * glass-interact.js: press-stretch, touch glow and a pressed highlight for glass controls.
 * ES module, no globals, no dependencies.   import { attach } from "./glass-interact.js";  attach();
 *
 * Any element with data-glass-interact gets, while it is pressed (pointer or Space/Enter):
 *   - press-stretch: it grows about --gi-grow px (4) and its stretch follows the drag, on springs
 *   - touch glow:    a soft white light under the finger (one injected <i class="gi-fx"> layer)
 *   - highlight:     the design system's edge and specular pair, shown only while pressed
 * data-glass-interact="glow" keeps the glow and highlight but does not scale or move the element.
 * Nothing changes size in layout: only the `scale` and `translate` properties and an absolutely placed layer.
 *
 * Motion numbers come from Kyant's LiquidButton and InteractiveHighlight (AndroidLiquidGlass, Apache-2.0), as ported
 * in the Glass Lab. Source: ~/design-handoff/glasslab-src/glass-lab.html (the 2026-10-22 build). Line ranges:
 *   spring physics .......... 1299-1309 (mass 1, 4 ms sub-steps; press ζ .5 / k 300 at 1604)
 *   press origin, release ... 1612-1614        pointer wiring ..... 1616-1622
 *   keyboard parity ......... 1623-1625        one frame loop ..... 1355-1364
 *   grow, stretch, drag move, glow position .... 1626-1635
 *   glow gradient ........... 1594-1598 (now CSS), glow radius min(W,H) x 1.5 at 1610
 *   reduced motion .......... 1296 and 1305 (the Lab jumps springs to target; here the CSS shows one fixed step)
 */

const SEL = '[data-glass-interact]';
const OFF = ":disabled, [aria-disabled='true']";
const TEXT =
	'input:not([type=button],[type=submit],[type=reset],[type=checkbox],[type=radio]), textarea, select, [contenteditable]';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;

/** Compose-style spring, mass 1: x'' = -k (x - target) - c x', c = 2 ζ √k. Lab 1299-1309 minus the reduced-motion jump. */
class Spring {
	constructor(x, zeta, k, th) {
		this.x = x;
		this.v = 0;
		this.t = x;
		this.z = zeta;
		this.k = k;
		this.th = th;
		this.moving = false;
	}
	to(t) {
		this.t = t;
		this.moving = true;
	}
	snap(x) {
		this.x = this.t = x;
		this.v = 0;
		this.moving = false;
	}
	step(dt) {
		if (!this.moving) return;
		const c = 2 * this.z * Math.sqrt(this.k),
			n = Math.max(1, Math.ceil(dt / 0.004)),
			h = dt / n;
		for (let i = 0; i < n; i++) {
			this.v += (-this.k * (this.x - this.t) - c * this.v) * h;
			this.x += this.v * h;
		}
		if (Math.abs(this.x - this.t) < this.th && Math.abs(this.v) < this.th * 62.5) {
			this.x = this.t;
			this.v = 0;
			this.moving = false;
		}
	}
}

const attached = new WeakMap(); // root -> its detach function, so a second attach() on the same root does nothing

/**
 * Wire press behaviour to every [data-glass-interact] inside `root` (now and later: events are delegated).
 * Pass a ShadowRoot to use it inside a web component. Returns a function that detaches everything.
 * Reduced motion: honours prefers-reduced-motion, or data-gi-motion="reduce" on <html> (for demos and tests).
 */
export function attach(root = document) {
	if (attached.has(root)) return attached.get(root);
	const doc = root.ownerDocument || root,
		win = doc.defaultView,
		mq = win.matchMedia('(prefers-reduced-motion: reduce)');
	const live = new Map(); // host -> press state, from the first press until its springs have settled
	let raf = 0,
		last = 0,
		pointers = 0;
	const reduced = () => mq.matches || doc.documentElement.dataset.giMotion === 'reduce';

	const layer = (el) => {
		// the one glow + highlight layer, injected on first press and found again afterwards
		for (const c of el.children) if (c.classList.contains('gi-fx')) return c;
		const fx = doc.createElement('i');
		fx.className = 'gi-fx';
		fx.setAttribute('aria-hidden', 'true');
		el.prepend(fx); // first child: at equal z-index the design system's labels (`> *`, z-index 1) paint above it
		return fx;
	};

	function begin(el, by, cx, cy) {
		// `by` is the pointerId, or "key"
		const prev = live.get(el);
		if (prev && prev.held) return false; // one hold per element
		const s = prev || {
			el,
			p: new Spring(0, 0.5, 300, 0.001),
			ox: new Spring(0, 0.5, 300, 0.5),
			oy: new Spring(0, 0.5, 300, 0.5)
		}; // a press during spring-back continues from where it is
		const W = el.offsetWidth || 1,
			H = el.offsetHeight || 1,
			r = el.getBoundingClientRect(); // offset size is the layout size, so the scale never feeds back
		const grow = parseFloat(win.getComputedStyle(el).getPropertyValue('--gi-grow'));
		Object.assign(s, {
			by,
			held: true,
			dirty: true,
			W,
			H,
			cx0: cx,
			cy0: cy,
			fx: layer(el),
			rm: reduced(),
			flat: el.dataset.glassInteract === 'glow',
			grow: Number.isNaN(grow) ? 4 : grow,
			x0: cx == null ? W / 2 : clamp(((cx - r.left) * W) / (r.width || W), 0, W), // the press point; the key presses at the centre
			y0: cx == null ? H / 2 : clamp(((cy - r.top) * H) / (r.height || H), 0, H)
		});
		live.set(el, s);
		el.setAttribute('data-gi-down', '');
		if (s.rm) {
			el.setAttribute('data-gi-rm', '');
			return true;
		} // CSS draws one fixed step; no loop, no springs
		s.fx.style.setProperty('--gi-r', Math.min(W, H) * 1.5 + 'px');
		if (!s.flat) el.style.setProperty('will-change', 'scale, translate'); // only while pressed: it is a stacking context
		s.ox.snap(0);
		s.oy.snap(0);
		s.p.to(1);
		wake();
		return true;
	}

	function release(s) {
		if (!s.held) return;
		s.held = false;
		if (s.rm) return finish(s);
		s.el.removeAttribute('data-gi-down'); // "pressed" ends now; the springs keep easing the inline styles back to rest
		s.p.to(0);
		s.ox.to(0);
		s.oy.to(0); // the drag offset springs back as the press fades (Lab 1614)
		wake();
	}

	function finish(s) {
		const { el } = s;
		for (const k of ['scale', 'translate', 'will-change']) el.style.removeProperty(k);
		if (!el.getAttribute('style')) el.removeAttribute('style');
		el.removeAttribute('data-gi-down');
		el.removeAttribute('data-gi-rm');
		s.fx.removeAttribute('style');
		live.delete(el);
	}

	function paint(s) {
		// Lab 1630-1634
		const { W, H, fx, el } = s,
			pr = s.p.x,
			md = Math.max(W, H),
			mo = Math.min(W, H),
			k = s.grow / H;
		const ox = clamp(s.ox.x, -3 * md, 3 * md),
			oy = clamp(s.oy.x, -3 * md, 3 * md); // bounded: the Lab lets a very long drag stretch without limit
		const a = Math.atan2(oy, ox),
			grown = lerp(1, 1 + k, pr);
		if (!s.flat) {
			const sx = grown + k * Math.abs((Math.cos(a) * ox) / md) * Math.min(W / H, 1);
			const sy = grown + k * Math.abs((Math.sin(a) * oy) / md) * Math.min(H / W, 1);
			el.style.setProperty('scale', sx + ' ' + sy);
			el.style.setProperty(
				'translate',
				mo * Math.tanh((0.05 * ox) / mo) + 'px ' + mo * Math.tanh((0.05 * oy) / mo) + 'px'
			);
		}
		fx.style.setProperty('--gi-p', Math.max(pr, 0));
		fx.style.setProperty('--gi-x', clamp(s.x0 + s.ox.x, 0, W) + 'px');
		fx.style.setProperty('--gi-y', clamp(s.y0 + s.oy.x, 0, H) + 'px');
	}

	function frame(now) {
		// the only rAF loop: it sleeps while nothing moves (a long press included) and wakes on input
		raf = 0;
		const dt = clamp((now - last) / 1000, 0, 1 / 30);
		last = now;
		let busy = false;
		for (const s of live.values()) {
			if (s.rm) continue;
			if (s.p.moving || s.ox.moving || s.oy.moving || s.dirty) {
				s.p.step(dt);
				s.ox.step(dt);
				s.oy.step(dt);
				paint(s);
				s.dirty = false;
			}
			if (s.p.moving || s.ox.moving || s.oy.moving) busy = true;
			else if (!s.held) finish(s);
		}
		if (busy) raf = win.requestAnimationFrame(frame);
	}
	function wake() {
		if (!raf) {
			last = win.performance.now();
			raf = win.requestAnimationFrame(frame);
		}
	}

	// pointer: no setPointerCapture (Lab 1617), so a native click still cancels when the pointer is dragged off the control
	const target = (e) => {
		const el = e.target.closest && e.target.closest(SEL);
		return el && !el.matches(OFF) && !e.target.closest(TEXT) ? el : null;
	};
	const fromPointer = (id) => {
		for (const s of live.values()) if (s.held && s.by === id) return s;
	}; // a mouse is always pointer 1: skip springs that are settling
	const move = (e) => {
		const s = fromPointer(e.pointerId);
		if (s && !s.rm) {
			s.ox.snap(e.clientX - s.cx0);
			s.oy.snap(e.clientY - s.cy0);
			s.dirty = true;
			wake();
		}
	};
	const MOVES = ['pointermove', 'pointerup', 'pointercancel'];
	const unlisten = () => {
		for (const t of MOVES) doc.removeEventListener(t, t === 'pointermove' ? move : up);
		pointers = 0;
	};
	const up = (e) => {
		const s = fromPointer(e.pointerId);
		if (!s) return;
		release(s);
		if (--pointers <= 0) unlisten();
	};
	const down = (e) => {
		const el = e.button === 0 && e.isPrimary && target(e);
		if (!el || !begin(el, e.pointerId, e.clientX, e.clientY)) return;
		if (pointers++ === 0)
			for (const t of MOVES)
				doc.addEventListener(t, t === 'pointermove' ? move : up, { passive: true });
	};

	// keyboard parity: Space and Enter hold the same press a pointer does (Lab 1623-1625); a blur releases it
	const key = (e) => e.key === ' ' || e.key === 'Enter';
	const kdown = (e) => {
		const el = key(e) && !e.repeat && target(e);
		if (el) begin(el, 'key', null, null);
	};
	const kup = (e) => {
		const el = key(e) && target(e),
			s = el && live.get(el);
		if (s && s.by === 'key') release(s);
	};
	const kout = (e) => {
		const el = e.target.closest && e.target.closest(SEL),
			s = el && live.get(el);
		if (s && s.held && s.by === 'key') release(s);
	};
	const away = () => {
		for (const s of [...live.values()]) release(s);
		unlisten();
	}; // window lost focus: no keyup or pointerup will come

	root.addEventListener('pointerdown', down, { capture: true, passive: true });
	root.addEventListener('keydown', kdown, true);
	root.addEventListener('keyup', kup, true);
	root.addEventListener('focusout', kout, true);
	win.addEventListener('blur', away);
	const detach = () => {
		attached.delete(root);
		root.removeEventListener('pointerdown', down, true);
		root.removeEventListener('keydown', kdown, true);
		root.removeEventListener('keyup', kup, true);
		root.removeEventListener('focusout', kout, true);
		win.removeEventListener('blur', away);
		unlisten();
		for (const s of [...live.values()]) finish(s);
	};
	attached.set(root, detach);
	return detach;
}

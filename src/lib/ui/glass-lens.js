/* THE GLASS LENS: refraction at the rim of a floating glass capsule (Chromium).
   Ported from the owner's design file, ui-system.html (the maker's design system v19, the Glass > Lens page and its
   script: lensOK, drawMap, applyLens, bdBuild, bdOff). Same maths, same defaults (height 16, amount 34); what
   changed is the plumbing. The reference puts the filter on an injected <i class="gl-bdl"> layer; here the glass
   material already lives on .glass::before in src/app.css, so this module only switches that rule over to a
   lens filter (data-lens="on" plus --g-lens: url(#id)) and keeps the material's own blur in front of it.

   HOW IT WORKS
   - A canvas draws a displacement map the size of the element: at the rim the red and green channels point
     inward, strongest at the edge and fading to zero 16px in (the "height"). It is a PNG data URL.
   - One <filter> per element, in a hidden <svg><defs>, holds an feImage (that map) and an feDisplacementMap
     (scale = amount x 255 / 127 = 68). The backdrop-filter becomes  <material filter> url(#that-filter).
   - The map is the element's padding box (clientWidth x clientHeight), which is exactly the ::before box
     (inset: 0), so the bend sits on the glass edge. It is rebuilt when the element resizes (120 ms debounce,
     ResizeObserver) and torn down on detach. The filter is never referenced before its map has loaded.

   WHERE IT RUNS
   Chromium only. Safari and Firefox drop the WHOLE backdrop-filter when it holds url(), blur included, so they
   never get this: they keep the plain material blur. Gate (lensOK in the reference): CSS.supports for a url()
   backdrop-filter, and 'userAgentData' in navigator (a presence test that is Chromium only), and a 2D canvas.
   It is also off while the user asks for reduced transparency or more contrast, live: the surface is solid then
   (the same media query list as the solid-glass block in app.css). Use it ONLY on floating capsules, never on
   cards, dialogs or the sidebar. The lens is decoration and carries no meaning.

   USE
     <header class="glass" use:lens>        a Svelte action, or
     const detach = attachLens(el);         call detach() when the element goes away.
   Tokens (src/app.css :root): --glass-lens-height 16px, --glass-lens-amount 34px. */

const NS = 'http://www.w3.org/2000/svg';
const DEFS_ID = 'glass-lens-defs';
const REBUILD_MS = 120;
const DEFAULT_HEIGHT = 16;
const DEFAULT_AMOUNT = 34;
/** The surface turns solid under either of these (src/app.css): the lens goes with the blur. */
const SOLID_QUERY = '(prefers-reduced-transparency: reduce), (prefers-contrast: more)';

/**
 * @typedef {object} Lens
 * @property {HTMLElement} el
 * @property {boolean} live       filter nodes and observer exist (the lens is allowed here and now)
 * @property {SVGFilterElement | null} filter
 * @property {SVGFEImageElement | null} image
 * @property {SVGFEDisplacementMapElement | null} disp
 * @property {ResizeObserver | null} ro
 * @property {string} id
 * @property {number} w           padding-box size the current or last build was started for
 * @property {number} h
 * @property {string} key         size and tokens of the last build that finished
 * @property {number} seq         bumped by every build and teardown, so a late image load can tell it is stale
 * @property {number} timer       debounce timer
 * @property {number} raf         pending requestAnimationFrame
 */

/** @type {Map<HTMLElement, Lens>} */
const lenses = new Map();
let counter = 0;
/** @type {boolean | null} */
let supported = null;
/** @type {MediaQueryList | null} */
let solid = null;

/** The browser can draw the lens at all (cached: it cannot change during a page's life). */
function browserCanLens() {
	if (supported === null) {
		try {
			supported =
				typeof CSS !== 'undefined' &&
				typeof CSS.supports === 'function' &&
				CSS.supports('backdrop-filter', 'url(#glass-lens-probe)') &&
				// Presence test, Chromium only: Safari and Firefox drop the whole backdrop-filter when it holds url().
				'userAgentData' in navigator &&
				typeof ResizeObserver === 'function' &&
				!!document.createElement('canvas').getContext('2d');
		} catch {
			supported = false;
		}
	}
	return supported;
}

/** The reference's lensOK(): the browser can, and the surface is not solid right now. */
export function lensOK() {
	if (!browserCanLens()) return false;
	solid ??= matchMedia(SOLID_QUERY);
	return !solid.matches;
}

/** @returns {{ height: number, amount: number }} the lens tokens, in px */
function tokens() {
	const cs = getComputedStyle(document.documentElement);
	const read = (/** @type {string} */ name, /** @type {number} */ fallback) => {
		const v = parseFloat(cs.getPropertyValue(name));
		return v > 0 ? v : fallback;
	};
	return {
		height: read('--glass-lens-height', DEFAULT_HEIGHT),
		amount: read('--glass-lens-amount', DEFAULT_AMOUNT)
	};
}

/**
 * The displacement map as a PNG data URL, drawn on a canvas at the element's size.
 * Per pixel: the distance to the rounded-rectangle rim gives a depth, the depth gives a strength
 * (1 - depth / height) squared, and the rim normal, pointing inward, goes into red (x) and green (y).
 * 128 is "no shift". Blue is unused.
 * @param {number} w
 * @param {number} h
 * @param {number} r  corner radius
 * @param {number} height  how deep the bend reaches from the rim
 */
function drawMap(w, h, r, height) {
	const c = document.createElement('canvas');
	c.width = w;
	c.height = h;
	const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
	const im = g.createImageData(w, h);
	const d = im.data;
	const hx = w / 2 - r;
	const hy = h / 2 - r;
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const px = x + 0.5 - w / 2;
			const py = y + 0.5 - h / 2;
			const qx = Math.abs(px) - hx;
			const qy = Math.abs(py) - hy;
			const ox = Math.max(qx, 0);
			const oy = Math.max(qy, 0);
			const len = Math.sqrt(ox * ox + oy * oy);
			const depth = r - (len + Math.min(Math.max(qx, qy), 0));
			let nx = 0;
			let ny = 0;
			if (len > 0) {
				nx = (-ox / len) * Math.sign(px);
				ny = (-oy / len) * Math.sign(py);
			} else if (qx > qy) nx = -Math.sign(px);
			else ny = -Math.sign(py);
			const u = depth / height;
			const m = u >= 1 ? 0 : (1 - u) * (1 - u);
			const i = (y * w + x) * 4;
			d[i] = 128 + nx * m * 127;
			d[i + 1] = 128 + ny * m * 127;
			d[i + 2] = 128;
			d[i + 3] = 255;
		}
	}
	g.putImageData(im, 0, 0);
	return c.toDataURL('image/png');
}

/** The hidden <svg><defs> the filters live in; created on first use. */
function defs() {
	const found = document.getElementById(DEFS_ID);
	if (found) return found;
	const svg = document.createElementNS(NS, 'svg');
	svg.setAttribute('width', '0');
	svg.setAttribute('height', '0');
	svg.setAttribute('style', 'position:absolute');
	svg.setAttribute('aria-hidden', 'true');
	svg.setAttribute('focusable', 'false');
	const d = document.createElementNS(NS, 'defs');
	d.setAttribute('id', DEFS_ID);
	svg.appendChild(d);
	document.body.appendChild(svg);
	return d;
}

/** Remove the hidden <svg> once no filter is left in it. */
function dropDefsIfEmpty() {
	const d = document.getElementById(DEFS_ID);
	if (d && !d.firstElementChild) d.parentNode?.parentNode?.removeChild(d.parentNode);
}

/** The element goes back to its plain material blur: attribute and variable off, filter kept. */
function pause(/** @type {Lens} */ l) {
	l.seq++;
	clearTimeout(l.timer);
	cancelAnimationFrame(l.raf);
	l.el.removeAttribute('data-lens');
	l.el.style.removeProperty('--g-lens');
	l.disp?.setAttribute('scale', '0');
	l.key = '';
	l.w = l.h = 0;
}

/** Corner radius of the glass in px, capped at half the short side (a pill is a 9999px radius). */
function radiusOf(/** @type {HTMLElement} */ el, /** @type {number} */ w, /** @type {number} */ h) {
	const raw = getComputedStyle(el).borderTopLeftRadius;
	let r = parseFloat(raw);
	if (raw.endsWith('%')) r = (r / 100) * Math.min(w, h);
	return Math.min(h / 2, w / 2, r || h / 2);
}

/** Draw the map for the current size and, once it has loaded, switch the element's backdrop-filter to the lens. */
function build(/** @type {Lens} */ l) {
	const { el } = l;
	const w = el.clientWidth;
	const h = el.clientHeight;
	if (!l.live || !l.filter || !l.image || !l.disp) return;
	if (!w || !h) return pause(l); // display: none, or not laid out yet: plain blur until it has a size
	const { height, amount } = tokens();
	const key = `${w}x${h}/${height}/${amount}`;
	if (key === l.key && el.getAttribute('data-lens') === 'on') return;
	const mine = ++l.seq;
	clearTimeout(l.timer);
	cancelAnimationFrame(l.raf);
	l.w = w;
	l.h = h;
	l.disp.setAttribute('scale', '0');
	const url = drawMap(w, h, radiusOf(el, w, h), height);
	const probe = new Image();
	probe.onload = () => {
		if (mine !== l.seq || !l.live || !l.filter || !l.image || !l.disp) return;
		for (const n of [l.filter, l.image]) {
			n.setAttribute('width', String(w));
			n.setAttribute('height', String(h));
		}
		l.image.setAttribute('href', url);
		// Two frames for the feImage to decode: referenced too early its map is empty, and an empty map shifts everything.
		l.raf = requestAnimationFrame(() => {
			l.raf = requestAnimationFrame(() => {
				if (mine !== l.seq || !l.live || !l.disp) return;
				l.disp.setAttribute('scale', ((amount * 255) / 127).toFixed(2));
				l.key = key;
				el.style.setProperty('--g-lens', `url(#${l.id})`);
				el.setAttribute('data-lens', 'on');
			});
		});
	};
	probe.src = url;
}

/** Create the filter and the observer for an element and start the first build. */
function enable(/** @type {Lens} */ l) {
	if (l.live) return;
	const f = document.createElementNS(NS, 'filter');
	f.setAttribute('id', l.id);
	f.setAttribute('filterUnits', 'userSpaceOnUse');
	f.setAttribute('x', '0');
	f.setAttribute('y', '0');
	f.setAttribute('width', '1');
	f.setAttribute('height', '1');
	f.setAttribute('color-interpolation-filters', 'sRGB');
	const im = document.createElementNS(NS, 'feImage');
	im.setAttribute('x', '0');
	im.setAttribute('y', '0');
	im.setAttribute('width', '1');
	im.setAttribute('height', '1');
	im.setAttribute('preserveAspectRatio', 'none');
	im.setAttribute('result', 'map');
	const dp = document.createElementNS(NS, 'feDisplacementMap');
	dp.setAttribute('in', 'SourceGraphic');
	dp.setAttribute('in2', 'map');
	dp.setAttribute('scale', '0');
	dp.setAttribute('xChannelSelector', 'R');
	dp.setAttribute('yChannelSelector', 'G');
	f.append(im, dp);
	defs().appendChild(f);
	l.filter = f;
	l.image = im;
	l.disp = dp;
	l.live = true;
	build(l);
	// Border box, so a padding change is seen too. A resize drops the lens at once (the map is the old size)
	// and rebuilds when the size has been still for 120 ms.
	l.ro = new ResizeObserver(() => {
		if (!l.live || (l.el.clientWidth === l.w && l.el.clientHeight === l.h)) return;
		pause(l);
		l.timer = window.setTimeout(() => build(l), REBUILD_MS);
	});
	l.ro.observe(l.el, { box: 'border-box' });
}

/** Take everything this element holds out of the page. The element itself keeps its plain material blur. */
function disable(/** @type {Lens} */ l) {
	if (!l.live) return;
	pause(l);
	l.live = false;
	l.ro?.disconnect();
	l.ro = null;
	l.filter?.remove();
	l.filter = l.image = l.disp = null;
	dropDefsIfEmpty();
}

/** Every registered element follows the media query: on again when the surface is glass, off when it is solid. */
function syncAll() {
	const ok = lensOK();
	for (const l of lenses.values()) {
		if (ok) enable(l);
		else disable(l);
	}
}

/**
 * Put the lens on a floating glass capsule (an element with class "glass"). Returns the function that takes it off.
 * In a browser that cannot draw the lens, or while the surface is solid, this registers the element and does
 * nothing else; it switches on by itself if the preference changes.
 * @param {HTMLElement} el
 * @returns {() => void} detach
 */
export function attachLens(el) {
	const had = lenses.get(el);
	if (had) return () => detach(had);
	/** @type {Lens} */
	const l = {
		el,
		live: false,
		filter: null,
		image: null,
		disp: null,
		ro: null,
		id: `glass-lens-${++counter}`,
		w: 0,
		h: 0,
		key: '',
		seq: 0,
		timer: 0,
		raf: 0
	};
	lenses.set(el, l);
	if (lenses.size === 1 && browserCanLens()) {
		solid ??= matchMedia(SOLID_QUERY);
		solid.addEventListener('change', syncAll);
	}
	if (lensOK()) enable(l);
	return () => detach(l);
}

/** @param {Lens} l */
function detach(l) {
	if (lenses.get(l.el) !== l) return;
	disable(l);
	lenses.delete(l.el);
	if (!lenses.size) solid?.removeEventListener('change', syncAll);
}

/**
 * Svelte action: `<header class="glass" use:lens>`.
 * @type {import('svelte/action').Action<HTMLElement>}
 */
export function lens(node) {
	const off = attachLens(node);
	return { destroy: off };
}

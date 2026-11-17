/**
 * The photo inside the glass digits. The digits are cut out of a copy of the ground, magnified 1.15x about
 * the digits' own centre, so the copy has to be drawn at exactly the size and place the real photo is, then
 * scaled. The design system's page does this in `groundBox` (its "Glass text" script); this is the same
 * maths against this app's ground: the fixed `.wallpaper img` (object-fit: cover, centred).
 *
 *   cover   the photo fills the box at scale s = max(boxW / photoW, boxH / photoH), centred.
 *   copy    that rectangle, scaled by `mag` about the element's centre c:  p' = c + (p - c) * mag.
 *
 * Each glyph slot paints its own part of the copy (so a slot can be animated by itself later): the copy's
 * position is worked out once for the whole run, in the run's own coordinates, and a slot subtracts its own
 * offset inside the run, so every slot shows the same continuous picture.
 *
 * The photo is fixed and the page scrolls, so the position depends on where the run is on screen: the
 * action re-reads it on scroll (while the run is visible), resize and text change. It writes a CSS custom
 * property only when its value changed, so a steady clock causes no style or DOM work at all.
 */

/** How much larger the copy is than the real photo (the design system: 1.15x). */
export const GLASS_MAG = 1.15;

/** @typedef {{ x: number, y: number, w: number, h: number }} Rect */

/**
 * Where `object-fit: cover; object-position: center` puts a photo in a box.
 * @param {Rect} box @param {{ w: number, h: number }} photo
 * @returns {Rect}
 */
export function coverBox(box, photo) {
	const s = Math.max(box.w / photo.w, box.h / photo.h);
	const w = photo.w * s;
	const h = photo.h * s;
	return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/**
 * The magnified copy of the ground, as a background position and size relative to the element's top-left.
 * @param {{ box: Rect, photo: { w: number, h: number }, el: Rect, mag?: number }} q
 *   box: the real photo's box in the viewport; el: the element's box in the viewport.
 * @returns {Rect} x, y: the copy's top-left relative to the element's top-left; w, h: its size
 */
export function groundBox({ box, photo, el, mag = GLASS_MAG }) {
	const img = coverBox(box, photo);
	const cx = el.x + el.w / 2;
	const cy = el.y + el.h / 2;
	const x = cx + (img.x - cx) * mag;
	const y = cy + (img.y - cy) * mag;
	return { x: x - el.x, y: y - el.y, w: img.w * mag, h: img.h * mag };
}

/** @param {number} n */
const px = (n) => Math.round(n * 100) / 100 + 'px';

/**
 * @typedef {object} GroundParams
 * @property {boolean} enabled   only the glass look needs the copy
 * @property {{ w: number, h: number } | null} photo   the photo's natural size
 * @property {string} url        a blob: URL of the photo (never the stored data URL, never CSS text from it)
 */

/**
 * A writer of custom properties that never touches the DOM for a value that did not change: a steady clock (and a
 * scroll that moves nothing) costs no style work at all. It remembers what it wrote, per element.
 * @returns {{ put: (el: { style: { setProperty: (n: string, v: string) => void } }, name: string, value: string) => boolean,
 *   forget: (el: object) => void }}
 *   put returns whether it wrote; forget drops what is remembered of an element (its properties were removed)
 */
export function createWriter() {
	/** @type {WeakMap<object, Record<string, string>>} */
	const written = new WeakMap();
	return {
		put(el, name, value) {
			let m = written.get(el);
			if (!m) written.set(el, (m = {}));
			if (m[name] === value) return false;
			m[name] = value;
			el.style.setProperty(name, value);
			return true;
		},
		forget: (el) => void written.delete(el)
	};
}

/**
 * Svelte action for the clock zone: keeps `--ground-img`, `--ground-x/y/w/h` on it (read by every glyph slot
 * through inheritance) and `--slot-x/y` on each `[data-slot]` inside the run `.clock-face [data-run]`.
 * @param {HTMLElement} zone
 * @param {GroundParams} params
 */
export function trackGround(zone, params) {
	let p = params;
	let raf = 0;
	let visible = true;
	const { put, forget } = createWriter();

	function apply() {
		raf = 0;
		if (!p.enabled || !p.photo || !p.url) return;
		const run = /** @type {HTMLElement | null} */ (zone.querySelector('.clock-face [data-run]'));
		if (!run) return;
		const img = document.querySelector('.wallpaper img');
		const b = img
			? img.getBoundingClientRect()
			: { left: 0, top: 0, width: innerWidth, height: innerHeight };
		const r = run.getBoundingClientRect();
		if (!r.width || !b.width) return;
		const g = groundBox({
			box: { x: b.left, y: b.top, w: b.width, h: b.height },
			photo: p.photo,
			el: { x: r.left, y: r.top, w: r.width, h: r.height }
		});
		// The URL is a blob: URL made from the decoded photo, set through the CSSOM: the stored data URL
		// is never part of any CSS text.
		put(zone, '--ground-img', 'url("' + p.url + '")');
		put(zone, '--ground-x', px(g.x));
		put(zone, '--ground-y', px(g.y));
		put(zone, '--ground-w', px(g.w));
		put(zone, '--ground-h', px(g.h));
		// Where the character box sits in the run: the slot's offset plus the slot's own padding (the window a glyph
		// rolls through, see app.css). offsetLeft/Top ignore transforms, so a glyph mid-animation keeps the same
		// offset. A ghost slot (an outgoing glyph held where it was) carries its own --slot-x/y: skip it.
		for (const slot of /** @type {NodeListOf<HTMLElement>} */ (
			run.querySelectorAll('[data-slot]:not([data-ghost])')
		)) {
			const g = /** @type {HTMLElement | null} */ (slot.querySelector('.g:not(.ghost)'));
			put(slot, '--slot-x', slot.offsetLeft + (g ? g.offsetLeft : 0) + 'px');
			put(slot, '--slot-y', slot.offsetTop + (g ? g.offsetTop : 0) + 'px');
		}
	}
	function schedule() {
		if (!raf) raf = requestAnimationFrame(apply);
	}
	const onScroll = () => visible && schedule();

	// Only the glass look needs any of this: with no wallpaper, or the plate, nothing observes or listens.
	/** @type {ResizeObserver | null} */ let ro = null;
	/** @type {IntersectionObserver | null} */ let io = null;
	/** @type {MutationObserver | null} */ let mo = null;
	/** @type {Element | null} */ let page = null;
	function attach() {
		if (ro) return;
		ro = new ResizeObserver(schedule);
		ro.observe(zone);
		// A shift ABOVE the clock moves it without resizing it (the hero card above wraps, the page grows): its parent
		// and the page change size when that happens.
		if (zone.parentElement) ro.observe(zone.parentElement);
		ro.observe(document.body);
		// A page enters by sliding 8px (a client navigation, only while a wallpaper is on): a measurement taken
		// during the slide is off by the distance left to travel, and nothing else would take it again, so the photo
		// inside the digits stayed ~7px out until the next scroll. Measure again when the page has settled.
		page = zone.closest('.page');
		page?.addEventListener('animationend', schedule);
		page?.addEventListener('animationcancel', schedule);
		// A new minute changes the text, and a width change ("9 min" to "10 min") moves the slots without resizing
		// the zone: re-read the slot offsets when the run's children or text change. (Attribute writes, including
		// this action's own, are not watched.)
		const run = zone.querySelector('.clock-face [data-run]');
		if (run) {
			mo = new MutationObserver(schedule);
			mo.observe(run, { childList: true, subtree: true, characterData: true });
		}
		io = new IntersectionObserver((entries) => {
			visible = entries.some((e) => e.isIntersecting);
			if (visible) schedule();
		});
		io.observe(zone);
		addEventListener('scroll', onScroll, { passive: true });
		addEventListener('resize', schedule);
		// A font that arrives late (font-display: swap) changes every glyph's width, and so each slot's offset in the
		// run, without resizing the zone: read the offsets again when one has loaded.
		document.fonts?.addEventListener('loadingdone', schedule);
	}
	function detach() {
		cancelAnimationFrame(raf);
		raf = 0;
		ro?.disconnect();
		io?.disconnect();
		mo?.disconnect();
		ro = io = mo = null;
		page?.removeEventListener('animationend', schedule);
		page?.removeEventListener('animationcancel', schedule);
		page = null;
		removeEventListener('scroll', onScroll);
		removeEventListener('resize', schedule);
		document.fonts?.removeEventListener('loadingdone', schedule);
	}
	if (p.enabled) {
		attach();
		schedule();
	}

	return {
		/** @param {GroundParams} next */
		update(next) {
			p = next;
			if (p.enabled) {
				attach();
				schedule();
			} else {
				detach();
				// No glass digits any more: leave nothing behind (the blob: URL may be about to be freed).
				for (const n of ['--ground-img', '--ground-x', '--ground-y', '--ground-w', '--ground-h'])
					zone.style.removeProperty(n);
				forget(zone);
			}
		},
		destroy: detach
	};
}

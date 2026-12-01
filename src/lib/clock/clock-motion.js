/**
 * The motion of a changing countdown digit: the numbers behind it, kept pure so they can be tested.
 * The DOM side is src/lib/clock/clock-roll.js; the look of each state is in src/app.css (THE HOME CLOCK).
 *
 * The roll, in one line: the old glyph drops away and dissolves while the new one arrives from above on the
 * design system's spring (--ease-spring), in a window the line box is the middle of (a countdown falls, the way
 * SwiftUI's numericText does with countsDown). Glass digits also melt (a blur that a threshold turns into a
 * liquid edge, see `meltFilter`); ink digits (plate, solid) get a small stretch as they fall instead.
 *
 * It stays inside the design system's motion rule: --ease-spring, no overshoot, no highlight sweeping across the
 * glass (the 0.5 px edge and the specular pair are the only highlights), and one glyph's roll is at most 0.35 s.
 */

/** A countdown falls (the way SwiftUI's numericText does with countsDown): old glyphs drop away, new ones arrive from above. +1 falls, -1 rises. */
export const FALL = /** @type {1 | -1} */ (1);

/** The fastest point of an ink glyph's roll stretches it this much taller: it reads as a drop, not a card. */
export const STRETCH = 1.1;

/**
 * How a transition is laid out in time. All times in ms.
 *   dur      one glyph's roll, start to settled (the design system's ceiling is 350)
 *   lag      the new glyph starts this long after the old one begins to leave, so the two are not on top of each other
 *   stagger  the start of each further glyph, left to right (0 for a group, which dissolves as one)
 *   reduced  prefers-reduced-motion: a short cross-fade and nothing else
 * The whole thing, the last glyph included, stays inside `maxTotal`.
 *
 * @param {{ count: number, reduced: boolean, dur?: number, lagFrac?: number, stagger?: number, maxTotal?: number, fade?: number }} q
 *   count: how many glyphs animate (changed, entering or leaving)
 * @returns {{ dur: number, lag: number, stagger: number, total: number, delays: number[] }}
 */
export function rollPlan({
	count,
	reduced,
	dur = 350,
	lagFrac = 0.14,
	stagger = 25,
	maxTotal = 450,
	fade = 150
}) {
	const n = Math.max(0, Math.floor(count));
	if (reduced)
		return { dur: fade, lag: 0, stagger: 0, total: n ? fade : 0, delays: Array(n).fill(0) };
	const lag = Math.round(dur * lagFrac);
	// Shrink the stagger, never the roll, so that the last glyph still finishes inside the budget.
	const step = n > 1 ? Math.min(stagger, Math.max(0, (maxTotal - dur - lag) / (n - 1))) : 0;
	const delays = Array.from({ length: n }, (_, i) => Math.round(i * step));
	return { dur, lag, stagger: step, total: n ? dur + lag + (delays[n - 1] ?? 0) : 0, delays };
}

/**
 * The slide of a whole slot, as keyframes: a slot whose place changed because the line got wider or narrower
 * ("9 min" to "10 min") starts at its old place and slides to the new one. It carries the window mask with it,
 * so the mask never clips a glyph that is sliding sideways. Ink digits (solid, plate) use the `translate`
 * property, which runs off the main thread. Glass digits drive two registered custom properties (--rx, --ry)
 * instead, because the same numbers also move the photo inside the glyph the other way: the glyph slides
 * over a photo that stays still, and one animation on one thread keeps the two exactly together.
 *
 * @param {boolean} glass
 * @param {{ x: string, y: string }} from
 * @param {{ x: string, y: string }} to
 * @returns {Keyframe[]}
 */
export function slideFrames(glass, from, to) {
	return glass
		? [
				{ '--rx': from.x, '--ry': from.y },
				{ '--rx': to.x, '--ry': to.y }
			]
		: [{ translate: `${from.x} ${from.y}` }, { translate: `${to.x} ${to.y}` }];
}

/**
 * The roll of a glyph inside its slot, up or down, as keyframes (the same split as slideFrames: the `translate`
 * property for ink, the registered custom property --gy for glass, which the photo's position takes back out).
 * Both are the `translate` property, never `transform`, so the stretch (`scale`) is applied before the move
 * and does not stretch the distance travelled.
 *
 * @param {boolean} glass
 * @param {string} from  a CSS length, e.g. '0.5em'
 * @param {string} to
 * @returns {Keyframe[]}
 */
export function rollFrames(glass, from, to) {
	return glass
		? [{ '--gy': from }, { '--gy': to }]
		: [{ translate: `0 ${from}` }, { translate: `0 ${to}` }];
}

/**
 * The reference filter that turns a blur into a liquid edge: it keeps the blurred colour and sharpens only the
 * alpha (a steep line through 0.43), so a blurred glyph does not become a smear, it keeps a clean edge that
 * shrinks and swells as the blur does, and the old and the new glyph, while both are in the slot, merge like
 * two drops. Applied to a slot for the first part of the change only (`meltEnd`), when the blur is back to
 * nothing and the edge is as crisp as at rest again. Chromium only (see `features` in clock-roll.js).
 */
export const MELT = { id: 'clock-melt', slope: 14, offset: 6 };

/** The melt filter's SVG markup. */
export const meltFilter = () =>
	`<filter id="${MELT.id}" x="-30%" y="-30%" width="160%" height="160%" color-interpolation-filters="sRGB">` +
	`<feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ${MELT.slope} -${MELT.offset}"/></filter>`;

/**
 * Where each effect sits in the change, as fractions of `dur` (one glyph's roll). The blur and the melt are
 * over well before the glyph has settled, so the sub-pixel difference between the filtered and the plain edge
 * happens while the glyph is still moving.
 */
export const BEATS = {
	/** the outgoing glyph is gone by this fraction */
	outEnd: 0.5,
	/** the outgoing glyph's opacity reaches 0 by this fraction of its own move */
	outFade: 0.9,
	/** the incoming glyph's opacity reaches 1 by this fraction */
	inFade: 0.26,
	/** under the melt the incoming glyph blooms in over this fraction (it must not be there at the first frame) */
	inBloom: 0.2,
	/** blur of the incoming glyph is back to 0 by this fraction */
	inBlur: 0.55,
	/** the melt filter is on until this fraction (after the glyph's own start) */
	meltEnd: 0.62
};

/**
 * The tracks of one glyph in a change: plain data (what to animate, for how long, with which easing), so the
 * choreography can be tested without a DOM. `ease` is a name the DOM side maps to a token: 'spring'
 * (--ease-spring), 'ease' (--ease, the symmetric one), 'steady' (linear, for a filter that is only held on).
 *
 *   role   'in' the new glyph, 'out' the old one (a copy that is removed afterwards), 'slot' its slot
 *   dir    +1 the glyph falls (a countdown), -1 it rises
 *   goo    the melt: a filter on the slot, and no opacity fade on the glyphs (the blur does the fading)
 *   stretch  scaleY at the fastest point; 1 for none. Glass digits pass 1: the photo inside a glyph is painted by
 *            the glyph's own box, so scaling the box would move the photo, and the photo stays still.
 *
 * @typedef {{ frames: Keyframe[], dur: number, delay: number, ease: 'spring' | 'ease' | 'steady', fill: 'backwards' | 'both' | 'none' }} Track
 * @param {{ role: 'in' | 'out' | 'slot', glass: boolean, goo: boolean, reduced: boolean, dir: 1 | -1,
 *   dur: number, delay: number, travel: string, blur: number, stretch: number }} q
 *   travel: how far it moves, a CSS length (em); blur: px at the peak (0 = none)
 * @returns {Track[]}
 */
export function glyphTracks({ role, glass, goo, reduced, dir, dur, delay, travel, blur, stretch }) {
	/** @type {Track[]} */
	const out = [];
	/** @param {Track} t */
	const add = (t) => out.push(t);
	if (reduced) {
		if (role === 'slot') return out;
		add({
			frames: role === 'in' ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }],
			dur,
			delay,
			ease: 'ease',
			fill: role === 'in' ? 'backwards' : 'both'
		});
		return out;
	}
	const sign = role === 'in' ? -dir : dir;
	if (role === 'slot') {
		// The melt: a constant filter held for the first part of the change, then gone.
		if (glass && goo)
			add({
				frames: [{ filter: `url(#${MELT.id})` }, { filter: `url(#${MELT.id})` }],
				dur: dur * BEATS.meltEnd,
				delay,
				ease: 'steady',
				fill: 'backwards'
			});
		return out;
	}
	if (role === 'in') {
		add({
			frames: rollFrames(glass, `calc(${-dir} * ${travel})`, '0px'),
			dur,
			delay,
			ease: 'spring',
			fill: 'backwards'
		});
		// Under the melt the blur does the fading (a threshold turns any opacity below its line into nothing at once).
		add({
			frames: [{ opacity: 0 }, { opacity: 1 }],
			dur: dur * (goo ? BEATS.inBloom : BEATS.inFade),
			delay,
			ease: 'ease',
			fill: 'backwards'
		});
		if (stretch !== 1)
			add({
				frames: [{ scale: `1 ${stretch}` }, { scale: '1 1' }],
				dur,
				delay,
				ease: 'spring',
				fill: 'backwards'
			});
		if (blur)
			add({
				frames: [{ filter: `blur(${blur}px)` }, { filter: 'blur(0px)' }],
				dur: dur * BEATS.inBlur,
				delay,
				ease: 'ease',
				fill: 'backwards'
			});
		return out;
	}
	const o = dur * BEATS.outEnd;
	add({
		frames: rollFrames(glass, '0px', `calc(${sign} * ${travel})`),
		dur: o,
		delay,
		ease: 'ease',
		fill: 'both'
	});
	if (goo)
		add({
			frames: [{ opacity: 1 }, { opacity: 1, offset: 0.9 }, { opacity: 0 }],
			dur: o,
			delay,
			ease: 'steady',
			fill: 'both'
		});
	else
		add({
			frames: [{ opacity: 1 }, { opacity: 0 }],
			dur: o * BEATS.outFade,
			delay,
			ease: 'ease',
			fill: 'both'
		});
	if (stretch !== 1)
		add({
			frames: [{ scale: '1 1' }, { scale: `1 ${stretch}` }],
			dur: o,
			delay,
			ease: 'ease',
			fill: 'both'
		});
	if (blur)
		add({
			frames: [{ filter: 'blur(0px)' }, { filter: `blur(${blur}px)` }],
			dur: o,
			delay,
			ease: 'ease',
			fill: 'both'
		});
	return out;
}

/**
 * The tracks of the whole old face of the clock, when the frame itself changed (a new size or look: "1h 00m" to
 * "59 min" on a phone) and no glyph has a counterpart: one copy of the old face fades and sinks away as a group,
 * so the old and the new text are never both on screen as two readable numbers.
 * @param {{ reduced: boolean, dir: 1 | -1, dur: number, travel: string, blur: number }} q
 * @returns {Track[]}
 */
export function faceTracks({ reduced, dir, dur, travel, blur }) {
	/** @type {Track[]} */
	const out = [
		{
			frames: [{ opacity: 1 }, { opacity: 0 }],
			dur: reduced ? dur : dur * BEATS.outEnd,
			delay: 0,
			ease: 'ease',
			fill: 'both'
		}
	];
	if (reduced) return out;
	out.push({
		frames: [{ translate: '0 0' }, { translate: `0 calc(${dir} * ${travel})` }],
		dur: dur * BEATS.outEnd,
		delay: 0,
		ease: 'ease',
		fill: 'both'
	});
	if (blur)
		out.push({
			frames: [{ filter: 'blur(0px)' }, { filter: `blur(${blur}px)` }],
			dur: dur * BEATS.outEnd,
			delay: 0,
			ease: 'ease',
			fill: 'both'
		});
	return out;
}

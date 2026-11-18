/**
 * Which look the Home countdown takes, and how big it can be. Pure: the measurements come in as numbers.
 *
 * Two grounds (data-clock-ground, see `clockGround`): the photo the owner chose, or the flat ground of the page.
 *
 *   solid  ink digits on the flat ground: the look under reduced transparency, more contrast, forced colors or no
 *          background-clip: text, and the one a flat ground starts with until the digits have been measured.
 *   glass  the digits can be at least 96 px and glass text is available. On a photo: the digits are cut out of a
 *          magnified copy of the photo under a light tint, as on the design system's "Glass text" page, when this
 *          photo passes the legibility test (src/lib/legibility.js). On the flat ground there is no photo to cut
 *          from and a light tint over a flat light ground is invisible, so the digits are smoked glass (light
 *          theme) or milky glass (dark theme): a wash that reaches the contrast, with the glass edge, highlight,
 *          shade and shadow (the --clock-flat-* tokens in src/app.css).
 *   plate  glass digits would not read or would be too small (a busy or bright photo behind the clock, or a
 *          screen too narrow for 96 px digits): the time in ink on a Regular glass capsule. Under reduced
 *          transparency or more contrast the capsule is the solid 97% surface (the global solid-glass block in
 *          app.css does that to every .glass element), but those settings never get this far on a flat ground:
 *          they take solid.
 *
 * The design system's rule for the digits: "use it at 96 px or larger, on a ground that is calm".
 */

/** The smallest size glass digits are allowed at (the design system: 96 px or larger). */
export const GLASS_MIN_PX = 96;
/**
 * The size the reference page draws them at, and the most they grow to. It is ONE number with the countdown's token:
 * the biggest cap of --font-size-clock is this, from 1680px (src/app.css, "WIDTH TIERS"), so every look (ink, glass on a
 * photo, glass on the flat ground, the plate) is never bigger than it, and src/lib/layout.spec.js fails if the two differ.
 */
export const GLASS_MAX_PX = 150;

/**
 * The largest font size at which the countdown still fits its zone, for each look. The zone is the full
 * column; the plate keeps `platePad` of padding on each side inside it. `emW` is the countdown's width in
 * em (measured in the real font), so the answer holds on any platform's font.
 * @param {{ zoneW: number, emW: number, platePad: number }} m
 * @returns {{ glassPx: number, platePx: number }} 0 while there is nothing to measure yet
 */
export function clockSizes({ zoneW, emW, platePad }) {
	if (!(zoneW > 0) || !(emW > 0)) return { glassPx: 0, platePx: 0 };
	return {
		glassPx: Math.min(GLASS_MAX_PX, Math.floor(zoneW / emW)),
		platePx: Math.max(0, Math.floor((zoneW - 2 * platePad) / emW))
	};
}

/**
 * What the digits sit on: the owner's photo, or the flat ground of the page. The looks differ (glass digits cut from
 * the photo, or glass digits on a flat wash) and so does everything that only a photo needs (its registration inside
 * the digits, the label chip, the band between two cards).
 * @typedef {'photo' | 'flat'} ClockGround
 * @param {boolean} hasWallpaper
 * @returns {ClockGround}
 */
export const clockGround = (hasWallpaper) => (hasWallpaper ? 'photo' : 'flat');

/**
 * @typedef {'solid' | 'glass' | 'plate'} ClockStyle
 * @param {{ hasWallpaper: boolean, ready: boolean, legible: boolean, glassPx: number, noGlass: boolean }} q
 *   ready: on a photo, the photo has been measured; on the flat ground, the digits have (glassPx is known).
 *   legible: the photo passed the test where the clock sits (a flat ground needs no test: its recipe is tokens
 *   that were chosen to reach the contrast, and the smoke test measures them).
 *   noGlass: reduced transparency, more contrast, forced colors, or no background-clip: text.
 * @returns {ClockStyle}
 */
export function chooseClockStyle({ hasWallpaper, ready, legible, glassPx, noGlass }) {
	if (!hasWallpaper) {
		// Not measured yet: the plain ink digits, so the first frame is never a capsule that becomes glass a moment later.
		if (!ready || noGlass) return 'solid';
		return glassPx >= GLASS_MIN_PX ? 'glass' : 'plate';
	}
	if (!ready || noGlass || !legible || glassPx < GLASS_MIN_PX) return 'plate';
	return 'glass';
}

/**
 * The least width the plate capsule may have, when it must not change width while the digits animate: a minute or
 * second count keeps the width of a two-digit number at 9 min / 9 sec, so "10 min" to "9 min" (and "10 sec" to
 * "9 sec") does not snap the capsule narrower in the first frame while the digits are still sliding. The capsule is as wide as its run plus its own frame
 * (padding and border), so the answer is the run of a two-digit minute plus that frame; it is a border-box width.
 * @param {{ plate: boolean, minutes: boolean, digits: number, runW: number, digitW: number, frameW: number }} q
 *   minutes: a minute or a second count (isShortCount in src/lib/clock-glyphs.js; the name is from when it was only
 *   minutes). runW: the run's width now; digitW: one digit's width; frameW: the capsule's padding and border, both sides
 * @returns {number | null} null when there is nothing to hold (not a plate, not a minute or second count, or already two digits)
 */
export function plateMinWidth({ plate, minutes, digits, runW, digitW, frameW }) {
	if (!plate || !minutes || !(runW > 0)) return null;
	return runW + (digits < 2 ? digitW : 0) + frameW;
}

/**
 * Which look the Home countdown takes, and how big it can be. Pure: the measurements come in as numbers.
 *
 *   solid  no wallpaper. Big ink digits on the flat ground, today's look, no layout change at all.
 *   glass  a wallpaper is on, the digits can be at least 96 px, and this photo passes the legibility test
 *          (src/lib/legibility.js): the digits are cut out of a magnified copy of the photo under a light
 *          tint, as on the design system's "Glass text" page.
 *   plate  a wallpaper is on but glass digits would not read (a busy or bright ground behind the clock, a
 *          screen too narrow for 96 px digits, or glass text is not available): the time in ink on a
 *          Regular glass capsule. Under reduced transparency or more contrast the capsule is the solid
 *          97% surface (the global solid-glass block in app.css does that to every .glass element).
 *
 * The design system's rule for the digits: "use it at 96 px or larger, on a ground that is calm".
 */

/** The smallest size glass digits are allowed at (the design system: 96 px or larger). */
export const GLASS_MIN_PX = 96;
/** The size the reference page draws them at, and the most they grow to. */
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
 * @typedef {'solid' | 'glass' | 'plate'} ClockStyle
 * @param {{ hasWallpaper: boolean, ready: boolean, legible: boolean, glassPx: number, noGlass: boolean }} q
 *   ready: the photo has been measured. legible: it passed the test where the clock sits.
 *   noGlass: reduced transparency, more contrast, forced colors, or no background-clip: text.
 * @returns {ClockStyle}
 */
export function chooseClockStyle({ hasWallpaper, ready, legible, glassPx, noGlass }) {
	if (!hasWallpaper) return 'solid';
	if (!ready || noGlass || !legible || glassPx < GLASS_MIN_PX) return 'plate';
	return 'glass';
}

/**
 * The least width the plate capsule may have, when it must not change width while the digits animate: a minute
 * count keeps the width of a two-digit minute at 9 min, so "10 min" to "9 min" does not snap the capsule narrower
 * in the first frame while the digits are still sliding. The capsule is as wide as its run plus its own frame
 * (padding and border), so the answer is the run of a two-digit minute plus that frame; it is a border-box width.
 * @param {{ plate: boolean, minutes: boolean, digits: number, runW: number, digitW: number, frameW: number }} q
 *   runW: the run's width now; digitW: one digit's width; frameW: the capsule's padding and border, both sides
 * @returns {number | null} null when there is nothing to hold (not a plate, not a minute count, or already two digits)
 */
export function plateMinWidth({ plate, minutes, digits, runW, digitW, frameW }) {
	if (!plate || !minutes || !(runW > 0)) return null;
	return runW + (digits < 2 ? digitW : 0) + frameW;
}

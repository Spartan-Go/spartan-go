/**
 * Which look the Home countdown takes, and how big it can be. Pure: the measurements come in as numbers.
 *
 * Two grounds (data-clock-ground, see `clockGround`): the photo the owner chose, or the flat ground of the page. Two looks
 * (data-clock-style, see `chooseClockStyle`), both plain ink:
 *
 *   solid  THE FLAT GROUND'S LOOK, at every size and under every setting (reduced transparency, more contrast and forced
 *          colors ask for ink and get ink): PLAIN INK, two tones. The first unit is the primary ink and the unit after it
 *          the secondary ink, both the same size, no glass, gradient, rim or shadow (src/app.css, "THE HOME CLOCK").
 *   plate  THE PHOTO'S LOOK, over any wallpaper: the time in ink on a Regular glass capsule. The capsule is the plate tint
 *          of the wallpaper rules (50% white or near-black), which holds 6.2:1 or better for ink against the worst photo
 *          there can be, so it needs no measuring. Under reduced transparency or more contrast the capsule is the solid 97%
 *          surface (the global solid-glass block in app.css does that to every .glass element).
 *
 * There used to be a third look over a calm photo: glass digits, cut out of a magnified copy of the photo. It read as grey,
 * broken glass (1.8:1 to 2.1:1 against the photo behind it, the look the owner hated on the flat ground), and it needed a
 * decoded copy of the photo and a legibility test to choose it. A wallpaper now always gets the plate.
 */

/**
 * The most the numerals grow to. It is ONE number with the countdown's token: the biggest cap of --font-size-clock is this,
 * from 1680px (src/app.css, "WIDTH TIERS"), so every look is never bigger than it, and src/lib/guards/layout.spec.js fails if the
 * two differ.
 */
export const CLOCK_MAX_PX = 150;

/**
 * The largest font size at which the countdown still fits its zone, for each look. The zone is the full
 * column; the plate keeps `platePad` of padding on each side inside it. `emW` is the countdown's width in
 * em (measured in the real font), so the answer holds on any platform's font.
 * @param {{ zoneW: number, emW: number, platePad: number }} m
 * @returns {{ inkPx: number, platePx: number }} 0 while there is nothing to measure yet
 */
export function clockSizes({ zoneW, emW, platePad }) {
	if (!(zoneW > 0) || !(emW > 0)) return { inkPx: 0, platePx: 0 };
	return {
		inkPx: Math.min(CLOCK_MAX_PX, Math.floor(zoneW / emW)),
		platePx: Math.max(0, Math.floor((zoneW - 2 * platePad) / emW))
	};
}

/**
 * What the digits sit on: the owner's photo, or the flat ground of the page. The looks differ (a capsule under the digits, or
 * none) and so does everything that only a photo needs (the label chip, the band between two cards).
 * @typedef {'photo' | 'flat'} ClockGround
 * @param {boolean} hasWallpaper
 * @returns {ClockGround}
 */
export const clockGround = (hasWallpaper) => (hasWallpaper ? 'photo' : 'flat');

/**
 * @typedef {'solid' | 'plate'} ClockStyle
 * @param {{ hasWallpaper: boolean }} q
 * @returns {ClockStyle}
 */
export function chooseClockStyle({ hasWallpaper }) {
	// The flat ground: plain ink. A photo: plain ink on a Regular glass capsule, whatever the photo is, the size and the
	// setting. One answer for each ground, so the look never depends on what is in the photo, and a photo needs no decoding.
	return hasWallpaper ? 'plate' : 'solid';
}

/**
 * The least width the plate capsule may have, when it must not change width while the digits animate: a minute or
 * second count keeps the width of a two-digit number at 9 min / 9 sec, so "10 min" to "9 min" (and "10 sec" to
 * "9 sec") does not snap the capsule narrower in the first frame while the digits are still sliding. The capsule is as wide as its run plus its own frame
 * (padding and border), so the answer is the run of a two-digit minute plus that frame; it is a border-box width.
 * @param {{ plate: boolean, minutes: boolean, digits: number, runW: number, digitW: number, frameW: number }} q
 *   minutes: a minute or a second count (isShortCount in src/lib/clock/clock-glyphs.js; the name is from when it was only
 *   minutes). runW: the run's width now; digitW: one digit's width; frameW: the capsule's padding and border, both sides
 * @returns {number | null} null when there is nothing to hold (not a plate, not a minute or second count, or already two digits)
 */
export function plateMinWidth({ plate, minutes, digits, runW, digitW, frameW }) {
	if (!plate || !minutes || !(runW > 0)) return null;
	return runW + (digits < 2 ? digitW : 0) + frameW;
}

/**
 * The countdown as glyph cells: one cell per character, each with a KEY that stays with its place, so a
 * keyed {#each} keeps the same slot (the same element) for the same place and only touches the slots whose
 * character changed. This is the seam for animating a digit change later: a slot is a unit that can be
 * animated on its own, and the data flowing in ({ main, tail } strings) and out (cells) is plain and pure.
 *
 * Keys count the main part from the RIGHT (m0 is the last character), so when "10" becomes "9" the units
 * slot is the same slot and the tens slot simply goes away; the tail counts from the left (t0, t1, t2);
 * the gap between them is its own slot.
 *
 * @typedef {{ key: string, ch: string, part: 'main' | 'sep' | 'tail' }} GlyphCell
 */

/** A non-breaking space: it has the advance of a space and can never collapse or wrap. */
export const GAP = ' ';

/**
 * @param {string} main  "12", "1h", "1d"
 * @param {string} tail  "min", "05m", "16h"
 * @returns {GlyphCell[]}
 */
export function glyphCells(main, tail) {
	const m = [...main];
	/** @type {GlyphCell[]} */
	const cells = m.map((ch, i) => ({ key: 'm' + (m.length - 1 - i), ch, part: 'main' }));
	if (tail) {
		cells.push({ key: 'sep', ch: GAP, part: 'sep' });
		for (const [i, ch] of [...tail].entries()) cells.push({ key: 't' + i, ch, part: 'tail' });
	}
	return cells;
}

/** How many digits the main part has ("12" is 2, "1h" is 1). @param {string} main */
export const mainDigits = (main) => (main.match(/\d/g) ?? []).length;

/**
 * A count in minutes or in seconds ("12 min", "45 sec"): the two forms the same number changes between, so they share
 * one size (the countdown is sized from the wider tail) and one capsule width (a one-digit count is held as wide as a
 * two-digit one, "10 min" to "9 min" and "10 sec" to "9 sec"). Hours and days ("1h 05m", "1d 16h") change far less
 * often and are sized as they are.
 * @param {string} tail
 */
export const isShortCount = (tail) => tail === 'min' || tail === 'sec';

/**
 * The tails the countdown's size must be measured with. A minute count and a second count of the same number are not
 * the same width ("min" and "sec" are different words), and the digits must not change size at the step from "2 min"
 * to "59 sec": so for either of them both tails are measured and the wider one decides. Any other tail is its own.
 * @param {string} tail
 * @returns {string[]}
 */
export const sizingTails = (tail) => (isShortCount(tail) ? ['min', 'sec'] : [tail]);

/**
 * The widest of the measured runs, in em: what the countdown is sized from. Anything that is not a positive number (a
 * run that has no width yet) is left out, and none at all is 0 (nothing measured: the caller waits).
 * @param {number[]} widths
 */
export const widestEm = (widths) =>
	Math.max(0, ...widths.filter((w) => Number.isFinite(w) && w > 0));

/**
 * What happens to each slot when the countdown goes from one value to the next. Pure: cells in (from
 * `glyphCells`), keys out, so the animation (src/lib/clock/clock-roll.js) only ever touches the slots that moved.
 *
 *   same      the slot is there before and after with the same character: it stays perfectly still
 *   changed   the slot is there before and after with a different character
 *   entering  the slot is new ("9" -> "10" gains the tens slot m1)
 *   leaving   the slot is gone ("10" -> "9" loses m1)
 *
 * Each list is in the order of the cells that hold it (entering and same: the new value's order, left to
 * right; leaving: the old value's).
 *
 * @typedef {{ same: string[], changed: string[], entering: string[], leaving: string[] }} GlyphDiff
 * @param {GlyphCell[]} prev
 * @param {GlyphCell[]} next
 * @returns {GlyphDiff}
 */
export function glyphDiff(prev, next) {
	const before = new Map(prev.map((c) => [c.key, c.ch]));
	const after = new Set(next.map((c) => c.key));
	/** @type {GlyphDiff} */
	const d = { same: [], changed: [], entering: [], leaving: [] };
	for (const c of next) {
		if (!before.has(c.key)) d.entering.push(c.key);
		else if (before.get(c.key) === c.ch) d.same.push(c.key);
		else d.changed.push(c.key);
	}
	for (const c of prev) if (!after.has(c.key)) d.leaving.push(c.key);
	return d;
}

/** True when at least one slot has to animate. @param {GlyphDiff} d */
export const hasGlyphChange = (d) => d.changed.length + d.entering.length + d.leaving.length > 0;

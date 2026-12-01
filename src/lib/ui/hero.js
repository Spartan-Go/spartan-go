/**
 * The Home hero's title, sized by what it says. The title is the period's name, and the student can name a period
 * anything ("AP Environmental Science and Society"), so a string the app does not control must never decide how tall
 * the hero is. On a desktop the title is the page-display rung (56px) and steps down one rung (44px) when the name is
 * long; src/app.css and Stage.svelte then also clamp it to three lines, so the tallest it can ever be is three lines
 * at the smaller rung (about 140px). The names the app writes itself ("Period 3", "Lunch", "Passing period") are
 * all inside the first two tiers and keep the full size.
 */

/** The longest title, in characters, that keeps the full size (the page-display rung). */
export const TITLE_FULL_MAX = 20;

/**
 * @typedef {'s' | 'm' | 'l'} TitleTier
 *   s: short, up to 12 characters ("Period 3", "Lunch", "Advisory"); m: up to TITLE_FULL_MAX ("Passing period",
 *   "Back to school"); l: longer, one rung smaller on a desktop.
 * @param {string} title
 * @returns {TitleTier}
 */
export function titleTier(title) {
	const n = [...(title ?? '').trim()].length; // characters, not UTF-16 units: an emoji is one
	return n <= 12 ? 's' : n <= TITLE_FULL_MAX ? 'm' : 'l';
}

/**
 * The line under the title ("Regular schedule · 8:30 AM – 3:15 PM · 8 periods") with the words that belong together held
 * together, so that where the line has to wrap (a 320px phone) it breaks between the parts, never inside a time
 * ("8:30 | AM"), inside the range of two times, or between a number and what it counts ("8 | periods"). A no-break space
 * holds a time and a count; the range is held through its dash by a word joiner as well, because an en dash is a place a
 * line may break after even when a no-break space follows it (Unicode line breaking, rule LB12a). The text is otherwise
 * the same: a no-break space looks, reads and copies as a space, and a word joiner has no width.
 * @param {string} line
 */
export function holdTogether(line) {
	const NB = '\u00a0';
	const WJ = '\u2060';
	return line
		.replace(/(\d{1,2}:\d{2}) (AM|PM)\b/g, `$1${NB}$2`)
		.replace(/(AM|PM) – (\d)/g, `$1${NB}–${WJ}${NB}$2`)
		.replace(/(\d+) (periods?)\b/g, `$1${NB}$2`);
}

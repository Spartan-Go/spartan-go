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

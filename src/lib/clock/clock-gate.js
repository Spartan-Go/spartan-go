/**
 * When a change of the countdown plays, and when it just happens: the decision, pure, so it can be tested
 * (src/lib/clock/clock-roll.js asks it before every change).
 *
 * The text is always already final in the DOM; every animation is decoration over it. So the question is only
 * whether decoration is wanted, and the answer is no when nobody is looking at the moment of change:
 *   - a page that has just loaded (its clock is younger than QUIET_MS): the first paint is not an event;
 *   - a hidden tab: nothing is drawn, so nothing animates, and the animation must not pile up behind it;
 *   - a tab that has just come back (WAKE_MS): a long sleep catches the clock up in one tick, which is a jump
 *     in the text, not a minute passing.
 * A change a moment after a QUICK tab switch is a normal minute and does play (the wake gate is measured from
 * when the tab became visible, not from when it was last hidden).
 */

/** A page that has just loaded never animates: a change this soon after the clock appeared just happens. */
export const QUIET_MS = 1200;
/** A tab that has just come back from the background catches up (the text jumps to the right time) without a roll. */
export const WAKE_MS = 1500;

/**
 * @param {{ hidden: boolean, now: number, born: number, shownAt: number }} q
 *   hidden: the tab is not visible. now, born, shownAt: performance.now() readings in ms; born is when the clock
 *   was created, shownAt when the tab last became visible (-Infinity if it never was hidden)
 * @returns {boolean}
 */
export function shouldPlay({ hidden, now, born, shownAt }) {
	if (hidden) return false;
	if (now - born < QUIET_MS) return false;
	if (now - shownAt < WAKE_MS) return false;
	return true;
}

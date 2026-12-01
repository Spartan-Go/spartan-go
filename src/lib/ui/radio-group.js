/**
 * A radiogroup's keyboard (components/segmented: "use role=radiogroup when one option must always stay selected").
 *
 * The markup is role="radiogroup" around buttons that are role="radio" with aria-checked and a roving tab stop
 * (tabindex 0 on the selected one, -1 on the rest), so the group is ONE stop in the Tab order. The arrow keys
 * move to the next or previous option and select it, wrapping at the ends; Home and End go to the first and last.
 * Click behaviour is unchanged: each radio keeps its own onclick, and a key press just focuses a radio and clicks it.
 */

/** The arrow keys, and which way each one moves. */
const STEP = /** @type {Record<string, number>} */ ({
	ArrowRight: 1,
	ArrowDown: 1,
	ArrowLeft: -1,
	ArrowUp: -1
});

/**
 * Where a key sends the focus: the index of the option to move to, or null when the key is not one the group
 * handles (or there is nowhere to move from).
 * @param {string} key a KeyboardEvent key
 * @param {number} from the focused option
 * @param {number} count how many options
 * @returns {number | null}
 */
export function nextIndex(key, from, count) {
	if (count < 1 || from < 0 || from >= count) return null;
	if (key === 'Home') return 0;
	if (key === 'End') return count - 1;
	const step = STEP[key];
	return step ? (from + step + count) % count : null;
}

/**
 * The tabindex of option `i`: the selected one is the group's tab stop. If none is selected (a stored value that
 * is not on the list), the first option is, so the group can always be reached by keyboard.
 * @param {boolean} selected @param {boolean} anySelected @param {number} i
 */
export const tabStop = (selected, anySelected, i) =>
	selected || (!anySelected && i === 0) ? 0 : -1;

/**
 * Svelte action for the radiogroup element.
 * @param {HTMLElement} node
 */
export function radioGroup(node) {
	/** @param {KeyboardEvent} e */
	function onkeydown(e) {
		if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		const items = /** @type {HTMLElement[]} */ ([
			...node.querySelectorAll('[role="radio"]')
		]).filter((el) => !(/** @type {HTMLButtonElement} */ (el).disabled));
		const to = nextIndex(
			e.key,
			items.indexOf(/** @type {HTMLElement} */ (document.activeElement)),
			items.length
		);
		if (to === null) return;
		e.preventDefault();
		items[to].focus();
		items[to].click();
	}
	node.addEventListener('keydown', onkeydown);
	return { destroy: () => node.removeEventListener('keydown', onkeydown) };
}

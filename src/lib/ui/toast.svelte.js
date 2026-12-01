import { parseDuration } from '#lib/ui/tokens.js';

/**
 * The Toast (design system v19, glass/toast): one short passive message at a time. A second
 * message replaces the first. It lives outside src/lib/state/ on purpose: it is presentation, not data.
 */
export const toast = $state({
	open: false,
	leaving: false,
	/**
	 * An error (the warning glyph and the words say so: "status is glyph and words, never hue"). It is announced like
	 * every toast, politely, by the one role="status" container (glass/toast); callers still pass it, and it no longer
	 * changes the role of anything, because a live region whose role flips is not reliably announced.
	 */
	alert: false,
	/** @type {string} */ icon: '',
	text: '',
	/** Counts every showToast, so the component can put a replacing message back on top of a dialog opened since. */
	seq: 0
});

let timer = 0;
let hide = 0;
let hover = false;
let focus = false;
const LEAVE_MS = 150; // the fade and drop before `hidden`

/**
 * A CSS time token such as --toast-duration: 3s, in milliseconds. The production build respells a duration (0.05s
 * becomes 50ms), so the unit is read (src/lib/ui/tokens.js), never assumed.
 * @param {string} name @param {number} fallback @returns {number}
 */
const tokenMs = (name, fallback) =>
	parseDuration(getComputedStyle(document.documentElement).getPropertyValue(name)) ?? fallback;

/**
 * Duration scales with length: 3 s for a short notice up to 9 s (the web app's call, accepted by
 * Management on 2026-11-07). 17 characters stay at 3 s, 60 take about 6.3 s, 100 or more take 9 s.
 * @param {string} text
 */
const duration = (text) =>
	Math.min(9000, Math.max(tokenMs('--toast-duration', 3000), 1500 + text.length * 80));

/** @param {number} ms */
function arm(ms) {
	clearTimeout(timer);
	timer = window.setTimeout(leave, ms);
}

/** @typedef {{ icon?: string, alert?: boolean }} ToastOptions */

/**
 * A modal <dialog> is open (the What's new card, an event, the update log, Privacy). The page behind it is inert, so a
 * toast shown now would be painted over the dialog's own buttons (it is a popover in the top layer: it covered Done for
 * its 3 to 9 s) and its live region, which is behind the dialog, would not be announced at all.
 */
export const dialogOpen = () =>
	typeof document !== 'undefined' &&
	typeof document.querySelector === 'function' &&
	!!document.querySelector('dialog[open]');

/** How often a message that is waiting for a dialog to close looks again (ms). */
export const DIALOG_WAIT_MS = 200;
/** The message waiting for the dialog: only the latest, because a second message replaces the first. @type {{ text: string, o: ToastOptions } | null} */
let queued = null;
let waiting = 0;

function stopWaiting() {
	clearInterval(waiting);
	waiting = 0;
	queued = null;
}

/** Each look: when the last dialog has closed, the waiting message is shown (its own time starts now, not before). */
function release() {
	if (dialogOpen()) return;
	const q = queued;
	stopWaiting();
	if (q) present(q.text, q.o);
}

/** The observer that watches for a dialog opening while a message is on screen (only then; see watchDialogs). @type {MutationObserver | null} */
let watcher = null;

/**
 * A message that is already on screen when a modal dialog opens (Copy share link, then What is shared within the 3 to 9
 * s it stays) is in the top layer above the dialog and covers its Done button, and the page behind the dialog is inert,
 * so it cannot be paused or dismissed. It has been seen (and announced) by then, so it goes at once, with no fade
 * (a fade would still cover Done for its 150 ms). The `open` attribute of a dialog is the only thing watched, only while
 * a message is on screen: no timer, nothing at rest. Where there is no MutationObserver nothing is watched.
 */
function watchDialogs() {
	if (watcher || typeof MutationObserver !== 'function' || typeof document === 'undefined') return;
	watcher = new MutationObserver(() => {
		if (toast.open && dialogOpen()) dismissNow();
	});
	watcher.observe(document, { attributes: true, attributeFilter: ['open'], subtree: true });
}

function unwatchDialogs() {
	watcher?.disconnect();
	watcher = null;
}

/** Take the message off the screen now: no leave animation, and the pointer and focus it may have held are let go. */
function dismissNow() {
	clearTimeout(timer);
	clearTimeout(hide);
	hover = false;
	focus = false;
	toast.leaving = false;
	toast.open = false;
	unwatchDialogs();
}

/**
 * Show a message, one at a time (a second replaces the first). While a modal dialog is open it is held back until the
 * dialog closes, as the one-time privacy notice already is (src/lib/state/stats.svelte.js), and only the latest message
 * is kept; a message sent after the dialog has closed shows at once and drops one that was still waiting. A message that
 * is on screen when a dialog opens goes at once (watchDialogs).
 * @param {string} text
 * @param {ToastOptions} [o]
 */
export function showToast(text, o = {}) {
	stopWaiting();
	if (dialogOpen()) {
		queued = { text, o };
		waiting = window.setInterval(release, DIALOG_WAIT_MS);
		return;
	}
	present(text, o);
}

/**
 * @param {string} text
 * @param {ToastOptions} o
 */
function present(text, o) {
	clearTimeout(hide);
	toast.leaving = false;
	toast.alert = !!o.alert;
	toast.icon = o.icon ?? '';
	toast.text = text;
	toast.seq++;
	toast.open = true;
	watchDialogs();
	if (!hover && !focus) arm(duration(text));
	else clearTimeout(timer);
}

export function leave() {
	clearTimeout(timer);
	if (!toast.open) return;
	toast.leaving = true;
	hide = window.setTimeout(() => {
		toast.open = false;
		toast.leaving = false;
		unwatchDialogs();
	}, LEAVE_MS);
}
export const dismissToast = leave;

/** The timer stops while the pointer is over the toast or focus is inside it.
 * @param {'hover'|'focus'} by */
export function pauseToast(by) {
	if (by === 'hover') hover = true;
	else focus = true;
	clearTimeout(timer);
}

/** After they leave, it stays --toast-resume (2.5 s) more.
 * @param {'hover'|'focus'} by */
export function resumeToast(by) {
	if (by === 'hover') hover = false;
	else focus = false;
	if (!hover && !focus && toast.open) arm(tokenMs('--toast-resume', 2500));
}

/**
 * Put the capsule in the browser's top layer, or take it out. A modal <dialog> is in the top layer, which paints over
 * every z-index, so a toast fired while one is open (the first-run privacy toast, about 5 s after load, while What's
 * new may still be showing) was hidden under it. Showing the capsule as a popover (popover="manual") after the
 * dialog puts it above; asking again for a message that replaces another puts it back on top of a dialog opened in
 * between. Where there is no Popover API (before Chrome 114, Safari 17 and Firefox 125) it does nothing and the capsule
 * keeps its z-index of 300, as it always had. Escape stays with the layout's key handler (manual popovers have no
 * light dismiss).
 * @param {{ showPopover?: () => void, hidePopover?: () => void } | null | undefined} el
 * @param {boolean} open
 */
export function presentToast(el, open) {
	if (!el || typeof el.showPopover !== 'function' || typeof el.hidePopover !== 'function') return;
	try {
		el.hidePopover(); // not showing is fine; showing is lifted off the stack so it can go back on top
	} catch {
		/* not connected yet */
	}
	if (!open) return;
	try {
		el.showPopover();
	} catch {
		/* the capsule is still on screen at z-index 300 */
	}
}

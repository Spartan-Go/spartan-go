/**
 * The Toast (design system v19, overlays.md "Toast"): one short passive message at a time. A second
 * message replaces the first. It lives outside src/lib/state/ on purpose: it is presentation, not data.
 */
export const toast = $state({
	open: false,
	leaving: false,
	/** An error uses role="alert" and the warning glyph. */
	alert: false,
	/** @type {string} */ icon: '',
	text: ''
});

let timer = 0;
let hide = 0;
let hover = false;
let focus = false;
const LEAVE_MS = 150; // the fade and drop before `hidden`

/** A CSS time token such as --toast-duration: 3s, in milliseconds.
 * @param {string} name @param {number} fallback @returns {number} */
const tokenMs = (name, fallback) => {
	const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
	return Number.isNaN(v) ? fallback : v * 1000;
};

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

/**
 * @param {string} text
 * @param {{ icon?: string, alert?: boolean }} [o]
 */
export function showToast(text, o = {}) {
	clearTimeout(hide);
	toast.leaving = false;
	toast.alert = !!o.alert;
	toast.icon = o.icon ?? '';
	toast.text = text;
	toast.open = true;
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

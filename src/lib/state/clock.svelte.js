import { partsInTZ } from '#lib/schedule/time.js';

/**
 * The one ticking value in the app. Anything that reads `clock.now` inside a
 * template or $derived re-runs each second; anything that only needs the date
 * should derive from `todayKey()` instead, which changes once a day.
 */
export const clock = $state({ now: Date.now() });

/** How long after a whole second the tick lands: late enough that a timer firing a little early still reads the new
 *  second, early enough that the display and the bell flip are within a few hundredths of the real second. */
export const LEAD_MS = 20;
/** @type {ReturnType<typeof setInterval> | undefined} */
let timer;
let aligned = false;
function tick() {
	clock.now = Date.now();
	if (aligned) return;
	// A timer started at any moment keeps that moment's phase forever, so the seconds countdown lagged the real second
	// by 0 to 999 ms, and a tick landing a hair either side of a boundary showed N-2 and then N-2 again. Once, move the
	// interval's phase onto the wall second (school-zone seconds are UTC seconds): the next tick is LEAD_MS after the
	// next whole second, and every one after it is a second later.
	aligned = true;
	clearInterval(timer);
	timer = setTimeout(
		() => {
			tick();
			timer = setInterval(tick, 1000);
		},
		1000 - (clock.now % 1000) + LEAD_MS
	);
}
export function startClock() {
	if (timer) return;
	clock.now = Date.now();
	timer = setInterval(tick, 1000);
	// A tab that was hidden has had its timers throttled, which moves the phase: align again when it is back.
	if (typeof document !== 'undefined')
		document.addEventListener('visibilitychange', () => {
			if (document.hidden) return;
			clock.now = Date.now();
			aligned = false;
		});
}

/** Wall-clock parts in school time, re-read every tick. */
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- read once, never mutated
export const nowParts = () => partsInTZ(new Date(clock.now));

/** "2026-11-03" — a primitive, so deriveds keyed on it only re-run when the day changes. */
export function todayKey() {
	const p = nowParts();
	return p.y + '-' + p.m + '-' + p.d;
}

/** @param {string} key from todayKey() */
export function ymdFromKey(key) {
	const [y, m, d] = key.split('-').map(Number);
	return { y, m, d };
}

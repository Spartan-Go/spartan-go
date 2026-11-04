import { partsInTZ } from '#lib/schedule/time.js';

/**
 * The one ticking value in the app. Anything that reads `clock.now` inside a
 * template or $derived re-runs each second; anything that only needs the date
 * should derive from `todayKey()` instead, which changes once a day.
 */
export const clock = $state({ now: Date.now() });

/** @type {ReturnType<typeof setInterval> | undefined} */
let timer;
export function startClock() {
	if (timer) return;
	clock.now = Date.now();
	timer = setInterval(() => (clock.now = Date.now()), 1000);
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

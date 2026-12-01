import { describe, it, expect } from 'vitest';
import { shouldPlay, QUIET_MS, WAKE_MS } from './clock-gate.js';

const base = { hidden: false, now: 100_000, born: 0, shownAt: -Infinity };

describe('when a change of the countdown plays', () => {
	it('pins the two quiet periods', () => {
		expect(QUIET_MS).toBe(1200);
		expect(WAKE_MS).toBe(1500);
	});
	it('a normal minute plays', () => {
		expect(shouldPlay(base)).toBe(true);
	});
	it('a hidden tab never plays', () => {
		expect(shouldPlay({ ...base, hidden: true })).toBe(false);
	});
	it('a page that has just loaded does not play, and does once it is QUIET_MS old', () => {
		expect(shouldPlay({ ...base, now: 1000, born: 0 })).toBe(false);
		expect(shouldPlay({ ...base, now: QUIET_MS - 1, born: 0 })).toBe(false);
		expect(shouldPlay({ ...base, now: QUIET_MS, born: 0 })).toBe(true);
	});
	it('a tab that has just woken does not play, and does once it has been visible for WAKE_MS', () => {
		expect(shouldPlay({ ...base, now: 50_000 + WAKE_MS - 1, shownAt: 50_000 })).toBe(false);
		expect(shouldPlay({ ...base, now: 50_000 + WAKE_MS, shownAt: 50_000 })).toBe(true);
	});
	it('a tab that was never hidden is not "just woken"', () => {
		expect(shouldPlay({ ...base, now: 5000, born: 0, shownAt: -Infinity })).toBe(true);
	});
});

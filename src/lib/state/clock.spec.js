/**
 * The one ticking value is aligned to the wall second: the seconds countdown (the last minute of a period) reads
 * clock.now, so a tick that lags the second by up to 999 ms made the display late, and a tick landing a hair either
 * side of a boundary skipped a number.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

describe('the clock tick', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.resetModules();
	});
	afterEach(() => vi.useRealTimers());

	for (const startMs of [361, 5, 998, 500, 999]) {
		it(`lands LEAD_MS after the whole second every time, started ${startMs} ms into one`, async () => {
			vi.setSystemTime(new Date(1_800_000_000_000 + startMs));
			const { clock, startClock, LEAD_MS } = await import('./clock.svelte.js');
			startClock();
			/** @type {number[]} */
			const phases = [];
			for (let i = 0; i < 8; i++) {
				await vi.advanceTimersByTimeAsync(1000);
				phases.push(clock.now % 1000);
			}
			// the first tick only re-aligns; from the second on every tick is at LEAD_MS past the boundary
			for (const p of phases.slice(2)) {
				expect(p).toBeGreaterThanOrEqual(LEAD_MS);
				expect(p).toBeLessThan(LEAD_MS + 40);
			}
		});
	}

	it('never shows the same second twice nor skips one over a minute of ticks, whatever the phase it started at', async () => {
		for (const startMs of [0, 3, 361, 998, 999]) {
			vi.resetModules();
			vi.setSystemTime(new Date(1_800_000_000_000 + startMs));
			const { clock, startClock } = await import('./clock.svelte.js');
			startClock();
			await vi.advanceTimersByTimeAsync(3000); // settle the alignment
			/** @type {number[]} */
			const seconds = [];
			for (let i = 0; i < 60; i++) {
				await vi.advanceTimersByTimeAsync(1000);
				seconds.push(Math.floor(clock.now / 1000));
			}
			for (let i = 1; i < seconds.length; i++)
				expect(seconds[i] - seconds[i - 1], `started ${startMs}`).toBe(1);
		}
	});
});

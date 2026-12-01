/**
 * The radiogroup keyboard (src/lib/ui/radio-group.js): the segmented controls and the accent swatches in Settings, and the
 * time range on /admin, are radiogroups (components/segmented: "use role=radiogroup when one option must always stay
 * selected"). One Tab stop, the arrow keys move and select, Home and End go to the ends, and the ends wrap.
 */
import { describe, it, expect } from 'vitest';
import { nextIndex, tabStop } from './radio-group.js';

describe('nextIndex', () => {
	it('moves right and down to the next option, left and up to the previous one', () => {
		for (const k of ['ArrowRight', 'ArrowDown']) expect(nextIndex(k, 0, 3)).toBe(1);
		for (const k of ['ArrowLeft', 'ArrowUp']) expect(nextIndex(k, 2, 3)).toBe(1);
	});
	it('wraps at both ends', () => {
		expect(nextIndex('ArrowRight', 2, 3)).toBe(0);
		expect(nextIndex('ArrowLeft', 0, 3)).toBe(2);
		expect(nextIndex('ArrowRight', 0, 1)).toBe(0); // a lone option stays put
	});
	it('sends Home to the first option and End to the last', () => {
		expect(nextIndex('Home', 2, 3)).toBe(0);
		expect(nextIndex('End', 0, 3)).toBe(2);
	});
	it('ignores every other key, and a focus that is not on an option', () => {
		for (const k of ['Enter', ' ', 'Tab', 'a', 'Escape', 'PageDown'])
			expect(nextIndex(k, 1, 3)).toBeNull();
		expect(nextIndex('ArrowRight', -1, 3)).toBeNull(); // the focus is somewhere else
		expect(nextIndex('ArrowRight', 3, 3)).toBeNull();
		expect(nextIndex('ArrowRight', 0, 0)).toBeNull(); // no options at all
	});
});

describe('tabStop (the roving tab stop)', () => {
	it('is the selected option, and only that one', () => {
		expect([0, 1, 2].map((i) => tabStop(i === 1, true, i))).toEqual([-1, 0, -1]);
	});
	it('falls back to the first option when none is selected, so the group can still be reached', () => {
		expect([0, 1, 2].map((i) => tabStop(false, false, i))).toEqual([0, -1, -1]);
	});
});

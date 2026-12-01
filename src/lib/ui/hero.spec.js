import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { titleTier, TITLE_FULL_MAX, holdTogether } from './hero.js';

const root = path.resolve(import.meta.dirname, '../../..');
const read = (/** @type {string} */ rel) => readFileSync(path.join(root, rel), 'utf8');

describe('titleTier: a long period name never makes the hero taller', () => {
	it('the names the app writes itself keep the full size', () => {
		for (const t of ['Period 3', 'Lunch', 'Advisory', 'Passing period', 'Block Day 2,4,6'])
			expect(titleTier(t)).not.toBe('l');
		expect(titleTier('Period 3')).toBe('s');
		expect(titleTier('Passing period')).toBe('m');
	});
	it('steps down at the 21st character, by characters and not by UTF-16 units', () => {
		expect(titleTier('x'.repeat(12))).toBe('s');
		expect(titleTier('x'.repeat(13))).toBe('m');
		expect(titleTier('x'.repeat(TITLE_FULL_MAX))).toBe('m');
		expect(titleTier('x'.repeat(TITLE_FULL_MAX + 1))).toBe('l');
		expect(titleTier('AP Environmental Science and Society')).toBe('l');
		expect(titleTier('\u{1f4da}'.repeat(TITLE_FULL_MAX))).toBe('m'); // 20 emoji are 40 units
	});
	it('is total: no title, or spaces, is a short one', () => {
		expect(titleTier('')).toBe('s');
		expect(titleTier('    ')).toBe('s');
		expect(titleTier(/** @type {any} */ (undefined))).toBe('s');
	});
	it('the stylesheet steps the long tier down one rung and clamps the title, from 651px and on any pointer (a tablet too), never on a portrait phone', () => {
		const stage = read('src/lib/components/Stage.svelte');
		expect(stage).toContain('data-len={titleTier(M.title)}');
		// the gate is the window's width, not the pointer: an iPad's hero is as wide a column as a small desktop's
		const m = stage.match(/@media \(min-width: 651px\) \{[\s\S]*?\n\t\}\n/);
		expect(m, 'a block from 651px in Stage.svelte').toBeTruthy();
		const block = m ? m[0] : '';
		expect(block).toMatch(/\.stage-title\[data-len='l'\][^}]*font-size: var\(--font-size-4xl\)/);
		expect(block).toMatch(/-webkit-line-clamp: 3/);
		expect(block).toMatch(/overflow-wrap: anywhere/);
	});
});

describe('holdTogether: the schedule line wraps between its parts, never inside one', () => {
	const NB = '\u00a0';
	const WJ = '\u2060';
	it('holds a time, a time range and "8 periods" together, and nothing else', () => {
		expect(holdTogether('Regular schedule · 8:30 AM – 3:15 PM · 8 periods')).toBe(
			`Regular schedule · 8:30${NB}AM${NB}–${WJ}${NB}3:15${NB}PM · 8${NB}periods`
		);
		expect(holdTogether('Room 214 · ends 11:40 AM')).toBe(`Room 214 · ends 11:40${NB}AM`);
		expect(holdTogether('first bell 8:30 AM')).toBe(`first bell 8:30${NB}AM`);
		expect(holdTogether('Block schedule · 1 period')).toBe(`Block schedule · 1${NB}period`);
	});
	it('says the same thing: with the no-break spaces turned back into spaces and the joiners dropped the line is what it was', () => {
		for (const line of [
			'Regular schedule · 8:30 AM – 3:15 PM · 8 periods',
			'Minimum day · 8:30 AM – 12:50 PM · 6 periods',
			'ends 3:15 PM',
			'',
			'no times here'
		])
			expect(holdTogether(line).replaceAll(NB, ' ').replaceAll(WJ, '')).toBe(line);
	});
	it('holds the dash of a range as well: an en dash is a break opportunity even before a no-break space', () => {
		const held = holdTogether('8:30 AM – 3:15 PM');
		// a no-break space on its own is not enough (line breaking rule LB12a lets a line break after an en dash); the joiner is
		expect(held).toContain(`–${WJ}${NB}3`);
		expect(held).not.toMatch(/ /);
	});
	it('leaves a line with no time alone', () => {
		expect(holdTogether('no times here')).toBe('no times here');
		expect(holdTogether('')).toBe('');
	});
	it('is what the hero shows under the title', () => {
		expect(read('src/lib/components/Stage.svelte')).toContain('holdTogether(stageMeta(M))');
	});
});

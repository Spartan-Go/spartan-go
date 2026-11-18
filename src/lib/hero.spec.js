import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { titleTier, TITLE_FULL_MAX } from './hero.js';

const root = path.resolve(import.meta.dirname, '../..');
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
		// the gate is the window's width, not the pointer: an iPad's head is half a column, as a desktop's is
		const m = stage.match(/@media \(min-width: 651px\) \{[\s\S]*?\n\t\}\n/);
		expect(m, 'a block from 651px in Stage.svelte').toBeTruthy();
		const block = m ? m[0] : '';
		expect(block).toMatch(/\.stage-title\[data-len='l'\][^}]*font-size: var\(--font-size-4xl\)/);
		expect(block).toMatch(/-webkit-line-clamp: 3/);
		expect(block).toMatch(/overflow-wrap: anywhere/);
	});
});

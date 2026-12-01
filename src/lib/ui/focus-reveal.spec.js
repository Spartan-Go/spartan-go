/**
 * Keyboard focus on an item of a sideways-scrolling row (the Ask chips on a phone) scrolls the row to show all of it
 * (src/lib/ui/focus-reveal.js), and the chip row leaves it the room for its ring. The proof as drawn, on a 390px phone with
 * Tab, is scripts/layout-smoke.mjs.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { revealOnKeyFocus } from './focus-reveal.js';

const root = path.resolve(import.meta.dirname, '../../..');
const read = (/** @type {string} */ rel) => readFileSync(path.join(root, rel), 'utf8');

/** A fake focused element: does `:focus-visible` match, and what was it asked to scroll to? @param {boolean} keyboard */
function item(keyboard) {
	const scrollIntoView = vi.fn();
	const matches = vi.fn((/** @type {string} */ q) => q === ':focus-visible' && keyboard);
	return { el: { matches, scrollIntoView }, scrollIntoView, matches };
}

describe('revealOnKeyFocus', () => {
	it('scrolls the row just far enough to show the item when the focus came from the keyboard', () => {
		const { el, scrollIntoView } = item(true);
		revealOnKeyFocus({ currentTarget: el });
		expect(scrollIntoView).toHaveBeenCalledTimes(1);
		// nearest, not center or start: a chip already whole does not move, and the page is not scrolled up or down
		expect(scrollIntoView).toHaveBeenCalledWith({ inline: 'nearest', block: 'nearest' });
	});

	it('does nothing for a press or a tap (the row does not jump under a finger)', () => {
		const { el, scrollIntoView, matches } = item(false);
		revealOnKeyFocus({ currentTarget: el });
		expect(matches).toHaveBeenCalledWith(':focus-visible');
		expect(scrollIntoView).not.toHaveBeenCalled();
	});
});

describe('the Ask chips', () => {
	const panel = read('src/lib/components/AIPanel.svelte');
	it('take the handler on every chip, so Tab and Shift+Tab both land on a whole chip', () => {
		const chip = /<button[^>]*class="btn btn--compact ask-chip"[\s\S]*?>/.exec(panel)?.[0] ?? '';
		expect(chip).toContain('onfocus={revealOnKeyFocus}');
		expect(panel).toContain("import { revealOnKeyFocus } from '#lib/ui/focus-reveal.js'");
	});
	it('give the row the room a chip is scrolled to, so its focus ring is whole', () => {
		const style = /<style>([\s\S]*)<\/style>/.exec(panel)?.[1] ?? '';
		const row = /\.ask-chips\s*\{([^}]*)\}/.exec(style)?.[1] ?? '';
		expect(row).toMatch(/scroll-padding-inline:\s*var\(--space-3\)/);
		expect(row).toMatch(/overflow-x:\s*auto/);
	});
});

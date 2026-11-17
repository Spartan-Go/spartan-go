import { describe, it, expect } from 'vitest';
import { keepParts } from './wrap.js';

const NBSP = '\u00a0';
const DOT = '\u00b7';

describe('keepParts', () => {
	it('keeps a part whole, with its separator, and leaves the last part to wrap', () => {
		expect(keepParts(`Mon, Nov 23 ${DOT} in 7 days`)).toBe(
			`Mon,${NBSP}Nov${NBSP}23${NBSP}${DOT} in 7 days`
		);
		expect(keepParts(`11:46 AM ${DOT} in 56 minutes`)).toBe(
			`11:46${NBSP}AM${NBSP}${DOT} in 56 minutes`
		);
	});

	it('does the same for every part but the last when there are more than two', () => {
		expect(keepParts(`11:46 AM ${DOT} in 56 min ${DOT} lunch`)).toBe(
			`11:46${NBSP}AM${NBSP}${DOT} in${NBSP}56${NBSP}min${NBSP}${DOT} lunch`
		);
	});

	it('leaves a line with no separator alone, so a long single part still wraps as it likes', () => {
		expect(keepParts('in 117 school days')).toBe('in 117 school days');
		expect(keepParts('')).toBe('');
	});

	it('changes no word: read as text (a no-break space is a space), the line is the one it was given', () => {
		for (const s of [
			`Mon, Nov 23 ${DOT} in 7 days`,
			'8 periods today',
			`3:15 PM ${DOT} in 4h 20m ${DOT} Block odd`
		])
			expect(keepParts(s).replaceAll(NBSP, ' ')).toBe(s);
	});

	it('never leaves a separator that can start a line: every one follows a no-break space', () => {
		const out = keepParts(`a b ${DOT} c d ${DOT} e f`);
		let seen = 0;
		for (const m of out.matchAll(new RegExp(DOT, 'g'))) {
			seen++;
			expect(out[(m.index ?? 0) - 1]).toBe(NBSP);
		}
		expect(seen).toBe(2);
	});
});

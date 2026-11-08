/**
 * The answer check shared by /api/ask and the on-device model. A reply that
 * fails it is never shown, so a truncated time or date can't reach a student.
 */
import { describe, it, expect } from 'vitest';
import { buildPrompt, validAnswer, cleanAnswer } from './prompt.js';

describe('validAnswer', () => {
	it.each([
		'School ends at 3:13 PM today.',
		'"Yes, Friday is a minimum day."',
		'The facts do not mention a science fair. Check the Calendar tab instead.'
	])('accepts %s', (t) => expect(validAnswer(t)).toBe(true));

	it.each([
		['too short', 'Yes.'],
		['no end punctuation', 'School ends at 3:13 PM'],
		['cut off before a date', 'The next holiday is on 0.'],
		['cut off after "the"', 'Your next class is the.'],
		['runaway', 'word '.repeat(121) + 'end.']
	])('rejects %s', (_, t) => expect(validAnswer(t)).toBe(false));
});

describe('cleanAnswer', () => {
	it('strips wrapping quotes and joins lines', () => {
		expect(cleanAnswer('  "School ends at 3:13 PM.\n\n  Enjoy the early day."\n')).toBe(
			'School ends at 3:13 PM. Enjoy the early day.'
		);
	});
});

describe('buildPrompt', () => {
	it('puts the facts before the question', () => {
		const p = buildPrompt('When is lunch?', 'Lunch is at 12:42 PM.');
		expect(p.indexOf('Lunch is at 12:42 PM.')).toBeLessThan(p.indexOf('QUESTION: When is lunch?'));
		expect(p.endsWith('Answer using only the facts above.')).toBe(true);
	});
});

/**
 * Two small readers the chrome stream added: the lead clause of a callout (src/lib/ui/callout.js) and the name a screen
 * reader gets for a day of the Home week strip (src/lib/schedule/daylabel.js).
 */
import { describe, it, expect } from 'vitest';
import { leadAndRest } from './callout.js';
import { dayLabel } from '../schedule/daylabel.js';

describe('leadAndRest: a callout opens with a bold lead clause, then the guidance', () => {
	it('takes the first sentence as the lead and the rest as the guidance', () => {
		expect(leadAndRest("That key didn't work. Check it and try again.")).toEqual({
			lead: "That key didn't work.",
			rest: 'Check it and try again.'
		});
		expect(leadAndRest("Couldn't reach the server. Check your connection and try again.")).toEqual({
			lead: "Couldn't reach the server.",
			rest: 'Check your connection and try again.'
		});
	});
	it('makes a single sentence all lead, with nothing after it', () => {
		expect(leadAndRest("The server's answer wasn't what this page expects.")).toEqual({
			lead: "The server's answer wasn't what this page expects.",
			rest: ''
		});
		expect(leadAndRest('Type your key first.')).toEqual({ lead: 'Type your key first.', rest: '' });
	});
	it('keeps every later sentence in the guidance, and copes with spaces, a question and no full stop', () => {
		expect(leadAndRest('  One. Two. Three.  ')).toEqual({ lead: 'One.', rest: 'Two. Three.' });
		expect(leadAndRest('Is it on? Check the server.')).toEqual({
			lead: 'Is it on?',
			rest: 'Check the server.'
		});
		expect(leadAndRest('No full stop')).toEqual({ lead: 'No full stop', rest: '' });
		expect(leadAndRest('')).toEqual({ lead: '', rest: '' });
	});
});

describe('dayLabel: the whole day, as the calendar names its cells, plus what the bar and dot only show', () => {
	it('names the date, marks today, then says the schedule', () => {
		expect(dayLabel({ y: 2026, m: 11, d: 16, t: 'REGULAR', today: true, evs: 0 })).toBe(
			'Monday, November 16, today, Regular'
		);
		expect(dayLabel({ y: 2026, m: 11, d: 20, t: 'MINIMUM', today: false, evs: 0 })).toBe(
			'Friday, November 20, Minimum Day'
		);
	});
	it('counts the events, in the singular and the plural, and says a day off in words', () => {
		expect(dayLabel({ y: 2026, m: 11, d: 18, t: 'BLOCK_EVEN', evs: 1 })).toBe(
			'Wednesday, November 18, Block (even), 1 event'
		);
		expect(dayLabel({ y: 2026, m: 11, d: 17, t: 'REGULAR', evs: 3 })).toBe(
			'Tuesday, November 17, Regular, 3 events'
		);
		expect(dayLabel({ y: 2026, m: 11, d: 26, t: 'NONE', evs: 0 })).toBe(
			'Thursday, November 26, No School'
		);
	});
});

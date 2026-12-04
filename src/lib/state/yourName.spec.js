/**
 * The name a student can type for the Home greeting: what the cleaner keeps, what it drops, and that whatever comes in
 * (a number, an object, a pasted wall of text) comes out as plain short text or as nothing.
 * Invented names only. Hidden characters are written as code points ("\u{200B}") so they can be seen in the source.
 */
import { describe, it, expect } from 'vitest';
import { NAME_MAX, tidyName, cleanName, nameTooLong } from './yourName.js';

const cp = (/** @type {number} */ n) => String.fromCodePoint(n);
const length = (/** @type {string} */ s) => Array.from(s).length;

describe('a name that is not text is no name', () => {
	it.each([
		['a number', 12345],
		['zero', 0],
		['true', true],
		['null', null],
		['undefined', undefined],
		['an object', { first: 'Maya' }],
		['a list', ['Maya']],
		['a function', () => 'Maya'],
		['a symbol', Symbol('Maya')]
	])('%s gives nothing', (_label, value) => {
		expect(cleanName(value)).toBe('');
		expect(tidyName(value)).toBe('');
	});
});

describe('tidying', () => {
	it('keeps an ordinary first name as it is', () => {
		for (const n of ['Maya', 'Zoe', 'Jun', 'Noor', "D'Arcy", 'Mary-Ann', 'Ana María', 'Zoë'])
			expect(cleanName(n)).toBe(n);
	});

	it('trims, and turns every run of spaces into one', () => {
		expect(cleanName('  Maya  ')).toBe('Maya');
		expect(cleanName('Ana    María')).toBe('Ana María');
		expect(cleanName(' \t Maya \n ')).toBe('Maya');
	});

	it('treats tabs, line breaks and the other kinds of space as spaces between words, not as nothing', () => {
		expect(cleanName('Mary\nAnn')).toBe('Mary Ann');
		expect(cleanName('Mary\tAnn')).toBe('Mary Ann');
		expect(cleanName('Mary\r\nAnn')).toBe('Mary Ann');
		expect(cleanName('Mary' + cp(0x00a0) + 'Ann')).toBe('Mary Ann'); // no-break space
		expect(cleanName('Mary' + cp(0x3000) + 'Ann')).toBe('Mary Ann'); // ideographic space
		expect(cleanName('Mary' + cp(0x2028) + 'Ann')).toBe('Mary Ann'); // line separator
		expect(cleanName('Mary' + cp(0x2009) + cp(0x2009) + 'Ann')).toBe('Mary Ann'); // thin spaces
	});

	it('nothing left means no greeting', () => {
		expect(cleanName('')).toBe('');
		expect(cleanName('   ')).toBe('');
		expect(cleanName('\n\t')).toBe('');
		expect(cleanName(cp(0x00a0) + cp(0x3000))).toBe('');
	});
});

describe('hidden characters are removed', () => {
	it('control characters', () => {
		for (const c of [0x00, 0x07, 0x08, 0x1b, 0x7f, 0x80, 0x9f])
			expect(cleanName('Ma' + cp(c) + 'ya'), `U+${c.toString(16)}`).toBe('Maya');
	});

	it('zero-width characters and joiners', () => {
		for (const c of [0x200b, 0x200c, 0x200d, 0x2060, 0xfeff, 0x00ad])
			expect(cleanName('Ma' + cp(c) + 'ya'), `U+${c.toString(16)}`).toBe('Maya');
	});

	it('the marks and overrides that change which way text runs', () => {
		for (const c of [0x200e, 0x200f, 0x061c, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e])
			expect(cleanName(cp(c) + 'Maya'), `U+${c.toString(16)}`).toBe('Maya');
		for (const c of [0x2066, 0x2067, 0x2068, 0x2069])
			expect(cleanName('Ma' + cp(c) + 'ya'), `U+${c.toString(16)}`).toBe('Maya');
		// a right-to-left override cannot flip the rest of the line
		expect(cleanName(cp(0x202e) + 'abc')).toBe('abc');
	});

	it('tag characters (text hidden in invisible code points), private-use characters and the blank Hangul fillers', () => {
		expect(cleanName('Maya' + cp(0xe0041) + cp(0xe0042) + cp(0xe007f))).toBe('Maya');
		expect(cleanName('Ma' + cp(0xe000) + 'ya')).toBe('Maya');
		for (const c of [0x115f, 0x1160, 0x3164, 0xffa0])
			expect(cleanName('Ma' + cp(c) + 'ya')).toBe('Maya');
	});

	it('a name that is only hidden characters is no name', () => {
		expect(cleanName([0x200b, 0x202e, 0x2060, 0x3164, 0x07].map(cp).join(''))).toBe('');
	});

	it('lone surrogates (broken text) go, and the result is always well-formed', () => {
		const broken = 'Ma' + String.fromCharCode(0xd83d) + 'ya' + String.fromCharCode(0xde00);
		const out = cleanName(broken);
		expect(out).toBe('Maya');
		expect(out.isWellFormed()).toBe(true);
	});
});

describe('a name that draws as nothing is no name (Home would say "Good morning, " and a blank)', () => {
	it.each([
		['a blank braille cell', cp(0x2800)],
		['a lone emoji selector', cp(0xfe0f)],
		['a lone combining accent', cp(0x301)],
		['a pile of lone accents', cp(0x301).repeat(30)],
		['only punctuation', '...'],
		['only a dash', '\u2014'],
		['a blank braille cell between spaces', '  ' + cp(0x2800) + '  ']
	])('%s gives nothing', (_label, value) => {
		expect(cleanName(value)).toBe('');
	});

	it('a letter, a digit or a picture is enough to be a name, in any script', () => {
		for (const n of [
			'J',
			'Jo.',
			'Maya',
			'نور',
			'דנה',
			'美咲',
			'김민',
			'Σοφία',
			'7',
			'\u{1F600}',
			'\u{1F1FA}\u{1F1F8}',
			'x' + cp(0x301)
		])
			expect(cleanName(n), n).toBe(n);
	});

	it('a name with a dot or a dash around its letters keeps them', () => {
		expect(cleanName('J.')).toBe('J.');
		expect(cleanName('-Maya-')).toBe('-Maya-');
	});
});

describe('letters from other languages stay', () => {
	it('accented, joined and right-to-left names', () => {
		for (const n of ['Zoë', 'Ångström', 'José', 'Tạ', 'Noor']) expect(cleanName(n)).toBe(n);
		expect(cleanName('نور')).toBe('نور');
		expect(cleanName('דנה')).toBe('דנה');
		expect(cleanName('美咲')).toBe('美咲');
		expect(cleanName('Zo' + cp(0x65) + cp(0x308))).toBe('Zoë'); // an e with a separate dieresis
	});
	it('a heart or a star typed after a name is allowed', () => {
		expect(cleanName('Maya 💜')).toBe('Maya 💜');
		expect(cleanName('Ari ⭐')).toBe('Ari ⭐');
	});
});

describe('the length limit', () => {
	it(`is ${NAME_MAX} characters`, () => {
		expect(NAME_MAX).toBe(20);
	});

	it('keeps exactly 20, drops the rest', () => {
		expect(cleanName('a'.repeat(20))).toBe('a'.repeat(20));
		expect(cleanName('a'.repeat(21))).toBe('a'.repeat(20));
		expect(cleanName('a'.repeat(500))).toBe('a'.repeat(20));
	});

	it('a very long string is cheap and short', () => {
		const out = cleanName('x'.repeat(1_000_000));
		expect(out).toBe('x'.repeat(20));
		expect(cleanName(' '.repeat(1_000_000) + 'Maya')).toBe(''); // the start is all there is to look at
	});

	it('never splits an emoji: it is a whole one or none', () => {
		const face = '\u{1F600}'; // one character, two UTF-16 units
		expect(cleanName(face.repeat(20))).toBe(face.repeat(20));
		const out = cleanName(face.repeat(25));
		expect(out).toBe(face.repeat(20));
		expect(out.isWellFormed()).toBe(true);
		expect(length(out)).toBe(20);
		// one unit short of the limit, then an emoji that would be the 21st character
		expect(cleanName('a'.repeat(19) + face + face)).toBe('a'.repeat(19) + face);
		expect(cleanName('a'.repeat(20) + face)).toBe('a'.repeat(20));
	});

	it('never leaves a letter without its accent, or half a flag', () => {
		const acute = cp(0x301);
		// an "x" with an acute accent has no single-character form: it is one letter of two code points, and both do not fit
		const out = cleanName('a'.repeat(19) + 'x' + acute + 'y');
		expect(out).toBe('a'.repeat(19));
		expect(cleanName('a'.repeat(19) + '\u{1F1FA}\u{1F1F8}')).toBe('a'.repeat(19)); // a flag is two code points
		expect(cleanName('a'.repeat(18) + '\u{1F1FA}\u{1F1F8}')).toBe(
			'a'.repeat(18) + '\u{1F1FA}\u{1F1F8}'
		);
	});

	it('a pile of accents on one letter cannot use up more than the limit, and still leaves a name', () => {
		const pile = 'x' + cp(0x301).repeat(60) + 'bc';
		const out = cleanName(pile);
		expect(length(out)).toBeLessThanOrEqual(NAME_MAX);
		expect(out.startsWith('x')).toBe(true);
		expect(out.isWellFormed()).toBe(true);
	});

	it('a space where the cut falls does not leave a trailing space', () => {
		expect(cleanName('a'.repeat(19) + ' bbb')).toBe('a'.repeat(19));
		expect(cleanName('a'.repeat(19) + ' bbb')).not.toMatch(/\s$/);
	});

	it('counts after the spaces are collapsed and the hidden characters are gone, not before', () => {
		const padded = ('a' + cp(0x200b)).repeat(20); // 40 code points, 20 letters
		expect(cleanName(padded)).toBe('a'.repeat(20));
		expect(cleanName('a' + ' '.repeat(50) + 'b')).toBe('a b');
	});
});

describe('the rules together', () => {
	const samples = [
		'Maya',
		'  Maya   Jones  ',
		'a'.repeat(40),
		'Maya' + cp(0x202e) + 'bcd',
		'\u{1F600}'.repeat(30),
		'x'.repeat(5000),
		'Ma\nya',
		'',
		'   ',
		12,
		null,
		{},
		'مريم  ' + cp(0x200f) + ' نور',
		'a' + cp(0x301).repeat(60)
	];
	it('is idempotent: cleaning a clean name changes nothing', () => {
		for (const s of samples) {
			const once = cleanName(s);
			expect(cleanName(once), JSON.stringify(s)?.slice(0, 40)).toBe(once);
		}
	});
	it('always gives text of at most 20 characters with no hidden characters, no double or edge spaces, well-formed', () => {
		for (const s of samples) {
			const out = cleanName(s);
			expect(typeof out).toBe('string');
			expect(length(out)).toBeLessThanOrEqual(NAME_MAX);
			expect(out).toBe(out.trim());
			expect(out).not.toMatch(/\s\s/);
			expect(out).not.toMatch(/[\p{Cc}\p{Cf}\p{Cs}\p{Co}]/u);
			expect(out.isWellFormed()).toBe(true);
		}
	});
	it('markup characters are just text: nothing is escaped or dropped here (the page only ever shows it as text)', () => {
		expect(cleanName('<b>Maya</b>')).toBe('<b>Maya</b>');
	});
});

describe('nameTooLong (the Settings field stops taking more at the limit)', () => {
	it('is false up to 20 characters and true after', () => {
		expect(nameTooLong('a'.repeat(20))).toBe(false);
		expect(nameTooLong('a'.repeat(21))).toBe(true);
		expect(nameTooLong('\u{1F600}'.repeat(20))).toBe(false);
		expect(nameTooLong('\u{1F600}'.repeat(21))).toBe(true);
		expect(nameTooLong('   Maya   ')).toBe(false);
		expect(nameTooLong(undefined)).toBe(false);
	});
});

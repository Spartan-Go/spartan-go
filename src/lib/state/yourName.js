/**
 * The first name a student may type in Settings, so Home can say "Good morning, Maya". It stays on the phone:
 * docs/privacy.md and docs/contracts.md say where it may and may not go, and src/lib/guards/nameStaysOnPhone.spec.js
 * fails if it reaches a request, the share link or the usage counts.
 *
 * Pure (no Svelte, no storage), so it can be tested alone. Whatever comes in (a saved value from an older or newer build,
 * a number, an object, a pasted wall of text) goes out as plain text a screen can show safely, or as '' for "no greeting".
 */

/**
 * The most characters a name keeps, counted in code points (an emoji is one, a flag is two) and always cut between whole
 * characters, never through the middle of one. Counting code points keeps a pile of combining marks from sneaking past it.
 */
export const NAME_MAX = 20;

/**
 * How much of the raw text is looked at. A saved value could be megabytes; the rules below only ever need the start.
 * Far more than NAME_MAX, so spaces and removed characters in the middle never eat into the name.
 */
const LOOK_AT = 400;

// Tab, line breaks and the like are spaces between words ("Maya\nJones" is two words, not "MayaJones").
const LINE_SPACE = /[\t\n\v\f\r\x85\u{2028}\u{2029}]/gu;
// Removed outright: other controls (\p{Cc}), format characters (\p{Cf}: zero-width space, joiners, left-to-right and
// right-to-left marks, the bidi overrides and isolates, the byte-order mark, the soft hyphen, tag characters), lone
// surrogates (\p{Cs}), private-use characters (\p{Co}) and the four Hangul and Halfwidth fillers that draw nothing.
const HIDDEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\u{115F}\u{1160}\u{3164}\u{FFA0}]/gu;
// Any run of spaces (including the no-break and ideographic ones) is one plain space.
const SPACES = /[\s\p{Z}]+/gu;
// Something a person can read as a name: a letter in any script, a digit, or a picture (a flag is two letter-like marks).
// A "name" with none of them (a blank braille cell, a lone accent or emoji selector, only punctuation) draws as nothing
// or as noise, so it counts as no name and Home says no hello rather than "Good morning, " and a blank.
const SOMETHING_TO_READ = /[\p{L}\p{N}\p{Extended_Pictographic}\p{Regional_Indicator}]/u;

/** @type {Intl.Segmenter | null | undefined} */
let segmenter;
/** One shared segmenter for letters-as-people-see-them, or null where the browser has none. */
function graphemes() {
	if (segmenter === undefined) {
		try {
			segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
		} catch {
			segmenter = null;
		}
	}
	return segmenter;
}

/**
 * Everything except the length limit and the "is it readable" check: text only, hidden characters removed, spaces collapsed,
 * trimmed, accents joined to their letters. '' for anything that is not a string or has nothing left.
 * @param {unknown} raw
 * @returns {string}
 */
export function tidyName(raw) {
	if (typeof raw !== 'string') return '';
	return (
		raw
			.slice(0, LOOK_AT)
			.replace(LINE_SPACE, ' ')
			.replace(HIDDEN, '')
			.replace(SPACES, ' ')
			.trim()
			// One way to write "e with an accent" (a letter and its accent typed apart become one), so it counts as one character.
			.normalize('NFC')
	);
}

/**
 * The name to show and to save: tidy, then at most NAME_MAX characters (code points), cut between whole characters: never
 * through half of an emoji, and not through the middle of a letter with its accents when the browser can tell
 * (Intl.Segmenter). '' means "no greeting", also when what is left has nothing to read (see SOMETHING_TO_READ).
 * @param {unknown} raw
 * @returns {string}
 */
export function cleanName(raw) {
	const tidy = tidyName(raw);
	if (!tidy) return '';
	const seg = graphemes();
	let kept = '';
	let count = 0;
	if (seg) {
		for (const { segment } of seg.segment(tidy)) {
			const n = Array.from(segment).length;
			if (count + n > NAME_MAX) {
				// One "letter" wider than the whole limit (a pile of accents): keep what fits, so a name is never lost to it.
				if (count === 0) {
					kept = Array.from(segment).slice(0, NAME_MAX).join('');
				}
				break;
			}
			kept += segment;
			count += n;
		}
	} else {
		kept = Array.from(tidy).slice(0, NAME_MAX).join('');
	}
	kept = kept.trimEnd();
	return SOMETHING_TO_READ.test(kept) ? kept : '';
}

/**
 * Whether the tidy text is longer than the limit, so the Settings field can stop taking more (like maxlength, but in
 * whole characters).
 * @param {unknown} raw
 * @returns {boolean}
 */
export function nameTooLong(raw) {
	return Array.from(tidyName(raw)).length > NAME_MAX;
}

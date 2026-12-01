/**
 * Which update gets a "What's new" card. Pure logic, so there is no storage or DOM here: the rules in
 * whatsnew.js, then the real changelog, which has to hold everything the card needs.
 */
import { describe, it, expect } from 'vitest';
import { parseVersion, compareVersions, hasCard, decideWhatsNew } from './whatsnew.js';
import { APP_VERSION, CHANGELOG } from './changelog.js';
import { GLYPHS } from '../ui/icons.js';

/** The new web address, as plain text. It is the one thing a highlight sentence may hold dots for. */
const ADDRESS = 'spartan-go.pages.dev';

/** @param {string} v @param {'large'|'medium'|'small'} size @param {object} [extra] */
const entry = (v, size, extra = {}) => ({
	v,
	date: 'Someday',
	title: `Update ${v}`,
	size,
	...(size === 'small'
		? {}
		: {
				headline: `Spartan Go ${v}`,
				highlights: [{ icon: 'home', title: `Item ${v}`, text: 'Text.' }]
			}),
	items: ['One.'],
	...extra
});

/** Newest first, like changelog.js. 2.5 and 2.3 are small, so they never get a card. */
const LOG = [
	entry('2.5', 'small'),
	entry('2.4', 'large'),
	entry('2.3', 'small'),
	entry('2.2', 'medium'),
	entry('2.1', 'small'),
	entry('2.0', 'large'),
	entry('1.9', 'small')
];

/** @param {Partial<Parameters<typeof decideWhatsNew>[0]>} o */
const decide = (o) =>
	decideWhatsNew({ seen: null, hasData: true, current: '2.4', changelog: LOG, ...o });

describe('comparing versions', () => {
	it('reads dot-separated whole numbers and nothing else', () => {
		expect(parseVersion('2.10')).toEqual([2, 10]);
		expect(parseVersion(' 2.2 ')).toEqual([2, 2]);
		for (const bad of ['', 'abc', '2.', '.2', '2..1', '2.x', 'v2.2', '-1', null, undefined, 2.2])
			expect(parseVersion(bad)).toBeNull();
	});

	it('compares number by number, so 2.10 is newer than 2.9', () => {
		expect(compareVersions('2.10', '2.9')).toBe(1);
		expect(compareVersions('2.9', '2.10')).toBe(-1);
		expect(compareVersions('2.2', '2.1')).toBe(1);
		expect(compareVersions('10.0', '9.9')).toBe(1);
		expect(compareVersions('2.2', '2.2')).toBe(0);
		expect(compareVersions('2.2', '2.2.0')).toBe(0);
		expect(compareVersions('2.2.1', '2.2')).toBe(1);
	});

	it('sorts an unreadable version before every real one', () => {
		expect(compareVersions('garbage', '0.0')).toBe(-1);
		expect(compareVersions('0.0', 'garbage')).toBe(1);
		expect(compareVersions('garbage', 'nonsense')).toBe(0);
	});
});

describe('which entries get a card', () => {
	it('is a medium or large entry with a headline and highlights', () => {
		expect(hasCard(entry('2.4', 'large'))).toBe(true);
		expect(hasCard(entry('2.2', 'medium'))).toBe(true);
		expect(hasCard(entry('2.3', 'small'))).toBe(false);
		expect(hasCard(undefined)).toBe(false);
		expect(hasCard(entry('2.4', 'large', { headline: '' }))).toBe(false);
		expect(hasCard(entry('2.4', 'large', { highlights: [] }))).toBe(false);
		expect(hasCard(entry('2.4', 'large', { highlights: undefined }))).toBe(false);
		// An entry with no size at all (an old shape) is small.
		expect(hasCard({ v: '1.0', date: '', title: '', items: [] })).toBe(false);
	});
});

describe('a brand-new phone', () => {
	it('gets nothing, and the current version is recorded as seen', () => {
		expect(decide({ seen: null, hasData: false })).toEqual({ entry: null, record: '2.4' });
	});

	it('gets nothing even when the current update is large', () => {
		expect(decide({ hasData: false, current: '2.4' }).entry).toBeNull();
	});

	it('is treated the same with an unreadable record and no data, which is overwritten', () => {
		expect(decide({ seen: 'garbage', hasData: false })).toEqual({ entry: null, record: '2.4' });
	});
});

describe('a phone that has used the app but has no recorded version', () => {
	it('is shown the current update when it is large or medium', () => {
		expect(decide({ current: '2.4' }).entry?.v).toBe('2.4');
		expect(decide({ current: '2.2' }).entry?.v).toBe('2.2');
		// Nothing is recorded yet: the card records the version when it is dismissed.
		expect(decide({ current: '2.4' }).record).toBeNull();
	});

	it('is shown nothing when the current update is small, and the version is recorded', () => {
		expect(decide({ current: '2.5' })).toEqual({ entry: null, record: '2.5' });
		expect(decide({ current: '2.3' })).toEqual({ entry: null, record: '2.3' });
	});

	it('treats an unreadable record as no record', () => {
		expect(decide({ seen: 'garbage', current: '2.4' }).entry?.v).toBe('2.4');
		expect(decide({ seen: '', current: '2.4' }).entry?.v).toBe('2.4');
	});
});

describe('a phone that skipped versions', () => {
	it('sees only the newest medium or large update newer than what it saw', () => {
		expect(decide({ seen: '2.0', current: '2.4' }).entry?.v).toBe('2.4');
		expect(decide({ seen: '1.9', current: '2.4' }).entry?.v).toBe('2.4');
		// 2.4 is not out yet at 2.3, so the newest card is 2.2.
		expect(decide({ seen: '2.0', current: '2.3' }).entry?.v).toBe('2.2');
		expect(decide({ seen: '2.1', current: '2.3' }).entry?.v).toBe('2.2');
	});

	it('is never shown a medium or large update it has already seen', () => {
		expect(decide({ seen: '2.2', current: '2.3' })).toEqual({ entry: null, record: '2.3' });
		expect(
			decide({ seen: '2.2', current: '2.2.1', changelog: [entry('2.2.1', 'small'), ...LOG] })
		).toEqual({
			entry: null,
			record: '2.2.1'
		});
	});

	it('records small updates as seen without showing a card', () => {
		expect(decide({ seen: '2.4', current: '2.5' })).toEqual({ entry: null, record: '2.5' });
	});

	it('ignores an update newer than the running app', () => {
		expect(decide({ seen: '2.0', current: '2.3' }).entry?.v).not.toBe('2.4');
	});

	it('compares numerically all the way through', () => {
		const log = [entry('2.10', 'large'), entry('2.9', 'large'), entry('2.2', 'small')];
		expect(decide({ seen: '2.9', current: '2.10', changelog: log }).entry?.v).toBe('2.10');
		expect(decide({ seen: '2.10', current: '2.10', changelog: log })).toEqual({
			entry: null,
			record: null
		});
		expect(decide({ seen: '2.2', current: '2.10', changelog: log }).entry?.v).toBe('2.10');
	});
});

describe('the same version is never shown twice', () => {
	it('is nothing at the current version, and nothing is rewritten', () => {
		expect(decide({ seen: '2.4', current: '2.4' })).toEqual({ entry: null, record: null });
		expect(decide({ seen: '2.4.0', current: '2.4' })).toEqual({ entry: null, record: null });
	});

	it('never moves the record backwards (an older build, a rollback)', () => {
		expect(decide({ seen: '2.5', current: '2.4' })).toEqual({ entry: null, record: null });
		expect(decide({ seen: '3.0', current: '2.4' })).toEqual({ entry: null, record: null });
	});
});

describe('a medium or large entry with nothing to say', () => {
	it('shows no card, and the version is recorded', () => {
		const log = [entry('2.4', 'large', { highlights: [] }), entry('2.0', 'small')];
		expect(decide({ seen: '2.0', current: '2.4', changelog: log })).toEqual({
			entry: null,
			record: '2.4'
		});
	});
});

describe('the real changelog', () => {
	it('lists the running version first, newest to oldest, with unique readable versions', () => {
		expect(CHANGELOG[0].v).toBe(APP_VERSION);
		for (const e of CHANGELOG) expect(parseVersion(e.v)).not.toBeNull();
		for (let i = 1; i < CHANGELOG.length; i++)
			expect(compareVersions(CHANGELOG[i - 1].v, CHANGELOG[i].v)).toBe(1);
	});

	it('gives every entry a size', () => {
		for (const e of CHANGELOG) expect(['large', 'medium', 'small']).toContain(e.size);
	});

	it('marks 2.4 medium, 2.3 small, 2.2 large, and the older updates honestly', () => {
		const size = (/** @type {string} */ v) => CHANGELOG.find((e) => e.v === v)?.size;
		expect(size('2.4')).toBe('medium');
		expect(size('2.3')).toBe('small');
		expect(size('2.2')).toBe('large');
		expect(size('2.1')).toBe('large');
		expect(size('2.0')).toBe('large');
		expect(size('1.4')).toBe('large');
		expect(size('1.3')).toBe('medium');
		for (const v of ['1.2', '1.1', '1.0']) expect(size(v)).toBe('small');
	});

	it('gives every medium and large entry a headline and 2 to 4 plain highlights', () => {
		const shown = CHANGELOG.filter((e) => e.size !== 'small');
		expect(shown.length).toBeGreaterThan(0);
		for (const e of shown) {
			expect(hasCard(e), e.v).toBe(true);
			expect(e.headline?.length, e.v).toBeGreaterThan(0);
			const hs = e.highlights ?? [];
			expect(hs.length, e.v).toBeGreaterThanOrEqual(2);
			expect(hs.length, e.v).toBeLessThanOrEqual(4);
			const titles = new Set();
			for (const h of hs) {
				// A real Solar glyph, drawn by the Icon component.
				expect(Object.keys(GLYPHS), `${e.v} ${h.title}`).toContain(h.icon);
				// A title of 3 to 6 words.
				const words = h.title.trim().split(/\s+/).length;
				expect(words, `${e.v} "${h.title}"`).toBeGreaterThanOrEqual(3);
				expect(words, `${e.v} "${h.title}"`).toBeLessThanOrEqual(6);
				// ONE short sentence: one full stop, at the end, and no markup. The only dots allowed inside it are the ones
				// in the app's own address, written as plain text because a highlight takes no markup (2.4's does this).
				const sentence = h.text.replaceAll(ADDRESS, 'the address');
				expect(sentence, `${e.v} "${h.title}"`).toMatch(/^[^.!?<>]+[.!?]$/);
				expect(h.text.length, `${e.v} "${h.title}"`).toBeLessThanOrEqual(120);
				titles.add(h.title);
			}
			expect(titles.size, e.v).toBe(hs.length); // the card keys its rows by title
		}
	});

	it('keeps the detailed update log: every entry still has its items', () => {
		for (const e of CHANGELOG) expect(e.items.length, e.v).toBeGreaterThan(0);
		expect(
			CHANGELOG.find((e) => e.v === '2.2')?.items.some((i) =>
				i.includes('A short card now tells you what changed')
			)
		).toBe(true);
	});

	it('shows 2.4 to a phone that last saw 2.1, 2.2 or nothing, and nothing to a new phone', () => {
		const at = (/** @type {string | null} */ seen, hasData = true) =>
			decideWhatsNew({ seen, hasData, current: APP_VERSION, changelog: CHANGELOG });
		// 2.3 is small and never gets a card, 2.4 is medium and does. A phone that skipped versions is shown only the
		// newest card (2.4); a phone with data but no record is shown the CURRENT update, which is 2.4; a brand-new phone
		// is shown nothing and recorded as up to date.
		expect(at('2.1').entry?.v).toBe('2.4');
		expect(at('2.2').entry?.v).toBe('2.4');
		expect(at('2.3').entry?.v).toBe('2.4');
		expect(at(null)).toEqual({ entry: CHANGELOG[0], record: null });
		expect(at(null, false)).toEqual({ entry: null, record: APP_VERSION });
		expect(at(APP_VERSION)).toEqual({ entry: null, record: null });
	});
});

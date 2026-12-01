/**
 * The usage-count rules: what a ping may hold, how names are cleaned and dropped, how pings are added into
 * counters, how old days expire, how the dashboard key is compared, and what the summary is allowed to show.
 * Everything here is pure (no storage, no network); the storage and the routes are in statsStore.spec.js
 * and routes.spec.js.
 */
import { describe, it, expect } from 'vitest';
import {
	validatePing,
	emptyDaily,
	coerceDaily,
	applyPing,
	addNames,
	bumpInstalls,
	expiredDailyKeys,
	keyMatches,
	keyIsUsable,
	topNames,
	buildSummary,
	mergeDaily,
	mergeTotals,
	MAX_VERSIONS,
	MAX_DISTINCT_NAMES,
	MIN_KEY_CHARS,
	MIN_DAY_PINGS
} from './stats.js';
import {
	normaliseName,
	laDate,
	shiftDate,
	ENUMS,
	ASK_KEYS,
	PING_KEYS,
	MAX_ASK,
	K_THRESHOLD,
	RETENTION_DAYS
} from '#lib/stats/stats-shared.js';
import { ACCENTS } from '#lib/schedule/data.js';

/** A ping a real phone could send. */
const good = () => ({
	v: '2.2',
	first: true,
	band: '912',
	lunch: 'auto',
	p0: false,
	h24: true,
	nav: 'top',
	theme: 'system',
	accent: 'blue',
	wallpaper: false,
	notify: false,
	ondevice: false,
	asks: { instant: 2, ai: 1, device: 0, offline: 0, none: 1 }
});

/** The good ping with one field taken out. @param {string} key */
const without = (key) => {
	const o = /** @type {Record<string, unknown>} */ ({ ...good() });
	delete o[key];
	return o;
};

/** @param {unknown} input */
const ok = (input) => {
	const r = validatePing(input);
	if (!r.ok) throw new Error('expected a valid ping, got: ' + r.reason);
	return r.ping;
};

describe('the schema', () => {
	it('allows exactly the fields in the brief, and the accents are the app’s own eight', () => {
		expect([...PING_KEYS].sort()).toEqual(
			[
				'v',
				'first',
				'p0',
				'h24',
				'wallpaper',
				'notify',
				'ondevice',
				'band',
				'lunch',
				'nav',
				'theme',
				'accent',
				'asks',
				'classes',
				'teachers'
			].sort()
		);
		expect(ENUMS.accent).toEqual(Object.keys(ACCENTS));
		expect(ENUMS.accent).toHaveLength(8);
		expect(ASK_KEYS).toEqual(['instant', 'ai', 'device', 'offline', 'none']);
	});
});

describe('validatePing: what is accepted', () => {
	it('accepts a full ping and returns it with the Ask counts filled in and no names', () => {
		const p = ok(good());
		expect(p).toMatchObject({ v: '2.2', first: true, band: '912', h24: true });
		expect(p.asks).toEqual({ instant: 2, ai: 1, device: 0, offline: 0, none: 1 });
		expect(p.classes).toEqual([]);
		expect(p.teachers).toEqual([]);
	});

	it('accepts a ping with no asks (all zero), every band, lunch, nav, theme and accent', () => {
		expect(ok(without('asks')).asks).toEqual({ instant: 0, ai: 0, device: 0, offline: 0, none: 0 });
		for (const band of ENUMS.band) expect(ok({ ...good(), band }).band).toBe(band);
		for (const lunch of ENUMS.lunch) expect(ok({ ...good(), lunch }).lunch).toBe(lunch);
		for (const nav of ENUMS.nav) expect(ok({ ...good(), nav }).nav).toBe(nav);
		for (const theme of ENUMS.theme) expect(ok({ ...good(), theme }).theme).toBe(theme);
		for (const accent of Object.keys(ACCENTS))
			expect(ok({ ...good(), accent }).accent).toBe(accent);
	});

	it('accepts one, two and three part versions', () => {
		for (const v of ['2', '2.2', '2.10', '2.2.1', '10.20.30'])
			expect(ok({ ...good(), v }).v).toBe(v);
	});

	it('cuts a huge Ask count to the cap instead of refusing the ping', () => {
		const p = ok({ ...good(), asks: { instant: 5000, ai: MAX_ASK + 1 } });
		expect(p.asks.instant).toBe(MAX_ASK);
		expect(p.asks.ai).toBe(MAX_ASK);
	});

	it('cleans names, drops the bad ones quietly and keeps each once', () => {
		const p = ok({
			...good(),
			classes: ['AP Chemistry', 'ap  chemistry', 'Emma Johnson', 'me@x.org', 'English 9'],
			teachers: ['Mr. Smith', 'mr smith', 'John Smith', 'Ms Garcia']
		});
		expect(p.classes).toEqual(['ap chemistry', 'english 9']);
		expect(p.teachers).toEqual(['mr smith', 'ms garcia']);
	});

	it('takes the JSON a phone sends, ping and all', () => {
		expect(ok(JSON.parse(JSON.stringify(good()))).v).toBe('2.2');
	});
});

describe('validatePing: every way to be refused', () => {
	/** @param {unknown} input */
	const refused = (input) => {
		const r = validatePing(input);
		expect(r.ok).toBe(false);
		return r;
	};

	it('refuses anything that is not a plain object', () => {
		for (const x of [null, undefined, 'ping', 7, true, [], [good()], new Date(), new Map()])
			refused(x);
	});

	it('refuses a key that is not on the list, including ones that would identify a phone', () => {
		for (const k of [
			'id',
			'uid',
			'ip',
			'ua',
			'userAgent',
			'email',
			'name',
			'device',
			'locale',
			'question'
		])
			refused({ ...good(), [k]: 'x' });
		refused(JSON.parse('{"__proto__": {"x": 1}, "v": "2.2"}'));
		refused({ ...good(), extra: undefined });
	});

	it('refuses a missing or malformed version', () => {
		refused(without('v'));
		for (const v of [
			'',
			'abc',
			'2.2.2.2',
			'2..2',
			'.2',
			'2.',
			'2.2 ',
			' 2.2',
			'2.2-beta',
			'1000.1',
			2.2,
			null,
			{}
		])
			refused({ ...good(), v });
	});

	it('refuses a yes/no field that is not exactly true or false', () => {
		for (const k of ['first', 'p0', 'h24', 'wallpaper', 'notify', 'ondevice']) {
			refused(without(k));
			for (const bad of ['true', 'yes', 1, 0, null, {}, []]) refused({ ...good(), [k]: bad });
		}
	});

	it('refuses a value outside its list', () => {
		for (const [k, bad] of [
			['band', '9'],
			['band', 'highSchool'],
			['band', 78],
			['lunch', 'noon'],
			['nav', 'left'],
			['theme', 'sepia'],
			['accent', 'magenta'],
			['accent', '#ff0000'],
			['accent', 'constructor']
		])
			refused({ ...good(), [k]: bad });
		for (const k of Object.keys(ENUMS)) {
			refused(without(k));
		}
	});

	it('refuses Ask counts that are not whole, non-negative numbers, and Ask keys that are not the five', () => {
		for (const n of [-1, 1.5, NaN, Infinity, '3', null, true, [], {}])
			refused({ ...good(), asks: { ai: n } });
		refused({ ...good(), asks: { question: 1 } });
		refused({ ...good(), asks: { ai: 1, text: 'hello' } });
		refused({ ...good(), asks: [1, 2] });
		refused({ ...good(), asks: 'many' });
		refused({ ...good(), asks: null });
	});

	it('refuses names that are not a short list of strings', () => {
		for (const k of ['classes', 'teachers']) {
			refused({ ...good(), [k]: 'algebra' });
			refused({ ...good(), [k]: { 0: 'algebra' } });
			refused({ ...good(), [k]: [1] });
			refused({ ...good(), [k]: [null] });
			refused({ ...good(), [k]: [['nested']] });
			refused({ ...good(), [k]: null });
			refused({ ...good(), [k]: Array.from({ length: 13 }, (_, i) => 'class ' + i) });
			expect(
				ok({ ...good(), [k]: Array.from({ length: 12 }, (_, i) => 'class ' + i) })
			).toBeTruthy();
		}
	});

	it('says nothing about what it was given', () => {
		const secret = 'zq-secret-value-17';
		for (const input of [
			{ ...good(), [secret]: secret },
			{ ...good(), v: secret },
			{ ...good(), band: secret },
			{ ...good(), asks: { [secret]: 1 } },
			{ ...good(), classes: [1, secret] }
		]) {
			const r = validatePing(input);
			expect(r.ok).toBe(false);
			expect(JSON.stringify(r)).not.toContain(secret);
		}
	});
});

describe('normaliseName: cleaning', () => {
	/** @type {[string, 'class'|'teacher', string][]} */
	const kept = [
		['AP Chemistry', 'class', 'ap chemistry'],
		['  English   9  ', 'class', 'english 9'],
		['Biology (Honors)', 'class', 'biology honors'],
		['AP Calc BC / AB', 'class', 'ap calc bc ab'],
		['U.S. History', 'class', 'us history'],
		['Spanish 2 - Honors', 'class', 'spanish 2 honors'],
		['Pre-Algebra', 'class', 'pre algebra'],
		['Art & Design', 'class', 'art and design'],
		['Women’s Studies', 'class', 'womens studies'],
		['AP Computer Science Principles', 'class', 'ap computer science principles'],
		['Spanish period 3', 'class', 'spanish period 3'],
		['ＡＰ Ｃｈｅｍ', 'class', 'ap chem'],
		['World History', 'class', 'world history'],
		['Art History', 'class', 'art history'],
		['Mr. Smith', 'teacher', 'mr smith'],
		['mr smith', 'teacher', 'mr smith'],
		['MS. GARCIA', 'teacher', 'ms garcia'],
		['Dr. Nguyen', 'teacher', 'dr nguyen'],
		['Coach Lee', 'teacher', 'coach lee'],
		['Smith', 'teacher', 'smith'],
		['O’Brien', 'teacher', 'obrien'],
		['Mrs. de la Cruz', 'teacher', 'mrs de la cruz'],
		['Mr Garcia-Lopez', 'teacher', 'mr garcia lopez'],
		['Sra. López', 'teacher', 'sra lópez']
	];
	for (const [raw, kind, expected] of kept)
		it(`${kind} ${JSON.stringify(raw)} becomes ${JSON.stringify(expected)}`, () => {
			expect(normaliseName(raw, kind)).toBe(expected);
		});

	it('keeps a name up to 40 characters, when every word is a school word', () => {
		const forty = 'physics '.repeat(5).trim(); // 5 x 7 letters + 4 spaces = 39
		expect(normaliseName(forty)).toBe(forty);
		expect(normaliseName(forty + 's')).toBeNull(); // not a school word any more
	});
	it('allows a level of one or two digits, and a part letter', () => {
		expect(normaliseName('Algebra 12')).toBe('algebra 12');
		expect(normaliseName('Algebra 1a')).toBe('algebra 1a');
		expect(normaliseName('Algebra 123')).toBeNull();
	});
	it('gives the same answer when it is given its own answer (the phone and the server both clean a name)', () => {
		for (const [raw, kind] of kept) {
			const once = normaliseName(raw, kind);
			expect(normaliseName(once, kind)).toBe(once);
		}
	});
});

describe('normaliseName: dropped', () => {
	/** @type {[string, unknown, 'class'|'teacher'][]} */
	const dropped = [
		['an email', 'jane@school.org', 'class'],
		['an email in a teacher', 'smith@example.org', 'teacher'],
		['an at sign alone', 'mr @ smith', 'teacher'],
		['a phone number', 'call 555-123-4567', 'class'],
		['six digits in a row', '123456', 'class'],
		['six digits spread out', 'ab 12 34 56', 'class'],
		['fullwidth digits', '１２３４５６７', 'class'],
		['a web address', 'visit www.example.com', 'class'],
		['a link', 'https://example.com/x', 'class'],
		['a bare address', 'example.com', 'class'],
		['a short link', 'bit.ly/abc', 'class'],
		['http without slashes', 'http example', 'class'],
		['more than 40 characters', 'a'.repeat(41), 'class'],
		['a sentence', 'my teacher is really mean and gives lots of homework', 'class'],
		['nothing', '', 'class'],
		['only spaces', '    ', 'class'],
		['one letter', 'a', 'class'],
		['digits only', '12', 'class'],
		['punctuation only', '---', 'class'],
		['only an emoji', '🎉🎉', 'class'],
		['not a string (number)', 123, 'class'],
		['not a string (null)', null, 'class'],
		['not a string (object)', { a: 1 }, 'class'],
		['a huge string', 'x'.repeat(5000), 'class'],
		['a first and last name as a class', 'Emma Johnson', 'class'],
		['a name with a dot', 'emma.johnson', 'class'],
		['a name with a hyphen', 'emma-johnson', 'class'],
		['a name with no space', 'emmajohnson', 'class'],
		['a name the other way round, with no space', 'johnsonemma', 'class'],
		['a name and a number', 'emma johnson 2', 'class'],
		['a name that is not on any list', 'hoang nguyen', 'class'],
		['a sentence about a person', 'my crush is jane doe', 'class'],
		['a name and a period', 'mia rodriguez period 3', 'class'],
		['a name with a school word in it', 'Spanish with Emma Johnson', 'class'],
		['a name beside a school word', 'jazz lee', 'class'],
		['a web address that slipped past', 'evil.example/x', 'class'],
		['words that are not school words', 'five five five one two three', 'class'],
		['school words that are not a subject', 'ap honors', 'class'],
		['seven words', 'ap us history world history art music', 'class'],
		['a built-in property name', 'constructor', 'class'],
		['a first, middle and last name as a class', 'Ethan James Walker', 'class'],
		['a lowercase full name', 'jane doe', 'class'],
		['a first and last name as a teacher', 'John Smith', 'teacher'],
		['a teacher with a dot', 'john.smith', 'teacher'],
		['a teacher with a hyphen and no title', 'john-smith', 'teacher'],
		['a teacher with dots and digits', 'johnny.appleseed.2012', 'teacher'],
		['a teacher that is a common first name', 'emma', 'teacher'],
		['a teacher with digits', 'mr smith2', 'teacher'],
		['two teachers in one', 'mr smith ms jones', 'teacher'],
		['a teacher that is nobody', 'tbd', 'teacher'],
		['a web address as a teacher', 'evil.example/x', 'teacher'],
		['two plain words as a teacher', 'smith jones', 'teacher'],
		['a title with nothing after it', 'Mr.', 'teacher'],
		['a title with far too much after it', 'Mr a b c d e f', 'teacher']
	];
	for (const [why, raw, kind] of dropped)
		it(`drops ${why}`, () => {
			expect(normaliseName(raw, kind)).toBeNull();
		});
});

describe('adding pings into counters', () => {
	it('starts from nothing and counts one ping', () => {
		const d = applyPing(null, ok(good()));
		expect(d.pings).toBe(1);
		expect(d.installs).toBe(1);
		expect(d.v).toEqual({ 2.2: 1 });
		expect(d.band).toEqual({ 912: 1 });
		expect(d.h24).toEqual({ true: 1 });
		expect(d.p0).toEqual({ false: 1 });
		expect(d.asks).toEqual({ instant: 2, ai: 1, device: 0, offline: 0, none: 1 });
	});

	it('adds up many pings, and only a first ping is an install', () => {
		let d = null;
		d = applyPing(d, ok(good()));
		d = applyPing(d, ok({ ...good(), first: false, band: '78', accent: 'teal' }));
		d = applyPing(d, ok({ ...good(), first: false, band: '78', asks: { ai: 4 } }));
		expect(d.pings).toBe(3);
		expect(d.installs).toBe(1);
		expect(d.band).toEqual({ 912: 1, 78: 2 });
		expect(d.accent).toEqual({ blue: 2, teal: 1 });
		expect(d.asks).toEqual({ instant: 4, ai: 6, device: 0, offline: 0, none: 2 });
	});

	it('does not change what it is given', () => {
		const before = applyPing(null, ok(good()));
		const snapshot = JSON.stringify(before);
		applyPing(before, ok(good()));
		expect(JSON.stringify(before)).toBe(snapshot);
	});

	it('keeps no trace of the ping beyond counters: no names, no per-ping list', () => {
		const d = applyPing(null, ok({ ...good(), classes: ['ap chemistry'], teachers: ['mr smith'] }));
		const text = JSON.stringify(d);
		expect(text).not.toContain('chemistry');
		expect(text).not.toContain('smith');
		expect(Object.keys(d).sort()).toEqual(Object.keys(emptyDaily()).sort());
	});

	it('puts a flood of made-up versions in "other" after the cap', () => {
		let d = emptyDaily();
		for (let i = 0; i < MAX_VERSIONS + 5; i++) d = applyPing(d, ok({ ...good(), v: `9.${i}` }));
		expect(Object.keys(d.v)).toHaveLength(MAX_VERSIONS + 1);
		expect(d.v.other).toBe(5);
		// A version already in the day still counts as itself.
		d = applyPing(d, ok({ ...good(), v: '9.0' }));
		expect(d.v['9.0']).toBe(2);
	});

	it('repairs damaged files instead of trusting them', () => {
		const d = coerceDaily({
			pings: 'x',
			installs: -3,
			v: { 2.2: -4, 2.1: 2.5, '2.0': 3, ok: 'many' },
			band: [1, 2],
			asks: { ai: 1.5, none: 7, extra: 9 },
			junk: 1
		});
		expect(d.pings).toBe(0);
		expect(d.installs).toBe(0);
		expect(d.v).toEqual({ '2.0': 3 });
		expect(d.band).toEqual({});
		expect(d.asks).toEqual({ instant: 0, ai: 0, device: 0, offline: 0, none: 7 });
		expect(d).not.toHaveProperty('junk');
		expect(coerceDaily(null)).toEqual(emptyDaily());
		expect(coerceDaily('text')).toEqual(emptyDaily());
		expect(coerceDaily([1])).toEqual(emptyDaily());
	});
});

describe('all-time name counters', () => {
	it('counts each student once per name and sorts nothing into per-student records', () => {
		let m = addNames(null, ['ap chemistry', 'english 9']);
		m = addNames(m, ['ap chemistry']);
		expect(m).toEqual({ 'ap chemistry': 2, 'english 9': 1 });
	});

	it('is safe with names that are also built-in property names', () => {
		let m = addNames({}, ['constructor', 'tostring', 'valueof']);
		m = addNames(m, ['constructor']);
		expect(m.constructor).toBe(2);
		expect(Object.keys(m).sort()).toEqual(['constructor', 'tostring', 'valueof']);
		expect(topNames(m, 2).shown).toEqual([{ name: 'constructor', count: 2 }]);
	});

	it('at the cap, drops the name with the fewest students (the oldest of them) to make room for a new one', () => {
		const full = Object.fromEntries(
			Array.from({ length: MAX_DISTINCT_NAMES }, (_, i) => ['c' + i, i === 0 ? 5 : 1])
		);
		const m = addNames(full, ['brand new', 'c5']);
		expect(Object.keys(m)).toHaveLength(MAX_DISTINCT_NAMES);
		expect(m['brand new']).toBe(1); // a real class is never ignored
		expect(m.c5).toBe(2);
		expect(m.c0).toBe(5); // the name with the most students is not the one that goes
		expect(m).not.toHaveProperty('c1'); // the oldest of the names with one student went
		expect(m).toHaveProperty('c2');
	});

	it('cannot be filled for good: a flood of made-up names only crowds out other names with one student', () => {
		let m = addNames(null, ['real class', 'real class', 'real class']);
		// 2,000 made-up names fill it; 300 more push out the oldest single-student names, never the real one.
		// A ping holds at most 12 names, so that is how many go in at a time.
		const junk = Array.from({ length: MAX_DISTINCT_NAMES + 300 }, (_, i) => 'junk' + i);
		for (let i = 0; i < junk.length; i += 12) m = addNames(m, junk.slice(i, i + 12));
		expect(Object.keys(m)).toHaveLength(MAX_DISTINCT_NAMES);
		expect(m['real class']).toBe(3); // three students: it survives the flood
		m = addNames(m, ['new real class']); // and a new real name still gets in afterwards
		expect(m['new real class']).toBe(1);
	});

	it('ignores damaged entries in a stored map', () => {
		expect(addNames({ a: -1, b: 'x', c: 2.5, d: 4 }, [])).toEqual({ d: 4 });
		expect(addNames('nope', ['x1'])).toEqual({ x1: 1 });
	});

	it('counts installs and remembers the first day', () => {
		const a = bumpInstalls(null, '2026-11-14');
		expect(a).toEqual({ installs: 1, since: '2026-11-14' });
		expect(bumpInstalls(a, '2026-12-01')).toEqual({ installs: 2, since: '2026-11-14' });
		expect(bumpInstalls({ installs: 'x', since: 'tomorrow' }, '2026-11-15')).toEqual({
			installs: 1,
			since: '2026-11-15'
		});
	});
});

describe('the parts a day and the install total are kept in', () => {
	it('adds the parts of a day up, forcing each one into shape', () => {
		const a = applyPing(null, ok(good()));
		const b = applyPing(null, ok({ ...good(), first: false, band: '78', asks: { ai: 3 } }));
		const merged = mergeDaily([a, b, null, 'garbage', { pings: -5 }]);
		expect(merged.pings).toBe(2);
		expect(merged.installs).toBe(1);
		expect(merged.band).toEqual({ 912: 1, 78: 1 });
		expect(merged.asks).toEqual({ instant: 2, ai: 4, device: 0, offline: 0, none: 1 });
		expect(mergeDaily([])).toEqual(emptyDaily());
	});

	// The way a day was added up before: every part is copied into shape (coerceDaily), then the copies are summed.
	// mergeDaily now reads each part straight into the total (the dashboard reads ~250 parts in one request), and
	// has to give the same answer for any part, however damaged.
	/** @param {unknown[]} parts */
	function mergeDailyByCopying(parts) {
		const out = emptyDaily();
		for (const raw of parts) {
			const d = coerceDaily(raw);
			out.pings += d.pings;
			out.installs += d.installs;
			for (const f of Object.keys(out).filter((k) => !['pings', 'installs', 'asks'].includes(k)))
				for (const [k, n] of Object.entries(d[f]))
					out[f][k] = (Object.hasOwn(out[f], k) ? out[f][k] : 0) + n;
			for (const k of ASK_KEYS) out.asks[k] += d.asks[k];
		}
		return out;
	}
	const ODD_PARTS = [
		null,
		undefined,
		'garbage',
		7,
		[],
		[{ pings: 3 }],
		{},
		{ pings: -5, installs: 2.5, band: { 912: 'x' } },
		{ pings: '4', installs: Infinity, theme: [], accent: null, asks: [] },
		{
			pings: 2,
			band: { 912: 1, 78: 0, '': 2, constructor: 3, toString: 1 },
			asks: { ai: 2, nope: 9 }
		},
		JSON.parse('{"pings":2,"band":{"__proto__":5,"912":1},"v":{"__proto__":1,"2.2":2}}'),
		Object.assign(Object.create(null), { pings: 4, nav: { top: 2 } }),
		Object.assign(Object.create({ pings: 99 }), { installs: 1 }),
		{
			pings: 1,
			v: { 2.2: 1 },
			lunch: { auto: 1 },
			p0: { false: 1 },
			h24: { true: 1 },
			wallpaper: { false: 1 }
		},
		{ pings: 3, asks: { instant: 1, ai: 1.5, device: -1, offline: '2', none: 4 } }
	];

	it('reading each part straight into the total gives what copying it into shape first gave', () => {
		expect(mergeDaily(ODD_PARTS)).toEqual(mergeDailyByCopying(ODD_PARTS));
		for (let i = 0; i < ODD_PARTS.length; i++)
			expect(mergeDaily([ODD_PARTS[i]]), `part ${i}`).toEqual(mergeDailyByCopying([ODD_PARTS[i]]));
		const real = Array.from({ length: 8 }, (_, i) =>
			Array.from({ length: 40 + i }, (_, j) =>
				ok({ ...good(), first: j % 9 === 0, band: j % 2 ? '78' : '912', asks: { ai: j % 3 } })
			).reduce((d, p) => applyPing(d, p), /** @type {any} */ (null))
		);
		expect(mergeDaily(real)).toEqual(mergeDailyByCopying(real));
	});

	it('with totalsOnly it still counts pings, installs and Asks, and leaves versions and settings out', () => {
		const a = applyPing(null, ok({ ...good(), asks: { ai: 2 } }));
		const b = applyPing(a, ok({ ...good(), first: false, band: '78', v: '2.1' }));
		const light = mergeDaily([b, { pings: 1, installs: 1 }], true);
		const full = mergeDaily([b, { pings: 1, installs: 1 }]);
		expect(light.pings).toBe(full.pings);
		expect(light.installs).toBe(full.installs);
		expect(light.asks).toEqual(full.asks);
		for (const f of ['v', 'band', 'lunch', 'theme', 'accent'] /** @type {const} */)
			expect(light[f], f).toEqual({});
		expect(full.band).toEqual({ 912: 1, 78: 1 });
	});

	it('adds the install parts up and keeps the earliest day', () => {
		expect(
			mergeTotals([
				{ installs: 3, since: '2026-11-02' },
				{ installs: 2, since: '2026-10-30' },
				null,
				{ installs: 'x', since: 'tomorrow' }
			])
		).toEqual({ installs: 5, since: '2026-10-30' });
		expect(mergeTotals([])).toEqual({ installs: 0, since: null });
	});
});

describe('dates', () => {
	it('uses the Los Angeles day, across the winter and summer clock changes', () => {
		expect(laDate(new Date('2026-11-14T07:59:59Z'))).toBe('2026-11-13'); // 11:59 pm Pacific Standard
		expect(laDate(new Date('2026-11-14T08:00:00Z'))).toBe('2026-11-14');
		expect(laDate(new Date('2026-07-04T06:59:59Z'))).toBe('2026-07-03'); // 11:59 pm Pacific Daylight
		expect(laDate(new Date('2026-07-04T07:00:00Z'))).toBe('2026-07-04');
		expect(laDate(new Date('2026-03-08T09:59:59Z'))).toBe('2026-03-08'); // the clocks go forward at 2 am
		expect(laDate(new Date('2026-03-08T10:00:00Z'))).toBe('2026-03-08');
		expect(laDate(new Date('2026-11-01T08:00:00Z'))).toBe('2026-11-01'); // and back
		expect(laDate(new Date('2026-01-01T07:59:59Z'))).toBe('2025-12-31');
	});

	it('moves a date by whole days over month, year and leap-year edges', () => {
		expect(shiftDate('2026-03-01', -1)).toBe('2026-02-28');
		expect(shiftDate('2028-03-01', -1)).toBe('2028-02-29');
		expect(shiftDate('2026-12-31', 1)).toBe('2027-01-01');
		expect(shiftDate('2026-11-14', 0)).toBe('2026-11-14');
		expect(shiftDate('2026-11-14', -400)).toBe('2025-10-10');
	});
});

describe('retention', () => {
	it('deletes daily files older than 400 days and nothing else', () => {
		const today = '2026-11-14';
		const edge = shiftDate(today, -RETENTION_DAYS);
		const keys = [
			'daily/' + shiftDate(edge, -1),
			'daily/' + shiftDate(edge, -300),
			'daily/' + edge,
			'daily/' + shiftDate(edge, 1),
			'daily/' + today,
			'daily/not-a-date',
			'daily/2020-01-01.bak',
			'daily/' + shiftDate(edge, -2) + '/3',
			'daily/' + shiftDate(edge, 2) + '/3',
			'classes',
			'teachers',
			'totals'
		];
		expect(expiredDailyKeys(keys, today)).toEqual([
			'daily/' + shiftDate(edge, -1),
			'daily/' + shiftDate(edge, -300),
			'daily/' + shiftDate(edge, -2) + '/3'
		]);
	});

	it('takes a different number of days when asked', () => {
		expect(expiredDailyKeys(['daily/2026-11-01', 'daily/2026-11-10'], '2026-11-14', 7)).toEqual([
			'daily/2026-11-01'
		]);
	});
});

describe('the dashboard key', () => {
	const KEY = 'dev-dashboard-key'; // 17 characters
	it('matches only the exact key', () => {
		expect(keyMatches(KEY, KEY)).toBe(true);
		expect(keyMatches(KEY + ' ', KEY)).toBe(false);
		expect(keyMatches(KEY.toUpperCase(), KEY)).toBe(false);
		expect(keyMatches(KEY.slice(1), KEY)).toBe(false);
		expect(keyMatches(KEY + 'x', KEY)).toBe(false);
		expect(keyMatches('', KEY)).toBe(false);
	});

	it('never matches when the key is not set, whatever is sent (so "not set" and "wrong" look the same)', () => {
		for (const unset of [undefined, null, '']) {
			expect(keyMatches('', unset)).toBe(false);
			expect(keyMatches(KEY, unset)).toBe(false);
			expect(keyMatches(undefined, unset)).toBe(false);
			expect(keyMatches(null, unset)).toBe(false);
		}
	});

	it('never matches a key shorter than the minimum, even when it is typed exactly (a short key is as good as none)', () => {
		const short = 'x'.repeat(MIN_KEY_CHARS - 1);
		expect(keyMatches(short, short)).toBe(false);
		expect(keyMatches('devkey', 'devkey')).toBe(false);
		const exact = 'x'.repeat(MIN_KEY_CHARS);
		expect(keyMatches(exact, exact)).toBe(true);
		expect(MIN_KEY_CHARS).toBe(16);
		expect(keyIsUsable(short)).toBe(false);
		expect(keyIsUsable(exact)).toBe(true);
		for (const nope of [undefined, null, 5, '']) expect(keyIsUsable(nope)).toBe(false);
	});

	it('treats a key that was not sent, or is not text, as wrong', () => {
		for (const sent of [null, undefined, 5, {}, [KEY]]) expect(keyMatches(sent, KEY)).toBe(false);
	});

	it('does not throw on keys of very different lengths or non-ASCII text', () => {
		expect(keyMatches('x'.repeat(100000), KEY)).toBe(false);
		expect(keyMatches(KEY, 'x'.repeat(100000))).toBe(false);
		expect(keyMatches('clé-ключ-鍵-clé-ключ-鍵', 'clé-ключ-鍵-clé-ключ-鍵')).toBe(true);
		expect(keyMatches('clé-ключ-鍵-clé-ключ-鍵', 'clé-ключ-鍵-clé-ключ-鑰')).toBe(false);
	});
});

describe('the summary', () => {
	const TODAY = '2026-11-14';
	const YESTERDAY = '2026-11-13';
	/** A day's stored counters made from pings, the way the server makes them. @param {object[]} pings */
	const dayOf = (pings) => pings.reduce((d, p) => applyPing(d, ok(p)), /** @type {any} */ (null));
	/** The good ping, n times over, with these changes. @param {number} n @param {object} [over] */
	const many = (n, over = {}) =>
		Array.from({ length: n }, () => ({ ...good(), first: false, ...over }));

	it('is all zeros and an empty, honest shape when nothing has been counted', () => {
		const s = buildSummary({ today: TODAY, days: {}, now: new Date('2026-11-14T20:00:00Z') });
		expect(s.installs).toBe(0);
		expect(s.since).toBeNull();
		expect(s.collecting).toBe(false);
		expect(s.today).toBe(TODAY);
		expect(s.through).toBe(YESTERDAY);
		expect(s.daily).toHaveLength(30);
		expect(s.daily[29].date).toBe(YESTERDAY); // the last COMPLETE day, never today
		expect(s.daily[0].date).toBe(shiftDate(YESTERDAY, -29));
		expect(s.daily.every((d) => d.pings === 0)).toBe(true);
		expect(s.latest7.pings).toBe(0);
		expect(s.latest7.used).toBe(0);
		expect(s.classes).toEqual({ k: K_THRESHOLD, shown: [], someHidden: false, full: false });
		expect(s.teachers).toEqual({ k: K_THRESHOLD, shown: [], someHidden: false, full: false });
		expect(s.generated).toBe('2026-11-14T20:00:00.000Z');
		expect(s.minDayPings).toBe(MIN_DAY_PINGS);
	});

	it('reads each stored day once, however many of its numbers the summary uses', () => {
		/** @type {Record<string, number>} */
		const reads = {};
		const stored = {
			[YESTERDAY]: dayOf(many(6)),
			[shiftDate(YESTERDAY, -3)]: dayOf(many(7)),
			[shiftDate(YESTERDAY, -20)]: dayOf(many(8, { asks: { ai: 2 } }))
		};
		const days = new Proxy(stored, {
			get(target, key, receiver) {
				if (typeof key === 'string') reads[key] = (reads[key] ?? 0) + 1;
				return Reflect.get(target, key, receiver);
			}
		});
		const s = buildSummary({ today: TODAY, days, now: new Date('2026-11-14T20:00:00Z') });
		expect(s.daily.at(-1)?.pings).toBe(6);
		expect(s.asks.last30.ai).toBe(29); // 6 + 7 from the first two days, 8 pings x 2 from the third
		expect(Object.keys(reads).length).toBeGreaterThan(0);
		expect(Math.max(...Object.values(reads))).toBe(1);
	});

	it('shows the daily series, the 7-day spread of every field, version adoption and Ask totals (complete days only)', () => {
		const days = {
			[YESTERDAY]: dayOf([
				...many(3),
				{ ...good(), first: false, band: '78', theme: 'dark', accent: 'teal', wallpaper: true },
				{ ...good(), first: false, band: '78', v: '2.1', lunch: 'late', notify: true }
			]),
			[shiftDate(TODAY, -6)]: dayOf([
				...many(4),
				{ ...good(), first: false, p0: true, ondevice: true, nav: 'side' }
			]),
			// Eight days before the last complete day: inside the 30-day series, outside the 7-day spread.
			[shiftDate(YESTERDAY, -7)]: dayOf([...many(5, { band: '78', asks: { none: 10 } })])
		};
		const s = buildSummary({
			today: TODAY,
			days,
			totals: { installs: 41, since: '2026-09-02' },
			enabled: true
		});
		expect(s.collecting).toBe(true);
		expect(s.installs).toBe(41);
		expect(s.since).toBe('2026-09-02');
		expect(s.daily.at(-1)).toEqual({ date: YESTERDAY, pings: 5 });
		expect(s.daily.find((d) => d.date === shiftDate(YESTERDAY, -7))?.pings).toBe(5);
		expect(Object.keys(s.daily[0]).sort()).toEqual(['date', 'pings']);

		const w = s.latest7;
		expect(w.days).toBe(7);
		expect(w.used).toBe(2);
		expect(w.pings).toBe(10); // not the 5 pings that are 8 days old
		expect(w.band).toEqual({ 912: 8, 78: 2 });
		expect(w.lunch).toEqual({ auto: 9, late: 1 });
		expect(w.p0).toEqual({ false: 9, true: 1 });
		expect(w.nav).toEqual({ top: 9, side: 1 });
		expect(w.theme).toEqual({ system: 9, dark: 1 });
		expect(w.accent).toEqual({ blue: 9, teal: 1 });
		expect(w.wallpaper).toEqual({ false: 9, true: 1 });
		expect(w.notify).toEqual({ false: 9, true: 1 });
		expect(w.ondevice).toEqual({ false: 9, true: 1 });
		expect(s.versions.latest7).toEqual({ 2.2: 9, 2.1: 1 });
		expect(s.versions.byDay).toHaveLength(14);
		expect(s.versions.byDay.at(-1)).toEqual({ date: YESTERDAY, v: { 2.2: 4, 2.1: 1 } });
		// Ask: 10 pings x (2 instant, 1 ai, 1 none) in the week; the older 5 pings each asked 10 "none" and nothing else.
		expect(s.asks.latest7).toEqual({ instant: 20, ai: 10, device: 0, offline: 0, none: 10 });
		expect(s.asks.last30).toEqual({ instant: 20, ai: 10, device: 0, offline: 0, none: 60 });
	});

	describe('today is never in it (so two reads around one ping cannot show that ping)', () => {
		const before = { [YESTERDAY]: dayOf(many(6)) };
		const strip = (/** @type {any} */ s) => JSON.stringify({ ...s, generated: '' });

		it('is exactly the same before and after a ping that arrives today, whatever it holds', () => {
			const ping = {
				v: '2.2',
				first: true,
				band: '78',
				lunch: 'late',
				p0: true,
				h24: true,
				nav: 'side',
				theme: 'dark',
				accent: 'purple',
				wallpaper: true,
				notify: true,
				ondevice: true,
				asks: { instant: 2, ai: 1, device: 0, offline: 0, none: 0 }
			};
			const withToday = { ...before, [TODAY]: dayOf([ping]) };
			// The install total has this ping in it too (its "first" counted it), and still nothing changes.
			const a = buildSummary({
				today: TODAY,
				days: before,
				totals: { installs: 10, since: '2026-11-01' }
			});
			const b = buildSummary({
				today: TODAY,
				days: withToday,
				totals: { installs: 11, since: '2026-11-01' }
			});
			expect(strip(b)).toBe(strip(a));
			expect(b.installs).toBe(10);
		});

		it('does the same for names: a ping that adds names today changes nothing the summary says about the days', () => {
			const a = buildSummary({ today: TODAY, days: before });
			const b = buildSummary({
				today: TODAY,
				days: { ...before, [TODAY]: dayOf(many(3)) }
			});
			expect(b.daily).toEqual(a.daily);
			expect(b.latest7).toEqual(a.latest7);
			expect(b.versions).toEqual(a.versions);
			expect(b.asks).toEqual(a.asks);
		});

		it('shows a day as soon as it is over', () => {
			const tomorrow = shiftDate(TODAY, 1);
			const s = buildSummary({ today: tomorrow, days: { [TODAY]: dayOf(many(7)) } });
			expect(s.through).toBe(TODAY);
			expect(s.daily.at(-1)).toEqual({ date: TODAY, pings: 7 });
		});
	});

	describe('a day with fewer than 5 devices', () => {
		it('shows its total, but none of its settings or Ask counts anywhere', () => {
			expect(MIN_DAY_PINGS).toBe(5);
			const quiet = dayOf([
				{ ...good(), band: '78', theme: 'dark', accent: 'purple', v: '2.9', asks: { ai: 7 } },
				{ ...good(), first: false, band: '78', theme: 'dark', accent: 'purple', v: '2.9' }
			]);
			const s = buildSummary({ today: TODAY, days: { [YESTERDAY]: quiet } });
			expect(s.daily.at(-1)).toEqual({ date: YESTERDAY, pings: 2 });
			expect(s.latest7.used).toBe(0);
			expect(s.latest7.pings).toBe(0);
			expect(s.latest7.band).toEqual({});
			expect(s.latest7.accent).toEqual({});
			expect(s.versions.latest7).toEqual({});
			expect(s.versions.byDay.at(-1)).toEqual({ date: YESTERDAY, v: {} });
			expect(s.asks.latest7).toEqual({ instant: 0, ai: 0, device: 0, offline: 0, none: 0 });
			expect(s.asks.last30).toEqual({ instant: 0, ai: 0, device: 0, offline: 0, none: 0 });
			expect(JSON.stringify(s)).not.toContain('2.9');
		});

		it('is included once it has 5, and a quiet day beside a busy one adds nothing to it', () => {
			const busy = dayOf(many(5, { band: '78' }));
			const quiet = dayOf(many(4, { band: '912', accent: 'orange' }));
			const s = buildSummary({
				today: TODAY,
				days: { [YESTERDAY]: busy, [shiftDate(YESTERDAY, -1)]: quiet }
			});
			expect(s.latest7.used).toBe(1);
			expect(s.latest7.band).toEqual({ 78: 5 });
			expect(s.latest7.accent).toEqual({ blue: 5 });
			expect(s.daily.at(-2)).toEqual({ date: shiftDate(YESTERDAY, -1), pings: 4 });
		});
	});

	it("takes today's installs off the install total, so only finished days are in it", () => {
		const days = { [TODAY]: dayOf([good(), good()]), [YESTERDAY]: dayOf(many(5)) };
		expect(
			buildSummary({ today: TODAY, days, totals: { installs: 12, since: '2026-11-01' } }).installs
		).toBe(10);
		// A total that failed to save never goes negative.
		expect(buildSummary({ today: TODAY, days, totals: { installs: 1 } }).installs).toBe(0);
	});

	it('ignores days past the 30 it shows, and tolerates damaged days', () => {
		const s = buildSummary({
			today: TODAY,
			days: {
				[shiftDate(TODAY, -40)]: dayOf([good()]),
				[YESTERDAY]: 'garbage',
				'2026-11-12': { pings: -5 }
			}
		});
		expect(s.latest7.pings).toBe(0);
		expect(s.daily.every((d) => d.pings === 0)).toBe(true);
	});

	describe('the 5-student rule', () => {
		const classes = {
			'ap chemistry': 9,
			'english 9': 5,
			band: 4,
			ceramics: 1,
			'secret club': 2,
			'algebra 1': 12
		};
		const teachers = { 'mr smith': 7, 'ms garcia': 4, 'coach lee': 1, 'mrs diaz': 5 };

		it('returns names with at least 5 students, biggest first, and only WHETHER others were left out', () => {
			const s = buildSummary({ today: TODAY, days: {}, classes, teachers });
			expect(s.classes.shown).toEqual([
				{ name: 'algebra 1', count: 12 },
				{ name: 'ap chemistry', count: 9 },
				{ name: 'english 9', count: 5 }
			]);
			expect(s.classes.someHidden).toBe(true);
			expect(s.classes).not.toHaveProperty('hidden'); // not even how many
			expect(s.teachers.shown).toEqual([
				{ name: 'mr smith', count: 7 },
				{ name: 'mrs diaz', count: 5 }
			]);
			expect(s.teachers.someHidden).toBe(true);
		});

		it('never lets a hidden name, or its count, appear anywhere in the summary', () => {
			const text = JSON.stringify(buildSummary({ today: TODAY, days: {}, classes, teachers }));
			for (const hidden of ['ceramics', 'secret club', 'ms garcia', 'coach lee'])
				expect(text).not.toContain(hidden);
			// 5 shows, 4 does not: the line is exactly "at least 5".
			expect(text).toContain('english 9');
			expect(text).not.toMatch(/"count":[1-4]\b/);
		});

		it('says nothing about how many names are hidden: one ping that adds names changes nothing there', () => {
			const a = buildSummary({ today: TODAY, days: {}, classes: { 'ap chemistry': 9, band: 1 } });
			const b = buildSummary({
				today: TODAY,
				days: {},
				classes: { 'ap chemistry': 9, band: 1, ceramics: 1, 'algebra 2': 2 }
			});
			expect(b.classes).toEqual(a.classes);
		});

		it('says when a map is full, so the dashboard can say names are being replaced', () => {
			const full = Object.fromEntries(
				Array.from({ length: MAX_DISTINCT_NAMES }, (_, i) => ['c' + i, 1])
			);
			expect(buildSummary({ today: TODAY, days: {}, classes: full }).classes.full).toBe(true);
			expect(buildSummary({ today: TODAY, days: {}, classes: { a1: 1 } }).classes.full).toBe(false);
		});

		it('uses a different threshold only when asked', () => {
			expect(topNames({ a1: 2, b1: 3 }, 3)).toEqual({
				shown: [{ name: 'b1', count: 3 }],
				someHidden: true,
				full: false
			});
			expect(topNames({ a1: 4 }).shown).toEqual([]);
			expect(topNames({ a1: 5 }).shown).toHaveLength(1);
		});

		it('breaks ties by name, drops damaged entries and copes with nothing', () => {
			expect(topNames({ zed: 5, abe: 5, junk: 'x', neg: -9 }).shown.map((n) => n.name)).toEqual([
				'abe',
				'zed'
			]);
			expect(topNames(undefined)).toEqual({ shown: [], someHidden: false, full: false });
			expect(topNames(null)).toEqual({ shown: [], someHidden: false, full: false });
		});
	});

	it('has no way to name a phone: only counters, dates, and the opted-in names', () => {
		const days = { [YESTERDAY]: dayOf(many(6)) };
		const s = buildSummary({ today: TODAY, days, classes: { 'algebra 1': 6 } });
		expect(Object.keys(s).sort()).toEqual(
			[
				'asks',
				'classes',
				'collecting',
				'daily',
				'generated',
				'installs',
				'latest7',
				'minDayPings',
				'retentionDays',
				'since',
				'teachers',
				'through',
				'today',
				'versions'
			].sort()
		);
		expect(s.retentionDays).toBe(400);
	});
});

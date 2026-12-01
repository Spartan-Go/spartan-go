/**
 * The pure parts of the countdown's change animation: which glyphs change between two values (the only ones
 * that move), the spring, the timing plan and the tracks of each glyph. The DOM side (src/lib/clock/clock-roll.js) is
 * checked frame by frame in a real browser; what has to hold whatever the browser does is here.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { glyphCells, glyphDiff, hasGlyphChange } from './clock-glyphs.js';
import {
	rollPlan,
	glyphTracks,
	faceTracks,
	BEATS,
	MELT,
	meltFilter,
	FALL,
	STRETCH
} from './clock-motion.js';

const read = (/** @type {string} */ rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

/** What changes between two countdown values, by slot key. @param {[string, string]} a @param {[string, string]} b */
const diff = (a, b) => glyphDiff(glyphCells(...a), glyphCells(...b));

describe('which glyphs change', () => {
	it('"9 min" to "10 min": the units digit changes, a tens digit arrives, the rest stays still', () => {
		expect(diff(['9', 'min'], ['10', 'min'])).toEqual({
			same: ['sep', 't0', 't1', 't2'],
			changed: ['m0'],
			entering: ['m1'],
			leaving: []
		});
	});
	it('"10 min" to "9 min": the tens digit leaves, the units digit changes', () => {
		expect(diff(['10', 'min'], ['9', 'min'])).toEqual({
			same: ['sep', 't0', 't1', 't2'],
			changed: ['m0'],
			entering: [],
			leaving: ['m1']
		});
	});
	it('"59 min" to "1h 05m": every character changes (a new form) and only the gap stays', () => {
		const d = diff(['59', 'min'], ['1h', '05m']);
		expect(d.changed).toEqual(['m1', 'm0', 't0', 't1', 't2']);
		expect(d.same).toEqual(['sep']);
		expect(d.entering).toEqual([]);
		expect(d.leaving).toEqual([]);
	});
	it('"1d 16h" to "1d 15h": only the one hour digit moves', () => {
		expect(diff(['1d', '16h'], ['1d', '15h'])).toEqual({
			same: ['m1', 'm0', 'sep', 't0', 't2'],
			changed: ['t1'],
			entering: [],
			leaving: []
		});
	});
	it('"20 min" to "19 min": two digits change, left to right, and "min" does not', () => {
		const d = diff(['20', 'min'], ['19', 'min']);
		expect(d.changed).toEqual(['m1', 'm0']);
		expect(d.same).toEqual(['sep', 't0', 't1', 't2']);
	});
	it('the same value twice changes nothing', () => {
		for (const v of [
			['12', 'min'],
			['1h', '05m'],
			['1d', '16h'],
			['', '']
		]) {
			const d = diff(/** @type {[string, string]} */ (v), /** @type {[string, string]} */ (v));
			expect(hasGlyphChange(d)).toBe(false);
			expect(d.changed.length + d.entering.length + d.leaving.length).toBe(0);
		}
	});
	it('empty: everything arrives from nothing, everything leaves to nothing, nothing to nothing is nothing', () => {
		const from = diff(['', ''], ['9', 'min']);
		expect(from.entering).toEqual(['m0', 'sep', 't0', 't1', 't2']);
		expect(from.same).toEqual([]);
		const to = diff(['9', 'min'], ['', '']);
		expect(to.leaving).toEqual(['m0', 'sep', 't0', 't1', 't2']);
		expect(hasGlyphChange(diff(['', ''], ['', '']))).toBe(false);
	});
	it('a change is any slot that changes, enters or leaves, and nothing else', () => {
		// each kind alone must count: an animation for "leaving" only (10 -> 9 with the units unchanged) must still play
		expect(hasGlyphChange({ same: ['a'], changed: ['b'], entering: [], leaving: [] })).toBe(true);
		expect(hasGlyphChange({ same: ['a'], changed: [], entering: ['b'], leaving: [] })).toBe(true);
		expect(hasGlyphChange({ same: ['a'], changed: [], entering: [], leaving: ['b'] })).toBe(true);
		expect(hasGlyphChange({ same: ['a'], changed: [], entering: [], leaving: [] })).toBe(false);
		const d = diff(['10', 'min'], ['0', 'min']);
		expect(d.leaving).toEqual(['m1']);
		expect(d.changed).toEqual([]);
		expect(hasGlyphChange(d)).toBe(true);
	});
	it('a one-second change inside a minute never gets here (the text is the same), and the lists partition the cells', () => {
		const pairs = /** @type {[[string, string], [string, string]][]} */ ([
			[
				['9', 'min'],
				['10', 'min']
			],
			[
				['59', 'min'],
				['1h', '05m']
			],
			[
				['1d', '16h'],
				['1d', '15h']
			],
			[
				['12h', '30m'],
				['9', 'min']
			],
			[
				['', ''],
				['1', 'min']
			]
		]);
		for (const [a, b] of pairs) {
			const prev = glyphCells(...a);
			const next = glyphCells(...b);
			const d = glyphDiff(prev, next);
			// Every cell of the new value is in exactly one of same / changed / entering; every cell of the old one in same / changed / leaving.
			expect([...d.same, ...d.changed, ...d.entering].sort()).toEqual(
				next.map((c) => c.key).sort()
			);
			expect([...d.same, ...d.changed, ...d.leaving].sort()).toEqual(prev.map((c) => c.key).sort());
		}
	});
});

describe('the design system motion rule', () => {
	// anti-slop.md: "--ease or --ease-spring, 0.12 to 0.35s", no bouncy animation, no highlight but the edge and the
	// specular pair. The clock's change animation was longer and had a spring with an overshoot and a sweeping
	// sheen; these pin it inside the rule.
	const css = read('../../app.css');
	it('one glyph rolls in at most 0.35 s, and the token and the plan agree', () => {
		const m = css.match(/--clock-roll-ms:\s*(\d+)ms;/);
		expect(m).not.toBeNull();
		const ms = Number(m?.[1]);
		expect(ms).toBeGreaterThanOrEqual(120);
		expect(ms).toBeLessThanOrEqual(350);
		expect(rollPlan({ count: 1, reduced: false }).dur).toBe(ms);
	});
	it('has no easing of its own (no linear() spring, no sheen) in the clock CSS', () => {
		expect(css).not.toMatch(/--ease-roll/);
		expect(css).not.toMatch(/--sheen|--clock-sheen/);
		expect(css).not.toMatch(/linear\(\s*0\s*,/);
	});
	it('falls (a countdown), and ink digits are the only ones that stretch', () => {
		expect(FALL).toBe(1);
		expect(STRETCH).toBeGreaterThan(1);
		expect(STRETCH).toBeLessThan(1.2);
	});
});

describe('the plan', () => {
	it('one glyph: the roll, the lag, nothing else; stays inside the budget', () => {
		const p = rollPlan({ count: 1, reduced: false });
		expect(p.delays).toEqual([0]);
		expect(p.total).toBe(p.dur + p.lag);
		expect(p.total).toBeLessThanOrEqual(450);
		expect(p.total).toBeGreaterThanOrEqual(350);
	});
	it('many glyphs ripple left to right but the whole change never runs past the budget', () => {
		for (const n of [2, 3, 5, 6, 10, 21]) {
			const p = rollPlan({ count: n, reduced: false });
			expect(p.delays.length).toBe(n);
			expect([...p.delays].sort((a, b) => a - b)).toEqual(p.delays);
			expect(p.total).toBeLessThanOrEqual(450);
			expect(p.total).toBe(p.dur + p.lag + p.delays[n - 1]);
		}
	});
	it('a group has no ripple: stagger 0 puts every glyph at the same start', () => {
		expect(rollPlan({ count: 5, reduced: false, stagger: 0 }).delays).toEqual([0, 0, 0, 0, 0]);
	});
	it('nothing to do is zero time', () => {
		expect(rollPlan({ count: 0, reduced: false }).total).toBe(0);
		expect(rollPlan({ count: 0, reduced: true }).total).toBe(0);
	});
	it('reduced motion is a 150 ms cross-fade, no lag, no stagger', () => {
		const p = rollPlan({ count: 4, reduced: true });
		expect(p).toMatchObject({ dur: 150, lag: 0, stagger: 0, total: 150, delays: [0, 0, 0, 0] });
	});
});

/** @param {Partial<Parameters<typeof glyphTracks>[0]>} o */
const tracks = (o) =>
	glyphTracks({
		role: 'in',
		glass: false,
		goo: false,
		reduced: false,
		dir: 1,
		dur: 350,
		delay: 0,
		travel: '0.5em',
		blur: 3,
		stretch: 1.1,
		...o
	});
/** The CSS properties a list of tracks animates. @param {ReturnType<typeof tracks>} ts */
const props = (ts) =>
	[
		...new Set(
			ts.flatMap((t) =>
				t.frames.flatMap((f) =>
					Object.keys(f).filter((k) => !['offset', 'easing', 'composite'].includes(k))
				)
			)
		)
	].sort();

describe('the tracks of a glyph', () => {
	it('ink digits move with translate, scale and opacity (compositor properties), and blur only when given a blur', () => {
		for (const role of /** @type {const} */ (['in', 'out'])) {
			expect(props(tracks({ role, blur: 0 }))).toEqual(['opacity', 'scale', 'translate']);
			expect(props(tracks({ role, blur: 3 }))).toEqual(['filter', 'opacity', 'scale', 'translate']);
		}
		expect(tracks({ role: 'slot' })).toEqual([]); // no melt on ink
	});
	it('glass digits move custom properties (so the photo can be held still), are not stretched and have no sheen', () => {
		const ins = props(tracks({ role: 'in', glass: true, goo: true, blur: 8, stretch: 1 }));
		expect(ins).toContain('--gy');
		expect(ins).not.toContain('translate');
		expect(ins).not.toContain('scale'); // scaling the glyph's box would move the photo painted by it
		expect(ins.some((k) => k.startsWith('--') && k !== '--gy')).toBe(false); // no sheen, nothing but the roll
		expect(
			props(tracks({ role: 'out', glass: true, goo: true, blur: 8, stretch: 1 }))
		).not.toContain('scale');
	});
	it('the melt filter exists on the slot only for glass with the filter available', () => {
		expect(tracks({ role: 'slot', glass: true, goo: true })).toHaveLength(1);
		expect(tracks({ role: 'slot', glass: true, goo: false })).toEqual([]);
		expect(tracks({ role: 'slot', glass: false, goo: true })).toEqual([]);
		const [m] = tracks({ role: 'slot', glass: true, goo: true });
		expect(m.frames.every((f) => f.filter === `url(#${MELT.id})`)).toBe(true);
		// Over before the glyph has settled, so the one-pixel difference in edge crispness is lost in the motion.
		expect(m.dur).toBeLessThan(350 * 0.7);
		expect(m.fill).toBe('backwards');
	});
	it('every roll uses the design system easings by name, never one of its own', () => {
		for (const o of [{ glass: false }, { glass: true, goo: true }, { glass: true, goo: false }])
			for (const role of /** @type {const} */ (['in', 'out', 'slot']))
				for (const t of tracks({ role, ...o }))
					expect(['spring', 'ease', 'steady']).toContain(t.ease);
		const roll = tracks({ role: 'in' }).find((t) => t.frames.some((f) => 'translate' in f));
		expect(roll?.ease).toBe('spring');
	});
	it('nothing can be left stuck: incoming tracks end at rest and revert (backwards fill), outgoing end at opacity 0 and hold', () => {
		for (const o of [{ glass: false }, { glass: true, goo: true }, { glass: true, goo: false }]) {
			const ins = tracks({ role: 'in', ...o, blur: 6 });
			expect(ins.every((t) => t.fill === 'backwards')).toBe(true);
			const op = ins.find((t) => t.frames.some((f) => 'opacity' in f));
			expect(op?.frames.at(-1)?.opacity).toBe(1);
			expect(op?.frames[0].opacity).toBe(0); // not there at the first frame
			const outs = tracks({ role: 'out', ...o, blur: 6 });
			expect(outs.every((t) => t.fill === 'both')).toBe(true);
			const oo = outs.find((t) => t.frames.some((f) => 'opacity' in f));
			expect(oo?.frames.at(-1)?.opacity).toBe(0);
			expect(oo?.frames[0].opacity).toBe(1);
		}
	});
	it('every track of one glyph ends inside the roll (plus the delay)', () => {
		for (const role of /** @type {const} */ (['in', 'out', 'slot'])) {
			for (const t of tracks({ role, glass: true, goo: true, blur: 8, stretch: 1, delay: 100 }))
				expect(t.delay + t.dur).toBeLessThanOrEqual(100 + 350 + 1e-6);
		}
		expect(BEATS.meltEnd).toBeLessThan(1);
	});
	it('the roll runs in the direction asked: a falling glyph arrives from above and leaves downward', () => {
		const into = tracks({ role: 'in', dir: 1 }).find((t) => t.frames.some((f) => 'translate' in f));
		const away = tracks({ role: 'out', dir: 1 }).find((t) =>
			t.frames.some((f) => 'translate' in f)
		);
		expect(into?.frames[0].translate).toBe('0 calc(-1 * 0.5em)');
		expect(away?.frames[1].translate).toBe('0 calc(1 * 0.5em)');
		const up = tracks({ role: 'in', dir: -1 }).find((t) => t.frames.some((f) => 'translate' in f));
		expect(up?.frames[0].translate).toBe('0 calc(1 * 0.5em)');
	});
	it('reduced motion: one opacity cross-fade per glyph, no movement, no filter, nothing on the slot', () => {
		for (const role of /** @type {const} */ (['in', 'out'])) {
			const ts = tracks({
				role,
				glass: true,
				goo: true,
				reduced: true,
				dur: 150,
				stretch: 1,
				blur: 8
			});
			expect(ts).toHaveLength(1);
			expect(props(ts)).toEqual(['opacity']);
			expect(ts[0].dur).toBe(150);
		}
		expect(tracks({ role: 'slot', glass: true, goo: true, reduced: true })).toEqual([]);
	});
	it('the melt filter markup has the id the tracks refer to and a steep alpha line', () => {
		const m = meltFilter();
		expect(m).toContain(`id="${MELT.id}"`);
		expect(m).toContain(`${MELT.slope} -${MELT.offset}"`);
		expect(MELT.offset / MELT.slope).toBeLessThan(0.5); // the line crosses zero below half alpha: blobs swell a little, never vanish
	});
});

describe('the old face of the clock, when the frame changes', () => {
	it('fades and sinks away as one, ending invisible and held there until it is removed', () => {
		const ts = faceTracks({ reduced: false, dir: 1, dur: 350, travel: '0.18em', blur: 3 });
		expect(props(ts)).toEqual(['filter', 'opacity', 'translate']);
		expect(ts.every((t) => t.fill === 'both' && t.delay === 0)).toBe(true);
		const op = ts.find((t) => t.frames.some((f) => 'opacity' in f));
		expect(op?.frames.at(-1)?.opacity).toBe(0);
		expect(ts.find((t) => t.frames.some((f) => 'translate' in f))?.frames[1].translate).toBe(
			'0 calc(1 * 0.18em)'
		);
	});
	it('reduced motion: only the fade, in the short time', () => {
		const ts = faceTracks({ reduced: true, dir: 1, dur: 150, travel: '0.18em', blur: 3 });
		expect(props(ts)).toEqual(['opacity']);
		expect(ts[0].dur).toBe(150);
	});
});

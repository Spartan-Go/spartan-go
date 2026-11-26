/**
 * A code from outside (a share link, or the code a student brings from the old address) is a string of text anybody can
 * write. A choice in it that is not one the app offers is dropped, and the default stays. Before this, a code with a grade
 * that does not exist was saved as it came, and every later visit to Home failed to draw (there is no schedule for that
 * grade: "Cannot read properties of undefined (reading 'REGULAR')"). Both ways in are covered: importShared and importMoved.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { ACCENTS } from '#lib/schedule/data.js';

/** In-memory localStorage. @param {Record<string, string>} [seed] */
function memoryStorage(seed = {}) {
	const m = new Map(Object.entries(seed));
	return {
		/** @param {string} k */ getItem: (k) => m.get(k) ?? null,
		/** @param {string} k @param {string} v */ setItem: (k, v) => void m.set(k, String(v)),
		/** @param {string} k */ removeItem: (k) => void m.delete(k),
		/** @param {string} k */ peek: (k) => JSON.parse(m.get(k) ?? 'null')
	};
}

/** A cold start with this storage. */
async function boot() {
	vi.resetModules();
	const store = memoryStorage();
	vi.stubGlobal('localStorage', store);
	return { ...(await import('./settings.svelte.js')), store };
}

afterEach(() => vi.unstubAllGlobals());

/** The code the way the app makes it (the format of buildShareLink and of the bridge). @param {unknown} payload */
const codeOf = (payload) => btoa(unescape(encodeURIComponent(JSON.stringify(payload))));

/** The two ways in: what it is called, and the function of settings.svelte.js. @type {[string, string][]} */
const WAYS = [
	['a share link', 'importShared'],
	['a moved code', 'importMoved']
];

const BAD = [
	['an unknown word', 'nonsense'],
	['an object', { a: 1 }],
	['a list holding a good value', ['highSchool']],
	['a number', 7],
	['null', null],
	['true', true],
	['an empty text', ''],
	['a good value with a different case', 'HighSchool']
];

for (const [way, name] of WAYS) {
	describe(`${way}: a choice the app does not offer`, () => {
		for (const [what, value] of BAD) {
			it(`${what} for any choice is dropped, the default stays, and the rest of the code still applies`, async () => {
				const b = await boot();
				/** @type {any} */
				const mod = b;
				mod[name](
					codeOf({
						s: {
							grade: value,
							appearance: value,
							lunchSlot: value,
							nav: value,
							accent: value,
							notifyMin: value,
							h24: true
						},
						n: { PERIOD_1: 'Spanish 3' }
					})
				);
				expect(b.settings.grade).toBe('highSchool');
				expect(b.settings.appearance).toBe('system');
				expect(b.settings.lunchSlot).toBe('auto');
				expect(b.settings.nav).toBe('top');
				expect(b.settings.accent).toBe('blue');
				expect(b.settings.notifyMin).toBe('5');
				// what is saved is what the next visit reads
				const saved = b.store.peek('spartan.settings');
				for (const k of ['grade', 'appearance', 'lunchSlot', 'nav', 'accent', 'notifyMin'])
					expect(saved[k], k).toBe(/** @type {any} */ (b.settings)[k]);
				// the rest of the code is not lost with the bad choices
				expect(b.settings.h24).toBe(true);
				expect(b.customNames).toEqual({ PERIOD_1: 'Spanish 3' });
			});
		}

		it('every choice the app offers comes over as it is', async () => {
			const choices = {
				grade: ['highSchool', 'middleSchool'],
				appearance: ['light', 'dark', 'system'],
				lunchSlot: ['auto', 'early', 'late'],
				nav: ['top', 'side'],
				accent: Object.keys(ACCENTS),
				notifyMin: ['2', '5', '10']
			};
			for (const [k, values] of Object.entries(choices)) {
				for (const v of values) {
					const b = await boot();
					/** @type {any} */ (b)[name](codeOf({ s: { [k]: v }, n: { PERIOD_1: 'A' } }));
					expect(/** @type {any} */ (b.settings)[k], `${k}=${v}`).toBe(v);
				}
			}
		});

		it('a reminder lead that arrives as a number (5 for "5") is kept as it came, as it always was', async () => {
			const b = await boot();
			/** @type {any} */ (b)[name](codeOf({ s: { notifyMin: 10 }, n: { PERIOD_1: 'A' } }));
			expect(/** @type {any} */ (b.settings).notifyMin).toBe(10);
			const c = await boot();
			/** @type {any} */ (c)[name](codeOf({ s: { notifyMin: 99 }, n: { PERIOD_1: 'A' } }));
			expect(c.settings.notifyMin).toBe('5'); // not one of the leads the app offers
		});

		it('a grade that does not exist can no longer break Home: the schedule still draws on the next visit', async () => {
			const b = await boot();
			/** @type {any} */ (b)[name](codeOf({ s: { grade: { x: 1 } }, n: { PERIOD_1: 'A' } }));
			// the next visit: a cold start that reads what was saved
			const seed = b.store.peek('spartan.settings');
			vi.resetModules();
			vi.stubGlobal('localStorage', memoryStorage({ 'spartan.settings': JSON.stringify(seed) }));
			const engine = await import('#lib/schedule/engine.js');
			expect(() => engine.buildPeriods(2026, 11, 9)).not.toThrow();
			expect(engine.buildPeriods(2026, 11, 9).periods.length).toBeGreaterThan(0);
		});
	});
}

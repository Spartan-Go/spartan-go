// One-off parity proof against the frozen pre-SvelteKit file. Not part of the
// normal suite (it needs the legacy copy); run with:
//   LEGACY_HTML=/path/to/old/index.html npx vitest run parity
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';
import { buildPeriods, scheduleTypeFor } from '#lib/schedule/engine.js';
import { settings } from '#lib/state/settings.svelte.js';
import { addDays } from '#lib/schedule/time.js';

const LEGACY = process.env.LEGACY_HTML;

function legacyEngine() {
	const html = fs.readFileSync(/** @type {string} */ (LEGACY), 'utf8');
	const js = html.slice(html.indexOf('<script>\n"use strict";') + 8, html.lastIndexOf('</script>'));
	// Everything up to the DOM wiring is pure engine; stub the few browser globals it touches.
	const engine = js.slice(0, js.indexOf('/* ===== 13. WIRING'));
	const ctx = {
		localStorage: { getItem: () => null, setItem() {} },
		document: { documentElement: {}, getElementById: () => null, querySelector: () => null },
		window: {},
		getComputedStyle: () => ({ getPropertyValue: () => '' }),
		Intl,
		Date,
		Math,
		JSON,
		console
	};
	vm.createContext(ctx);
	vm.runInContext(
		engine +
			'\n;this.__e={buildPeriods,scheduleTypeFor,setS:(o)=>Object.assign(settings,o),nextDayOff,schoolDaysUntil,nextSchoolDay};',
		ctx
	);
	return /** @type {any} */ (ctx).__e;
}

describe.skipIf(!LEGACY)('parity with the pre-SvelteKit engine', () => {
	it('produces identical periods for every day of 2026-27, every settings combination', () => {
		const L = legacyEngine();
		let days = 0,
			combos = 0;
		for (const grade of /** @type {const} */ (['highSchool', 'middleSchool']))
			for (const lunchSlot of /** @type {const} */ (['auto', 'early', 'late']))
				for (const showP0 of [false, true]) {
					combos++;
					Object.assign(settings, { grade, lunchSlot, showP0 });
					L.setS({ grade, lunchSlot, showP0 });
					for (let i = 0; i < 400; i++) {
						const { y, m, d } = addDays({ y: 2026, m: 8, d: 1 }, i);
						expect(scheduleTypeFor(y, m, d), `type ${m}/${d}/${y}`).toBe(
							L.scheduleTypeFor(y, m, d)
						);
						expect(
							JSON.stringify(buildPeriods(y, m, d)),
							`periods ${m}/${d}/${y} ${grade} ${lunchSlot} p0=${showP0}`
						).toBe(JSON.stringify(L.buildPeriods(y, m, d)));
						days++;
					}
				}
		console.log(`  parity: ${days} day-checks across ${combos} settings combinations`);
	});
});

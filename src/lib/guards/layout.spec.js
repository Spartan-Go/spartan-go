/**
 * The desktop layout, as the stylesheets say it (src/app.css, the Home stage, the Calendar, Settings). Nothing here
 * runs a browser: it reads the files that decide the layout, so a width tier, a container threshold or a phone gate
 * that goes missing fails here. The proof as drawn, at 1280x720 to 2560x1440 in both navs, with and without a wallpaper,
 * and at the phone sizes, is scripts/layout-smoke.mjs.
 *
 *   - WIDTH TIERS: one token, --page-max, steps 1240 / 1400 (1680) / 1560 (2200); in side-nav mode the cap is on the
 *     content box, after the sidebar's offset, and the nav band ends where the page begins.
 *   - ONE NUMERAL CAP: the countdown's token and CLOCK_MAX_PX are one number.
 *   - THE TYPE STEP: the desktop column (15 / 15 / 13 / 12) and, from 1680, one rung up (17 / 16 / 15 / 13) through the
 *     same role tokens; the body, the inputs and the hero take the roles.
 *   - CONTAINERS: every layout switch reads the width the page (or the stage) is given, never the window's, at a
 *     documented width.
 *   - THE PHONE: everything added is behind a width or a container a phone never reaches, or a fine pointer.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CLOCK_MAX_PX } from '../clock/clock-style.js';

const root = path.resolve(import.meta.dirname, '../../..');
const read = (/** @type {string} */ rel) => readFileSync(path.join(root, rel), 'utf8');
const noComments = (/** @type {string} */ t) => t.replace(/\/\*[\s\S]*?\*\//g, '');
/** The text of a Svelte file's <style>. @param {string} rel */
const styleOf = (rel) => {
	const m = read(rel).match(/<style>([\s\S]*)<\/style>/);
	if (!m) throw new Error('no <style> in ' + rel);
	return m[1];
};

/** @typedef {{ at: string[], sel: string, body: string }} Block */
/**
 * Every rule with the at-rules (@media, @supports, @container) it sits in, outermost first.
 * @param {string} text @param {string[]} [at] @returns {Block[]}
 */
function blocks(text, at = []) {
	/** @type {Block[]} */
	const out = [];
	let i = 0;
	while (i < text.length) {
		const open = text.indexOf('{', i);
		if (open < 0) break;
		const prelude = text.slice(i, open).trim();
		let depth = 1;
		let j = open + 1;
		while (j < text.length && depth) {
			if (text[j] === '{') depth++;
			else if (text[j] === '}') depth--;
			j++;
		}
		const body = text.slice(open + 1, j - 1);
		if (/^@(media|supports|container)\b/.test(prelude))
			out.push(...blocks(body, [...at, prelude.replace(/\s+/g, ' ')]));
		else if (!prelude.startsWith('@')) out.push({ at, sel: prelude.replace(/\s+/g, ' '), body });
		i = j;
	}
	return out;
}
/** @param {string} body @returns {Map<string, string>} */
function decls(body) {
	/** @type {Map<string, string>} */
	const m = new Map();
	let depth = 0;
	let cur = '';
	/** @type {string[]} */
	const parts = [];
	for (const c of body) {
		if (c === '(') depth++;
		if (c === ')') depth--;
		if (c === ';' && !depth) {
			parts.push(cur);
			cur = '';
		} else cur += c;
	}
	parts.push(cur);
	for (const p of parts) {
		const k = p.indexOf(':');
		if (k > 0)
			m.set(
				p.slice(0, k).trim(),
				p
					.slice(k + 1)
					.trim()
					.replace(/\s+/g, ' ')
			);
	}
	return m;
}
/**
 * The merged declarations of every rule whose selector is `sel` (alone or in a list) in exactly this at-rule stack.
 * @param {Block[]} all @param {string} sel @param {string[]} [at]
 */
function rule(all, sel, at = []) {
	/** @type {Map<string, string>} */
	const m = new Map();
	for (const b of all)
		if (
			b.at.join(' | ') === at.join(' | ') &&
			b.sel
				.split(/,(?![^(]*\))/)
				.map((x) => x.trim())
				.includes(sel)
		)
			for (const [k, v] of decls(b.body)) m.set(k, v);
	return m;
}

const appCss = noComments(read('src/app.css'));
const app = blocks(appCss);
const DESKTOP = '@media (min-width: 861px) and (pointer: fine)';
const BIG = '@media (min-width: 1680px) and (pointer: fine)';

const stage = blocks(noComments(styleOf('src/lib/components/Stage.svelte')));
const home = blocks(noComments(styleOf('src/routes/+page.svelte')));
const cal = blocks(noComments(styleOf('src/routes/calendar/+page.svelte')));
const settings = blocks(noComments(styleOf('src/routes/settings/+page.svelte')));

/**
 * A length token's value in px, resolved through other tokens of the :root block.
 * @param {string} v @param {Map<string,string>} root @returns {number}
 */
function px(v, root) {
	/** @type {string} */
	const r = v.replace(/var\((--[\w-]+)\)/g, (_, n) => String(px(root.get(n) ?? '', root)));
	return Function(
		`"use strict"; return (${r.replace(/calc\(/g, '(').replace(/(\d+(?:\.\d+)?)px/g, '$1')});`
	)();
}
const rootTokens = rule(app, ':root');

// =====================================================================================================================
describe('width tiers: the content box steps up on a big window, on one token', () => {
	it('--page-max is 1240, then 1400 from 1680px, then 1560 from 2200px, and nothing else decides the box', () => {
		expect(rootTokens.get('--page-max')).toMatch(/^1240px/);
		expect(rule(app, ':root', ['@media (min-width: 1680px)']).get('--page-max')).toBe('1400px');
		expect(rule(app, ':root', ['@media (min-width: 2200px)']).get('--page-max')).toBe('1560px');
		// the capsule, <main> and the side-nav page read the same token
		expect(rule(app, '.site-header').get('max-width')).toBe('var(--page-max)');
		expect(rule(app, 'main').get('width')).toContain('var(--page-max)');
		expect(
			rule(app, "[data-nav='side'] main:not(.bare) > .page", ['@media (min-width: 861px)']).get(
				'max-width'
			)
		).toBe('var(--page-max)');
	});

	it('is declared after the base token, so the tier wins', () => {
		const base = appCss.indexOf('--page-max: 1240px');
		expect(base).toBeGreaterThan(0);
		expect(appCss.indexOf('@media (min-width: 1680px) {')).toBeGreaterThan(base);
		expect(appCss.indexOf('@media (min-width: 2200px) {')).toBeGreaterThan(base);
	});

	it('in side-nav mode the cap is on the content box: <main> is the window less the sidebar, the page is centred in it', () => {
		const at = ['@media (min-width: 861px)'];
		const m = rule(app, "[data-nav='side'] main:not(.bare)", at);
		expect(m.get('width')).toBe('auto');
		expect(m.get('margin')).toBe('0');
		expect(m.get('padding-left')).toBe('var(--side-content)');
		expect(m.get('padding-right')).toBe('max(var(--gutter), env(safe-area-inset-right, 0px))');
		const p = rule(app, "[data-nav='side'] main:not(.bare) > .page", at);
		expect(p.get('max-width')).toBe('var(--page-max)');
		expect(p.get('margin-inline')).toBe('auto');
		// the Ask pill and the toast are centred on that same free area, so they stay on the page's middle
		const fab = rule(app, "[data-nav='side'] .ask-fab", at);
		expect(fab.get('left')).toBe('var(--side-content)');
		expect(fab.get('right')).toBe('var(--gutter)');
		// the owner's /admin page keeps its own box
		expect(rule(app, 'main.bare').get('padding-left')).toContain('var(--gutter)');
	});

	it('the nav band ends where the page begins, so it never blurs the first letters of a page', () => {
		// only where a sidebar exists: /admin (main.bare) draws its own bar, so its band stays the top strip
		const band = rule(app, "[data-nav='side']:not(:has(main.bare)) .nav-band", [
			'@media (min-width: 861px)'
		]);
		expect(band.get('width')).toBe('var(--side-content)');
		// and the page starts at --side-content: the same token
		expect(
			rule(app, "[data-nav='side'] main:not(.bare)", ['@media (min-width: 861px)']).get(
				'padding-left'
			)
		).toBe(band.get('width'));
	});

	it('the sidebar is 200px at 900px and under, as the system says, and 220px above', () => {
		expect(rootTokens.get('--side-w')).toBe('220px');
		expect(rule(app, ':root', ['@media (max-width: 900px)']).get('--side-w')).toBe('200px');
	});

	it('a page is the size container every layout switch reads', () => {
		const p = rule(app, '.page');
		expect(p.get('container-type')).toBe('inline-size');
		expect(p.get('container-name')).toBe('page');
		// containment makes a page the containing block of a fixed box, and /admin's bar is one: it is not a container
		expect(rule(app, 'main.bare > .page').get('container-type')).toBe('normal');
		const admin = styleOf('src/routes/admin/+page.svelte');
		expect(admin).toMatch(/\.adm-bar \{[^}]*position: fixed/);
		expect(admin).not.toMatch(/@container/);
	});
});

// =====================================================================================================================
describe('one numeral cap: the countdown token and CLOCK_MAX_PX are one number', () => {
	/** @param {string | undefined} v */
	const clamp = (v) => {
		const m = /^clamp\((\d+)px, ([\d.]+)vw, (\d+)px\)$/.exec(v ?? '');
		return m ? { min: Number(m[1]), vw: Number(m[2]), max: Number(m[3]) } : null;
	};
	it('the biggest cap of --font-size-clock is CLOCK_MAX_PX, and it is reached from 1680px', () => {
		const base = clamp(rootTokens.get('--font-size-clock'));
		const big = clamp(rule(app, ':root', ['@media (min-width: 1680px)']).get('--font-size-clock'));
		expect(base && big, 'both clamp() tokens parse').toBeTruthy();
		expect(big?.max).toBe(CLOCK_MAX_PX);
		expect(base?.max).toBeLessThan(CLOCK_MAX_PX);
		expect(big?.vw).toBe(base?.vw);
		expect(big?.min).toBe(base?.min);
		// 11vw of 1680 is 184: the cap is what the numerals are from 1680 on
		expect(((big?.vw ?? 0) / 100) * 1680).toBeGreaterThan(CLOCK_MAX_PX);
	});
	it('the pair is commented on both sides', () => {
		expect(read('src/lib/clock/clock-style.js')).toMatch(/--font-size-clock[^]*src\/app\.css/);
		expect(read('src/app.css')).toMatch(/CLOCK_MAX_PX in src\/lib\/clock\/clock-style\.js/);
	});
	it('a photo and the flat ground have the same cap at every width: min(what the column fits, the token)', () => {
		// the plate's numerals are the token too, or what the capsule's column holds if less, with no desktop-only rule
		expect(rule(app, ".stage-clock[data-clock-style='plate']").get('font-size')).toBe(
			'min(var(--font-size-clock), var(--clock-fit-plate, var(--font-size-clock)))'
		);
		expect(
			app.filter((b) => b.sel.includes("data-clock-style='plate']") && b.body.includes('font-size'))
				.length
		).toBe(1);
		// no glass look is left to have a cap, and nothing floors the numerals at the old 96px
		expect(appCss).not.toMatch(/data-clock-style='glass'\]\[data-clock-ground/);
		expect(appCss).not.toContain('--clock-glass-min');
	});
	it('the ink numerals are the token, and never wider than their column, at EVERY width (not only in a container)', () => {
		// the flat ground's only look: Nov 16's hero numeral, clamp(64px, 11vw, 136px), and what the column holds if less
		const solid = rule(app, ".stage-clock[data-clock-style='solid']");
		expect(solid.get('font-size')).toBe(
			'min(var(--font-size-clock), var(--clock-fit-ink, var(--font-size-clock)))'
		);
		// ... and nowhere else is there a second size for them: no container, media or other rule resizes the solid look
		expect(
			app.filter((b) => b.sel.includes("data-clock-style='solid'") && b.body.includes('font-size'))
		).toHaveLength(1);
		expect(appCss).not.toMatch(/@container hero/);
	});
	it('the script sets the two fits the rules read, on the zone, under the names the rules use', () => {
		// a name that differs on one side leaves var(--clock-fit-ink, token) at its fallback: the numerals would stop shrinking to
		// the column, with no rule or test of the CSS alone to show it
		const zone = read('src/lib/components/StageClock.svelte');
		for (const name of ['--clock-fit-ink', '--clock-fit-plate']) {
			expect(zone, name + ' set by the script').toContain(`style:${name}=`);
			expect(appCss, name + ' read by a rule').toContain(`var(${name}, var(--font-size-clock))`);
		}
	});
});

// =====================================================================================================================
describe('the type step: the desktop column, and one rung up on a big window, through the role tokens', () => {
	/** The role tokens as a window of this width and pointer resolves them. @param {{ w: number, fine: boolean }} q */
	const roles = ({ w, fine }) => {
		/** @type {Map<string,string>} */
		const set = new Map(rootTokens);
		if (w >= 861 && fine) for (const [k, v] of rule(app, ':root', [DESKTOP])) set.set(k, v);
		if (w >= 1680 && fine) for (const [k, v] of rule(app, ':root', [BIG])) set.set(k, v);
		const get = (/** @type {string} */ n) => px(`var(${n})`, set);
		return {
			body: get('--type-body'),
			chat: get('--type-chat'),
			secondary: get('--type-secondary'),
			fine: get('--type-fine'),
			heroLead: get('--type-hero-lead'),
			heroLabel: get('--type-hero-label')
		};
	};
	it('a phone and a tablet: 17 / 16 / 15 / 13, whatever the width, because the pointer is coarse', () => {
		for (const w of [320, 390, 768, 1024, 1366, 1920])
			expect(roles({ w, fine: false })).toMatchObject({
				body: 17,
				chat: 16,
				secondary: 15,
				fine: 13
			});
		// and a narrow window with a mouse is still the phone column
		expect(roles({ w: 600, fine: true })).toMatchObject({
			body: 17,
			chat: 16,
			secondary: 15,
			fine: 13
		});
	});
	it('a desktop: 15 / 15 / 13 / 12 (typography.md, Desktop UI)', () => {
		for (const w of [861, 1280, 1679])
			expect(roles({ w, fine: true })).toMatchObject({
				body: 15,
				chat: 15,
				secondary: 13,
				fine: 12
			});
	});
	it("a big window with a mouse steps one rung up: 17 / 16 / 15 / 13, the system's own phone, tablet and site column", () => {
		for (const w of [1680, 1920, 2560])
			expect(roles({ w, fine: true })).toMatchObject({
				body: 17,
				chat: 16,
				secondary: 15,
				fine: 13
			});
	});
	it('the step block is after the desktop block, so it wins', () => {
		expect(appCss.indexOf(`${DESKTOP} {`)).toBeGreaterThan(0);
		expect(appCss.indexOf(`${BIG} {`)).toBeGreaterThan(appCss.indexOf(`${DESKTOP} {`));
	});
	it("the hero roles are the phone's on a phone and the system's page-display, lead and secondary on a desktop", () => {
		expect(rootTokens.get('--type-hero-title')).toBe('var(--font-size-6xl)');
		expect(rootTokens.get('--type-hero-lead')).toBe('var(--type-secondary)');
		expect(rootTokens.get('--type-hero-label')).toBe('var(--type-fine)');
		const d = rule(app, ':root', [DESKTOP]);
		expect(d.get('--type-hero-title')).toBe('var(--font-size-5xl)');
		expect(d.get('--type-hero-lead')).toBe('var(--font-size-lg)');
		expect(d.get('--type-hero-label')).toBe('var(--font-size-md)');
		// the big step does not touch the hero: titles and display styles are the same on every platform
		expect(rule(app, ':root', [BIG]).has('--type-hero-title')).toBe(false);
		expect(roles({ w: 1920, fine: true })).toMatchObject({ heroLead: 19, heroLabel: 15 });
		expect(roles({ w: 390, fine: false })).toMatchObject({ heroLead: 15, heroLabel: 13 });
	});
	it("the body, the inputs and the Home hero take the roles, and the sidebar's version line", () => {
		expect(rule(app, 'body').get('font-size')).toBe('var(--type-body)');
		expect(rule(app, '.input').get('font-size')).toBe('var(--type-body)');
		expect(rule(app, '.sb-version').get('font-size')).toBe('var(--type-fine)');
		expect(rule(app, '.stage-clock-label').get('font-size')).toBe('var(--type-hero-label)');
		expect(rule(stage, '.stage-title').get('font-size')).toBe('var(--type-hero-title)');
		expect(rule(stage, '.stage-meta').get('font-size')).toBe('var(--type-hero-lead)');
	});
	it('no text that is a role is set on a rung of its own in the pages and cards', () => {
		// A role is body (17 / 15), secondary (15 / 13) or fine print (13 / 12). Pages and cards say --type-*; the rungs
		// that stay are the ones the system gives their own element (an uppercase label, a button, a dialog's copy).
		for (const rel of [
			'src/lib/components/DayRail.svelte',
			'src/lib/components/ComingUp.svelte',
			'src/lib/components/Facts.svelte',
			'src/lib/components/WeekStrip.svelte'
		]) {
			const sizes = [...styleOf(rel).matchAll(/font-size:\s*var\((--font-size-(?:base|md))\)/g)];
			expect(
				sizes.map((m) => m[1]),
				rel
			).toEqual([]);
		}
	});
	it("small text takes its role's leading on a desktop, and a phone leaves it to the body as it did", () => {
		expect(rootTokens.get('--leading-fine')).toBe('var(--leading-loose)');
		expect(rootTokens.get('--leading-caps')).toBe('var(--leading-loose)');
		const d = rule(app, ':root', [DESKTOP]);
		expect(d.get('--leading-fine')).toBe('var(--leading-relaxed)'); // fine print 1.5
		expect(d.get('--leading-caps')).toBe('var(--leading-normal)'); // uppercase and smallest labels 1.3
		for (const [sel, tok] of /** @type {[string, string][]} */ ([
			['.rail-sub', '--leading-fine'],
			['.stage-clock-label', '--leading-fine'],
			['.sb-version', '--leading-fine']
		]))
			expect(rule(app, sel).get('line-height'), sel).toBe(`var(${tok})`);
		expect(rule(stage, '.stage-ends').get('line-height')).toBe('var(--leading-fine)');
		expect(rule(cal, '.dd-ends').get('line-height')).toBe('var(--leading-fine)');
		expect(rule(cal, '.ev-date').get('line-height')).toBe('var(--leading-fine)');
		expect(rule(cal, '.dow span').get('line-height')).toBe('var(--leading-caps)');
		expect(rule(cal, '.dd-dow').get('line-height')).toBe('var(--leading-caps)');
	});
});

// =====================================================================================================================
describe('controls on a fine pointer: 40px and the Body role, with no 44px minimum on a mouse', () => {
	it('a field is 44px and 17px (the iOS zoom guard and a thumb) until a desktop with a mouse', () => {
		const base = rule(app, '.input');
		expect(base.get('min-height')).toBe('var(--target-touch)');
		expect(base.get('font-size')).toBe('var(--type-body)'); // 17 wherever the roles are the phone's
		const d = rule(app, '.input', [DESKTOP]);
		expect(d.get('min-height')).toBe('var(--space-10)');
		expect(d.get('padding-block')).toBe('var(--space-2)');
	});
	it('the send button beside the composer follows the field', () => {
		const ai = blocks(noComments(styleOf('src/lib/components/AIPanel.svelte')));
		expect(rule(ai, '.ask-send', [DESKTOP]).get('height')).toBe('var(--space-10)');
	});
	it('no other 44px minimum is unconditional on a mouse UI', () => {
		// the Calendar's phone cell and the touch rules are the only places the number is a minimum
		const sources = [
			['src/app.css', appCss],
			['src/lib/components/ComingUp.svelte', styleOf('src/lib/components/ComingUp.svelte')],
			['src/routes/settings/+page.svelte', styleOf('src/routes/settings/+page.svelte')]
		];
		for (const [name, text] of sources)
			for (const b of blocks(noComments(text)))
				for (const [k, v] of decls(b.body))
					if (/^min-(height|width)$/.test(k) && v === 'var(--target-touch)') {
						const touchOnly =
							b.at.some((a) => /pointer: coarse/.test(a)) ||
							(name === 'src/app.css' && b.sel === '.input');
						expect(touchOnly, `${name}: ${b.sel} { ${k}: ${v} }`).toBe(true);
					}
	});
});

// =====================================================================================================================
describe('layout follows the width the page is given: container queries, at documented widths', () => {
	it('Home: two columns from a PAGE 800px wide (468 + 32 + 300), and no viewport breakpoint is left', () => {
		const src = read('src/routes/+page.svelte');
		expect(src).not.toMatch(/@media \(max-width: 1080px\)/);
		const two = rule(home, '.stage', ['@container page (min-width: 800px)']);
		expect(two.get('grid-template-columns')).toBe('minmax(0, 1.35fr) minmax(300px, 0.65fr)');
		expect(two.get('gap')).toBe('var(--card-gap)');
		expect(rule(home, '.stage-side', ['@container page (min-width: 800px)']).get('gap')).toBe(
			'var(--card-gap)'
		);
		// the base is the one column the phone has: unchanged
		expect(rule(home, '.stage').get('grid-template-columns')).toBe('minmax(0, 1fr)');
		expect(rule(home, '.stage').get('gap')).toBe('var(--space-8)');
		expect(rule(home, '.stage-side').get('gap')).toBe('var(--space-5)');
	});
	it('the Home stage is no longer a size container: the hero is one column at every width, so nothing reads its width', () => {
		const a = rule(home, '.area-main');
		expect(a.has('container-type')).toBe(false);
		expect(a.has('container-name')).toBe(false);
		expect(read('src/routes/+page.svelte')).not.toMatch(/container-name:\s*hero/);
	});
	it('Calendar: two columns from a page 840px wide (a 64px cell at the least), and no viewport breakpoint', () => {
		const src = read('src/routes/calendar/+page.svelte');
		expect(src).not.toMatch(/@media \(max-width: 820px\)/);
		expect(src).not.toMatch(/matchMedia\('\(max-width: 820px\)'\)/);
		const two = rule(cal, '.cal-wrap', ['@container page (min-width: 840px)']);
		expect(two.get('grid-template-columns')).toBe('minmax(0, 1.75fr) minmax(0, 1fr)');
		expect(two.get('gap')).toBe('var(--card-gap)');
		expect(rule(cal, '.cal-side', ['@container page (min-width: 840px)']).get('gap')).toBe(
			'var(--card-gap)'
		);
		expect(rule(cal, '.cal-wrap').get('grid-template-columns')).toBe('minmax(0, 1fr)');
		expect(rule(cal, '.cal-wrap').get('gap')).toBe('var(--space-5)');
	});
	it("Calendar: a cell too narrow for its chrome takes the phone's compact cell, only above the phone", () => {
		const at = ['@media (min-width: 651px)', '@container month (max-width: 556px)'];
		expect(rule(cal, '.clabel', at).get('display')).toBe('none');
		const dot = rule(cal, '.evcount', at);
		expect(dot.get('width')).toBe('var(--dot-size)');
		expect(dot.get('background')).toBe('var(--warning)');
		// the same dot as the phone's own block
		const phone = rule(cal, '.evcount', ['@media (max-width: 520px)']);
		for (const k of [
			'top',
			'bottom',
			'right',
			'width',
			'height',
			'padding',
			'background',
			'font-size'
		])
			if (phone.has(k)) expect(dot.get(k), k).toBe(phone.get(k));
		expect(rule(cal, '.cal-main').get('container-name')).toBe('month');
		// 7 cells of 76 and 6 gaps of 4
		expect(7 * 76 + 6 * 4).toBe(556);
	});
	it('Calendar: no collapse is decided by what the window is: the scroll-into-view guard reads the layout', () => {
		const src = read('src/routes/calendar/+page.svelte');
		expect(src).toMatch(/gridTemplateColumns\.split\(' '\)\.length > 1/);
	});
	it('Settings: two balanced CSS columns from a page 700px wide, three from 1360; the title, the classes card and the credits span both', () => {
		const at = ['@container page (min-width: 700px)'];
		const w = rule(settings, '.settings-wrap', at);
		expect(w.get('columns')).toBe('2');
		// and three from a page 1360px wide, where two columns left a label and its control 460px apart
		expect(
			rule(settings, '.settings-wrap', ['@container page (min-width: 1360px)']).get('columns')
		).toBe('3');
		expect(w.get('column-gap')).toBe('var(--space-8)');
		expect(w.get('max-width')).toBe('none');
		expect(rule(settings, '.settings-wrap > *', at).get('break-inside')).toBe('avoid');
		for (const sel of [
			'.settings-wrap > .set-title',
			'.settings-wrap > .group--wide',
			'.settings-wrap > .footer'
		])
			expect(rule(settings, sel, at).get('column-span'), sel).toBe('all');
		expect(rule(settings, '.names-grid', at).get('grid-template-columns')).toBe(
			'repeat(3, minmax(0, 1fr))'
		);
		// a margin at the end of a column is cut off, so the credits keep a gap of their own
		expect(rule(settings, '.settings-wrap > .footer', at).get('margin-top')).toBe('var(--space-2)');
		// below that it is the one readable column it was
		expect(rule(settings, '.settings-wrap').get('max-width')).toBe('var(--content-max)');
	});
	it('Settings: 700px is the least a column of two can be, and a column under 420px takes the phone row', () => {
		// the eight swatches in one row (8 x 28 + 7 x 8) in a column of (700 - 32) / 2 less 40px of card padding
		const col = (700 - 32) / 2;
		expect(col - 40).toBeGreaterThanOrEqual(8 * 28 + 7 * 8);
		// a page 1360px wide has columns of (1360 - 2 x 32) / 3: wider than the stack's 420, so three never stack
		expect((1360 - 2 * 32) / 3).toBeGreaterThan(420);
		// a card is a size container only where there are columns: a phone's card is the plain block it was
		expect(rule(settings, '.group').has('container-type')).toBe(false);
		const at = ['@container page (min-width: 700px)'];
		expect(rule(settings, '.group', at).get('container-type')).toBe('inline-size');
		expect(rule(settings, '.group', at).get('container-name')).toBe('group');
		const stack = ['@container group (max-width: 420px)'];
		const row = rule(settings, '.setting.stack', stack);
		expect(row.get('flex-direction')).toBe('column');
		expect(row.get('align-items')).toBe('stretch');
		expect(rule(settings, '.setting.stack .seg', stack).get('width')).toBe('100%');
		// the same declarations as the phone's own viewport rule
		const phone = rule(settings, '.setting.stack', ['@media (max-width: 520px)']);
		for (const k of ['flex-direction', 'align-items', 'gap'])
			expect(row.get(k), k).toBe(phone.get(k));
	});
	it('Settings keeps the document order: the same sections, in the same order, with the classes card marked wide', () => {
		const src = read('src/routes/settings/+page.svelte');
		const order = [...src.matchAll(/\{@render caption\('([^']+)'\)\}/g)].map((m) => m[1]);
		expect(order).toEqual([
			'Your school',
			'Display',
			'Appearance',
			'Notifications',
			'Offline',
			'My classes',
			'Share',
			'Privacy',
			'About'
		]);
		expect(src).toMatch(
			/<section class="group group--wide">\s*\{@render caption\('My classes'\)\}/
		);
	});
	it('every container query in the app is at a documented width', () => {
		const DOCUMENTED = new Set(['640px', '700px', '800px', '840px', '556px', '1360px', '420px']);
		for (const rel of [
			'src/app.css',
			'src/routes/+page.svelte',
			'src/routes/calendar/+page.svelte',
			'src/routes/settings/+page.svelte',
			'src/lib/components/Stage.svelte',
			'src/lib/components/Facts.svelte'
		]) {
			const text = noComments(rel === 'src/app.css' ? read(rel) : styleOf(rel));
			for (const m of text.matchAll(/@container\s+(?:\w+\s+)?\((min|max)-width:\s*(\d+px)\)/g))
				expect(DOCUMENTED.has(m[2]), `${rel}: @container ${m[1]}-width ${m[2]}`).toBe(true);
		}
	});
});

// =====================================================================================================================
describe('the Home hero is ONE COLUMN at every width, in the same order (the Nov 16 layout: eyebrow, head, numerals, caption, day bar)', () => {
	const src = read('src/lib/components/Stage.svelte');
	const markup = src.slice(0, src.indexOf('<style>'));
	it('there is no composition left: no grid, no areas, no split, no side-by-side modifier, no hero container', () => {
		for (const b of stage) {
			const d = decls(b.body);
			expect(d.get('display'), b.sel).not.toBe('grid');
			expect(d.has('grid-template-columns'), b.sel).toBe(false);
			expect(d.has('grid-template-areas'), b.sel).toBe(false);
			expect(d.has('grid-area'), b.sel).toBe(false);
			// the stage is one flex column, as it was
			if (b.sel === '.stage-main' || b.sel === '.stage-plate')
				expect(d.get('flex-direction'), b.sel).toBe('column');
		}
		expect(markup).not.toMatch(/stage-main--split|stage-plate--(head|foot)|has-clock/);
		expect(styleOf('src/lib/components/Stage.svelte')).not.toMatch(/@container/);
		expect(read('src/lib/components/StageClock.svelte')).not.toMatch(/composition/i);
	});
	it('with a wallpaper the head card, the bare countdown and the foot card are three blocks in one column, the digits never inside a card', () => {
		// the countdown is a sibling of both cards, never inside one (glass digits cannot sit inside glass)
		expect(markup).toMatch(
			/<div class="stage-plate plate glass">\{@render head\(\)\}<\/div>\s*<StageClock[^>]*\/>\s*<div class="stage-plate plate glass">\{@render foot\(\)\}<\/div>/
		);
		expect(rule(stage, '.stage-main').get('display')).toBe('flex');
		expect(rule(stage, '.stage-main').get('flex-direction')).toBe('column');
	});
	it("the reading order is the phone's: eyebrow, state, title, meta, countdown, label, day bar, week, facts", () => {
		const flat = src.indexOf('{#if wallpaper.src && hasClock}');
		const tail = src.slice(flat);
		const a = tail.indexOf('{@render head()}');
		const b = tail.indexOf('<StageClock');
		const c = tail.indexOf('{@render foot()}');
		const d = tail.indexOf('<Facts');
		expect(a).toBeGreaterThan(0);
		expect(b).toBeGreaterThan(a);
		expect(c).toBeGreaterThan(b);
		expect(d).toBeGreaterThan(c);
		// and inside each branch (with a wallpaper, then without)
		const plain = tail.slice(tail.indexOf('{:else}'));
		expect(plain.indexOf('{@render head()}')).toBeLessThan(plain.indexOf('<StageClock'));
		expect(plain.indexOf('<StageClock')).toBeLessThan(plain.indexOf('{@render foot()}'));
		// the head snippet is the eyebrow, then the state, title and meta
		const head = src.slice(src.indexOf('{#snippet head()}'), src.indexOf('{/snippet}'));
		expect(head.indexOf('stage-eyebrow')).toBeLessThan(head.indexOf('stage-state'));
		expect(head.indexOf('stage-state')).toBeLessThan(head.indexOf('<h1'));
		expect(head.indexOf('<h1')).toBeLessThan(head.indexOf('stage-meta'));
	});
	it('the schedule line is one line where it fits, and where it does not it breaks into even lines, never a lone last word', () => {
		const meta = rule(stage, '.stage-meta');
		expect(meta.get('text-wrap')).toBe('balance');
		// nothing forces it onto several lines: no max-width, no width in ch
		expect(meta.has('max-width')).toBe(false);
	});
	it('a long name is clamped to three lines and steps down a rung, from 651px on any pointer, and never on a portrait phone', () => {
		const at = ['@media (min-width: 651px)'];
		const t = rule(stage, '.stage-title', at);
		expect(t.get('-webkit-line-clamp')).toBe('3');
		expect(t.get('line-clamp')).toBe('3');
		expect(t.get('overflow')).toBe('hidden');
		expect(rule(stage, '.stage-title', at).get('overflow-wrap')).toBe('anywhere');
		expect(rule(stage, '.stage-meta', at).get('overflow-wrap')).toBe('anywhere');
		expect(rule(stage, ".stage-title[data-len='l']", at).get('font-size')).toBe(
			'var(--font-size-4xl)'
		);
		expect(rule(stage, '.stage-meta', at).get('line-clamp')).toBe('2');
		// the phone's rule has none of it, and the gate is not the pointer
		expect(rule(stage, '.stage-title').has('-webkit-line-clamp')).toBe(false);
		expect(rule(stage, '.stage-title', [DESKTOP]).has('-webkit-line-clamp')).toBe(false);
		// 651 is the first width a portrait phone never reaches (the phone's widest test width is 650)
		expect(651).toBeGreaterThan(650);
	});
	it('a single long word in a period name breaks inside the column on a phone too, so it can never push the page sideways', () => {
		// "Environmental" is 312px at the phone's 48px: wider than the 288px column of a 320px phone, so the title ran out of its
		// column and the page scrolled 8px sideways ("Entrepreneurship" is 380px and does it on a 390px phone). The phone's
		// title is not clamped and does not step down (the rule above), it only breaks a word that cannot fit its line.
		expect(rule(stage, '.stage-title').get('overflow-wrap')).toBe('anywhere');
	});
	it("the hero's roles are the phone's everywhere but a window with a fine pointer from 861px (a tablet is a bigger phone: one column)", () => {
		// the stage does not set the roles any more (a half-column head on a tablet was the composition's)
		for (const role of ['--type-hero-title', '--type-hero-lead', '--type-hero-label'])
			expect(rule(stage, '.stage-main').has(role), role).toBe(false);
		expect(rootTokens.get('--type-hero-title')).toBe('var(--font-size-6xl)');
		expect(rootTokens.get('--type-hero-lead')).toBe('var(--type-secondary)');
		expect(rootTokens.get('--type-hero-label')).toBe('var(--type-fine)');
		const d = rule(app, ':root', [DESKTOP]);
		expect(d.get('--type-hero-title')).toBe('var(--font-size-5xl)');
		expect(d.get('--type-hero-lead')).toBe('var(--font-size-lg)');
		expect(d.get('--type-hero-label')).toBe('var(--font-size-md)');
	});
	it("the caption is one --space-2 under the numerals' line box on the flat ground, on a desktop as on a phone (as on Nov 16)", () => {
		expect(rule(app, '.stage-clock-label').get('margin-top')).toBe('var(--space-2)');
		// no flat-ground rule pulls it up, at any width
		expect(
			app.filter(
				(b) => b.sel.includes("[data-clock-ground='flat']") && b.sel.includes('.stage-clock-label')
			)
		).toHaveLength(0);
		// over a photo the label is a chip in the band's own gap: no rule pulls it up either, so no photo look overlaps the
		// plate (the glass digits' empty line box used to take it up; they are gone)
		expect(
			app.filter(
				(b) => b.sel.includes('.stage-clock-label') && /margin-top:\s*calc\(-1/.test(b.body)
			)
		).toHaveLength(0);
	});
});

// =====================================================================================================================
describe('the Calendar on a desktop: a title on the middle of the grid, rows that follow the window', () => {
	it('the month is the page title (28) on the middle of the grid, and the card beside it titles a day one rung down (22)', () => {
		expect(rule(cal, '.cal-head .m', [DESKTOP]).get('font-size')).toBe('var(--font-size-2xl)');
		expect(rule(cal, '.dd-day', [DESKTOP]).get('font-size')).toBe('var(--font-size-xl)');
		const h = rule(cal, '.cal-head', [DESKTOP]);
		expect(h.get('display')).toBe('grid');
		expect(h.get('grid-template-columns')).toBe('minmax(0, 1fr) auto minmax(0, 1fr)');
		// not a box on a phone
		expect(rule(cal, '.cal-head-end').get('display')).toBe('contents');
		expect(rule(cal, '.cal-head-end', [DESKTOP]).get('justify-self')).toBe('end');
		// the phone's month title is unchanged
		expect(rule(cal, '.cal-head .m').get('font-size')).toBe('var(--font-size-xl)');
	});
	it('the tab order is Previous, Today, Next', () => {
		const src = read('src/routes/calendar/+page.svelte');
		const a = src.indexOf('aria-label="Previous month"');
		const b = src.indexOf('onclick={goToday}');
		const c = src.indexOf('aria-label="Next month"');
		expect(a).toBeGreaterThan(0);
		expect(b).toBeGreaterThan(a);
		expect(c).toBeGreaterThan(b);
	});
	it("a day cell follows the window's height between 72 and 112px, on a desktop; the phone cell is square", () => {
		expect(px(rootTokens.get('--cal-cell-min') ?? '', rootTokens)).toBe(72);
		expect(px(rootTokens.get('--cal-cell-max') ?? '', rootTokens)).toBe(112);
		const c = rule(cal, '.cell', [DESKTOP]);
		expect(c.get('aspect-ratio')).toBe('auto');
		expect((c.get('height') ?? '').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')')).toBe(
			'clamp(var(--cal-cell-min), calc((100svh - 5 * var(--space-20)) / var(--cal-rows, 6)), var(--cal-cell-max))'
		);
		expect(rule(cal, '.cell').get('aspect-ratio')).toBe('1/0.92');
		expect(rule(cal, '.cell', ['@media (max-width: 520px)']).get('aspect-ratio')).toBe('1/1');
	});
	it("an event's date column is 56px, not 96, on a desktop", () => {
		expect(rule(cal, '.ev-row', [DESKTOP]).get('grid-template-columns')).toBe(
			'var(--space-14) 1fr'
		);
		expect(rule(cal, '.ev-row').get('grid-template-columns')).toBe('96px 1fr');
	});
});

// =====================================================================================================================
describe('hover on a mouse UI is one language: a fill step and the hairline, and nothing on touch', () => {
	it("the day, the event and the event row take the system's fill, in a hover: hover block", () => {
		expect(rule(cal, '.cell:hover:not(.empty)', ['@media (hover: hover)']).get('background')).toBe(
			'var(--fill)'
		);
		const ci = blocks(noComments(styleOf('src/lib/components/ComingUp.svelte')));
		expect(rule(ci, '.ev-item:hover', ['@media (hover: hover)']).get('background')).toBe(
			'var(--fill)'
		);
		const wk = blocks(noComments(styleOf('src/lib/components/WeekStrip.svelte')));
		expect(rule(wk, '.wk-cell:hover', ['@media (hover: hover)']).get('background')).toBe(
			'var(--nav-hover)'
		);
		// the keyboard ring wins over the hover plate
		expect(
			rule(wk, '.wk-cell:hover:not(:focus-visible)', ['@media (hover: hover)']).get('box-shadow')
		).toBe('0 0 0 var(--space-1) var(--nav-hover)');
		expect(rule(cal, '.ev-row:hover').get('background')).toBe('var(--fill)');
	});
});

// =====================================================================================================================
describe('cards are one gap apart on a desktop', () => {
	it('--card-gap is one step, 24, and the Home and Calendar columns use it', () => {
		expect(
			px(rootTokens.get('--card-gap') ?? '', new Map([...rootTokens, ['--space-6', '24px']]))
		).toBe(24);
		// the hero's own blocks are the same gap
		expect(rule(stage, '.stage-main').get('gap')).toBe('var(--space-6)');
	});
});

// =====================================================================================================================
describe('Settings: the title chip does not move the page', () => {
	it('on a desktop the title takes 4px above and below with or without a wallpaper, and a chip is 4px by 16px', () => {
		expect(rule(settings, '.set-title', [DESKTOP]).get('padding-block')).toBe('var(--space-1)');
		expect(rule(settings, '.set-title', [DESKTOP]).get('border-block')).toBe(
			'0.5px solid transparent'
		);
		const cap = rule(settings, '.group > h2.eyebrow:not(.glass)', [DESKTOP]);
		expect(cap.get('padding')).toBe('var(--glass-chip-pad)');
		expect(cap.get('border-block')).toBe('0.5px solid transparent');
		expect(rule(settings, '.set-title.glass.plate-title', [DESKTOP]).get('padding-inline')).toBe(
			'var(--space-4)'
		);
	});
});

// =====================================================================================================================
describe("the second pass: what a verifier found after the first: a tablet, a long word, a token, a column's width", () => {
	it('the Today rail takes a long word: its name column may shrink to nothing and the word wraps inside the card', () => {
		const rail = blocks(noComments(styleOf('src/lib/components/DayRail.svelte')));
		// 1fr is minmax(auto, 1fr): a column is never narrower than its longest word, so one long name pushed the row past
		// the card (docW 1312 in a 1280px window)
		expect(rule(rail, '.rail-row').get('grid-template-columns')).toBe('62px 3px minmax(0, 1fr)');
		expect(rule(rail, '.rail-row .n').get('overflow-wrap')).toBe('anywhere');
		expect(rule(rail, '.rail-row .r').get('overflow-wrap')).toBe('anywhere');
	});

	it('36px is one token, --control-h, and a compact button (so Today and the arrows too), an icon button and a nav link take it', () => {
		expect(rootTokens.get('--control-h')).toBe('36px');
		expect(rule(app, '.btn--icon').get('width')).toBe('var(--control-h)');
		expect(rule(app, '.navbtn').get('min-height')).toBe('var(--control-h)');
		// one fine-pointer height for every compact button, glass or solid: nothing else sets it, Today included
		expect(rule(app, '.btn--compact').get('min-height')).toBe('var(--control-h)');
		expect(rule(app, '.btn--compact').get('padding')).toBe('6px 12px');
		expect(rule(cal, '.cal-today-btn', [DESKTOP]).has('min-height')).toBe(false);
		// the default button is the README's 10px 20px, and a coarse pointer takes 44px for both (after the compact rule)
		expect(rule(app, '.btn').get('padding')).toBe('var(--pad-control) var(--space-5)');
		expect(rule(app, '.btn-primary').get('padding')).toBe('var(--pad-control) var(--space-5)');
		expect(rootTokens.get('--pad-control')).toBe('10px');
		const coarse = rule(app, '.btn', ['@media (pointer: coarse)']);
		expect(coarse.get('min-height')).toBe('var(--target-touch)');
		expect(appCss.indexOf('.btn--compact {')).toBeLessThan(
			appCss.indexOf('@media (pointer: coarse) {\n\t.btn,')
		);
		// the number is a recorded decision
		expect(read('docs/design-deviations.md')).toMatch(/Compact buttons are one height/);
		// no raw 36px size is left in the app's sheet or the Calendar's (the What's-new icon tile is a tile, not a control)
		expect(appCss).not.toMatch(/(?:width|height):\s*36px/);
		expect(noComments(styleOf('src/routes/calendar/+page.svelte'))).not.toMatch(/36px/);
	});

	it('form labels, hints and the class form take the role tokens, so they step with the rest of a big window', () => {
		expect(rule(app, '.field label').get('font-size')).toBe('var(--type-fine)');
		expect(rule(app, '.field-hint').get('font-size')).toBe('var(--type-fine)');
		expect(rule(app, '.field-error').get('font-size')).toBe('var(--type-fine)');
		expect(rule(settings, '.cl-label').get('font-size')).toBe('var(--type-fine)');
		const wk = blocks(noComments(styleOf('src/lib/components/WeekStrip.svelte')));
		expect(rule(wk, '.wk-cell .t').get('font-size')).toBe('var(--type-fine)');
		// its reserved line follows the role, so a row of notes never changes height with the step
		expect(rule(wk, '.wk-cell .t').get('min-height')).toBe(
			'calc(var(--type-fine) * var(--leading-normal))'
		);
	});

	it('the roles move the phone nowhere: --type-fine is 13 and --type-secondary 15 until a fine pointer on 861px', () => {
		// a size moved onto a role must be the size it was on a phone, or the phone changed
		expect(px(`var(--type-fine)`, rootTokens)).toBe(13);
		expect(px(`var(--type-secondary)`, rootTokens)).toBe(15);
	});

	it("the controls and the system's own recipes keep their size on every platform (docs/design-deviations.md lists them)", () => {
		const doc = read('docs/design-deviations.md');
		expect(doc).toMatch(/Component recipes/);
		// the recipes the system gives their own size in components/*: segmented (xs), callout (md), the message label (xs)
		expect(rule(app, '.seg button').get('font-size')).toBe('var(--font-size-xs)');
		expect(rule(app, '.msg-model').get('font-size')).toBe('var(--font-size-xs)');
		expect(rule(app, '.callout').get('font-size')).toBe('var(--font-size-md)');
	});

	it("the page ends clear of the Ask pill: <main>'s bottom padding is more than the pill, its offset and a gap", () => {
		const m = rule(app, 'main');
		const pad = (m.get('padding') ?? '').replace(/\s+/g, ' ');
		// padding: top right bottom left; the bottom term is calc(var(--space-20) + var(--space-3) + env(...))
		expect(pad).toContain(
			'calc(var(--space-20) + var(--space-3) + env(safe-area-inset-bottom, 0px))'
		);
		const space = new Map([
			...rootTokens,
			['--space-20', '80px'],
			['--space-3', '12px'],
			['--space-6', '24px']
		]);
		// --toast-offset is 24 + 48 + 12: the pill's top edge and a gap, measured from the viewport's bottom
		expect(px('calc(var(--space-20) + var(--space-3))', space)).toBeGreaterThanOrEqual(
			px(rootTokens.get('--toast-offset') ?? '', space)
		);
	});

	it('Settings: the accent swatches are two sets that wrap between themselves (4 + 4), and a stacked row takes them apart', () => {
		// the row takes what the label leaves and is never narrower than one set, so the real width decides: eight in one
		// row when they fit beside the label, and when they do not the sets wrap, never six and two
		const row = rule(settings, '.swatches');
		expect(row.get('display')).toBe('flex');
		expect(row.get('flex')).toBe('1 1 0');
		expect(row.get('flex-wrap')).toBe('wrap');
		expect(row.get('justify-content')).toBe('flex-end');
		expect(row.get('gap')).toBe('var(--swatch-gap)');
		const set = rule(settings, '.swatch-set');
		expect(set.get('display')).toBe('flex');
		expect(set.get('gap')).toBe('var(--swatch-gap)');
		// a touch target has no gap between swatches (the 44px target is the spacing)
		expect(rule(settings, '.swatches', ['@media (pointer: coarse)']).get('--swatch-gap')).toBe(
			'0px'
		);
		// the phone's stacked row and a narrow column's are the row of eight (or the 4 x 2 grid) they always were
		for (const at of [['@media (max-width: 520px)'], ['@container group (max-width: 420px)']]) {
			const stacked = rule(settings, '.setting.stack .swatches', at);
			expect(stacked.get('flex'), at[0]).toBe('initial');
			expect(stacked.get('flex-wrap'), at[0]).toBe('nowrap');
			expect(stacked.get('justify-content'), at[0]).toBe('space-between');
			expect(rule(settings, '.setting.stack .swatch-set', at).get('display'), at[0]).toBe(
				'contents'
			);
		}
		// the 4 x 2 touch grid reads the touch target's token
		expect(
			rule(settings, '.setting.stack .swatches', [
				'@media (max-width: 520px) and (pointer: coarse)'
			]).get('grid-template-columns')
		).toBe('repeat(4, var(--target-touch))');
	});

	it("the accent swatch's focus ring is drawn on ::after, just outside the ring that marks it chosen", () => {
		const ring = rule(settings, '.swatch-btn:focus-visible::after');
		expect(ring.get('box-shadow')).toBe('var(--focus-ring)');
		expect(ring.get('content')).toBe("''");
		// the swatch's own box-shadow is switched off, so the pseudo-element's ring is the one cue
		expect(rule(settings, '.swatch-btn:focus-visible').get('box-shadow')).toBe('none');
	});

	it('a wallpaper and the flat ground fit the countdown to the same cell (the plate is a card, so its digits are smaller)', () => {
		// the plate's chip has padding the other two looks do not: this is the one place the size differs by look
		const plate = rule(app, ".stage-clock[data-clock-style='plate']");
		expect(plate.get('font-size') ?? '').toContain('var(--clock-fit-plate');
	});
});

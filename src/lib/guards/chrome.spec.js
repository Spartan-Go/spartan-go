/**
 * The app's chrome and foundations against the maker's design system v19 (src/app.css, the layout, the Icon and
 * Toast components, the admin notices, the footer credit). Every check reads the files that decide it; where it is a
 * number the design system gives, the number is in the test and the design page it comes from is named.
 *
 *   - TOKENS: every v19 token the app defines (src/lib/guards/ds-tokens-v19.json, from tokens.json) resolves to the system's
 *     value in the light theme AND in the dark one, the system-preference mirror of the dark block is identical, the
 *     older names of the glass button tokens are aliases of the system names, and every var() in the app is defined.
 *   - FOCUS (foundations/accessibility): the ring is "0 0 0 3px accent-soft, 0 0 0 1px accent" in both themes, a picked
 *     accent keeps its contrast clamp, forced colors gets an outline, the page itself takes no ring.
 *   - ICONS (foundations/icons): a 1em box, the glyph at 88%, the second tone from a token, sizes from the size tokens.
 *   - CHROME: the skip link, the landmark it targets, the wordmark as a link, nav target sizes, Regular material, the
 *     Ask pill, the side-nav column, the safe area, no ground fade, reduced transparency.
 *   - NOTICES AND LABELS: the callout recipe and the admin notices that use it, the credit lines, the week strip.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import DS from './ds-tokens-v19.json';
import { ICON_SM, ICON_TOOLBAR, ICON_TILE, GLYPHS } from '../ui/icons.js';

const root = path.resolve(import.meta.dirname, '../../..');
const read = (/** @type {string} */ rel) => readFileSync(path.join(root, rel), 'utf8');
const css = read('src/app.css');

// ---- a small CSS reader: enough to resolve custom properties through var() in a theme, and to find a rule

/** @typedef {{ at: string[], sel: string, body: string }} Block */

/** @param {string} t */
const noComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * Every rule with the at-rules (@media, @supports) it sits in, outermost first.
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
		if (prelude.startsWith('@media') || prelude.startsWith('@supports'))
			out.push(...blocks(body, [...at, prelude.replace(/\s+/g, ' ')]));
		else if (!prelude.startsWith('@')) out.push({ at, sel: prelude.replace(/\s+/g, ' '), body });
		i = j;
	}
	return out;
}

/** The declarations of a rule body, split on the semicolons that are not inside parentheses. @param {string} body */
function declsOf(body) {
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

const all = blocks(noComments(css));
/** A selector list split on the commas that are not inside parentheses. @param {string} sel @returns {string[]} */
function selectorList(sel) {
	/** @type {string[]} */
	const parts = [];
	let depth = 0;
	let cur = '';
	for (const c of sel) {
		if (c === '(' || c === '[') depth++;
		if (c === ')' || c === ']') depth--;
		if (c === ',' && !depth) {
			parts.push(cur);
			cur = '';
		} else cur += c;
	}
	parts.push(cur);
	return parts.map((x) => x.trim().replace(/\s+/g, ' '));
}
/**
 * The merged declarations of every rule whose selector is `sel` (alone or in a list), optionally only in some at-rule.
 * @param {string} sel @param {(at: string[]) => boolean} [where]
 */
function rule(sel, where = (at) => at.length === 0) {
	/** @type {Map<string, string>} */
	const m = new Map();
	for (const b of all)
		if (where(b.at) && selectorList(b.sel).includes(sel))
			for (const [k, v] of declsOf(b.body)) m.set(k, v);
	return m;
}
/** True when some rule has this selector (anywhere, in any at-rule). @param {string} sel */
const hasRule = (sel) => rule(sel, () => true).size > 0;

/** The custom properties a theme defines. */
const customProps = (/** @type {Map<string, string>} */ m) =>
	new Map([...m].filter(([k]) => k.startsWith('--')));
const light = customProps(rule(':root'));
const darkOnly = customProps(rule(":root[data-theme$='dark']"));
const mirrorOnly = customProps(
	rule(
		":root:not([data-theme='light'])",
		(at) => at.length === 1 && at[0] === '@media (prefers-color-scheme: dark)'
	)
);
const dark = new Map([...light, ...darkOnly]);

/**
 * var() resolved against a theme's custom properties (no fallbacks needed: an undefined one is reported).
 * @param {Map<string, string>} set @param {string} v @param {number} [depth] @returns {string}
 */
function resolve(set, v, depth = 0) {
	if (depth > 20) throw new Error('custom property loop in ' + v);
	return v.replace(
		/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g,
		(
			/** @type {string} */ _,
			/** @type {string} */ name,
			/** @type {string | undefined} */ fallback
		) =>
			set.has(name)
				? resolve(set, /** @type {string} */ (set.get(name)), depth + 1)
				: (fallback ?? `<<${name} is not defined>>`)
	);
}
/** One spelling for a value: case, spaces, trailing zeros and leading zeros. @param {string} v */
const norm = (v) =>
	v
		.toLowerCase()
		.replace(/\s+/g, ' ')
		.replace(/\s*,\s*/g, ',')
		.replace(/\(\s+/g, '(')
		.replace(/\s+\)/g, ')')
		.replace(/(\d*\.\d*?)0+(?![\d])/g, '$1')
		.replace(/(\d)\.(?!\d)/g, '$1')
		.replace(/(^|[^\d])0\./g, '$1.')
		.replace(/\s*\/\s*/g, '/')
		.trim();
/** The token as the app resolves it in a theme. @param {'light' | 'dark'} theme @param {string} name */
const tokenIn = (theme, name) => {
	const set = theme === 'light' ? light : dark;
	const v = set.get('--' + name);
	return v === undefined ? undefined : resolve(set, v);
};

/** Every file under a folder. @param {string} dir @returns {string[]} */
function walk(dir) {
	return readdirSync(dir).flatMap((n) => {
		const p = path.join(dir, n);
		return statSync(p).isDirectory() ? walk(p) : [p];
	});
}
const srcFiles = walk(path.join(root, 'src')).filter(
	(f) => /\.(css|svelte|js|html)$/.test(f) && !/\.spec\.js$/.test(f)
);

// =====================================================================================================================
describe('tokens: the app against the design system (tokens.json v19), in both themes', () => {
	/** @type {Record<string, string | { light: string, dark: string }>} */
	const expected = DS.tokens;
	const names = Object.keys(expected);

	for (const theme of /** @type {const} */ (['light', 'dark'])) {
		it(`every v19 token the app defines has the system's value in the ${theme} theme`, () => {
			expect(names.length).toBeGreaterThan(100);
			/** @type {string[]} */
			const wrong = [];
			for (const name of names) {
				const want = expected[name];
				const w = typeof want === 'string' ? want : want[theme];
				const have = tokenIn(theme, name);
				if (have === undefined) wrong.push(`${name}: not defined`);
				else if (norm(have) !== norm(w)) wrong.push(`${name}: have ${have}, want ${w}`);
			}
			expect(wrong).toEqual([]);
		});
	}

	it('covers the tokens this work added or fixed, so a later edit to one of them is caught', () => {
		for (const name of [
			'focus-ring',
			'icon-tone-secondary',
			'icon-size-sm',
			'icon-size-toolbar',
			'icon-size-tile',
			'glass-btn-base',
			'glass-btn-film',
			'glass-btn-filter',
			'glass-blur-clear',
			'glass-blur-regular',
			'glass-blur-opaque',
			'glass-clear-filter',
			'glass-medium-filter',
			'glass-standard-filter',
			'toast-duration',
			'toast-resume',
			'toast-min-height',
			'toast-max-width'
		])
			expect(expected, name).toHaveProperty(name);
	});

	it('writes the dark tokens twice, for the explicit choice and for the system preference, and the two are identical', () => {
		expect(darkOnly.size).toBeGreaterThan(30);
		expect([...mirrorOnly].sort()).toEqual([...darkOnly].sort());
	});

	it('builds the three glass filters from the three blur tokens, which are the system values', () => {
		expect(light.get('--glass-clear-filter')).toBe('saturate(160%) blur(var(--glass-blur-clear))');
		expect(light.get('--glass-medium-filter')).toBe(
			'saturate(160%) blur(var(--glass-blur-regular))'
		);
		expect(light.get('--glass-standard-filter')).toBe(
			'saturate(160%) blur(var(--glass-blur-opaque))'
		);
		expect(light.get('--glass-popover-filter')).toBe(
			'saturate(160%) blur(var(--glass-blur-opaque))'
		);
		for (const theme of /** @type {const} */ (['light', 'dark'])) {
			expect(tokenIn(theme, 'glass-blur-clear')).toBe('3px');
			expect(tokenIn(theme, 'glass-blur-regular')).toBe('8px');
			expect(tokenIn(theme, 'glass-blur-opaque')).toBe('22px');
		}
	});

	it('keeps the glass button tokens under the system names, with --tint-neutral (which a rule still reads) as an alias', () => {
		for (const [old, system] of [['tint-neutral', 'glass-btn-base']]) {
			expect(light.get('--' + old), old).toBe(`var(--${system})`);
			for (const theme of /** @type {const} */ (['light', 'dark']))
				expect(tokenIn(theme, old), `${old} in ${theme}`).toBe(tokenIn(theme, system));
		}
		// --film and --film-filter had no reader (the button reads the system names): they are gone, in every theme block
		for (const name of ['--film', '--film-filter']) {
			expect(light.has(name), name).toBe(false);
			expect(darkOnly.has(name), name).toBe(false);
			expect(mirrorOnly.has(name), name).toBe(false);
		}
		// the dark film is the one that differs, and it differs under the system name
		expect(darkOnly.get('--glass-btn-film')).toBe('rgba(255, 255, 255, 0.05)');
		// the button's own rules read the system names
		expect(rule('.btn::before').get('background')).toBe('var(--glass-btn-film)');
		expect(rule('.btn::before').get('backdrop-filter')).toBe('var(--glass-btn-filter)');
		expect(rule('.btn').get('--tint')).toBe('var(--glass-btn-base)');
	});

	it('defines no token that nothing reads (the five that were duplicates or aliases of nothing, and --film, are gone)', () => {
		for (const name of [
			'--glass-edge',
			'--on-accent',
			'--text',
			'--text-2',
			'--text-3',
			'--film',
			'--film-filter'
		]) {
			expect(light.has(name), name).toBe(false);
			expect(darkOnly.has(name), name).toBe(false);
			expect(mirrorOnly.has(name), name).toBe(false);
		}
	});

	it('defines every custom property the app reads (a renamed or removed token cannot leave a silent hole)', () => {
		/** @type {Set<string>} */
		const declared = new Set();
		/** @type {Map<string, string[]>} */
		const used = new Map();
		for (const f of srcFiles) {
			const t = readFileSync(f, 'utf8');
			for (const m of t.matchAll(/(--[a-zA-Z0-9-]+)\s*[:=]/g)) declared.add(m[1]);
			for (const m of t.matchAll(/['"`](--[a-zA-Z0-9-]+)['"`]/g)) declared.add(m[1]);
			for (const m of t.matchAll(/style:(--[a-zA-Z0-9-]+)/g)) declared.add(m[1]);
			// var(--x) with no fallback: an undefined one makes the whole declaration invalid
			for (const m of t.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)\s*\)/g))
				used.set(m[1], [...(used.get(m[1]) ?? []), path.relative(root, f)]);
		}
		expect(used.size).toBeGreaterThan(150);
		const missing = [...used].filter(([n]) => !declared.has(n)).map(([n, f]) => `${n} (${f[0]})`);
		expect(missing).toEqual([]);
	});
});

// =====================================================================================================================
describe('focus (foundations/accessibility): the system ring, in both themes', () => {
	it('is 3px accent-soft round a 1px accent line, exactly the system token', () => {
		expect(light.get('--focus-ring')).toBe(
			'0 0 0 3px var(--accent-soft), 0 0 0 1px var(--focus-edge)'
		);
		expect(light.get('--focus-edge')).toBe('var(--accent)');
		// resolved (before any picked accent), as tokens.json writes it: light #0071e3, dark #3d9bff
		expect(norm(tokenIn('light', 'focus-ring') ?? '')).toBe(
			norm('0 0 0 3px rgba(0, 113, 227, 0.1), 0 0 0 1px #0071e3')
		);
		expect(norm(tokenIn('dark', 'focus-ring') ?? '')).toBe(
			norm('0 0 0 3px rgba(61, 155, 255, 0.18), 0 0 0 1px #3d9bff')
		);
		// the edge is not the accent-on-tint text colour any more (it was #0055b3 in light, a second blue beside the field's border)
		expect(light.get('--focus-ring')).not.toContain('--accent-text');
	});

	it('keeps the contrast clamp for a picked accent only (orange, green and teal would not hold 3:1 as picked)', () => {
		const picked = rule(":root[data-accent]:not([data-accent='blue'])");
		expect(picked.get('--focus-edge')).toBe('var(--accent-text)');
		// ...and --accent-text is the clamped one there, in both themes
		const clamp = rule(
			":root[data-accent]:not([data-accent='blue'])",
			(at) => at.length === 1 && at[0].startsWith('@supports')
		);
		expect(clamp.get('--accent-text')).toContain('oklch(from var(--accent)');
	});

	it('shows on :focus-visible with the outline off, and forced colors (which drops box-shadow) gets a real outline', () => {
		const sel = ':where(a, button, input, select, textarea, summary, [tabindex]):focus-visible';
		const base = rule(sel);
		expect(base.get('outline')).toBe('none');
		expect(base.get('box-shadow')).toBe('var(--focus-ring)');
		const forced = rule(sel, (at) => at.length === 1 && at[0] === '@media (forced-colors: active)');
		expect(forced.get('outline')).toBe('2px solid Highlight'); // a system colour, never a hex
		expect(forced.get('outline-offset')).toBe('2px');
	});

	it('gives the page itself no ring when it is focused by the skip link (it is a place to read from, not a control)', () => {
		const main = rule('main:focus-visible');
		expect(main.get('box-shadow')).toBe('none');
		expect(main.get('outline')).toBe('none');
	});
});

// =====================================================================================================================
describe('icons (foundations/icons): a 1em box, the glyph at 88%, the second tone from a token', () => {
	it("is the system's .icon, with the size set by font-size from a token and the glyph centred in its box", () => {
		const box = rule('.icon');
		expect(box.get('display')).toBe('inline-flex');
		expect(box.get('width')).toBe('1em');
		expect(box.get('height')).toBe('1em');
		expect(box.get('flex')).toBe('none');
		expect(box.get('vertical-align')).toBe('-0.14em');
		expect(box.get('line-height')).toBe('0');
		expect(box.get('align-items')).toBe('center');
		expect(box.get('justify-content')).toBe('center');
		expect(box.get('font-size')).toBe('var(--icon-size-sm)');
		expect(rule('.icon--toolbar').get('font-size')).toBe('var(--icon-size-toolbar)');
		expect(rule('.icon--tile').get('font-size')).toBe('var(--icon-size-tile)');
		const svg = rule('.icon > svg');
		expect(svg.get('width')).toBe('88%');
		expect(svg.get('height')).toBe('88%');
		expect(svg.get('display')).toBe('block');
	});

	it('pins the second tone with one rule on the icon, reading the token, and no longer on every svg in the page', () => {
		expect(rule('.icon svg [opacity]').get('opacity')).toBe(
			'var(--icon-tone-secondary) !important'
		);
		expect(hasRule('svg [opacity]')).toBe(false); // it used to reach every svg, and held a bare 0.45
		for (const theme of /** @type {const} */ (['light', 'dark']))
			expect(tokenIn(theme, 'icon-tone-secondary')).toBe('0.45');
		expect(noComments(css)).not.toMatch(/opacity:\s*0\.45/); // no literal 0.45 outside the token
	});

	it('has the three sizes as tokens (16, 21, 28) and the constants the components pass name them', () => {
		for (const theme of /** @type {const} */ (['light', 'dark'])) {
			expect(tokenIn(theme, 'icon-size-sm')).toBe('16px');
			expect(tokenIn(theme, 'icon-size-toolbar')).toBe('21px');
			expect(tokenIn(theme, 'icon-size-tile')).toBe('28px');
		}
		expect([ICON_SM, ICON_TOOLBAR, ICON_TILE]).toEqual(['sm', 'toolbar', 'tile']);
		// each name has the class that sets its token (sm is the base)
		expect(hasRule('.icon--toolbar') && hasRule('.icon--tile')).toBe(true);
	});

	it('is drawn by one component: a span.icon with the size class round an aria-hidden 24 by 24 svg', () => {
		const icon = read('src/lib/components/Icon.svelte');
		expect(icon).toMatch(/<span class="icon icon--\{size\}">/);
		expect(icon).toMatch(/<svg viewBox="0 0 24 24" aria-hidden="true"/);
		expect(icon).not.toMatch(/width=\{size\}|height=\{size\}/); // the box sets the size now, not the svg
	});

	it('uses the package glyph for each role the system maps: close, check, arrow-left, arrow-right, home-smile-angle', () => {
		const g = 'fill="none" stroke="currentColor" stroke-linecap="round"';
		expect(GLYPHS.close).toBe(
			`<g ${g} stroke-width="1.5"><path d="M19.0068 5L5.00684 19" opacity=".5"/><path d="M19 19L5 5"/></g>`
		);
		expect(GLYPHS.check).toBe(
			`<g ${g} stroke-width="1.5"><path d="M9 17L19 7" opacity=".5"/><path d="M5 13L9 17"/></g>`
		);
		const arrow = `<g ${g} stroke-linejoin="round" stroke-width="1.5">`;
		expect(GLYPHS.left).toBe(
			`${arrow}<path d="M20 12H4" opacity=".5"/><path d="M10 6L4 12L10 18"/></g>`
		);
		expect(GLYPHS.right).toBe(
			`${arrow}<path d="M4 12H20" opacity=".5"/><path d="M14 6L20 12L14 18"/></g>`
		);
		// the system's own home glyph: the house with the smile (its gallery SVG, verbatim)
		expect(GLYPHS.home).toContain('d="M2.364 12.958c-.38-2.637-.57-3.956-.029-5.083');
		expect(GLYPHS.home).toContain('d="M9 16c.85.63 1.885 1 3 1s2.15-.37 3-1"');
		// none of them is the circled variant (a ring inside the round button, or a circle round a tick)
		for (const k of ['close', 'check']) expect(GLYPHS[k], k).not.toContain('<circle');
	});

	it('writes every glyph as one ink: currentColor, no fill colour, no hex, nothing that scales with the page', () => {
		for (const [name, svg] of Object.entries(GLYPHS)) {
			expect(svg, name).toContain('stroke="currentColor"');
			expect(svg, name).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|fill="(?!none|currentColor)/i);
		}
	});

	it("retargets the one rule that styled a glyph's svg by margin, now that the svg is inside its box", () => {
		expect(hasRule('.modal-row svg')).toBe(false);
		expect(rule('.modal-row .icon').get('margin-top')).toContain('var(--icon-size-sm)');
	});
});

// =====================================================================================================================
describe('the skip link, the landmark and the wordmark (components/bars)', () => {
	const layout = read('src/routes/+layout.svelte');

	it('puts a skip link first, before the bar, and it moves focus to <main> without the router scrolling', () => {
		const skip = layout.indexOf('class="skip"');
		expect(skip).toBeGreaterThan(-1);
		expect(layout.indexOf('href="#main"')).toBeGreaterThan(-1);
		expect(skip).toBeLessThan(layout.indexOf('class="nav-band"'));
		expect(skip).toBeLessThan(layout.indexOf('class="site-header'));
		expect(skip).toBeGreaterThan(layout.indexOf('{#if !bare}')); // not on the owner's dashboard, which has no chrome
		expect(layout).toMatch(
			/e\.preventDefault\(\);\s*document\.getElementById\('main'\)\?\.focus\(\);/
		);
		expect(layout).toMatch(/<main id="main" tabindex="-1" class:bare>/);
	});

	it('hides the skip link above the screen until it has focus, then shows it as the one solid accent control, over the toast', () => {
		const idle = rule('.skip');
		expect(idle.get('position')).toBe('fixed');
		expect(idle.get('top')).toBe('calc(-1 * var(--space-20))');
		expect(idle.get('background')).toBe('var(--accent-fill)');
		expect(idle.get('color')).toBe('var(--on-accent-fill)');
		expect(idle.get('border-radius')).toBe('var(--radius-pill)');
		expect(rule('.skip:focus').get('top')).toBe(
			'calc(var(--space-4) + env(safe-area-inset-top, 0px))'
		);
		expect(Number(idle.get('z-index'))).toBeGreaterThan(Number(rule('.toast').get('z-index')));
	});

	it('makes the wordmark the link home, in the bar and in the sidebar', () => {
		expect(layout).toMatch(/<a class="brand" href=\{resolve\('\/'\)\}>/);
		expect(layout).toMatch(/<a class="sb-brand" href=\{resolve\('\/'\)\}>/);
		expect(layout).not.toMatch(/<div class="(sb-)?brand"/);
		expect(rule('.brand').get('text-decoration')).toBe('none');
		expect(rule('.sb-brand').get('text-decoration')).toBe('none');
	});
});

// =====================================================================================================================
describe('navigation targets (components/bars and components/sidebar)', () => {
	it('makes the bar links 36px with a pointer and 44px on touch', () => {
		// 36px is one token, --control-h: the nav link, the icon button and every compact button (Today too) take it
		expect(rule(':root').get('--control-h')).toBe('36px');
		expect(rule('.navbtn').get('min-height')).toBe('var(--control-h)');
		expect(rule('.btn--icon').get('width')).toBe('var(--control-h)');
		expect(rule('.btn--icon').get('height')).toBe('var(--control-h)');
		expect(rule('.btn--compact').get('min-height')).toBe('var(--control-h)');
		expect(rule('.navbtn').get('display')).toBe('inline-flex');
		// the touch height is the --target-touch token (44px), never a literal
		expect(rule('.navbtn', (at) => at[0] === '@media (pointer: coarse)').get('min-height')).toBe(
			'var(--target-touch)'
		);
		expect(rule(':root').get('--target-touch')).toBe('44px');
	});

	it('makes the sidebar rows 44px on touch (32px with a pointer is the row as it is)', () => {
		expect(rule('.navlink', (at) => at[0] === '@media (pointer: coarse)').get('min-height')).toBe(
			'var(--target-touch)'
		);
		expect(rule('.navlink').has('min-height')).toBe(false);
	});

	it('records the phone navigation as the owner decided it (D2): the capsule keeps three links at every width', () => {
		expect(css).toContain('NAMED DEVIATION D2');
		// no rule hides the links at 760px, and there is no bottom tab bar or menu button
		const narrow = all.filter((b) => b.at.join(' ').includes('max-width: 760px'));
		expect(narrow.some((b) => /display:\s*none/.test(b.body) && /navbtn|\.tabs/.test(b.sel))).toBe(
			false
		);
		expect(hasRule('.tabbar')).toBe(false);
	});
});

// =====================================================================================================================
describe('materials (glass/materials): the sidebar and the toast say Regular, and there is no "standard" material', () => {
	it('has a rule for data-material="regular" in light, in dark and in the system-preference mirror', () => {
		expect(rule(".glass[data-material='regular']").get('--g-tint')).toBe(
			'var(--glass-medium-light)'
		);
		expect(rule(".glass[data-material='regular']").get('--g-filter')).toBe(
			'var(--glass-medium-filter)'
		);
		expect(rule("[data-theme$='dark'] .glass[data-material='regular']").get('--g-tint')).toBe(
			'var(--glass-medium-dark)'
		);
		const mirror = rule(
			":root:not([data-theme='light']) .glass[data-material='regular']",
			(at) => at[0] === '@media (prefers-color-scheme: dark)'
		);
		expect(mirror.get('--g-tint')).toBe('var(--glass-medium-dark)');
	});

	it('names the sidebar and the toast Regular, and nothing in the app says data-material="standard"', () => {
		expect(read('src/routes/+layout.svelte')).toMatch(
			/class="site-sidebar glass" data-material="regular"/
		);
		expect(read('src/lib/components/Toast.svelte')).toContain('data-material="regular"');
		for (const f of srcFiles)
			expect(readFileSync(f, 'utf8'), path.relative(root, f)).not.toMatch(
				/data-material=["']standard["']/
			);
	});
});

// =====================================================================================================================
describe('the toast (glass/toast)', () => {
	const toast = read('src/lib/components/Toast.svelte');

	it('is a live region that is always in the page, with the capsule shown and hidden inside it', () => {
		expect(toast).toMatch(
			/<div class="toast-host" role="status" aria-live="polite" aria-atomic="true">/
		);
		const host = toast.indexOf('class="toast-host"');
		const capsule = toast.indexOf('class="toast glass"');
		expect(host).toBeGreaterThan(-1);
		expect(capsule).toBeGreaterThan(host);
		expect(toast).toMatch(/hidden=\{!toast\.open\}/);
		// the host is never the thing that is hidden, and the capsule carries no role of its own
		const capsuleTag = toast.slice(toast.lastIndexOf('<div', capsule), toast.indexOf('>', capsule));
		expect(capsuleTag).not.toMatch(/role=|aria-live/);
		expect(toast).not.toMatch(/role=\{toast\.alert/); // the role used to flip between status and alert
	});

	it('is a popover, so it paints above a modal dialog, and the UA popover box is reset', () => {
		expect(toast).toContain('popover="manual"');
		expect(toast).toMatch(/presentToast\(capsule, toast\.open\)/);
		const box = rule('.toast');
		expect(box.get('top')).toBe('auto'); // a popover is inset: 0
		expect(box.get('background')).toBe('transparent'); // and Canvas
		expect(box.get('position')).toBe('fixed');
		expect(box.get('z-index')).toBe('300'); // where a browser without the Popover API keeps it
		expect(rule('.toast[hidden]').get('display')).toBe('none');
	});

	it('keeps the system sizes: 44px high at least, 420px at most, 13px at 600', () => {
		for (const theme of /** @type {const} */ (['light', 'dark'])) {
			expect(tokenIn(theme, 'toast-min-height')).toBe('44px');
			expect(tokenIn(theme, 'toast-max-width')).toBe('420px');
			expect(tokenIn(theme, 'toast-duration')).toBe('3s');
			expect(tokenIn(theme, 'toast-resume')).toBe('2.5s');
		}
		const box = rule('.toast');
		expect(box.get('min-height')).toBe('var(--toast-min-height)');
		expect(box.get('font-size')).toBe('var(--font-size-sm)');
		expect(box.get('font-weight')).toBe('var(--fw-tap)');
		expect(box.get('border-radius')).toBe('var(--radius-pill)');
	});
});

// =====================================================================================================================
describe('the Ask pill and the side-nav column (glass/button)', () => {
	it('is the 48px capsule, and the toast sits 12px above it', () => {
		for (const theme of /** @type {const} */ (['light', 'dark'])) {
			expect(tokenIn(theme, 'fab-h')).toBe('48px');
			// 24 above the screen edge + the pill + 12 of air
			expect(norm(tokenIn(theme, 'toast-offset') ?? '')).toBe(norm('calc(24px + 48px + 12px)'));
		}
		expect(rule('.ask-fab').get('height')).toBe('var(--fab-h)');
		expect(rule('.ask-fab', (at) => at[0] === '@media (max-width: 520px)').get('width')).toBe(
			'var(--fab-h)'
		);
	});

	it('centres the pill and the toast on the content column in side-nav mode, which is where the page is', () => {
		const side = all.filter((b) => b.at.join(' ') === '@media (min-width: 861px)');
		const both = side.find((b) => b.sel === "[data-nav='side'] .ask-fab, [data-nav='side'] .toast");
		expect(both, 'the side-nav rule for the pill and the toast').toBeTruthy();
		const d = declsOf(both?.body ?? '');
		expect(d.get('left')).toBe('var(--side-content)');
		expect(d.get('right')).toBe('var(--gutter)'); // without it they centred 10px right of the page
		// the page is the free area's width at most --page-max, centred in it (src/lib/guards/layout.spec.js pins the rest)
		const main = side.find((b) => b.sel === "[data-nav='side'] main:not(.bare)");
		expect(declsOf(main?.body ?? '').get('padding-left')).toBe('var(--side-content)');
	});
});

// =====================================================================================================================
describe('the viewport and the safe area (foundations/spacing)', () => {
	const html = read('src/app.html');

	it('draws under the notch and the home indicator, so every env(safe-area-inset-*) in the CSS means something', () => {
		expect(html).toMatch(
			/<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" \/>/
		);
		expect(html).toContain('<meta name="color-scheme" content="light dark" />');
	});

	it('pads what is fixed or at the bottom for the inset on every side the page can now reach', () => {
		expect(rule('main').get('padding')).toContain('env(safe-area-inset-bottom, 0px)');
		expect(rule('.toast').get('left')).toBe('max(var(--space-4), env(safe-area-inset-left, 0px))');
		expect(rule('.toast').get('right')).toBe(
			'max(var(--space-4), env(safe-area-inset-right, 0px))'
		);
		expect(rule('.edge-blur--bottom').get('height')).toBe(
			'calc(var(--edge-h) + env(safe-area-inset-bottom, 0px))'
		);
		expect(rule('.site-sidebar').get('left')).toBe('var(--side-left)');
		expect(light.get('--side-left')).toBe('max(var(--space-4), env(safe-area-inset-left, 0px))');
		expect(norm(light.get('--side-content') ?? '')).toBe(
			norm('calc(var(--side-left) + var(--side-w) + var(--space-4))')
		);
	});
});

// =====================================================================================================================
describe('the theme switch (how-to "Resolve the theme")', () => {
	it('swaps the ground, the text and the cards at once: no html or body colour transition, no data-ready flag', () => {
		expect(css).not.toMatch(/html\[data-ready\]/);
		expect(rule('html').has('transition')).toBe(false);
		expect(rule('body').has('transition')).toBe(false);
		expect(read('src/routes/+layout.svelte')).not.toMatch(/dataset\.ready|requestAnimationFrame/);
		// the wallpaper's own fade-in is a different attribute on a different element, and stays
		expect(hasRule('.wallpaper[data-ready]')).toBe(true);
	});
});

// =====================================================================================================================
describe('reduced transparency and more contrast (foundations/accessibility)', () => {
	const where = (/** @type {string[]} */ at) =>
		at.length === 1 && at[0].startsWith('@media (prefers-reduced-transparency: reduce)');
	it('turns the glass button film blur off too, with the prefixed form first', () => {
		const b = all.find((x) => where(x.at) && x.sel === '.btn::before');
		expect(b, 'a .btn::before rule inside the reduced-transparency block').toBeTruthy();
		const text = b?.body ?? '';
		expect(text.indexOf('-webkit-backdrop-filter: none')).toBeGreaterThan(-1);
		expect(text.indexOf('-webkit-backdrop-filter: none')).toBeLessThan(
			text.search(/[^-]backdrop-filter: none/)
		);
	});

	it('keeps the 97% surface with blur and highlight off on every glass surface', () => {
		const glass = rule('.glass::before', where);
		expect(glass.get('background')).toBe('var(--modal-bg) !important');
		expect(glass.get('backdrop-filter')).toBe('none !important');
		expect(rule('.glass::after', where).get('display')).toBe('none');
		for (const theme of /** @type {const} */ (['light', 'dark']))
			expect(tokenIn(theme, 'modal-bg')).toBe(
				theme === 'light' ? 'rgba(255, 255, 255, 0.97)' : 'rgba(34, 34, 38, 0.97)'
			);
	});
});

// =====================================================================================================================
describe('the callout (components/callout) and the owner dashboard that uses it', () => {
	it("is the system's recipe: radius-sm, a 3px left bar, a faint tint of the bar colour, 15px at the small weight", () => {
		const c = rule('.callout');
		expect(c.get('--c')).toBe('var(--accent)');
		expect(c.get('--pct')).toBe('6%');
		expect(c.get('padding')).toBe('var(--space-4) var(--space-5)');
		expect(c.get('border-radius')).toBe('var(--radius-sm)');
		expect(c.get('border-left')).toBe('3px solid var(--c)');
		expect(c.get('background')).toBe('color-mix(in srgb, var(--c) var(--pct), transparent)');
		expect(c.get('font-size')).toBe('var(--font-size-md)');
		expect(c.get('font-weight')).toBe('var(--fw-small)');
		expect(c.get('color')).toBe('var(--text-primary)'); // text-primary on a faint tint, never the status colour
		expect(rule('.callout--warn').get('--c')).toBe('var(--warning)');
		expect(rule('.callout--warn').get('--pct')).toBe('10%');
		expect(rule('.callout--danger').get('--c')).toBe('var(--danger)');
		expect(rule('.callout--danger').get('--pct')).toBe('8%');
		expect(rule('.callout strong').get('font-weight')).toBe('var(--fw-tap)');
	});

	const admin = read('src/routes/admin/+page.svelte');
	it('shows every notice as a callout with a bold lead clause, alert for an error and note for a standing one', () => {
		expect(admin).not.toMatch(/class="err[ "]|class="notice[ "]|\.err\b|\.notice\s*\{/);
		const sign =
			/<p class="callout callout--danger" id="adm-err" role="alert">\s*<strong>\{p\.lead\}<\/strong>/;
		expect(admin).toMatch(sign);
		expect(admin).toMatch(/aria-describedby=\{admin\.problem \? 'adm-err' : undefined\}/); // the field still points at it
		expect(admin).toMatch(
			/<p class="callout callout--danger" role="alert">\s*<strong>\{p\.lead\}<\/strong>/
		);
		expect(admin).toMatch(
			/<p class="callout callout--warn" role="alert">\s*<strong>Showing older numbers from/
		);
		expect(admin).toMatch(
			/<p class="callout callout--warn" role="note">\s*<strong>Counting is off on the server\.<\/strong>/
		);
		// a callout has no icon of its own and holds no button
		const callouts = [...admin.matchAll(/<p class="callout[\s\S]*?<\/p>/g)].map((m) => m[0]);
		expect(callouts.length).toBe(4);
		for (const c of callouts) expect(c).not.toMatch(/<Icon|<button/);
	});
});

// =====================================================================================================================
describe('the credit lines (foundations/icons)', () => {
	const settings = read('src/routes/settings/+page.svelte');
	it("prints the design system's own icon credit, with the licence a link and the changes listed", () => {
		expect(settings).toMatch(/<footer class="footer plate plate-note"/);
		expect(settings).toMatch(
			/Icons: Solar Icon Set,\s*<a[^>]*href="https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/"[^>]*rel="noopener"[^>]*>CC BY 4\.0<\/a\s*>, modified \(resized, recoloured, secondary tone 0\.45\)\./
		);
		expect(settings).toMatch(/Fonts: Quicksand and Nunito,/);
	});
});

// =====================================================================================================================
describe('the Home pieces the chrome stream owns', () => {
	const strip = read('src/lib/components/WeekStrip.svelte');
	it('names each week-strip day as the whole day, and marks today (no meaning rests on colour)', () => {
		expect(strip).toMatch(/aria-current=\{x\.today \? 'date' : undefined\}/);
		expect(strip).toMatch(/aria-label=\{dayLabel\(x\)\}/);
	});
	it('answers the pointer on every day, not only the ones with a word, and gives a press (0.12s, 0.97)', () => {
		expect(strip).toMatch(/\.wk-cell:not\(\.today\):hover \.d,/);
		expect(strip).toMatch(/\.wk-cell:active \{\s*transform: scale\(0\.97\);/);
		expect(strip).toMatch(/transition: transform 0\.12s var\(--ease\);/);
	});
	it('keeps the day type, its colour dot and its word together, and in primary ink', () => {
		const stage = read('src/lib/components/Stage.svelte');
		expect(stage).toMatch(
			/<span class="stage-type"\s*><span class="swatch"[^>]*><\/span>\{typeLabel\(M\.type\)\}<\/span\s*>/
		);
		expect(stage).toMatch(/\.stage-type \{[^}]*white-space: nowrap;/);
		const eyebrow = noComments(/\.stage-eyebrow \{([^}]*)\}/.exec(stage)?.[1] ?? '');
		expect(declsOf(eyebrow).get('color')).toBe('var(--text-primary)');
	});
	it('sets the fine print at its own leading (1.5) and the form controls at the role tracking', () => {
		expect(
			declsOf(
				noComments(/\.w \{([^}]*)\}/.exec(read('src/lib/components/Facts.svelte'))?.[1] ?? '')
			).get('line-height')
		).toBe('var(--leading-relaxed)');
		const controls = rule('textarea');
		expect(controls.get('letter-spacing')).toBe('var(--tracking-snug)');
		expect(controls.get('line-height')).toBe('var(--leading-normal)');
	});
	it('presses a small round icon control to 0.94 (foundations/motion)', () => {
		expect(rule('.btn--icon:active').get('transform')).toBe('scale(0.94)');
		expect(rule('.btn-primary.btn--icon:active').get('transform')).toBe('scale(0.94)');
	});
});

/**
 * SIZES ARE TOKENS (the stylesheet contract). A size that the system names has one home, in the :root block of
 * src/app.css, and a rule reads it with var(): a touch target is --target-touch (44px), a pointer target is
 * --target-pointer (28px), a button, an icon button and a nav link with a pointer are --control-h (36px), an event dot
 * is --dot-size, and the system's control padding is --pad-control (10px) and --field-pad-x (14px). A literal 44px or
 * 28px in a rule is a second copy that drifts, so this file reads every stylesheet the app ships (src/app.css and the
 * <style> of every component and page) and fails when one comes back. Media-query and container-query breakpoints are
 * not declarations (var() is not allowed there), so they stay literal and are not read here.
 *
 * What it does not read: the :root token blocks themselves (that is where the numbers live) and the two recipes that
 * are drawn at a fixed size of their own, below.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../..');
const read = (/** @type {string} */ rel) => readFileSync(path.join(root, rel), 'utf8');
const noComments = (/** @type {string} */ t) => t.replace(/\/\*[\s\S]*?\*\//g, '');

/** Every .svelte file under src, relative to the repo. @param {string} dir @returns {string[]} */
function svelteFiles(dir) {
	/** @type {string[]} */
	const out = [];
	for (const name of readdirSync(path.join(root, dir))) {
		const rel = `${dir}/${name}`;
		if (statSync(path.join(root, rel)).isDirectory()) out.push(...svelteFiles(rel));
		else if (name.endsWith('.svelte')) out.push(rel);
	}
	return out;
}

/** @typedef {{ file: string, at: string[], sel: string, prop: string, value: string }} Decl */
/**
 * Every declaration of a stylesheet, with its file, the at-rules it sits in and its selector.
 * @param {string} text @param {string} file @param {string[]} [at] @returns {Decl[]}
 */
function declarations(text, file, at = []) {
	/** @type {Decl[]} */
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
			out.push(...declarations(body, file, [...at, prelude.replace(/\s+/g, ' ')]));
		else if (!prelude.startsWith('@')) {
			const sel = prelude.replace(/\s+/g, ' ');
			// a declaration ends at a ; outside parentheses (a url() or a calc() has none, but be exact)
			let paren = 0;
			let cur = '';
			/** @type {string[]} */
			const parts = [];
			for (const c of body) {
				if (c === '(') paren++;
				if (c === ')') paren--;
				if (c === ';' && !paren) {
					parts.push(cur);
					cur = '';
				} else cur += c;
			}
			parts.push(cur);
			for (const p of parts) {
				const k = p.indexOf(':');
				if (k > 0)
					out.push({
						file,
						at,
						sel,
						prop: p.slice(0, k).trim(),
						value: p
							.slice(k + 1)
							.trim()
							.replace(/\s+/g, ' ')
					});
			}
		}
		i = j;
	}
	return out;
}

const FILES = ['src/app.css', ...svelteFiles('src')];
/** @type {Decl[]} */
const ALL = [];
for (const file of FILES) {
	const text = read(file);
	const css = file.endsWith('.css')
		? text
		: (/<style[^>]*>([\s\S]*?)<\/style>/.exec(text)?.[1] ?? '');
	if (css) ALL.push(...declarations(noComments(css), file));
}
/** The :root token blocks (the light, the dark, and the dark mirror under the media query) are where numbers live. */
const rules = ALL.filter((d) => !d.sel.startsWith(':root'));
const where = (/** @type {Decl} */ d) =>
	`${d.file} ${d.at.join(' ')} ${d.sel} { ${d.prop}: ${d.value} }`;

describe('the size tokens exist, once, in :root', () => {
	const rootTokens = new Map(
		ALL.filter((d) => d.file === 'src/app.css' && d.sel === ':root' && d.at.length === 0).map(
			(d) => [d.prop, d.value]
		)
	);
	it.each([
		['--target-touch', '44px'],
		['--target-pointer', '28px'],
		['--control-h', '36px'],
		['--dot-size', '6px'],
		['--pad-control', '10px'],
		['--field-pad-x', '14px']
	])('%s is %s', (name, value) => {
		expect(rootTokens.get(name)).toBe(value);
	});
});

describe('no stylesheet carries a touch or pointer target as a literal', () => {
	it('has read the stylesheets (a parser that finds nothing would pass every check below)', () => {
		expect(FILES.length).toBeGreaterThan(20);
		expect(ALL.length).toBeGreaterThan(2000);
		expect(rules.some((d) => d.sel === '.btn' && d.prop === 'padding')).toBe(true);
		expect(rules.some((d) => d.sel === '.swatch-btn' && d.prop === 'width')).toBe(true);
	});

	it('uses --target-touch for every 44px (a coarse pointer): no rule outside :root says 44px', () => {
		const bad = rules.filter((d) => /(^|[^\d.])44px/.test(d.value)).map(where);
		expect(bad).toEqual([]);
	});

	it('uses --target-pointer for every 28px target; only the switch recipe and the dialog body keep the number', () => {
		// .switch::after is the shipped 52 x 32 track's 28px knob; .modal-body is the dialog's own 28px of padding
		const own = (/** @type {Decl} */ d) => d.sel.startsWith('.switch') || d.sel === '.modal-body';
		const bad = rules.filter((d) => /(^|[^\d.])28px/.test(d.value) && !own(d)).map(where);
		expect(bad).toEqual([]);
	});

	it('gives the touch and pointer sizes to the controls that were found with a literal', () => {
		/** @type {[string, string, string, string][]} file, selector, property, expected value */
		const WANT = [
			['src/lib/components/AIPanel.svelte', '.ask-send', 'width', 'var(--target-touch)'],
			['src/lib/components/AIPanel.svelte', '.ask-send', 'height', 'var(--target-touch)'],
			['src/routes/calendar/+page.svelte', '.linklike', 'min-height', 'var(--target-pointer)'],
			['src/routes/settings/+page.svelte', '.swatch-btn', 'width', 'var(--target-pointer)'],
			['src/app.css', '.navlink', 'min-height', 'var(--target-touch)'],
			['src/app.css', '.navbtn', 'min-height', 'var(--target-touch)'],
			['src/app.css', '.input', 'min-height', 'var(--target-touch)']
		];
		for (const [file, sel, prop, value] of WANT) {
			const hit = rules.filter((d) => d.file === file && d.sel === sel && d.prop === prop);
			expect(
				hit.some((d) => d.value === value),
				`${file} ${sel} ${prop}: ${hit.map((d) => d.value).join(' | ')}`
			).toBe(true);
		}
	});
});

describe('the declarations the review found with a raw pixel size read tokens now', () => {
	// every px that is not a hairline (0.5px, 1px) or a zero; a unitless 0 is fine
	const RAW = /(^|[^\d.-])([2-9]|\d\d+)(\.\d+)?px/;
	/** @type {[string, string, string[]][]} file, selector, properties that must not carry a raw size */
	const NO_RAW = [
		['src/app.css', '.search > .icon', ['left']],
		['src/app.css', '.input--search', ['padding-inline']],
		['src/app.css', '.input', ['padding']],
		['src/app.css', '.skip', ['padding']],
		['src/app.css', '.navlink', ['padding', 'min-height']],
		['src/app.css', '.label, .badge', ['padding']],
		['src/app.css', '.chip', ['padding']],
		['src/app.css', '.btn', ['padding']],
		['src/app.css', '.btn-primary', ['padding']],
		['src/app.css', '.sb-version', ['padding']],
		['src/lib/components/AIPanel.svelte', '.ask-send', ['width', 'height']],
		['src/lib/components/ComingUp.svelte', '.ev-item', ['padding', 'min-height']],
		['src/routes/calendar/+page.svelte', '.linklike', ['min-height']],
		['src/routes/calendar/+page.svelte', '.evcount', ['width', 'height']],
		['src/routes/calendar/+page.svelte', '.dd-events li:before', ['width', 'height']],
		['src/routes/settings/+page.svelte', '.swatch-btn', ['width', 'height', '--pad']]
	];
	it.each(NO_RAW)('%s %s', (file, sel, props) => {
		const hit = rules.filter((d) => d.file === file && d.sel === sel && props.includes(d.prop));
		expect(hit.length, `${sel} has none of ${props}`).toBeGreaterThan(0);
		for (const d of hit) expect(d.value, where(d)).not.toMatch(RAW);
	});

	it('a swatch grid track and the phone dot are tokens too', () => {
		const tracks = rules.filter(
			(d) =>
				d.file === 'src/routes/settings/+page.svelte' &&
				d.sel === '.setting.stack .swatches' &&
				d.prop === 'grid-template-columns'
		);
		expect(tracks.length).toBe(2);
		for (const d of tracks) expect(d.value).toBe('repeat(4, var(--target-touch))');
	});
});

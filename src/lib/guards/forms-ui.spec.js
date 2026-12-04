/**
 * Forms, overlays and content surfaces on the design system's recipes (the maker's design system v19, General layer).
 *
 * The real components are server-rendered here (svelte/server, no DOM needed) and the markup is read back, so what
 * is pinned is what a person's browser and a screen reader are given: roles, states, labels, descriptions and which
 * element is inside which. The stylesheets are read as text for the rules that decide the look (the switch, the
 * message bubble, the dialog motion) and for the deviations the owner chose on purpose. A rule that is undone
 * fails a test here.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { render } from 'svelte/server';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import SettingsPage from '../../routes/settings/+page.svelte';
import AIPanel from '../components/AIPanel.svelte';
import EventModal from '../components/EventModal.svelte';
import LogModal from '../components/LogModal.svelte';
import PrivacyModal from '../components/PrivacyModal.svelte';
import CalendarPage from '../../routes/calendar/+page.svelte';
import { settings, setSetting } from '../state/settings.svelte.js';
import { setYourName } from '../state/yourName.svelte.js';
import { ondevice } from '../state/ondevice.svelte.js';
import { statsUi } from '../state/stats.svelte.js';
import { ui } from '../state/ui.svelte.js';
import { GLYPHS } from '../ui/icons.js';
import { ACCENTS } from '#lib/schedule/data.js';

const root = path.resolve(import.meta.dirname, '../../..');
const read = (/** @type {string} */ rel) => readFileSync(path.join(root, rel), 'utf8');
const css = read('src/app.css');
const style = (/** @type {string} */ file) =>
	/<style>([\s\S]*)<\/style>/.exec(read(file))?.[1] ?? '';

// ---- reading markup and rules back

/** @param {string} attrs @returns {Record<string, string>} */
function attrsOf(attrs) {
	/** @type {Record<string, string>} */ const out = {};
	for (const m of attrs.matchAll(/([a-zA-Z][\w:-]*)(?:="([^"]*)")?/g)) out[m[1]] = m[2] ?? '';
	return out;
}
/** Every opening tag `name` in the markup, with its attributes. @param {string} html @param {string} name */
function tags(html, name) {
	return [...html.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'g'))].map((m) => ({
		at: m.index ?? 0,
		a: attrsOf(m[1])
	}));
}
/** The id of every element in the markup. @param {string} html */
const ids = (html) => new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
/** The text of the element with this id (up to its closing tag, tags stripped). @param {string} html @param {string} id */
function textOf(html, id) {
	const m = new RegExp(`id="${id}"[^>]*>([\\s\\S]*?)</`).exec(html);
	return (m?.[1] ?? '').replace(/<[^>]*>/g, '').trim();
}
const hasClass = (/** @type {Record<string,string>} */ a, /** @type {string} */ c) =>
	(a.class ?? '').split(/\s+/).includes(c);

/**
 * The declarations of every rule whose selector list has `selector` as one of its items, joined (so a property is
 * found whether the rule is shared, `.lbl, .desc { ... }`, or its own). Nested at-rules are read through.
 * @param {string} text @param {string} selector
 */
function rule(text, selector) {
	const norm = (/** @type {string} */ x) => x.replace(/\s+/g, ' ').trim();
	const bodies = [];
	for (const m of text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g))
		if (m[1].split(',').some((x) => norm(x) === norm(selector))) bodies.push(m[2]);
	return bodies.length ? bodies.join(';') : undefined;
}
/** The value of one property in a block. @param {string | undefined} block @param {string} prop */
function decl(block, prop) {
	return new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+);?`).exec(block ?? '')?.[1]?.trim();
}

// ---- Settings

describe('the Settings page', () => {
	/** @type {string} */ let html;
	beforeAll(() => {
		setSetting('shareStats', true);
		setSetting('shareClasses', false);
		ondevice.availability = 'available';
		statsUi.collecting = false;
		html = render(SettingsPage).body;
	});

	it('has five switches, each a button with role=switch and aria-checked (never a checkbox)', () => {
		const sw = tags(html, 'button').filter((b) => hasClass(b.a, 'switch'));
		expect(sw).toHaveLength(5);
		for (const b of sw) {
			expect(b.a.role).toBe('switch');
			expect(b.a['aria-checked']).toMatch(/^(true|false)$/);
			expect(b.a.type).toBe('button');
		}
		expect(tags(html, 'input').filter((i) => i.a.type === 'checkbox')).toHaveLength(0);
	});

	it('names each switch by its title and describes it by its hint', () => {
		const all = ids(html);
		for (const b of tags(html, 'button').filter((x) => hasClass(x.a, 'switch'))) {
			expect(all.has(b.a['aria-labelledby'])).toBe(true);
			expect(all.has(b.a['aria-describedby'])).toBe(true);
			expect(textOf(html, b.a['aria-labelledby']).length).toBeGreaterThan(3);
		}
		expect(textOf(html, 'sw-notify')).toBe('Class reminders');
		expect(textOf(html, 'sw-h24')).toBe('24-hour time');
	});

	it('has an optional name field in Your school: a visible label, a hint that says it stays on the phone, and plain text-field behaviour', () => {
		const input = tags(html, 'input').find((i) => i.a.id === 'your-name');
		expect(input, 'the name field').toBeDefined();
		const a = input?.a ?? {};
		expect(a.type).toBe('text');
		expect(hasClass(a, 'input')).toBe(true); // the same field as every other: 44px on a phone, 40px on a mouse
		// a visible label tied to it, and the hint tied to it as its description
		expect(html).toMatch(/<label class="lbl[^"]*" for="your-name">Your name \(optional\)<\/label>/);
		expect(ids(html).has(a['aria-describedby'])).toBe(true);
		expect(textOf(html, a['aria-describedby'])).toBe(
			'Home says hello with it. It stays on this phone and is never sent anywhere.'
		);
		// a first name is suggested, not required; the browser neither remembers nor corrects it
		expect(a.placeholder).toBe('First name');
		expect(a.autocomplete).toBe('off');
		expect(a.autocapitalize).toBe('words');
		expect(a.autocorrect).toBe('off');
		expect(a.spellcheck).toBe('false');
		expect(a.dir).toBe('auto'); // an Arabic or Hebrew name types from the right
		// no length limit in UTF-16 units: the limit is 20 whole characters, kept by the cleaner (an emoji is two units)
		expect(a).not.toHaveProperty('maxlength');
		// it sits in the first card, "Your school", after the switches and not inside a switch row
		const school = html.slice(html.indexOf('Your school'), html.indexOf('>Display<'));
		expect(school).toContain('id="your-name"');
		expect(school.indexOf('24-hour time')).toBeLessThan(school.indexOf('id="your-name"'));
		// empty until a student types one
		expect(a.value ?? '').toBe('');
	});

	it('shows the saved name in the field, and the Share card says the name stays on the phone', () => {
		setYourName('Maya');
		try {
			const named = render(SettingsPage).body;
			expect(tags(named, 'input').find((i) => i.a.id === 'your-name')?.a.value).toBe('Maya');
		} finally {
			setYourName('');
		}
		expect(html).toContain('Your name stays on your phone.');
	});

	it('makes the whole row the target: each switch row is a <label> around the text and the switch', () => {
		for (const id of ['p0', 'h24', 'notify', 'stats', 'classes']) {
			const row = new RegExp(`<label class="setting switch-row[^"]*">([\\s\\S]*?)</label>`, 'g');
			const rows = [...html.matchAll(row)].map((m) => m[1]);
			const mine = rows.find((r) => r.includes(`id="sw-${id}"`));
			expect(mine, id).toBeTruthy();
			expect(mine).toContain('class="switch');
			expect(mine).toContain(`id="sw-${id}-d"`);
		}
		// the row that is a button, not a switch, is not inside a label (a label around a button would double-fire)
		const view = html.slice(html.indexOf('What is shared') - 400, html.indexOf('What is shared'));
		expect(view).not.toMatch(/<label[^>]*>(?![\s\S]*<\/label>)/);
	});

	it('greys out the class-names switch (disabled) while counting is off, and never the others', () => {
		setSetting('shareStats', false);
		const off = render(SettingsPage).body;
		const sw = tags(off, 'button').filter((b) => hasClass(b.a, 'switch'));
		expect(sw.map((b) => 'disabled' in b.a)).toEqual([false, false, false, false, true]);
		setSetting('shareStats', true);
	});

	it('makes every segmented control a radiogroup with one option selected and one Tab stop', () => {
		const groups = [
			...html.matchAll(
				/<div class="seg[^"]*" role="([^"]+)" aria-label="([^"]+)"[^>]*>([\s\S]*?)<\/div>/g
			)
		];
		expect(groups.map((g) => g[2])).toEqual([
			'Grade level',
			'Lunch',
			'Navigation',
			'Theme',
			'Remind me before'
		]);
		for (const g of groups) {
			expect(g[1], g[2]).toBe('radiogroup');
			const radios = tags(g[3], 'button').map((b) => b.a);
			expect(radios.length).toBeGreaterThanOrEqual(2);
			for (const r of radios) expect(r.role).toBe('radio');
			expect(
				radios.filter((r) => r['aria-checked'] === 'true'),
				g[2]
			).toHaveLength(1);
			expect(
				radios.filter((r) => r.tabindex === '0'),
				g[2]
			).toHaveLength(1);
			expect(radios.find((r) => r.tabindex === '0')?.['aria-checked']).toBe('true');
			expect(radios.every((r) => !('aria-pressed' in r))).toBe(true);
		}
	});

	it('makes the accent swatches a radiogroup too, one option chosen and one Tab stop', () => {
		const m =
			/<div class="swatches[^"]*" role="([^"]+)" aria-label="Accent color"[^>]*>([\s\S]*?)<\/div>/.exec(
				html
			);
		expect(m?.[1]).toBe('radiogroup');
		const radios = tags(m?.[2] ?? '', 'button').map((b) => b.a);
		expect(radios).toHaveLength(8);
		expect(radios.every((r) => r.role === 'radio' && r['aria-label'])).toBe(true);
		expect(radios.filter((r) => r['aria-checked'] === 'true')).toHaveLength(1);
		expect(radios.filter((r) => r.tabindex === '0')).toHaveLength(1);
	});

	it('lays the eight swatches out as two even sets of four, in document order, so a wrap is always 4 + 4', () => {
		const m = /<div class="swatches[^"]*" role="radiogroup"[^>]*>([\s\S]*?)<\/div>/.exec(html);
		const sets = (m?.[1] ?? '').split('<span class="swatch-set').slice(1);
		expect(sets).toHaveLength(2);
		expect(sets.map((x) => tags(x, 'button').length)).toEqual([4, 4]);
		// the order of the radios is the order of the accents, whichever set they are in
		const all = tags(m?.[1] ?? '', 'button').map((b) => b.a['aria-label']);
		expect(all).toEqual(Object.keys(ACCENTS));
	});

	it('shows "Ready" as a success Badge with an icon (a word and an icon, 12% success tint)', () => {
		// The icon is a span of its own (the system's 1em box), so read up to the word, not to the first </span>.
		const m = /<span class="badge badge--success[^"]*">([\s\S]*?Ready)<\/span>/.exec(html);
		expect(m).not.toBeNull();
		expect(m?.[1]).toContain('<svg');
		expect(m?.[1]).toContain('Ready');
		expect(html).not.toContain('od-ready');
	});

	it('shows the "not collecting" note as a Callout outside the rows card, not as a row inside it', () => {
		const m = /<p class="callout[^"]*" role="note">([\s\S]*?)<\/p>/.exec(html);
		expect(m?.[1]).toContain('<strong>Not collecting right now.</strong>');
		// the privacy card's rows end before the note
		const privacy = html.slice(html.indexOf('id="privacy"'));
		const rowsEnd = privacy.indexOf('</div>', privacy.indexOf('What is shared'));
		expect(privacy.indexOf('class="callout')).toBeGreaterThan(rowsEnd);
		expect(html).not.toContain('setting note');
	});

	it('names what its buttons do: "View update log", not "View"', () => {
		expect(html).toContain('<span>View update log</span>');
		expect(html).not.toContain('<span>View</span>');
	});

	it('groups a period’s fields by spacing, not by a box inside the card (and fills them like every card input)', () => {
		const s = style('src/routes/settings/+page.svelte');
		const row = rule(s, '.class-row');
		expect(row).toBeTruthy();
		for (const p of ['background', 'border', 'border-radius', 'padding'])
			expect(decl(row, p), p).toBeUndefined();
		expect(s).not.toMatch(/\.class-row \.input/); // no override: .card .input gives the card's fill (--bg)
	});

	it('keeps a description to a readable line, and lets the phone rows keep the card padding', () => {
		const s = style('src/routes/settings/+page.svelte');
		expect(decl(rule(s, '.desc'), 'max-width')).toBe('var(--prose-max)');
		const phone = s.slice(s.indexOf('@media (max-width: 520px)'));
		expect(phone.slice(0, phone.indexOf('@media (max-width: 520px) and'))).not.toMatch(
			/\.setting\s*\{[^}]*padding/
		);
	});

	it('sets the option names of a segmented control in text-primary (they carry meaning)', () => {
		expect(
			decl(rule(style('src/routes/settings/+page.svelte'), '.setting .seg button'), 'color')
		).toBe('var(--text-primary)');
	});

	it('uses a 28px swatch target for a pointer and the system focus ring, drawn outside the selected ring', () => {
		const s = style('src/routes/settings/+page.svelte');
		const b = rule(s, '.swatch-btn');
		expect(decl(b, 'width')).toBe('var(--target-pointer)');
		expect(decl(b, 'height')).toBe('var(--target-pointer)');
		expect(css).toMatch(/--target-pointer:\s*28px/);
		expect(decl(rule(s, '.swatch-btn:focus-visible::after'), 'box-shadow')).toBe(
			'var(--focus-ring)'
		);
		expect(s).not.toMatch(/0 0 0 4px var\(--accent-text\)/); // the bespoke ring is gone
	});
});

// ---- the switch's CSS and the segmented control

describe('the switch recipe (components/switch)', () => {
	const block = css.slice(css.indexOf('/* ===== SWITCH'), css.indexOf('/* ===== INPUTS'));
	it('is the 52 by 32 track with a white 28px knob that travels 20px, on the system motion', () => {
		const sw = rule(block, '.switch');
		expect(decl(sw, 'width')).toBe('52px');
		expect(decl(sw, 'height')).toBe('32px');
		expect(decl(sw, 'background')).toBe('var(--switch-off)');
		expect(decl(sw, 'transition')).toBe('background 0.2s var(--ease)');
		const knob = rule(block, '.switch::after');
		expect(decl(knob, 'width')).toBe('28px');
		expect(decl(knob, 'height')).toBe('28px');
		expect(decl(knob, 'background')).toBe('var(--switch-knob)');
		expect(decl(knob, 'transition')).toBe('transform var(--t-med)');
		expect(decl(rule(block, ".switch[aria-checked='true']"), 'background')).toBe(
			'var(--accent-fill)'
		);
		expect(decl(rule(block, ".switch[aria-checked='true']::after"), 'transform')).toBe(
			'translateX(20px)'
		);
	});
	it('is driven by aria-checked on a button, not by a hidden checkbox, and has no outline (owner decision D1)', () => {
		expect(block).not.toMatch(/:has\(\s*>\s*input/);
		expect(block).not.toContain('control-outline');
		expect(block).not.toContain('gswitch');
		expect(decl(rule(block, '.switch:disabled'), 'opacity')).toBe('0.5');
	});
	it('stops the knob’s spring under reduced motion', () => {
		expect(block).toMatch(
			/prefers-reduced-motion: reduce\)\s*\{\s*\.switch::after\s*\{\s*transition:\s*none/
		);
	});
});

describe('the input recipes (components/text-field)', () => {
	it('has the invalid state, the error and the hint', () => {
		expect(decl(rule(css, ".input[aria-invalid='true']"), 'border-color')).toBe('var(--danger)');
		expect(decl(rule(css, '.field-error'), 'color')).toBe('var(--danger-text)');
		expect(decl(rule(css, '.field-hint'), 'color')).toBe('var(--text-secondary)');
		// declared after the focus rule, as the system's code is
		expect(css.indexOf(".input[aria-invalid='true']")).toBeGreaterThan(
			css.indexOf('.input:focus-visible')
		);
	});
	it('has the search capsule: a pill field with a 16px glyph in its left edge', () => {
		expect(decl(rule(css, '.input--search'), 'border-radius')).toBe('var(--radius-pill)');
		expect(decl(rule(css, '.search > .icon'), 'font-size')).toBe('var(--icon-size-sm)');
		// the glyph sits where a field's text starts: the field's inline padding, a token
		expect(decl(rule(css, '.search > .icon'), 'left')).toBe('var(--field-pad-x)');
		expect(decl(rule(css, '.input'), 'padding')).toBe('var(--pad-control) var(--field-pad-x)');
		expect(decl(rule(css, '.input--search'), 'padding-inline')).toBe(
			'var(--space-10) var(--space-4)'
		);
	});
});

describe('the Badge, Label and Callout recipes', () => {
	it('share one 11px, tracked, uppercase pill', () => {
		const b = rule(css, '.badge');
		expect(b).toBeTruthy();
		expect(rule(css, '.label')).toContain('background');
		expect(decl(b, 'font-size')).toBe('var(--font-size-2xs)');
		expect(decl(b, 'font-weight')).toBe('var(--fw-caps)');
		expect(decl(b, 'letter-spacing')).toBe('var(--tracking-wide)');
		expect(decl(b, 'text-transform')).toBe('uppercase');
		expect(decl(b, 'border-radius')).toBe('var(--radius-pill)');
	});
	it('give a label the neutral wash and a status badge 12% of its colour, with its own text token', () => {
		expect(decl(rule(css, '.label'), 'background')).toBe('var(--fill-subtle)');
		expect(decl(rule(css, '.badge--success'), 'background')).toBe(
			'color-mix(in srgb, var(--success) 12%, transparent)'
		);
		expect(decl(rule(css, '.badge--success'), 'color')).toBe('var(--success-text)');
		expect(decl(rule(css, '.badge--danger'), 'color')).toBe('var(--danger-text)');
		expect(decl(rule(css, '.badge--warning'), 'background')).toBe(
			'color-mix(in srgb, var(--warning) 14%, transparent)'
		);
	});
	it('draw a callout with a 3px edge and a faint tint: 6% accent, 10% warning, 8% danger', () => {
		const c = rule(css, '.callout');
		expect(decl(c, 'border-left')).toBe('3px solid var(--c)');
		expect(decl(c, 'border-radius')).toBe('var(--radius-sm)');
		expect(decl(c, 'background')).toBe('color-mix(in srgb, var(--c) var(--pct), transparent)');
		expect(decl(rule(css, '.callout--warn'), '--pct')).toBe('10%');
		expect(decl(rule(css, '.callout--danger'), '--pct')).toBe('8%');
		expect(decl(c, '--pct')).toBe('6%');
	});
});

// ---- the Home Ask panel

describe('the Ask panel', () => {
	const M = /** @type {any} */ ({ real: [{ key: 'LUNCH' }] });
	const html = render(AIPanel, { props: { M, today: { y: 2026, m: 11, d: 16 } } }).body;

	it('has a solid text-field capsule, never a glass one inside the card (owner decision D4)', () => {
		const input = tags(html, 'input')[0];
		expect(hasClass(input.a, 'input')).toBe(true);
		expect(hasClass(input.a, 'input--search')).toBe(true);
		expect(input.a['aria-label']).toBe('Ask about your schedule');
		expect(input.a.placeholder).toBe('Ask anything');
		expect(html).toContain('class="search ask-search');
		expect(html).not.toMatch(/class="[^"]*\bglass\b/);
		expect(html).not.toContain('data-material');
		expect(read('src/lib/components/AIPanel.svelte')).not.toMatch(/use:lens|glass-lens/);
	});

	it('shows the send button only when there is text', () => {
		expect(html).not.toContain('ask-send'); // the field is empty
		expect(read('src/lib/components/AIPanel.svelte')).toMatch(
			/\{#if question\.trim\(\)\}\s*<button\s+class="btn-primary btn--icon ask-send"/
		);
	});

	it('draws the send button with the composer’s up arrow, a Solar glyph through the Icon component', () => {
		expect(Object.keys(GLYPHS)).toContain('send');
		expect(GLYPHS.send).toContain('stroke-width="1.5"'); // line-duotone, the system's stroke
		expect(GLYPHS.send).toContain('opacity'); // the shaft is the secondary tone
		expect(read('src/lib/components/AIPanel.svelte')).toMatch(
			/ask-send"[\s\S]{0,160}?<Icon name="send" size=\{ICON_TOOLBAR\}/
		);
	});

	it('puts the follow-up chips in a labelled group', () => {
		const g = tags(html, 'div').find((d) => hasClass(d.a, 'ask-chips'));
		expect(g?.a.role).toBe('group');
		expect(g?.a['aria-label']).toBe('Suggested questions');
	});

	it('has the answer log in the page before the first answer, so a screen reader hears each reply', () => {
		const log = tags(html, 'div').find((d) => hasClass(d.a, 'msg-list'));
		expect(log?.a.role).toBe('log');
		expect(log?.a['aria-live']).toBe('polite');
		expect(log?.a['aria-label']).toBe('Answer');
		expect(html).not.toContain('<article'); // no reply yet, but the log is there
	});

	it('draws the reply as the system’s bare .msg-ai article with a model label, with no tile of its own', () => {
		const src = read('src/lib/components/AIPanel.svelte');
		expect(src).toMatch(/<article\s+class="msg-ai ask-answer"[^>]*aria-label="Assistant reply"/);
		expect(src).toMatch(/<div class="msg-model">\{answer\.src\}<\/div>/);
		const own = rule(style('src/lib/components/AIPanel.svelte'), '.ask-answer');
		for (const p of ['background', 'border', 'border-radius', 'padding', 'box-shadow'])
			expect(decl(own, p), p).toBeUndefined();
		expect(decl(rule(css, '.msg-ai'), 'max-width')).toBe('90%');
		expect(decl(rule(css, '.msg-model'), 'font-size')).toBe('var(--font-size-xs)');
		expect(decl(rule(css, '.msg-model'), 'margin-top')).toBe('var(--space-1)');
		expect(decl(rule(css, '.msg-model'), 'color')).toBe('var(--text-secondary)');
	});

	it('labels the reply with the model the server reports, not a generic word', () => {
		const src = read('src/lib/components/AIPanel.svelte');
		expect(src).toContain("import { modelLabel } from '#lib/ai/model-label.js'");
		expect(src).toMatch(/if \(text\) src = modelLabel\(j\.provider\)/);
	});

	it('names its icon-only buttons with a tooltip, and draws the refresh glyph at the toolbar size', () => {
		const refresh = tags(html, 'button').find((b) => hasClass(b.a, 'brief-refresh'));
		expect(refresh?.a['aria-label']).toBe('Rewrite briefing');
		expect(refresh?.a.title).toBe('Rewrite briefing');
		// The glyph is the system's 1em icon box at the toolbar size (21px comes from --icon-size-toolbar), not a pixel attribute.
		expect(html).toMatch(/brief-refresh[\s\S]*?<span class="icon icon--toolbar"/);
	});

	it('uses the system’s Label for the briefing tag', () => {
		expect(html).toMatch(/<span class="label brief-badge[^"]*"/);
	});
});

// ---- dialogs

describe('the dialogs', () => {
	it('every dialog has a label and a description that exist in the page, and a named Close', () => {
		ui.event = { t: 'Theatre Show', y: 2026, m: 11, d: 17, time: '7 PM' };
		ui.logOpen = true;
		ui.privacyOpen = true;
		for (const [Comp, label] of /** @type {const} */ ([
			[EventModal, 'ev-title'],
			[LogModal, 'log-title'],
			[PrivacyModal, 'priv-title']
		])) {
			const html = render(Comp).body;
			const d = tags(html, 'dialog')[0];
			const all = ids(html);
			expect(d.a['aria-labelledby'], label).toBe(label);
			expect(all.has(d.a['aria-labelledby'])).toBe(true);
			expect(d.a['aria-describedby'], label).toBeTruthy();
			expect(all.has(d.a['aria-describedby'])).toBe(true);
			expect(textOf(html, d.a['aria-describedby']).length).toBeGreaterThan(10);
			const close = tags(html, 'button').find((b) => b.a['aria-label'] === 'Close');
			expect(close?.a.title).toBe('Close');
		}
		ui.event = null;
		ui.logOpen = false;
		ui.privacyOpen = false;
	});

	it('describes the event by its date, the log and What’s new by one hidden sentence', () => {
		ui.event = { t: 'Theatre Show', y: 2026, m: 11, d: 17 };
		expect(textOf(render(EventModal).body, 'ev-when')).toBe('Tuesday, November 17');
		ui.event = null;
		ui.logOpen = true;
		const log = render(LogModal).body;
		expect(log).toMatch(/<p class="sr-only" id="log-desc">Every version, newest first\./);
		ui.logOpen = false;
		const wn = read('src/lib/components/WhatsNew.svelte');
		expect(wn).toContain('aria-describedby="wn-desc"');
		expect(wn).toMatch(/<p class="sr-only" id="wn-desc">/);
		expect(decl(rule(css, '.sr-only'), 'position')).toBe('absolute');
	});

	it('ends each dialog with the shared .modal-actions row (the event and the log get a Done button)', () => {
		ui.event = { t: 'Theatre Show', y: 2026, m: 11, d: 17 };
		const ev = render(EventModal).body;
		expect(ev).toMatch(/<div class="modal-actions">[\s\S]*<span>Done<\/span>/);
		ui.event = null;
		ui.logOpen = true;
		const log = render(LogModal).body;
		expect(log).toMatch(/<div class="modal-actions log-actions[^"]*">[\s\S]*<span>Done<\/span>/);
		ui.logOpen = false;
		ui.privacyOpen = true;
		expect(render(PrivacyModal).body).toMatch(/<div class="modal-actions priv-actions[^"]*">/);
		ui.privacyOpen = false;
		expect(read('src/lib/components/WhatsNew.svelte')).toContain(
			'class="modal-actions wn-actions"'
		);
		const row = rule(css, '.modal-actions');
		expect(decl(row, 'justify-content')).toBe('flex-end');
		expect(decl(row, 'gap')).toBe('var(--space-3)');
		expect(decl(row, 'margin-top')).toBe('var(--space-6)');
		for (const f of ['PrivacyModal', 'WhatsNew']) {
			const s = style(`src/lib/components/${f}.svelte`);
			expect(s).not.toMatch(/margin-top:\s*var\(--space-[56]\);\s*\}\s*(?:\/\*|@|$)/); // no private action row spacing left
		}
	});

	it('draws the version of each update-log entry as the system’s neutral Label, the same for every entry', () => {
		ui.logOpen = true;
		const html = render(LogModal).body;
		const vers = [...html.matchAll(/<span class="([^"]*log-ver[^"]*)">v/g)].map((m) => m[1]);
		expect(vers.length).toBeGreaterThan(3);
		for (const v of vers) expect(v).toMatch(/^label log-ver /);
		expect(html).not.toMatch(/log-ver[^"]*\sold/);
		ui.logOpen = false;
	});

	it('gives the update list a name, and a role, so the keyboard and a screen reader can reach it', () => {
		ui.logOpen = true;
		const list = tags(render(LogModal).body, 'div').find((d) => hasClass(d.a, 'log-list'));
		expect(list?.a.role).toBe('region');
		expect(list?.a['aria-label']).toBe('Update history');
		ui.logOpen = false;
		expect(read('src/lib/components/LogModal.svelte')).toContain(
			'scroller.tabIndex = scroller.scrollHeight'
		);
	});

	it('opens with a 0.9 to 1 scale and a scrim fade, and the scrim stays flat (never blurred)', () => {
		expect(decl(rule(css, '.modal[open]'), 'animation')).toBe('modal-in var(--t-med)');
		expect(decl(rule(css, '.modal[open]::backdrop'), 'animation')).toBe('scrim-in var(--t-med)');
		expect(css).toMatch(
			/@keyframes modal-in\s*\{\s*from\s*\{\s*opacity:\s*0;\s*transform:\s*scale\(0\.9\);/
		);
		expect(css).toMatch(/@keyframes scrim-in\s*\{\s*from\s*\{\s*opacity:\s*0;/);
		expect(decl(rule(css, '.modal::backdrop'), 'background')).toBe('var(--scrim)');
		expect(rule(css, '.modal::backdrop')).not.toMatch(/blur/);
		// the universal reduce rule does not reach ::backdrop, so it has its own
		expect(css).toMatch(
			/prefers-reduced-motion: reduce\)\s*\{\s*\.modal\[open\]::backdrop\s*\{\s*animation:\s*none/
		);
	});
});

// ---- Calendar

describe('the Calendar page', () => {
	const src = read('src/routes/calendar/+page.svelte');
	it('shows the live status as a success Badge with a word and an icon, and a sentence beside it', () => {
		expect(src).toMatch(
			/<span class="badge badge--success"><Icon name="check" size=\{ICON_SM\} \/>Live<\/span>/
		);
		expect(src).toContain('<span class="cal-status">Synced from the school calendar</span>');
		expect(src).not.toMatch(/class="led"|\.led\b/);
	});
	it('names the update button by what it updates', () => {
		expect(src).toContain("'Update calendar'");
	});
	it('draws the event count as the neutral Label, not the pressed-chip wash', () => {
		expect(src).toMatch(/<span class="label evcount">/);
		expect(rule(style('src/routes/calendar/+page.svelte'), '.evcount')).not.toMatch(/accent-soft/);
	});
	it('keeps "Show all N events" in the page, with aria-expanded and a way back', () => {
		expect(src).toMatch(/aria-expanded=\{showAll\}/);
		expect(src).toContain('onclick={() => (showAll = !showAll)}');
		// the button's words flip with the state ("Show fewer" when open), and the count in them is set in the figure face
		expect(src).toMatch(
			/\{#if showAll\}Show fewer\{:else\}Show all <span class="digits">\{events\.length\}<\/span> events\{\/if\}/
		);
		expect(src).toMatch(/\{#if events\.length > EVENTS_SHOWN\}/); // not removed once it is open
	});
	it('names the month arrows with a tooltip', () => {
		expect(src).toContain('title="Previous month"');
		expect(src).toContain('title="Next month"');
	});
	it('renders the page (server side) with the status absent until a sync has succeeded', () => {
		const html = render(CalendarPage).body;
		expect(html).not.toContain('badge--success');
		expect(html).toContain('Update calendar');
	});
});

// ---- decisions the owner made on purpose

describe('named deviations the owner chose', () => {
	it('D3: the wallpaper legibility tints stay (plate 50%, dialog over a photo 80%)', () => {
		const flat = css.replace(/\s+/g, '');
		expect(flat).toContain('--glass-plate-light:rgba(255,255,255,0.5)');
		expect(flat).toContain('--glass-plate-dark:rgba(28,28,32,0.5)');
		expect(flat).toContain('--glass-dialog-photo-light:rgba(255,255,255,0.8)');
	});
	it('D6: the hero glass cards on a photo are radius 28, and chips stay pills', () => {
		const stage = style('src/lib/components/Stage.svelte');
		expect(decl(rule(stage, '.stage-plate:global(.glass)'), 'border-radius')).toContain(
			'var(--radius-xl)'
		);
		expect(decl(rule(css, '.glass.plate-chip'), 'border-radius')).toBe('var(--radius-pill)');
	});
});

// ---- the popover preset and the dashboard

describe('the Popover preset (components/popover)', () => {
	it('is Opaque glass with the strong hairline, the popover shadow and radius-sm', () => {
		const p = rule(css, '.glass.glass-popover');
		expect(decl(p, '--g-tint')).toBe('var(--glass-popover-light)');
		expect(decl(p, '--g-filter')).toBe('var(--glass-popover-filter)');
		expect(decl(p, '--g-edge')).toBe('var(--glass-border-light-strong)');
		expect(decl(p, 'box-shadow')).toBe('var(--glass-shadow-popover)');
		expect(decl(p, 'border-radius')).toBe('var(--radius-sm)');
		expect(decl(rule(css, "[data-theme$='dark'] .glass.glass-popover"), '--g-edge')).toBe(
			'var(--glass-border-dark-strong)'
		);
	});
	it('is what the chart’s hover card uses, with no radius or shadow of its own', () => {
		const chart = read('src/lib/components/admin/ColumnChart.svelte');
		expect(chart).toContain('class="tip glass glass-popover"');
		expect(chart).not.toMatch(/data-material="opaque"/);
		const tip = rule(style('src/lib/components/admin/ColumnChart.svelte'), '.tip');
		expect(decl(tip, 'border-radius')).toBeUndefined();
		expect(decl(tip, 'box-shadow')).toBeUndefined();
	});
	it('draws the table rules in the edge token and the skeleton in the neutral fill, not the chart gridline', () => {
		const chart = style('src/lib/components/admin/ColumnChart.svelte');
		expect(decl(rule(chart, 'td'), 'border-bottom')).toBe('0.5px solid var(--edge)');
		const adm = style('src/routes/admin/+page.svelte');
		expect(decl(rule(adm, '.skeleton'), 'background')).toBe('var(--fill-subtle)');
	});
});

describe('the owner dashboard notices (components/callout)', () => {
	const adm = read('src/routes/admin/+page.svelte');
	it('are Callouts: danger with role=alert for an error, warn for the counting-off note', () => {
		// the sign-in error (an error that appears after an action) and the failed first load
		expect(adm.match(/class="callout callout--danger"[^>]*role="alert"/g)).toHaveLength(2);
		// the stale-numbers notice is something to check, not an error: warn
		expect(adm).toMatch(/class="callout callout--warn" role="alert"/);
		expect(adm).not.toContain('class="err"'); // no hand-rolled error text is left
		expect(adm).toMatch(/class="callout callout--warn" role="note"/);
		expect(style('src/routes/admin/+page.svelte')).not.toMatch(/\.notice\s*\{/);
	});
	it('makes the time range a radiogroup', () => {
		expect(adm).toMatch(/role="radiogroup" aria-label="Time range" use:radioGroup/);
		expect(adm).not.toMatch(/aria-pressed=\{askRange/);
	});
});

describe('settings state is left alone', () => {
	it('still goes through setSetting (the localStorage contract)', () => {
		setSetting('h24', true);
		expect(settings.h24).toBe(true);
		setSetting('h24', false);
		const page = read('src/routes/settings/+page.svelte');
		for (const key of ['showP0', 'h24', 'shareClasses', 'accent'])
			expect(page, key).toContain(`setSetting('${key}'`);
		expect(page).toContain('enableNotify');
	});
});

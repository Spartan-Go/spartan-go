/**
 * One source of words. src/lib/stats/privacy.js is what the Settings screen and the "What is shared" dialog show;
 * docs/privacy.md is what the school's IT team reads. This fails when they stop matching, or when the schema
 * grows a field the words do not cover.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { PRIVACY } from './privacy.js';
import { readRepo } from '../guards/docs.js';
import {
	PING_KEYS,
	K_THRESHOLD,
	RETENTION_DAYS,
	MAX_BODY_BYTES,
	MAX_ASK,
	MAX_NAME_CHARS,
	MAX_NAMES,
	MAX_CLASS_WORDS
} from './stats-shared.js';
import { MAX_DISTINCT_NAMES, MIN_KEY_CHARS, MIN_DAY_PINGS, SHARDS } from '../server/stats.js';

/** Collapse every run of whitespace, so line breaks in the docs do not matter. @param {string} s */
const flat = (s) => s.replace(/\s+/g, ' ');
const read = (/** @type {string} */ rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const docs = flat(read('../../../docs/privacy.md'));

/** Every sentence the screen shows. */
const sentences = () => [
	PRIVACY.stats.label,
	PRIVACY.stats.desc,
	PRIVACY.classes.label,
	PRIVACY.classes.desc,
	PRIVACY.notCollecting,
	PRIVACY.firstOpen,
	PRIVACY.timing,
	...PRIVACY.shared.map((s) => s.text),
	PRIVACY.optIn.text,
	...PRIVACY.never,
	PRIVACY.separate.name,
	PRIVACY.separate.text,
	PRIVACY.rules.summary,
	PRIVACY.rules.retention
];

describe('docs/privacy.md and the screen say the same thing', () => {
	for (const line of sentences())
		it(`has: ${line.slice(0, 64)}${line.length > 64 ? '…' : ''}`, () => {
			expect(docs).toContain(flat(line));
		});

	it('names every field a count can hold, and the fields in the words are exactly the schema', () => {
		const described = [...PRIVACY.shared, PRIVACY.optIn].flatMap((s) =>
			s.fields.split(',').map((f) => f.trim())
		);
		expect([...described].sort()).toEqual([...PING_KEYS].sort());
		for (const k of PING_KEYS) expect(docs).toContain('`' + k + '`');
	});

	it('states the same numbers the code enforces', () => {
		expect(K_THRESHOLD).toBe(5);
		expect(docs).toContain('at least 5 students');
		expect(docs).toContain(`${RETENTION_DAYS} days`);
		expect(docs).toContain(`${MAX_BODY_BYTES / 1024} KB`);
		expect(docs).toContain(String(MAX_ASK));
		expect(docs).toContain(`${MAX_NAME_CHARS} characters`);
		expect(docs).toContain(MAX_DISTINCT_NAMES.toLocaleString('en-US'));
		expect(docs).toContain(`at least ${MIN_KEY_CHARS} characters`);
		expect(docs).toContain(`split into ${SHARDS} parts`);
		expect(docs).toContain(`(0 to ${SHARDS - 1})`);
		expect(docs).toContain(`at least ${MIN_DAY_PINGS} devices`);
		expect(docs).toContain(`up to ${MAX_NAMES} of each`);
		expect(docs).toContain(`at most ${MAX_CLASS_WORDS} words`);
	});

	it('states the same timings the phone uses (a stubbed storage, so the phone module can load)', async () => {
		vi.resetModules();
		vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
		const { RESUME_GAP_MS, RETRY_MS, RETRIES, IDLE_MS, PROBE_KEY } =
			await import('../state/stats.svelte.js');
		vi.unstubAllGlobals();
		expect(docs).toContain(`at most once every ${RESUME_GAP_MS / 60000} minutes`);
		expect(docs).toContain(`about ${RETRY_MS / 60000} to ${(2 * RETRY_MS) / 60000} minutes`);
		expect(docs).toContain(`up to three more times`);
		expect(RETRIES).toBe(3);
		expect(docs).toContain(`About ${IDLE_MS / 1000} seconds after the app opens`);
		expect(docs).toContain('`' + PROBE_KEY + '`');
	});

	it('covers where it is stored, who can see it, how to turn it off and on, and the limits', () => {
		for (const needle of [
			'Cloudflare D1',
			'`stats_kv`',
			'`daily/YYYY-MM-DD/N`',
			'`totals/N`',
			'`totals`',
			'`classes`',
			'`teachers`',
			'STATS_ENABLED',
			'STATS_KEY',
			'/api/stats/config',
			'/api/stats/ping',
			'/api/stats/summary',
			'x-stats-key',
			'Settings → Privacy',
			'What is shared',
			'ships **OFF**',
			'Honest limits',
			'Cloudflare keeps its own records',
			'The website host',
			'Cloudflare Web Analytics',
			'no third-party script',
			'cannot be removed one by one',
			'GLM',
			'not an official school app'
		])
			expect(docs.toLowerCase()).toContain(needle.toLowerCase());
	});

	it('lists every localStorage key the app keeps', () => {
		for (const key of [
			'spartan.settings',
			'spartan.names',
			'spartan.meta',
			'spartan.live',
			'spartan.wallpaper',
			'spartan.seen',
			'spartan.stats',
			'spartan.stats.probe'
		])
			expect(docs).toContain('`' + key);
	});
});

describe('the guides', () => {
	it('document the env vars, the new key, and point at the privacy page (each in the guide that holds it)', () => {
		/** @type {Record<string, string[]>} */
		const where = {
			'README.md': ['docs/privacy.md'],
			'docs/usage-counts.md': ['STATS_ENABLED', 'STATS_KEY', 'spartan.stats', 'docs/privacy.md'],
			'docs/contracts.md': [
				'spartan.stats',
				'shareStats',
				'shareClasses',
				'#import=',
				'spartan.stats.probe'
			]
		};
		for (const [file, needles] of Object.entries(where))
			for (const needle of needles) expect(flat(readRepo(file)), file).toContain(needle);
	});
});

describe('the words themselves', () => {
	it('are plain: no emoji, no markup, no jargon a 12 year old would trip on, no long sentences', () => {
		for (const line of sentences()) {
			expect(line).not.toMatch(/\p{Extended_Pictographic}/u);
			expect(line).not.toMatch(/[<>{}`]/);
			expect(line).not.toMatch(
				/localStorage|JSON|\bAPI\b|endpoint|payload|hash|identifier|anonymi[sz]ed/i
			);
			for (const sentence of line.split(/(?<=[.!?])\s+/))
				expect(sentence.split(/\s+/).length).toBeLessThanOrEqual(45);
		}
	});

	it('say the two switches’ promises exactly as the brief does', () => {
		expect(PRIVACY.stats.label).toBe('Share anonymous usage counts');
		expect(PRIVACY.classes.label).toBe('Share my class names');
		expect(PRIVACY.stats.desc).toBe(
			"Once a day this phone tells the app's maker which grade group and settings it uses, and how many questions Ask answered. No name, no account, nothing you type, no class names."
		);
		expect(PRIVACY.classes.desc).toBe(
			"Optional. Helps the maker see which classes and teachers the app is used in. A name only appears on the maker's dashboard when at least 5 students share it. Turning it off stops future sharing; names already counted stay in the totals."
		);
		expect(PRIVACY.notCollecting).toBe('Not collecting right now.');
	});
});

describe('the screens use the words, they do not copy them', () => {
	for (const file of ['routes/settings/+page.svelte', 'lib/components/PrivacyModal.svelte'])
		it(`${file} takes its sentences from privacy.js`, () => {
			const src = read('../../' + file);
			expect(src).toContain('#lib/stats/privacy.js');
			for (const line of [
				PRIVACY.stats.desc,
				PRIVACY.classes.desc,
				PRIVACY.separate.text,
				PRIVACY.optIn.text
			])
				expect(src).not.toContain(line.slice(0, 40));
		});
});

/**
 * The "What's new" card's storage: spartan.seen, read and written through the guarded helpers. The rules
 * themselves are in ../updates/whatsnew.spec.js; this checks the glue against a stubbed localStorage, like
 * live.spec.js: a brand-new phone, a returning one, dismissal, and blocked site data.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { APP_VERSION, CHANGELOG } from '#lib/updates/changelog.js';
import { hasCard } from '#lib/updates/whatsnew.js';

const SEEN = 'spartan.seen';
// The newest update that HAS a card, from the real changelog (2.4 today). The card-flow tests below run as of that
// version, so they still mean the same thing on the day a later release is small and shows no card of its own.
const CARD = /** @type {string} */ (CHANGELOG.find((e) => hasCard(e))?.v);
const DATA_KEYS = [
	'spartan.settings',
	'spartan.names',
	'spartan.meta',
	'spartan.live',
	'spartan.wallpaper'
];

/** In-memory localStorage; `fail` makes every call throw, like blocked site data. */
function memoryStorage(seed = {}, fail = false) {
	const m = new Map(Object.entries(seed));
	const guard = () => {
		if (fail) throw new DOMException('blocked', 'SecurityError');
	};
	return {
		/** @param {string} k */ getItem: (k) => (guard(), m.has(k) ? m.get(k) : null),
		/** @param {string} k @param {string} v */ setItem: (k, v) => (guard(), m.set(k, String(v))),
		/** @param {string} k */ removeItem: (k) => (guard(), m.delete(k)),
		clear: () => m.clear(),
		/** @param {number} i */ key: (i) => [...m.keys()][i] ?? null,
		get length() {
			return m.size;
		},
		/** @param {string} k */ peek: (k) => (m.has(k) ? m.get(k) : null),
		/** @param {string} k */ has: (k) => m.has(k)
	};
}

/** A cold start: fresh modules, so the state is rebuilt from this storage. */
async function boot(seed = {}, fail = false) {
	vi.resetModules();
	const store = memoryStorage(seed, fail);
	vi.stubGlobal('localStorage', store);
	const mod = await import('./whatsnew.svelte.js');
	return { ...mod, store };
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('a brand-new phone', () => {
	it('gets no card, and spartan.seen is recorded at the current version', async () => {
		const { planWhatsNew, whatsNew, store } = await boot();
		planWhatsNew();
		expect(whatsNew.entry).toBeNull();
		expect(store.peek(SEEN)).toBe(APP_VERSION);
	});

	it('is still a new phone after the first sync writes the calendar (the decision is already made)', async () => {
		const first = await boot();
		first.planWhatsNew();
		// The first calendar sync saves spartan.live, then the phone is reloaded.
		const second = await boot({ [SEEN]: first.store.peek(SEEN), 'spartan.live': '{"events":{}}' });
		second.planWhatsNew();
		expect(second.whatsNew.entry).toBeNull();
	});

	it('counts the briefing cache as no data: the app writes it on the very first visit', async () => {
		const { planWhatsNew, whatsNew } = await boot({
			'spartan.brief.11/08/2026.highSchool.early': '{}'
		});
		planWhatsNew();
		expect(whatsNew.entry).toBeNull();
	});
});

describe('a returning phone with no recorded version', () => {
	for (const key of DATA_KEYS) {
		it(`is shown the current update when ${key} is saved`, async () => {
			const { planWhatsNew, whatsNew, store } = await boot({
				[key]: key.endsWith('wallpaper') ? 'data:image/jpeg;base64,AAAA' : '{}'
			});
			planWhatsNew(CARD);
			expect(whatsNew.entry?.v).toBe(CARD);
			// Not recorded until it is dismissed.
			expect(store.has(SEEN)).toBe(false);
		});
	}

	it('records the version when the card is dismissed, and never shows it again after a reload', async () => {
		const a = await boot({ 'spartan.settings': '{"grade":"highSchool"}' });
		a.planWhatsNew(CARD);
		expect(a.whatsNew.entry?.v).toBe(CARD);
		a.whatsNew.open = true;
		a.markWhatsNewSeen(CARD);
		expect(a.whatsNew.entry).toBeNull();
		expect(a.whatsNew.open).toBe(false);
		expect(a.store.peek(SEEN)).toBe(CARD);

		const b = await boot({
			'spartan.settings': '{"grade":"highSchool"}',
			[SEEN]: a.store.peek(SEEN)
		});
		b.planWhatsNew(CARD);
		expect(b.whatsNew.entry).toBeNull();
	});

	it('shows the card again if it was never dismissed (the tab was closed first)', async () => {
		const a = await boot({ 'spartan.settings': '{}' });
		a.planWhatsNew(CARD);
		const b = await boot({ 'spartan.settings': '{}' });
		b.planWhatsNew(CARD);
		expect(b.whatsNew.entry?.v).toBe(CARD);
	});
});

describe('a second tab of the app', () => {
	it('drops the card when the first tab already dismissed it, so it is never shown twice', async () => {
		const { planWhatsNew, isWhatsNewDue, whatsNew, store } = await boot({
			'spartan.settings': '{}'
		});
		planWhatsNew(CARD);
		expect(isWhatsNewDue(CARD)).toBe(true); // nothing recorded yet: still due
		store.setItem(SEEN, CARD); // the other tab pressed "Got it"
		expect(isWhatsNewDue(CARD)).toBe(false);
		expect(whatsNew.entry).toBeNull();
	});

	it('is not due when there is no card at all', async () => {
		const { planWhatsNew, isWhatsNewDue } = await boot(); // a brand-new phone
		planWhatsNew();
		expect(isWhatsNewDue()).toBe(false);
	});
});

describe('a phone that skipped versions', () => {
	const log = [
		{
			v: '2.4',
			date: '',
			title: '',
			size: 'large',
			headline: 'Spartan Go 2.4',
			highlights: [{ icon: 'home', title: 'A b c', text: 'Text.' }],
			items: ['x']
		},
		{ v: '2.3', date: '', title: '', size: 'small', items: ['x'] },
		{
			v: '2.2',
			date: '',
			title: '',
			size: 'large',
			headline: 'Spartan Go 2.2',
			highlights: [{ icon: 'home', title: 'A b c', text: 'Text.' }],
			items: ['x']
		}
	];

	it('sees the newest card once, and a small update is recorded without one', async () => {
		const a = await boot({ 'spartan.settings': '{}', [SEEN]: '2.2' });
		a.planWhatsNew('2.4', /** @type {any} */ (log));
		expect(a.whatsNew.entry?.v).toBe('2.4');
		expect(a.store.peek(SEEN)).toBe('2.2'); // kept until dismissed
		a.markWhatsNewSeen('2.4');
		expect(a.store.peek(SEEN)).toBe('2.4');

		const b = await boot({ 'spartan.settings': '{}', [SEEN]: '2.2' });
		b.planWhatsNew('2.3', /** @type {any} */ (log)); // 2.3 is small
		expect(b.whatsNew.entry).toBeNull();
		expect(b.store.peek(SEEN)).toBe('2.3');
	});

	it('never lowers the record', async () => {
		const a = await boot({ 'spartan.settings': '{}', [SEEN]: '2.9' });
		a.planWhatsNew('2.2');
		expect(a.whatsNew.entry).toBeNull();
		expect(a.store.peek(SEEN)).toBe('2.9');
		a.markWhatsNewSeen('2.2');
		expect(a.store.peek(SEEN)).toBe('2.9');
	});

	it('replaces an unreadable record when the card is dismissed', async () => {
		const a = await boot({ 'spartan.settings': '{}', [SEEN]: 'garbage' });
		a.planWhatsNew(CARD);
		expect(a.whatsNew.entry?.v).toBe(CARD);
		a.markWhatsNewSeen(CARD);
		expect(a.store.peek(SEEN)).toBe(CARD);
	});

	it('writes nothing but spartan.seen, and leaves every other key as it was', async () => {
		const seed = {
			'spartan.settings': '{"grade":"middleSchool"}',
			'spartan.names': '{"1":"Math"}'
		};
		const a = await boot(seed);
		a.planWhatsNew();
		a.markWhatsNewSeen();
		expect(a.store.peek('spartan.settings')).toBe(seed['spartan.settings']);
		expect(a.store.peek('spartan.names')).toBe(seed['spartan.names']);
		expect(a.store.length).toBe(3);
	});
});

describe('blocked site data (private mode)', () => {
	it('never throws, and just shows no card', async () => {
		const { planWhatsNew, markWhatsNewSeen, whatsNew } = await boot(
			{ 'spartan.settings': '{}' },
			true
		);
		expect(() => planWhatsNew()).not.toThrow();
		expect(whatsNew.entry).toBeNull();
		expect(() => markWhatsNewSeen()).not.toThrow();
	});
});

describe('the running version, through the real boot path (no overrides)', () => {
	// Everything above runs the card flow as of an update that has a card. This one runs APP_VERSION and the real
	// CHANGELOG, so a release that ships a small update is checked end to end too.
	const running = CHANGELOG[0];

	it('is the newest entry of the changelog', () => {
		expect(running.v).toBe(APP_VERSION);
	});
	it('a returning phone with no record is shown the running update if it has a card, else it is recorded silently', async () => {
		// A known edge, not a bug: a phone that has data but never recorded a version (it was last opened before the
		// card existed) is shown only the CURRENT update. When that update is small it never sees the older large
		// card (2.2's); it is recorded as up to date.
		const { planWhatsNew, whatsNew, store } = await boot({ 'spartan.settings': '{}' });
		planWhatsNew();
		if (hasCard(running)) {
			expect(whatsNew.entry?.v).toBe(APP_VERSION);
			expect(store.has(SEEN)).toBe(false);
		} else {
			expect(whatsNew.entry).toBeNull();
			expect(store.peek(SEEN)).toBe(APP_VERSION);
		}
	});
	it('a phone that last saw 2.1 is shown the newest update that has a card, whatever the running version', async () => {
		const { planWhatsNew, whatsNew } = await boot({ 'spartan.settings': '{}', [SEEN]: '2.1' });
		planWhatsNew();
		expect(whatsNew.entry?.v).toBe(CARD);
	});
	it('a phone already at the running version gets nothing', async () => {
		const { planWhatsNew, whatsNew, store } = await boot({
			'spartan.settings': '{}',
			[SEEN]: APP_VERSION
		});
		planWhatsNew();
		expect(whatsNew.entry).toBeNull();
		expect(store.peek(SEEN)).toBe(APP_VERSION);
	});
});

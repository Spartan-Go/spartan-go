/**
 * The first name a student can type for the Home greeting stays on the phone. docs/privacy.md and docs/contracts.md
 * promise it: it is never sent to the app's server, never to the AI service, never in a usage count, never in the share
 * link, never in a log or a copied text. This file fails if that stops being true, in two ways:
 *
 *  1. BEHAVIOUR. A phone with a name that has a unique marker as its name runs the real builders and senders (the share link,
 *     the usage count, the Ask facts and the Ask request, the briefing and its request, the bridge's code) and every request
 *     is recorded. The marker must be in none of them (written plainly, lower-case, as a URL, or as hex; the share link and
 *     the bridge code are decoded to plain JSON first, because a base64 text of the whole payload never contains the base64
 *     of one word in it), and in no saved key except `spartan.name`.
 *  2. THE CODE. The name lives in a saved item of its own and is read by two files and no others (the importers of its
 *     module are listed, so an aliased or destructured use cannot slip past a search for a word); nothing that sends, loads
 *     a URL, logs, or reads all of the phone's storage is new; no error capture exists for it to ride along with. When one
 *     of these lists has to grow, the message says what to check first.
 *
 * The browser itself is checked too: scripts/layout-smoke.mjs types a name into a real Chrome and records every request.
 *
 * Invented names only; the marker is not a name.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { validatePing } from '#lib/server/stats.js';
import { PING_KEYS } from '#lib/stats/stats-shared.js';
import { buildPrompt as summaryPrompt } from '#lib/server/summary.js';
import { buildPrompt as askPrompt } from '#lib/ai/prompt.js';
import { readPayload, movedHash, destination } from '../../../bridge/carry.js';
import { readRepo, README_FAMILY } from './docs.js';

const root = path.resolve(import.meta.dirname, '../../..');

/** What the name is in these tests. It must pass the cleaner untouched (letters, a hyphen, at most 20 characters). */
const MARKER = 'ZZQ-Marker';
/**
 * Every way the marker could be written down on its way out. (Not base64: the base64 of a whole payload never contains the
 * base64 of one word inside it, so such a check could never match. Texts that are base64 are decoded first, see below.)
 */
const FORMS = [
	MARKER,
	MARKER.toLowerCase(),
	encodeURIComponent(MARKER),
	[...MARKER].map((c) => c.charCodeAt(0).toString(16)).join('')
];
/** Which of the forms are in this text. @param {string} text */
const leaks = (text) => FORMS.filter((f) => text.includes(f));

// ---- the phone, cold-started on a storage we can read back

/** @param {Record<string, string>} seed */
function memoryStorage(seed) {
	const m = new Map(Object.entries(seed));
	return {
		/** @param {string} k */ getItem: (k) => (m.has(k) ? m.get(k) : null),
		/** @param {string} k @param {string} v */ setItem: (k, v) => void m.set(k, String(v)),
		/** @param {string} k */ removeItem: (k) => void m.delete(k),
		entries: () => [...m.entries()]
	};
}

const NAMES = { PERIOD_1: 'Spanish 3', PERIOD_2: 'AP Chemistry' };
const META = { PERIOD_1: { room: 'B204', teacher: 'Sra. Lopez' } };
/** A phone with every sharing switch on, a name, class names, rooms and teachers, and a record that it may send counts. */
const PHONE = {
	'spartan.settings': JSON.stringify({
		grade: 'highSchool',
		nav: 'side',
		shareStats: true,
		shareClasses: true
	}),
	'spartan.name': MARKER,
	'spartan.names': JSON.stringify(NAMES),
	'spartan.meta': JSON.stringify(META),
	'spartan.stats': JSON.stringify({ told: '2026-11-01', on: true }),
	'spartan.seen': '2.4'
};

async function boot() {
	vi.resetModules();
	const store = memoryStorage(PHONE);
	vi.stubGlobal('localStorage', store);
	// Anything that could carry text out of the page is a spy that fails the test, so nothing slips past unseen.
	const out = /** @type {string[]} */ ([]);
	const spy = (/** @type {string} */ what) =>
		vi.fn(() => {
			out.push(what);
			throw new Error(what + ' is not allowed here');
		});
	vi.stubGlobal('XMLHttpRequest', spy('XMLHttpRequest'));
	vi.stubGlobal('WebSocket', spy('WebSocket'));
	vi.stubGlobal('EventSource', spy('EventSource'));
	vi.stubGlobal('navigator', {
		onLine: true,
		sendBeacon: spy('sendBeacon'),
		clipboard: { writeText: spy('clipboard') }
	});
	const name = await import('../state/yourName.svelte.js');
	const settings = await import('../state/settings.svelte.js');
	const stats = await import('../state/stats.svelte.js');
	const ask = await import('../schedule/ask.js');
	const brief = await import('../schedule/brief.js');
	const loader = await import('../state/brief.svelte.js');
	return { ...name, ...settings, ...stats, ...ask, ...brief, ...loader, store, forbidden: out };
}

afterEach(() => vi.unstubAllGlobals());

describe('a phone with a name: what the real code sends and builds', () => {
	it('the phone really has the name (so the tests below mean something)', async () => {
		const { yourName, settings } = await boot();
		expect(yourName.value).toBe(MARKER);
		expect(JSON.stringify(settings)).not.toContain(MARKER); // it is not in the settings object at all
	});

	it('the usage count: no request, to either address, holds the name, and the count still has only the fields it always had', async () => {
		const { reportStats, forbidden } = await boot();
		/** @type {{ url: string, init: any }[]} */
		const calls = [];
		const fakeFetch = vi.fn(async (/** @type {string} */ url, /** @type {any} */ init = {}) => {
			calls.push({ url, init });
			if (url === '/api/stats/config')
				return { ok: true, status: 200, json: async () => ({ enabled: true }) };
			if (url === '/api/stats/ping') return { ok: true, status: 204, json: async () => ({}) };
			throw new Error('unexpected request to ' + url);
		});
		const result = await reportStats({
			fetch: /** @type {typeof fetch} */ (/** @type {unknown} */ (fakeFetch)),
			today: '2026-11-16'
		});
		expect(result).toBe('sent'); // a ping really went
		expect(calls.map((c) => c.url)).toEqual(['/api/stats/config', '/api/stats/ping']);
		expect(leaks(JSON.stringify(calls))).toEqual([]);
		const ping = JSON.parse(calls[1].init.body);
		for (const k of Object.keys(ping)) expect(PING_KEYS, k).toContain(k);
		expect(validatePing(ping).ok).toBe(true);
		expect(ping.classes).toBeDefined(); // class names are what the student chose to share: the name is not among them
		expect(JSON.stringify(ping)).not.toContain(MARKER);
		expect(forbidden).toEqual([]);
	});

	it('the usage count rule on the server refuses a name, even from a hand-made request', async () => {
		const { buildPing } = await boot();
		const base = buildPing({
			settings: { grade: 'highSchool', name: MARKER },
			stats: {
				last: '',
				first: false,
				on: true,
				told: '',
				asks: { instant: 0, ai: 0, device: 0, offline: 0, none: 0 },
				classesSent: false,
				sent: { classes: [], teachers: [] }
			},
			wallpaper: false,
			ondevice: false,
			names: null
		});
		expect(JSON.stringify(base)).not.toContain(MARKER);
		expect(validatePing(base).ok).toBe(true);
		for (const key of ['name', 'firstName', 'n', 'greeting']) {
			const r = validatePing({ ...base, [key]: MARKER });
			expect(r.ok, key).toBe(false);
		}
	});

	it('Ask: the fact sheet sent with a question holds the class names it always held and not the name', async () => {
		const { askFacts, askChips } = await boot();
		const facts = askFacts({ y: 2026, m: 11, d: 16, hour: 10, min: 50, sec: 0 });
		expect(facts).toContain('Spanish 3'); // the saved class names do go (docs/privacy.md says so)
		expect(leaks(facts)).toEqual([]);
		expect(
			leaks(askChips(/** @type {any} */ ({ cur: null, real: [], next: null })).join('\n'))
		).toEqual([]);
		// the prompt the server builds from a question and those facts
		expect(leaks(askPrompt('when is lunch?', facts))).toEqual([]);
	});

	it('Ask: the request itself (what AIPanel posts to /api/ask) is the question and the fact sheet, and nothing else', async () => {
		const { askFacts, askBody } = await boot();
		const facts = askFacts({ y: 2026, m: 11, d: 16, hour: 10, min: 50, sec: 0 });
		const body = askBody('who made this app?', facts);
		expect(Object.keys(JSON.parse(body)).sort()).toEqual(['facts', 'question']);
		expect(leaks(body)).toEqual([]);
		// AIPanel sends exactly that, and reads nothing else to send
		const panel = text('src/lib/components/AIPanel.svelte');
		expect(panel).toMatch(/fetch\('\/api\/ask',\s*\{[\s\S]*?body:\s*askBody\(q, facts\)\s*\}\)/);
	});

	it('the daily briefing: what is sent holds the day and never the name, and the server prompt never reads one', async () => {
		const { briefContext } = await boot();
		const body = briefContext({ y: 2026, m: 11, d: 16 });
		expect(leaks(JSON.stringify(body))).toEqual([]);
		// even a request that DID carry a name (a hand-made one) cannot put it in the prompt: the server reads named fields only
		expect(
			leaks(summaryPrompt({ ...body, name: MARKER, firstName: MARKER, student: MARKER }))
		).toEqual([]);
	});

	it('the briefing: the request the app really makes to /api/summary holds the day and never the name', async () => {
		const { loadBrief } = await boot();
		/** @type {{ url: string, init: any }[]} */
		const calls = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (/** @type {string} */ url, /** @type {any} */ init = {}) => {
				calls.push({ url, init });
				return { ok: true, status: 200, json: async () => ({ summary: 'A calm Monday.' }) };
			})
		);
		await loadBrief({ y: 2026, m: 11, d: 16 }, { force: true });
		expect(calls.map((c) => c.url)).toEqual(['/api/summary']); // it really went
		expect(Object.keys(JSON.parse(calls[0].init.body)).length).toBeGreaterThan(3);
		expect(leaks(JSON.stringify(calls))).toEqual([]);
	});

	it('the share link and the bridge code leave it out (checked on the decoded payload, key and value)', async () => {
		const { buildShareLink, store } = await boot();
		const link = buildShareLink('https://spartan.example', '/');
		expect(leaks(link)).toEqual([]);
		expect(leaks(decodeURIComponent(link))).toEqual([]);
		const payload = JSON.parse(
			decodeURIComponent(escape(atob(decodeURIComponent(link.split('#import=')[1]))))
		);
		expect(Object.keys(payload).sort()).toEqual(['m', 'n', 's']);
		expect(Object.keys(payload.s)).not.toContain('name');
		expect(leaks(JSON.stringify(payload))).toEqual([]); // under any key, not only a key called name
		// the bridge reads the same storage
		const plain = {
			getItem: (/** @type {string} */ k) => store.entries().find(([key]) => key === k)?.[1] ?? null
		};
		const carried = readPayload(plain);
		expect(leaks(JSON.stringify(carried))).toEqual([]); // the bridge's payload as plain JSON
		const code = movedHash(carried);
		expect(code.startsWith('#moved=')).toBe(true);
		expect(leaks(code)).toEqual([]);
		expect(
			leaks(destination('https://new.example', { pathname: '/', search: '', hash: '' }, plain))
		).toEqual([]);
	});

	it('only its own saved item holds the name, however much has run', async () => {
		const { reportStats, buildShareLink, briefContext, askFacts, setYourName, store } =
			await boot();
		await reportStats({
			fetch: /** @type {any} */ (
				async () => ({ ok: true, status: 204, json: async () => ({ enabled: true }) })
			),
			today: '2026-11-16'
		});
		buildShareLink('https://spartan.example', '/');
		briefContext({ y: 2026, m: 11, d: 16 });
		askFacts({ y: 2026, m: 11, d: 16, hour: 10, min: 50, sec: 0 });
		setYourName(MARKER);
		const holders = store
			.entries()
			.filter(([, v]) => leaks(v).length)
			.map(([k]) => k);
		expect(holders).toEqual(['spartan.name']);
	});

	it('typing, changing and clearing the name makes no request of any kind', async () => {
		const fetchSpy = vi.fn(() => {
			throw new Error('fetch is not allowed here');
		});
		vi.stubGlobal('fetch', fetchSpy);
		const { setYourName, forbidden } = await boot();
		for (const v of [MARKER, 'Maya', '', '   ', 12345, 'x'.repeat(5000)]) setYourName(v);
		expect(fetchSpy).not.toHaveBeenCalled();
		expect(forbidden).toEqual([]);
	});

	it('a share link or a moved code that carries a name changes nothing about the one the phone has', async () => {
		const { importShared, importMoved, yourName, store } = await boot();
		const code = btoa(
			unescape(encodeURIComponent(JSON.stringify({ s: { nav: 'top', name: 'Zoe' }, n: {}, m: {} })))
		);
		importShared(code);
		importMoved(code);
		expect(yourName.value).toBe(MARKER);
		expect(store.entries().find(([k]) => k === 'spartan.name')?.[1]).toBe(MARKER);
	});
});

// ---- the code itself

/** Every file under a folder. @param {string} dir @returns {string[]} */
function walk(dir) {
	return readdirSync(dir).flatMap((n) => {
		const p = path.join(dir, n);
		return statSync(p).isDirectory() ? walk(p) : [p];
	});
}
/** Source with its comments taken out, so a sentence that says "never fetch" is not mistaken for code. @param {string} t */
const code = (t) =>
	t
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
/** The app's own code, as repo-relative paths (not tests, not node_modules, not build output). */
const SOURCE = ['src', 'static', 'bridge']
	.flatMap((d) => walk(path.join(root, d)))
	.map((f) => path.relative(root, f).split(path.sep).join('/'))
	.filter((f) => /\.(js|svelte|html)$/.test(f) && !/\.spec\.js$/.test(f));
const text = (/** @type {string} */ rel) => code(readRepo(rel));

/** Anything that sends text out of the page, or to a person: a request, a beacon, a socket, a share sheet, a mail window, a cookie, a log. */
const SENDS =
	/\bfetch\s*\(|\bfetchFn\s*\(|sendBeacon|XMLHttpRequest|new\s+WebSocket|EventSource|navigator\.share|mailto:|window\.open|document\.cookie|\bconsole\./;
/**
 * Anything that makes the browser load an address (so a name in it would be sent as a request): an image made in code or in
 * markup, a frame, a stylesheet or script, a form, a CSS url(), a CSS import, a dynamic import, setting a src or href, and
 * navigating or rewriting the address. A pixel or a "ping" image is the classic way to send text without a fetch.
 */
const LOADS =
	/\bnew\s+Image\b|\bImage\s*\(|<(?:img|iframe|embed|object|form|video|audio|source|picture|link)\b|<script\b[^>]*\bsrc\b|\.src\s*=|\.href\s*=|\.action\s*=|setAttribute\s*\(\s*['"](?:src|href|action|srcset)|\bsrcset\b|location\.(?:assign|replace|href)\b|history\.(?:push|replace)State\s*\(|\burl\(|@import|\bimport\s*\(/;

describe('the code: who may read the name', () => {
	/**
	 * Anything that is the name: its store, its saved key, its cleaner and their helpers. The words are matched too, so a copy of
	 * the code under another file name is still found.
	 */
	const NAME_USE =
		/\byourName\b|\bsetYourName\b|\bcleanName\b|\btidyName\b|\bnameTooLong\b|\bNAME_MAX\b|\bKEYS\s*(?:\.\s*name\b|\[\s*['"]name['"]\s*\])|spartan\.name\b/;

	const READERS = [
		'src/lib/components/Stage.svelte', // shows it on Home
		'src/lib/state/storage.js', // spells the key (`spartan.name`) and nothing else about it
		'src/lib/state/yourName.js', // the cleaner
		'src/lib/state/yourName.svelte.js', // the store: loads, cleans, saves
		'src/routes/settings/+page.svelte' // the field
	];
	/** The readers that are not the shared storage helpers: the files that actually hold or show the name. */
	const OWN_READERS = READERS.filter((f) => f !== 'src/lib/state/storage.js');

	it('only these files mention it: not a server route, the AI prompt or facts, the usage counts, the briefing, the service worker, the settings, the share link, the bridge or any logging', () => {
		const found = SOURCE.filter((f) => NAME_USE.test(text(f))).sort();
		expect(
			found,
			'A file that is not on the list reads the name. Before you add it to READERS, check that the name cannot leave the phone from there (a request, a share link, a count, a log, a copied text), and say so in docs/privacy.md.'
		).toEqual(READERS);
	});

	it('exactly two files import the name store: an import needs the path, so an alias or a destructured use cannot slip past a search for a word', () => {
		const importers = SOURCE.filter((f) => /yourName\.svelte(?:\.js)?['"]/.test(text(f))).sort();
		expect(
			importers,
			'A new file imports the name store. Before you add it here, check that the name cannot leave the phone from there, and say so in docs/privacy.md.'
		).toEqual(['src/lib/components/Stage.svelte', 'src/routes/settings/+page.svelte']);
		const cleaners = SOURCE.filter((f) => /yourName(?:\.js)?['"]/.test(text(f))).sort();
		expect(cleaners).toEqual([
			'src/lib/components/Stage.svelte',
			'src/lib/state/yourName.svelte.js',
			'src/routes/settings/+page.svelte'
		]);
	});

	it('its saved item is spelled in two files only, and the settings, the share link and the bridge never name it', () => {
		const spells = SOURCE.filter((f) =>
			/spartan\.name\b|\bKEYS\s*\.\s*name\b/.test(text(f))
		).sort();
		expect(spells).toEqual(['src/lib/state/storage.js', 'src/lib/state/yourName.svelte.js']);
		for (const f of [
			'src/lib/state/settings.svelte.js',
			'bridge/carry.js',
			'bridge/page.js',
			'static/serviceWorker.js'
		])
			expect(NAME_USE.test(text(f)), f).toBe(false);
		// and no file reads all of the phone's storage but the briefing cleaner, which only removes yesterday's briefings
		/** @type {Record<string, number>} */
		const dumps = {};
		for (const f of SOURCE) {
			const n = (
				text(f).match(
					/Object\.(?:keys|entries|values|getOwnPropertyNames)\(\s*(?:window\.|globalThis\.)?localStorage\b|\blocalStorage\.key\s*\(|\bin\s+(?:window\.)?localStorage\b|\.\.\.\s*localStorage\b|JSON\.stringify\(\s*(?:window\.)?localStorage\b/g
				) ?? []
			).length;
			if (n) dumps[f] = n;
		}
		expect(
			dumps,
			'A file reads every saved item on the phone, and the name is one of them. Make it read the keys it needs by name.'
		).toEqual({ 'src/lib/state/brief.svelte.js': 1 });
		expect(text('src/lib/state/brief.svelte.js')).toMatch(
			/for \(const k of Object\.keys\(localStorage\)\)\s*if \(k\.startsWith\(KEYS\.briefPrefix\) && k !== key\) localStorage\.removeItem\(k\)/
		);
	});

	it('the files that never see it are the ones that send things: the server, the AI, the counts, the briefing, Ask, the worker, the bridge page', () => {
		const never = SOURCE.filter(
			(f) =>
				f.startsWith('src/lib/server/') ||
				f.startsWith('src/routes/api/') ||
				f.startsWith('src/routes/admin/') ||
				f.startsWith('src/lib/ai/') ||
				f.startsWith('src/lib/stats/') ||
				f.startsWith('src/lib/schedule/') ||
				f === 'src/lib/state/stats.svelte.js' ||
				f === 'src/lib/state/brief.svelte.js' ||
				f === 'src/lib/state/live.svelte.js' ||
				f === 'src/lib/state/notify.js' ||
				f === 'src/lib/state/admin.svelte.js' ||
				f === 'src/lib/components/AIPanel.svelte' ||
				f === 'static/serviceWorker.js' ||
				f === 'bridge/page.js'
		);
		expect(never.length).toBeGreaterThan(40); // the list is the one this test thinks it is
		for (const f of never) expect(NAME_USE.test(text(f)), f).toBe(false);
	});

	it('the files that hold the name make no request, build no image, frame or script, set no src or href, log nothing and do not rewrite the address (a link written in markup is not searched for: the two files hold ordinary links)', () => {
		for (const f of OWN_READERS) {
			let t = text(f);
			if (f === 'src/routes/settings/+page.svelte') {
				// the one picture on the page is the student's own wallpaper, a data address from their own phone
				const thumb = '<img class="wall-thumb" src={wallpaper.src} alt="Your current wallpaper" />';
				expect(t, f).toContain(thumb);
				t = t.replace(thumb, '');
			}
			expect(t, f).not.toMatch(SENDS);
			expect(t, f).not.toMatch(LOADS);
		}
	});

	it('the Settings page copies only the share link, and the settings the link is built from have no name in them', () => {
		const t = text('src/routes/settings/+page.svelte');
		const copies = [...t.matchAll(/writeText\(([^)]*)\)/g)].map((m) => m[1]);
		expect(copies).toEqual(['shareLink']);
		// the link resets to the defaults when it is opened, so a name in them would be reset by it
		expect(text('src/lib/schedule/data.js')).not.toMatch(/DEFAULT_SETTINGS\s*=\s*\{[^}]*\bname\b/);
		expect(text('src/lib/state/settings.svelte.js')).not.toMatch(/DEFAULTS\s*=\s*\{[^}]*\bname\b/);
	});
});

describe('the code: what could carry the whole settings, or anything, out of the page', () => {
	it('the whole settings object is copied in exactly these places: saved, built into a share link, and read by the count builder (which picks fields by name)', () => {
		/** @type {Record<string, number>} */
		const counts = {};
		for (const f of SOURCE) {
			const n = (
				text(f).match(
					/\$state\.snapshot\(\s*settings\b|\.\.\.settings\b|JSON\.stringify\(\s*settings\b|Object\.assign\(\s*\{\}\s*,\s*settings\b/g
				) ?? []
			).length;
			if (n) counts[f] = n;
		}
		expect(
			counts,
			'A new place copies the whole settings (what a save and a share link are made of). Check what it does with the copy, and make it pick the fields it needs by name, as buildPing does.'
		).toEqual({
			'src/lib/state/settings.svelte.js': 2, // saveSettings, buildShareLink
			'src/lib/state/stats.svelte.js': 1 // the input of buildPing, which reads each field by name
		});
	});

	it('the usage count is built from named fields only', () => {
		const ping = text('src/lib/state/stats.svelte.js');
		const build = ping.slice(
			ping.indexOf('export function buildPing'),
			ping.indexOf('/** @param {number} ms */')
		);
		expect(build).not.toMatch(
			/\.\.\.\s*s\b|Object\.assign|Object\.entries\(\s*s\b|JSON\.stringify\(\s*s\b/
		);
		expect(build).not.toMatch(/\bname\b/);
	});

	it('the app asks the network for these things and no others (a new request must be checked for the name)', () => {
		const EGRESS =
			/\bfetch\s*\(|\bfetchFn\s*\(|sendBeacon|XMLHttpRequest|new\s+WebSocket|EventSource|navigator\.share|mailto:|window\.open|document\.cookie/g;
		/** @type {Record<string, number>} */
		const counts = {};
		for (const f of SOURCE) {
			const n = (text(f).match(EGRESS) ?? []).length;
			if (n) counts[f] = n;
		}
		expect(
			counts,
			'A file now reaches the network (or the clipboard or a mail window) that did not before. Before adding it to this list, check that the name (the name store, `yourName`) is not in what it sends, and that it never reads the whole settings or the whole storage.'
		).toEqual({
			'src/lib/components/AIPanel.svelte': 1, // /api/ask: the question and the fact sheet
			'src/lib/server/calendar.js': 1, // the school's public calendar feed, from the server
			'src/lib/server/llm.js': 1, // the AI provider, from the server
			'src/lib/state/admin.svelte.js': 1, // the owner's summary
			'src/lib/state/brief.svelte.js': 1, // /api/summary: the day's facts
			'src/lib/state/live.svelte.js': 1, // /api/calendar?id=
			'src/lib/state/stats.svelte.js': 2, // /api/stats/config (is counting on?) and /api/stats/ping (the count)
			'static/serviceWorker.js': 1 // the offline copy: it never reads saved settings
		});
	});

	it('the app makes the browser load an address in these places and no others: images, frames, forms, scripts, links, a src or an href set in code (a new one must be checked for the name)', () => {
		const FORMS =
			/\bnew\s+Image\b|<(?:img|iframe|embed|object|form|video|audio|source|picture|link)\b|<script\b[^>]*\bsrc\b|\.src\s*=|\.href\s*=|\.action\s*=|setAttribute\s*\(\s*['"](?:src|href|action|srcset)|location\.(?:assign|replace)\s*\(|history\.(?:push|replace)State\s*\(/g;
		/** @type {Record<string, number>} */
		const counts = {};
		for (const f of SOURCE.filter(
			(f) =>
				!f.startsWith('src/lib/server/') &&
				!f.startsWith('src/routes/api/') &&
				f !== 'src/hooks.server.js'
		)) {
			const n = (text(f).match(FORMS) ?? []).length;
			if (n) counts[f] = n;
		}
		expect(
			counts,
			'A file now loads an address (an image, a frame, a form, a link tag, a src or an href set in code) that it did not before. A name can ride in one as a pixel. Check that no part of the address comes from the name before you add it here.'
		).toEqual({
			'bridge/index.html': 6, // the signpost page: its icon links and three fixed pictures
			'bridge/page.js': 3, // the signpost's button and its automatic redirect
			'src/app.html': 3, // the manifest and the two icons
			'src/lib/components/Wallpaper.svelte': 1, // the student's own wallpaper, a data address
			'src/lib/state/wallpaper.svelte.js': 5, // decoding that wallpaper
			'src/lib/ui/glass-lens.js': 3, // the lens filter's own picture
			'src/routes/+layout.svelte': 1, // takes the share code out of the address bar once read
			'src/routes/admin/+page.svelte': 1, // the owner's sign-in form
			'src/routes/settings/+page.svelte': 1 // the wallpaper thumbnail
		});
	});

	it('nothing logs or reports errors from the phone: no console output in the app, no error hook, no crash reporter', () => {
		for (const f of SOURCE.filter(
			(f) =>
				!f.startsWith('src/routes/api/') &&
				!f.startsWith('src/lib/server/') &&
				f !== 'src/hooks.server.js'
		)) {
			const t = text(f);
			expect(t, f).not.toMatch(/\bconsole\.(log|info|warn|error|debug|trace)\b/);
			expect(t, f).not.toMatch(
				/unhandledrejection|handleError|addEventListener\(\s*['"]error['"]|window\.onerror/
			);
		}
		expect(SOURCE).not.toContain('src/hooks.client.js');
		expect(SOURCE).not.toContain('src/hooks.js');
		for (const f of SOURCE.filter((f) => /^src\/(routes\/api\/|lib\/server\/)/.test(f)))
			expect(NAME_USE_ANY(text(f)), f).toBe(false);
	});

	it("the page's title is fixed text: browser history keeps titles, so a name never goes in one", () => {
		for (const f of SOURCE.filter((f) => f.endsWith('.svelte') || f.endsWith('.html'))) {
			for (const m of text(f).matchAll(/<title>([\s\S]*?)<\/title>/g))
				expect(m[1], f).not.toMatch(/[{}]/);
			expect(text(f), f).not.toMatch(/document\.title\s*=/);
		}
	});

	it('the name is only ever drawn as text: no {@html} next to it, and nothing sets innerHTML', () => {
		const html = SOURCE.filter((f) => /\{@html/.test(text(f))).sort();
		expect(html).toEqual(['src/lib/components/Icon.svelte', 'src/lib/components/LogModal.svelte']); // authored content only
		// the one place that writes markup by hand draws the countdown's fixed SVG filter: a string in the file, nothing saved
		const writes = SOURCE.filter((f) =>
			/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML/.test(text(f))
		);
		expect(writes).toEqual(['src/lib/clock/clock-roll.js']);
		expect(text('src/lib/clock/clock-roll.js')).toMatch(
			/svg\.innerHTML = '<defs>' \+ meltFilter\(\) \+ '<\/defs>'/
		);
	});

	it('the service worker neither reads saved settings nor sees the page text', () => {
		const sw = text('static/serviceWorker.js');
		expect(sw).not.toMatch(/localStorage|spartan\.settings/);
		expect(sw).not.toMatch(/\bname\b\s*[:=]\s*['"]?(?!spartan-go)/); // only its cache name
	});
});

/** The word "name" on its own is too common to forbid on the server; what is forbidden there is the settings and its helpers. @param {string} t */
function NAME_USE_ANY(t) {
	return /spartan\.settings|settings\.svelte|spartan\.name\b|\bKEYS\s*\.\s*name\b|yourName/.test(t);
}

describe('the docs say so, in the same words as the code', () => {
	const privacy = readRepo('docs/privacy.md');
	const contracts = readRepo('docs/contracts.md');
	const usingIt = readRepo('docs/using-it.md');
	const all = README_FAMILY.map(readRepo).join('\n');

	it('privacy.md: the name stays on the phone, in the table and in the sentence that says what it never goes in', () => {
		expect(privacy).toMatch(/first name[^.]*Home greeting/);
		expect(
			privacy.includes(
				'It is never sent anywhere: not to the server, not to the AI service, not in a usage count and not in a share link.'
			),
			'privacy.md must say it is never sent anywhere'
		).toBe(true);
	});

	it('privacy.md: a share link, and the signpost page that reads only three saved items, never carry the name', () => {
		expect(privacy.includes('and it never carries the two privacy switches')).toBe(true);
		expect(privacy).toMatch(
			/never carries the two privacy switches[^.]*first name typed for the Home greeting/
		);
		expect(privacy).toMatch(/spartan\.name/);
	});

	it('contracts.md: the name is a saved item of its own, not a field of the settings, and it never leaves the phone', () => {
		expect(contracts).toMatch(/`spartan\.name` is one plain string/);
		expect(contracts).toMatch(/a key of its own, and not a field of `spartan\.settings`/);
		expect(contracts).toMatch(/Nothing that sends reads it/);
		expect(contracts).toMatch(/older build/);
	});

	it('using-it.md: how to set it, and that a share link does not bring it', () => {
		expect(usingIt).toMatch(
			/\*\*Your name \(optional\):\*\*[^\n]*Your school card[^\n]*Home greets you/
		);
		expect(usingIt).toMatch(/\*\*Share:\*\*[^\n]*not your name/);
	});

	it('no page says a name is sent, shared or counted', () => {
		expect(all).not.toMatch(
			/(?:sends?|shares?|counts?|uploads?) (?:your|the student's) (?:first )?name\b/i
		);
	});
});

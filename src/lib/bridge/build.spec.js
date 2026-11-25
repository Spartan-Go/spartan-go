/**
 * `npm run bridge:build` (scripts/build-bridge.mjs): runs the real script into a scratch folder and checks what comes
 * out. Under src/ only because vitest collects specs from there.
 *
 *  - the files that must exist, and that the page is served for every path;
 *  - the new address is substituted from ONE config file, and a bad one is refused before anything is written;
 *  - nothing in the built site names a key it must not carry, makes a request, or sets a cookie;
 *  - the owner's design rules hold for the one screen (tokens only, weights are tokens, no gradients or emoji).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SCRIPT = path.join(ROOT, 'scripts/build-bridge.mjs');
const scratch = mkdtempSync(path.join(tmpdir(), 'bridge-build-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

let n = 0;
/**
 * Run the build script for an origin. @param {unknown} origin @param {string[]} [flags]
 * @returns {{ status: number | null, stdout: string, stderr: string, out: string }}
 */
function build(origin, flags = []) {
	const dir = path.join(scratch, 'run' + n++);
	const config = path.join(scratch, `config${n}.json`);
	writeFileSync(config, JSON.stringify({ newOrigin: origin }));
	const out = path.join(dir, 'dist');
	const r = spawnSync(process.execPath, [SCRIPT, '--config', config, '--out', out, ...flags], {
		encoding: 'utf8'
	});
	return { status: r.status, stdout: r.stdout, stderr: r.stderr, out };
}

/** @param {string} dir */
const files = (dir) => readdirSync(dir).sort();
/** @param {string} dir @param {string} name */
const text = (dir, name) => readFileSync(path.join(dir, name), 'utf8');

const ORIGIN = 'https://spartan-new.example.dev';
const good = build(ORIGIN);

describe('what is built', () => {
	it('succeeds and writes the signpost files, and nothing else', () => {
		expect(good.status).toBe(0);
		expect(files(good.out)).toEqual(
			[
				'_headers',
				'_redirects',
				'icon-mask.svg',
				'icon.svg',
				'index.html',
				'manifest.json',
				'robots.txt',
				'serviceWorker.js'
			].sort()
		);
	});

	it('prints where it sent students and how big it is, and says it deployed nothing', () => {
		expect(good.stdout).toContain(ORIGIN);
		expect(good.stdout).toMatch(/index\.html\s+[\d.]+ KB/);
		expect(good.stdout).toMatch(/total\s+[\d.]+ KB in 8 files/);
		expect(good.stdout).toContain('Nothing was deployed');
	});

	it('is small: the page under 20 KB, the whole site under 30 KB', () => {
		expect(readFileSync(path.join(good.out, 'index.html')).length).toBeLessThan(20 * 1024);
		let total = 0;
		for (const f of files(good.out)) total += readFileSync(path.join(good.out, f)).length;
		expect(total).toBeLessThan(30 * 1024);
	});

	it('serves the page for every path, and keeps the worker and the page out of every cache', () => {
		expect(text(good.out, '_redirects').trim()).toBe('/* /index.html 200');
		const headers = text(good.out, '_headers');
		for (const p of ['/serviceWorker.js', '/index.html', '/']) {
			const block = headers.split(/\n(?=\S)/).find((b) => b.startsWith(p + '\n'));
			expect(block, p).toBeDefined();
			expect(block).toMatch(/cache-control: no-cache/);
		}
	});

	it('robots.txt allows everything', () => {
		expect(text(good.out, 'robots.txt')).toMatch(/User-agent: \*\s+Disallow:\s*$/m);
		expect(text(good.out, 'robots.txt')).not.toMatch(/Disallow:\s*\//);
	});

	it("the icons are the app's own, byte for byte", () => {
		for (const f of ['icon.svg', 'icon-mask.svg'])
			expect(readFileSync(path.join(good.out, f))).toEqual(
				readFileSync(path.join(ROOT, 'static', f))
			);
	});

	it('the manifest keeps the name, the start page, the display mode, the colours and the icons of the app', () => {
		const mine = JSON.parse(text(good.out, 'manifest.json'));
		const app = JSON.parse(readFileSync(path.join(ROOT, 'static/manifest.json'), 'utf8'));
		for (const k of [
			'name',
			'short_name',
			'start_url',
			'scope',
			'display',
			'theme_color',
			'background_color',
			'icons'
		])
			expect(mine[k], k).toEqual(app[k]);
		expect(mine.name).toBe('Spartan Go');
		expect(mine.start_url).toBe('/');
		expect(mine.display).toBe('standalone');
	});
});

describe('the new address', () => {
	it('is substituted into the page: the script, the plain links and the no-script refresh', () => {
		const html = text(good.out, 'index.html');
		expect(html).toContain(`var NEW_ORIGIN = ${JSON.stringify(ORIGIN)};`);
		expect(html).toContain(`<meta http-equiv="refresh" content="0;url=${ORIGIN}/" />`);
		// the plain links: the new address with no data
		expect([...html.matchAll(/href="([^"]*spartan-new[^"]*)"/g)].map((m) => m[1])).toEqual([
			ORIGIN + '/',
			ORIGIN + '/',
			ORIGIN + '/'
		]);
		expect(html).not.toMatch(/__NEW_ORIGIN|__SCRIPT__/);
	});

	it('is the only address in the page: no font, script, image, analytics or other host', () => {
		const html = text(good.out, 'index.html');
		const urls = [...html.matchAll(/https?:\/\/[^\s"'<>)]+/g)].map((m) => m[0]);
		expect(urls.length).toBeGreaterThan(0);
		for (const u of urls) expect(u.startsWith(ORIGIN), u).toBe(true);
		expect(html).not.toMatch(/<script[^>]*\ssrc=|<link[^>]*rel="stylesheet"|@import|url\(/i);
		expect(html).not.toMatch(/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource)\b/);
		expect(html).not.toMatch(/document\.cookie|setItem|removeItem|localStorage\.clear/);
	});

	it('bridge/config.json is the ONE place: the default build reads it, and no source repeats the address', () => {
		const cfg = JSON.parse(readFileSync(path.join(ROOT, 'bridge/config.json'), 'utf8'));
		expect(Object.keys(cfg)).toEqual(['newOrigin']);
		expect(cfg.newOrigin).toBe('https://spartan-go.pages.dev');
		const host = new URL(cfg.newOrigin).hostname;
		for (const rel of [
			'bridge/index.html',
			'bridge/page.js',
			'bridge/serviceWorker.js',
			'bridge/manifest.json',
			'bridge/_headers',
			'bridge/_redirects',
			'bridge/robots.txt',
			'scripts/build-bridge.mjs'
		])
			expect(readFileSync(path.join(ROOT, rel), 'utf8'), rel).not.toContain(host);
		const def = spawnSync(process.execPath, [SCRIPT, '--out', path.join(scratch, 'default')], {
			encoding: 'utf8'
		});
		expect(def.status).toBe(0);
		expect(text(path.join(scratch, 'default'), 'index.html')).toContain(
			`var NEW_ORIGIN = "${cfg.newOrigin}";`
		);
	});

	it('is HTML-escaped where it is written into markup', () => {
		// An origin cannot hold a quote, but the build must not rely on that.
		const html = text(good.out, 'index.html');
		expect(html).not.toMatch(/href="[^"]*"[^>]*"https:/);
	});
});

describe('a bad origin is refused, and nothing is written', () => {
	const bad = [
		['http instead of https', 'http://spartan-go.pages.dev'],
		['a trailing slash', 'https://spartan-go.pages.dev/'],
		['a path', 'https://spartan-go.pages.dev/app'],
		['a query', 'https://spartan-go.pages.dev?x=1'],
		['no scheme', 'spartan-go.pages.dev'],
		['empty', ''],
		['not a string', 42],
		['ftp', 'ftp://spartan-go.pages.dev'],
		['javascript:', 'javascript:alert(1)'],
		['a name with no dot (a typo)', 'https://spartan-go'],
		['https localhost', 'https://localhost'],
		['an IP address', 'https://203.0.113.7'],
		['credentials in it', 'https://user:pw@spartan-go.pages.dev'],
		['http localhost without the flag', 'http://localhost:4541'],
		['http 127.0.0.1 without the flag', 'http://127.0.0.1:4541']
	];
	for (const [why, origin] of bad)
		it(`refuses ${why}`, () => {
			const r = build(origin);
			expect(r.status).toBe(1);
			expect(r.stderr).toContain('Bridge build failed');
			expect(r.stderr).toContain('newOrigin');
			expect(existsSync(r.out)).toBe(false); // nothing was written
			expect(r.stdout).not.toContain('Bridge built');
		});

	it('a config with no newOrigin at all is refused too', () => {
		const dir = path.join(scratch, 'nokey');
		const config = path.join(scratch, 'nokey.json');
		writeFileSync(config, '{}');
		const r = spawnSync(process.execPath, [SCRIPT, '--config', config, '--out', dir], {
			encoding: 'utf8'
		});
		expect(r.status).toBe(1);
		expect(existsSync(dir)).toBe(false);
	});

	it('--allow-localhost accepts http://localhost:PORT and http://127.0.0.1:PORT, and only those', () => {
		for (const ok of ['http://localhost:4541', 'http://127.0.0.1:4541']) {
			const r = build(ok, ['--allow-localhost']);
			expect(r.status, ok).toBe(0);
			expect(text(r.out, 'index.html')).toContain(`var NEW_ORIGIN = "${ok}";`);
		}
		for (const still of [
			'http://localhost',
			'http://evil.example:4541',
			'http://localhost:4541/',
			'ftp://localhost:4541'
		]) {
			const r = build(still, ['--allow-localhost']);
			expect(r.status, still).toBe(1);
		}
		expect(build('https://spartan-new.example.dev', ['--allow-localhost']).status).toBe(0);
	});

	it('an unknown option is refused', () => {
		const r = spawnSync(process.execPath, [SCRIPT, '--deploy'], { encoding: 'utf8' });
		expect(r.status).toBe(1);
	});
});

describe('what it must never carry', () => {
	/** Every text file in the build. */
	const all = () => files(good.out).map((f) => [f, text(good.out, f)]);

	it("no file mentions the owner's key, the wallpaper, the calendar cache or any key but the three", () => {
		for (const [name, body] of all()) {
			for (const never of [
				'adminKey',
				'wallpaper',
				'spartan.live',
				'spartan.seen',
				'spartan.stats',
				'spartan.brief',
				'STATS_KEY',
				'x-stats-key'
			])
				expect(body, `${name} has ${never}`).not.toContain(never);
			expect(body, name).not.toMatch(/['"`]live['"`]/);
		}
	});

	it('the only storage keys in the whole site are the three allowed, and only in the page', () => {
		const found = new Set();
		for (const [name, body] of all())
			for (const m of body.matchAll(/spartan\.[A-Za-z.]+/g)) found.add(name + ' ' + m[0]);
		expect([...found].sort()).toEqual([
			'index.html spartan.meta',
			'index.html spartan.names',
			'index.html spartan.settings'
		]);
	});

	it('the page only ever reads storage: no write, no delete, no cookie, no network', () => {
		const script = text(good.out, 'index.html').match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? '';
		expect(script).toContain('getItem');
		expect(script).not.toMatch(
			/setItem|removeItem|\.clear\(|document\.cookie|fetch\(|XMLHttpRequest|sendBeacon/
		);
		expect(script).not.toMatch(/^\s*(import|export)\b/m); // plain script: no module syntax
	});

	it('the Content-Security-Policy blocks every request the page could make', () => {
		const html = text(good.out, 'index.html');
		const csp = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)?.[1] ?? '';
		expect(csp).toContain("default-src 'none'");
		expect(csp).not.toMatch(/connect-src|\*|https?:/); // connect-src falls back to 'none'
		expect(html).toContain('<meta name="referrer" content="no-referrer" />');
	});

	it('the service worker is a kill switch: clears caches, unregisters, reloads windows, answers no request', () => {
		const sw = text(good.out, 'serviceWorker.js');
		expect(sw).toContain('skipWaiting');
		expect(sw).toContain('caches.keys');
		expect(sw).toContain('caches.delete');
		expect(sw).toContain('registration.unregister');
		expect(sw).toContain('client.navigate(client.url)');
		expect(sw).not.toMatch(/addEventListener\(\s*['"]fetch['"]/);
		expect(sw).not.toContain('clients.claim');
		expect(sw.indexOf('caches.delete')).toBeLessThan(sw.indexOf('registration.unregister'));
		expect(sw.indexOf('registration.unregister')).toBeLessThan(sw.indexOf('client.navigate'));
	});
});

describe("the screen follows the owner's design rules", () => {
	const html = text(good.out, 'index.html');
	const css = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
	// The token blocks: :root { ... } and the one under prefers-color-scheme.
	const outsideTokens = css.replace(/:root\s*\{[^}]*\}/g, '');

	it('every colour outside the token blocks is a variable', () => {
		expect(css).toContain('--bg: #f5f5f7');
		expect(css).toContain('--bg: #1c1c1e');
		expect(outsideTokens).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
		expect(outsideTokens).not.toMatch(/\brgba?\(/);
		expect(outsideTokens).not.toMatch(/\bhsla?\(/);
	});

	it('dark mode is under prefers-color-scheme, and both modes are built', () => {
		expect(css).toMatch(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{/);
		expect(css).toContain('color-scheme: light dark');
	});

	it('every font-weight is a token, and every family comes from a token with the system fonts only', () => {
		const weights = [...css.matchAll(/font-weight:\s*([^;]+);/g)].map((m) => m[1].trim());
		expect(weights.length).toBeGreaterThan(3);
		for (const w of weights) expect(w).toMatch(/^var\(--fw-(read|small|tap|caps|title|hero)\)$/);
		const families = [...outsideTokens.matchAll(/font-family:\s*([^;]+);/g)].map((m) =>
			m[1].trim()
		);
		for (const f of families) expect(f).toMatch(/^(var\(--font-(body|display|mono)\)|inherit)$/);
		expect(css).not.toMatch(/@font-face|Quicksand|Nunito/);
		expect(css).toMatch(/--font-rounded:\s*ui-rounded/);
	});

	it('is flat: no gradient, no blurred orb, no shadow stack on the card, no emoji, no italic', () => {
		expect(css).not.toMatch(/gradient\(/i);
		expect(css).not.toMatch(/font-style:\s*italic/i);
		expect(html).not.toMatch(/\p{Extended_Pictographic}/u);
		expect(css).not.toMatch(/box-shadow:(?![^;]*var\(--focus-ring\))/); // the focus ring is the only shadow
	});

	it('has one solid primary button per screen, a visible focus ring, 44px targets, and a way to handle reduced motion and transparency', () => {
		expect(css).toMatch(/\.btn-primary\s*\{[^}]*background:\s*var\(--accent-fill\)/);
		expect(css).toMatch(/:focus-visible\s*\{[^}]*var\(--focus-ring\)/);
		expect(css).toMatch(/--target-touch:\s*44px/);
		expect(css).toMatch(/min-height:\s*var\(--target-touch\)/);
		expect(css).toContain('prefers-reduced-motion: reduce');
		expect(css).toContain('prefers-reduced-transparency: reduce');
		// the installed screen has exactly one primary, and so does the leaving screen
		for (const id of ['moved', 'going']) {
			const section = html.match(new RegExp(`<main[^>]*id="${id}"[\\s\\S]*?</main>`))?.[0] ?? '';
			expect(section.match(/class="btn-primary"/g)?.length, id).toBe(1);
		}
	});

	it('a glass film has both backdrop-filter forms, the prefixed one first', () => {
		const m = css.match(/(-webkit-backdrop-filter:[^;]+;)\s*(backdrop-filter:[^;]+;)/);
		expect(m).not.toBeNull();
		expect(css.match(/-webkit-backdrop-filter/g)?.length).toBe(
			css.match(/(?<!-webkit-)backdrop-filter/g)?.length
		);
	});

	it("the leaving screen's link cannot be reached by keyboard or screen reader before it appears, only seen late", () => {
		// opacity alone would leave it in the Tab order and in the reading order while it is invisible.
		expect(css).toMatch(/\.fallback\s*\{[^}]*opacity:\s*0;[^}]*visibility:\s*hidden;/);
		expect(css).toMatch(
			/@keyframes reveal\s*\{\s*to\s*\{[^}]*opacity:\s*1;[^}]*visibility:\s*visible;/
		);
		// With reduced motion there is no animation, so the link is simply there.
		const reduced =
			css.match(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\n\t\t\t\}\n/)?.[0] ?? '';
		expect(reduced).toMatch(/\.fallback\s*\{[^}]*opacity:\s*1;[^}]*visibility:\s*visible;/);
	});

	it('the copy field sits on the 4px spacing scale (tokens), not on its own numbers', () => {
		const field = css.match(/\.field\s*\{[^}]*\}/)?.[0] ?? '';
		expect(field).toMatch(/padding:\s*var\(--space-3\)\s+var\(--space-4\);/);
		expect(field).not.toMatch(/\b14px\b/);
	});

	it('the status line is cleared before it is set again, so a screen reader says it every time', () => {
		const page = readFileSync(path.join(ROOT, 'bridge/page.js'), 'utf8');
		expect(page).toMatch(/function say\(text\)\s*\{\s*status\.textContent = '';/);
		expect(page).not.toMatch(/status\.textContent = '[A-Z]/); // every message goes through say()
		const built = html.match(/function say\(text\)[\s\S]*?\n\t*\}\n/)?.[0] ?? '';
		expect(built).toContain("status.textContent = '';");
	});

	it('says what the owner asked it to say', () => {
		expect(html).toContain('<title>Spartan Go has a new home</title>');
		expect(html).toContain('<h1>Spartan Go has a new home</h1>');
		const flat = html.replace(/\s+/g, ' ');
		expect(flat).toContain('Same app, new address. Your settings come with you.');
		expect(flat).toContain(
			'Open it in your browser, then add it to your Home Screen again so you get the new icon.'
		);
		expect(flat).toContain('Open the new Spartan Go');
		expect(flat).toContain('<span>Copy link</span>');
		expect(flat).toContain('Tap Share, then Add to Home Screen.');
		expect(flat).toContain('Open the menu, then tap Install app.');
	});
});

describe("the owner's guide is true about the page", () => {
	const doc = readFileSync(path.join(ROOT, 'docs/moving-hosts.md'), 'utf8');
	const html = text(good.out, 'index.html');

	it("the check it tells the owner to run finds the bridge's words on exactly one line, and none of the old app's", () => {
		expect(doc).toContain("grep -c 'Taking you'");
		expect(html.split('\n').filter((l) => l.includes('Taking you')).length).toBe(1);
		// the old app's own page does not say it, so a 0 does mean the old app (or an error) answered
		expect(readFileSync(path.join(ROOT, 'src/app.html'), 'utf8')).not.toContain('Taking you');
	});

	it("it deploys from a clean folder outside the repo, never from the repo folder (which holds the old app's .netlify output)", () => {
		expect(doc).toContain('cp -R bridge-dist /tmp/spartan-bridge');
		expect(doc).not.toMatch(/netlify-cli deploy[^\n]*--dir bridge-dist/);
		// a draft first, then the same folder for real
		expect(doc).toMatch(/netlify-cli deploy --dir \. --site/);
		expect(doc).toMatch(/netlify-cli deploy --prod --dir \. --site/);
	});

	it("it does not promise what is not true: the old address's files are not 'nothing', and history is not erased", () => {
		expect(doc).not.toMatch(/deletes nothing, sets no cookie and makes no request/);
		expect(doc).not.toMatch(/Whatever happens, the code is then removed/);
		expect(doc).toMatch(/browser's own history list/);
		const privacy = readFileSync(path.join(ROOT, 'docs/privacy.md'), 'utf8').replace(/\s+/g, ' ');
		expect(privacy).not.toContain("browser's history as soon as it has been read");
		expect(privacy).toContain("browser's own history list may still keep");
	});
});

describe('protections that used to be unpinned', () => {
	const html = text(good.out, 'index.html');

	it('the status line is a polite live region: a screen reader hears what the Copy button did', () => {
		const tag = html.match(/<p\b[^>]*\bid="status"[^>]*>/)?.[0] ?? '';
		expect(tag).toContain('role="status"');
		expect(tag).toContain('aria-live="polite"');
	});

	it('every answer carries a no-referrer policy and nosniff (the /* block of _headers), in the source and the build', () => {
		for (const headers of [
			readFileSync(path.join(ROOT, 'bridge/_headers'), 'utf8'),
			text(good.out, '_headers')
		]) {
			const block = headers.split(/\n(?=\S)/).find((b) => b.startsWith('/*\n')) ?? '';
			expect(block).toMatch(/^\s+referrer-policy: no-referrer$/m);
			expect(block).toMatch(/^\s+x-content-type-options: nosniff$/m);
		}
	});

	it('the worker never reaches windows it did not already control (no includeUncontrolled), in the source and the build', () => {
		for (const sw of [
			readFileSync(path.join(ROOT, 'bridge/serviceWorker.js'), 'utf8'),
			text(good.out, 'serviceWorker.js')
		]) {
			expect(sw).not.toContain('includeUncontrolled');
			expect(sw).toContain("matchAll({ type: 'window' })");
		}
	});

	it('the built folder is git-ignored and `npm run bridge:build` is wired to the script', () => {
		const ignored = readFileSync(path.join(ROOT, '.gitignore'), 'utf8')
			.split('\n')
			.map((l) => l.trim());
		expect(ignored).toContain('/bridge-dist');
		const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
		expect(pkg.scripts['bridge:build']).toBe('node scripts/build-bridge.mjs');
		expect(existsSync(path.join(ROOT, 'scripts/build-bridge.mjs'))).toBe(true);
	});
});

describe('the guide is honest about the limits (BR-N5) and about the paths (BR-N1)', () => {
	const doc = readFileSync(path.join(ROOT, 'docs/moving-hosts.md'), 'utf8');
	const flat = doc.replace(/\s+/g, ' ');

	it('does not say the settings always go: if they alone are over the cap, nothing is carried', () => {
		expect(flat).not.toMatch(/The settings always go/i);
		expect(flat).toMatch(/unless they alone are over the cap: then nothing is carried at all/);
	});

	it("names the host's own error page next to the browser's, in rule 4 and in the limits", () => {
		const hits =
			flat.match(/browser's (?:own )?error page \(or the host's own error page\)/g) ?? [];
		expect(hits.length).toBeGreaterThanOrEqual(2);
	});

	it('says the JavaScript-off refresh lands on the new address home page, with the path lost', () => {
		expect(flat).toMatch(
			/refresh lands on the new address's home page: the path the student came to is lost/
		);
	});

	it('shows what the Pages runtime answers for each path, says it was measured, and states the rule', () => {
		expect(flat).toContain('What the new address does with each path');
		expect(flat).toMatch(/was \*\*measured\*\*/);
		for (const row of [
			'`/api/calendar`',
			'`//evil.example`',
			'`/a/b`',
			'`/index.html`',
			'`/calendar/`'
		])
			expect(doc, row).toContain(row);
		expect(flat).toContain('everything else goes to `/`');
		expect(flat).toContain('`targetPath`');
		// the old claim, that the path is always kept, is gone
		expect(flat).not.toMatch(/sent to the same path on the new address\./);
	});
});

describe('the end-to-end script (BR-N2)', () => {
	const script = readFileSync(path.join(ROOT, 'scripts/bridge-e2e.mjs'), 'utf8');

	it("scenario 7's control waits for the page and for the exception with a 10 second timeout, not a fixed sleep", () => {
		const start = script.indexOf('// The control: the same broken escape');
		const end = script.indexOf('await ctx.close();', start);
		const control = script.slice(start, end);
		expect(start).toBeGreaterThan(0);
		expect(control).not.toMatch(/sleep\(/);
		expect(control).toMatch(/waitFor\([\s\S]*?10000\)/);
		expect(control).toMatch(/until\([\s\S]*?10000\s*\)/);
	});

	it('can run the new address on the Pages runtime, and defaults to the quick vite preview', () => {
		expect(script).toContain("'--new=preview'");
		expect(script).toMatch(/NEW_MODE !== 'preview' && NEW_MODE !== 'pages'/);
		expect(script).toMatch(/'pages',\s*'dev'/);
		expect(script).toContain("'--local'"); // the local database only
		// the code, not its comments (which say what it never does)
		const code = script.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
		expect(code).not.toMatch(
			/--remote(?!-debugging)|'(login|logout|whoami|deploy|secret|tail|publish)'/
		);
		expect(code).toMatch(/'d1',\s*'migrations',\s*'apply'/);
		const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
		expect(pkg.scripts['bridge:e2e']).toBe('node scripts/bridge-e2e.mjs');
		expect(pkg.scripts['bridge:e2e:pages']).toBe('node scripts/bridge-e2e.mjs --new=pages');
	});
});

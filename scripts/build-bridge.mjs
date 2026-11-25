#!/usr/bin/env node
/**
 * Builds the bridge: the tiny static site the OLD address (spartan-go.netlify.app) serves after the move, which sends a
 * student to the new address and carries their settings along. See docs/moving-hosts.md.
 *
 *   npm run bridge:build                       -> bridge-dist/ (git-ignored), for the origin in bridge/config.json
 *
 * It only builds. It deploys nothing, and nothing here knows how.
 *
 * The new address lives in ONE place, bridge/config.json: {"newOrigin": "https://..."}. It must be an https origin
 * (scheme and host, no path, no trailing slash), because the student's class names travel to it. For tests only,
 * `--allow-localhost` also accepts http://localhost:PORT and http://127.0.0.1:PORT, and `--config` and `--out` point the
 * build at another config file and another folder (the tests build into a scratch folder, so nothing is ever written
 * over a real bridge-dist by a test).
 *
 * What goes into bridge-dist/:
 *   index.html        the page: CSS and JS inline (carry.js and page.js), no request of any kind, served for every path
 *   serviceWorker.js  the kill switch (same path the old app registered its worker at)
 *   manifest.json     the installed icon keeps its name and icons
 *   icon.svg, icon-mask.svg   copied from static/
 *   robots.txt, _redirects ("/* /index.html 200"), _headers
 */
import { readFileSync, writeFileSync, mkdirSync, statSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Files copied as they are, from where to where (relative to ROOT, and to the output folder). */
const COPIED = [
	['bridge/serviceWorker.js', 'serviceWorker.js'],
	['bridge/manifest.json', 'manifest.json'],
	['bridge/robots.txt', 'robots.txt'],
	['bridge/_redirects', '_redirects'],
	['bridge/_headers', '_headers'],
	['static/icon.svg', 'icon.svg'],
	['static/icon-mask.svg', 'icon-mask.svg']
];

/**
 * The new origin, checked. Throws a plain sentence when it is not usable, so a typo can never ship a signpost that
 * sends students (and their class names) somewhere that is not an https website.
 * @param {unknown} value @param {{ allowLocalhost?: boolean }} [options]
 * @returns {string} the origin, exactly as given
 */
export function checkOrigin(value, { allowLocalhost = false } = {}) {
	if (typeof value !== 'string' || value === '') throw new Error('newOrigin is missing or empty.');
	let url;
	try {
		url = new URL(value);
	} catch {
		throw new Error(`newOrigin is not a web address: ${JSON.stringify(value)}`);
	}
	if (url.origin !== value || url.username || url.password)
		throw new Error(
			`newOrigin must be just the origin, like https://example.pages.dev (no path, no trailing slash): ${JSON.stringify(value)}`
		);
	const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
	// A public name: it has a dot and is not a bare IP address. This catches https://spartan-go (a typo) and https://localhost.
	const publicName = url.hostname.includes('.') && !/^[\d.]+$/.test(url.hostname);
	if (url.protocol === 'https:' && publicName) return value;
	if (allowLocalhost && url.protocol === 'http:' && local && url.port !== '') return value;
	throw new Error(
		`newOrigin must be a public https address, like https://example.pages.dev${allowLocalhost ? ' (or http://localhost:PORT)' : ''}: ${JSON.stringify(value)}`
	);
}

/**
 * JavaScript with its comments taken out. Our own two source files keep to one rule so this stays a plain replace: a
 * comment is a block comment or a whole line that starts with "//". The result must hold neither marker any more.
 * @param {string} source @param {string} name
 */
function stripJs(source, name) {
	const out = source
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.replace(/^[ \t]*\/\/.*$/gm, '')
		.replace(/^[ \t]+$/gm, '')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
	if (/\/\*|\*\/|\/\//.test(out))
		throw new Error(`${name}: a comment is left that is not a block comment or a whole "//" line.`);
	return out;
}

/** @param {string} s */
const escapeHtml = (s) =>
	s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** @param {string} rel @returns {string} */
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

/**
 * The page. Pure: the sources in, the HTML out.
 * @param {string} origin an origin that has already passed checkOrigin
 * @returns {string}
 */
export function buildIndex(origin) {
	const carry = stripJs(
		read('bridge/carry.js')
			// The page runs it as plain script, inside one function: no module syntax.
			.replace(/^export\s+/gm, ''),
		'carry.js'
	);
	if (/^\s*(export|import)\b/m.test(carry))
		throw new Error('carry.js: module syntax is left (export or import).');
	const page = stripJs(read('bridge/page.js'), 'page.js').replace('__NEW_ORIGIN_JSON__', () =>
		JSON.stringify(origin)
	);
	const script = `(function () {\n'use strict';\n${carry}\n\n${page}\n})();`;

	let html = read('bridge/index.html')
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(
			/(<style>)([\s\S]*?)(<\/style>)/g,
			(_m, a, css, b) => a + css.replace(/\/\*[\s\S]*?\*\//g, '') + b
		)
		.replace('/*__SCRIPT__*/', () => script)
		.replace(/__NEW_ORIGIN_HTML__/g, () => escapeHtml(origin));
	html = html.replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, '\n\n');
	if (/__NEW_ORIGIN|__SCRIPT__/.test(html)) throw new Error('index.html: a placeholder is left.');
	return html;
}

/**
 * @param {{ config?: string, out?: string, allowLocalhost?: boolean }} [options]
 * @returns {{ out: string, origin: string, files: { name: string, bytes: number }[], total: number }}
 */
export function buildBridge({ config, out, allowLocalhost = false } = {}) {
	const configPath = path.resolve(config ?? path.join(ROOT, 'bridge/config.json'));
	const outDir = path.resolve(out ?? path.join(ROOT, 'bridge-dist'));
	/** @type {unknown} */
	let parsed;
	try {
		parsed = JSON.parse(readFileSync(configPath, 'utf8'));
	} catch (e) {
		throw new Error(`Cannot read ${configPath}: ${/** @type {Error} */ (e).message}`, { cause: e });
	}
	const origin = checkOrigin(/** @type {{ newOrigin?: unknown }} */ (parsed)?.newOrigin, {
		allowLocalhost
	});

	mkdirSync(outDir, { recursive: true });
	writeFileSync(path.join(outDir, 'index.html'), buildIndex(origin));
	for (const [from, to] of COPIED) copyFileSync(path.join(ROOT, from), path.join(outDir, to));

	const names = ['index.html', ...COPIED.map(([, to]) => to)];
	const files = names.map((name) => ({ name, bytes: statSync(path.join(outDir, name)).size }));
	return { out: outDir, origin, files, total: files.reduce((n, f) => n + f.bytes, 0) };
}

/** @param {string[]} argv */
function parseArgs(argv) {
	/** @type {{ config?: string, out?: string, allowLocalhost: boolean }} */
	const o = { allowLocalhost: false };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--allow-localhost') o.allowLocalhost = true;
		else if (a === '--config') o.config = argv[++i];
		else if (a === '--out') o.out = argv[++i];
		else throw new Error(`Unknown option: ${a}`);
	}
	return o;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	try {
		const r = buildBridge(parseArgs(process.argv.slice(2)));
		const kb = (/** @type {number} */ n) => (n / 1024).toFixed(1) + ' KB';
		console.log(`Bridge built: ${r.out}`);
		console.log(`  sends students to ${r.origin}`);
		for (const f of r.files) console.log(`  ${f.name.padEnd(18)} ${kb(f.bytes).padStart(9)}`);
		console.log(`  ${'total'.padEnd(18)} ${kb(r.total).padStart(9)} in ${r.files.length} files`);
		console.log('Nothing was deployed. See docs/moving-hosts.md for the steps.');
	} catch (e) {
		console.error('Bridge build failed: ' + /** @type {Error} */ (e).message);
		process.exit(1);
	}
}

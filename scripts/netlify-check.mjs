#!/usr/bin/env node
/**
 * Checks that a Netlify build (`npm run netlify:build`) is what the old Netlify site needs, before anything is deployed.
 * It only reads files in this folder; it never talks to Netlify. `npm run netlify:build` runs it at the end, and `npm run
 * netlify:check` runs it on its own (docs/deploying-netlify.md).
 *
 *   node scripts/netlify-check.mjs [project folder]
 *
 * What it looks for, each of which went wrong once or could:
 *  - netlify.toml builds with `npm run netlify:build`, publishes build/ and says DEPLOY_TARGET = "netlify";
 *  - the pages, the service worker and _headers are in build/ (and that _headers is this project's), and the function the
 *    adapter writes is in .netlify/v1/;
 *  - nothing from Cloudflare (`cloudflare:workers`) in the function: that would be a Cloudflare build in Netlify's folder;
 *  - no Gemini code in the function (the old site once shipped a stale bundle that still had it);
 *  - no `.netlify/functions` folder: that is the Netlify tool's zip of an EARLIER deploy, and it can be deployed instead
 *    of the new build ("Deploying functions from cache"). `npm run netlify:build` deletes it; delete it by hand otherwise.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Every file under `dir` that is not a source map. @param {string} dir @returns {string[]} */
export function codeFiles(dir) {
	/** @type {string[]} */
	const out = [];
	if (!existsSync(dir)) return out;
	for (const name of readdirSync(dir)) {
		const full = path.join(dir, name);
		if (statSync(full).isDirectory()) out.push(...codeFiles(full));
		else if (!name.endsWith('.map')) out.push(full);
	}
	return out;
}

/**
 * The code of a built file without its comments. A comment may name anything (the host files explain themselves by naming
 * the other host), so only the code counts. A `/*` that follows a quote (a path such as '/*') is not a comment, and a `/*` inside a `//` comment is not the start of one.
 * @param {string} text
 */
export const withoutComments = (text) =>
	text.replace(/^\s*\/\/.*$/gm, '').replace(/(^|\s)\/\*[\s\S]*?\*\//g, '$1');

/** Files under `dir` (not source maps) whose code, comments aside, matches. @param {string} dir @param {RegExp} pattern */
export function filesMatching(dir, pattern) {
	return codeFiles(dir).filter((f) => pattern.test(withoutComments(readFileSync(f, 'utf8'))));
}

/**
 * @param {string} [root] the project folder
 * @returns {string[]} what is wrong, in plain sentences (empty: ready)
 */
export function checkNetlifyBuild(root = fileURLToPath(new URL('..', import.meta.url))) {
	/** @type {string[]} */
	const problems = [];
	const at = (/** @type {string} */ rel) => path.join(root, rel);

	const toml = existsSync(at('netlify.toml')) ? readFileSync(at('netlify.toml'), 'utf8') : '';
	const code = toml.replace(/^\s*#.*$/gm, '');
	if (!toml) problems.push('netlify.toml is missing.');
	else {
		if (!/^\s*command\s*=\s*"npm run netlify:build"\s*$/m.test(code))
			problems.push('netlify.toml: [build] command must be "npm run netlify:build".');
		if (!/^\s*publish\s*=\s*"build"\s*$/m.test(code))
			problems.push('netlify.toml: [build] publish must be "build".');
		if (!/^\s*DEPLOY_TARGET\s*=\s*"netlify"/m.test(code))
			problems.push('netlify.toml: [build.environment] must set DEPLOY_TARGET = "netlify".');
	}

	for (const f of [
		'index.html',
		'calendar.html',
		'settings.html',
		'admin.html',
		'serviceWorker.js',
		'_headers'
	])
		if (!existsSync(at('build/' + f)))
			problems.push(`build/${f} is missing: run npm run netlify:build first.`);
	if (
		existsSync(at('build/_headers')) &&
		existsSync(at('_headers')) &&
		readFileSync(at('build/_headers'), 'utf8') !== readFileSync(at('_headers'), 'utf8')
	)
		problems.push('build/_headers is not the _headers of this project: the build is out of date.');
	if (!existsSync(at('build/_app/version.json')))
		problems.push('build/_app/version.json is missing: the build did not finish.');

	const fn = at('.netlify/v1/functions/sveltekit-render.mjs');
	if (!existsSync(fn))
		problems.push(
			'.netlify/v1/functions/sveltekit-render.mjs is missing: the Netlify adapter did not run.'
		);
	else if (!/adapter-netlify@7\./.test(readFileSync(fn, 'utf8')))
		problems.push('The function was not written by @sveltejs/adapter-netlify 7.x.');

	const serverDir = at('.netlify/v1');
	const cf = filesMatching(serverDir, /cloudflare:workers/);
	if (cf.length)
		problems.push(
			`A Cloudflare import (cloudflare:workers) is in the Netlify function (${path.relative(root, cf[0])}): this is not a Netlify build.`
		);
	const gem = filesMatching(serverDir, /gemini/i);
	if (gem.length)
		problems.push(
			`Gemini code is in the Netlify function (${path.relative(root, gem[0])}): it is a stale bundle. Delete .netlify/v1 and build again.`
		);
	if (existsSync(serverDir) && filesMatching(serverDir, /@netlify\/blobs/).length === 0)
		problems.push(
			'The function does not use Netlify Blobs: the counters would have nowhere to go.'
		);

	if (existsSync(at('.netlify/functions')))
		problems.push(
			".netlify/functions exists: it is the Netlify tool's zip of an earlier deploy and can be uploaded instead of this build. Delete it: rm -rf .netlify/functions"
		);
	return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const problems = checkNetlifyBuild(process.argv[2] ? path.resolve(process.argv[2]) : undefined);
	if (problems.length) {
		console.error('Not ready for Netlify:\n- ' + problems.join('\n- '));
		process.exit(1);
	}
	console.log('The Netlify build looks ready (nothing was uploaded).');
}

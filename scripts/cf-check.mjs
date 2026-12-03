#!/usr/bin/env node
/**
 * Stops `npm run cf:deploy` before anything is built or uploaded if wrangler.jsonc is not ready for the real thing:
 * the D1 database id must be the one `wrangler d1 create` printed, not the placeholder. (A deploy with the
 * placeholder would bind the project to a database that does not exist, and counting would fail with a 503.)
 * It also refuses to run in a terminal where DEPLOY_TARGET is set to anything but cloudflare (see below).
 * It only reads the file; it never talks to Cloudflare.
 *
 *   node scripts/cf-check.mjs [path/to/wrangler.jsonc]
 */
import { readFileSync } from 'node:fs';

const file = process.argv[2] ?? new URL('../wrangler.jsonc', import.meta.url).pathname;
const text = readFileSync(file, 'utf8');

/** Without the comments, so a sentence that mentions the placeholder is not mistaken for the value. */
const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const problems = [];
// A terminal that still has DEPLOY_TARGET=netlify from an earlier command would make `npm run build` write the Netlify build
// and leave an OLD .svelte-kit/cloudflare folder behind, which `wrangler pages deploy` would then upload. Stop before that.
const target = (process.env.DEPLOY_TARGET ?? '').trim().toLowerCase();
if (target !== '' && target !== 'cloudflare')
	problems.push(
		`DEPLOY_TARGET is "${process.env.DEPLOY_TARGET}" in this terminal, so \`npm run build\` would not build for Cloudflare and an old ` +
			'build would be uploaded. Run `unset DEPLOY_TARGET` (or open a new terminal window) and try again.'
	);
if (code.includes('REPLACE-WITH-THE-ID-FROM-D1-CREATE'))
	problems.push(
		'database_id in wrangler.jsonc is still the placeholder. Run `npx wrangler d1 create spartan-go-stats`, ' +
			'then paste the database_id it prints (see "First deploy on Cloudflare Pages" in docs/deploying-cloudflare.md).'
	);
if (!/"name"\s*:\s*"[a-z0-9][a-z0-9-]*"/.test(code))
	problems.push(
		'"name" in wrangler.jsonc must be the Pages project name (lowercase letters, digits, dashes).'
	);

if (problems.length) {
	console.error('Not deploying:\n- ' + problems.join('\n- '));
	process.exit(1);
}
console.log('wrangler.jsonc looks ready.');

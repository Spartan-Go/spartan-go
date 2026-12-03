#!/usr/bin/env node
/**
 * `npm run netlify:build`: builds the app for the old Netlify site (DEPLOY_TARGET=netlify) and checks the result.
 * Netlify's own build runs it (netlify.toml), and so can you, before a draft deploy. It uploads nothing.
 *
 * Before building it deletes `.netlify/functions`, the Netlify tool's cache of the zip it made for an EARLIER deploy
 * ("Deploying functions from cache"): the old site once went live with a stale function that way. It leaves the rest of
 * `.netlify` alone (the file there that links this folder to the site, `state.json`, is not a build product).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkNetlifyBuild } from './netlify-check.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
rmSync(path.join(root, '.netlify/functions'), { recursive: true, force: true });

const vite = path.join(root, 'node_modules/vite/bin/vite.js');
if (!existsSync(vite)) {
	console.error('node_modules is missing: run npm ci first.');
	process.exit(1);
}
const run = spawnSync(process.execPath, [vite, 'build'], {
	cwd: root,
	stdio: 'inherit',
	env: { ...process.env, DEPLOY_TARGET: 'netlify' }
});
if (run.status !== 0) process.exit(run.status ?? 1);

const problems = checkNetlifyBuild(root);
if (problems.length) {
	console.error('The build finished, but it is not ready for Netlify:\n- ' + problems.join('\n- '));
	process.exit(1);
}
console.log('The Netlify build looks ready (nothing was uploaded).');

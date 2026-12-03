import { defineConfig } from 'vitest/config';
import { sveltekit } from '@sveltejs/kit/vite';
import { fileURLToPath } from 'node:url';
import { deployTarget } from './scripts/deploy-target.mjs';

// One codebase, two hosts. DEPLOY_TARGET picks which one a build is for (see scripts/deploy-target.mjs): cloudflare
// (Cloudflare Pages) unless it says netlify (the old Netlify site). Tests always run for Cloudflare, whatever the
// variable says; the Netlify specs (*.netlify.spec.js) get their own project below.
const TARGET = process.env.VITEST ? 'cloudflare' : deployTarget();

/** The file behind `#host`: the few things the server asks its host for (src/lib/server/host/). */
const hostFile = (/** @type {'cloudflare' | 'netlify'} */ target) =>
	fileURLToPath(new URL(`./src/lib/server/host/${target}.js`, import.meta.url));

// A prerendered page is also a file (calendar.html), and Pages answers a request for that file by sending the browser
// to the page's own address (/calendar). Only a request that does not reach the Worker gets that: the adapter keeps
// the pages' own addresses out of the Worker, and these file names have to be kept out by hand (the old host answered
// them with the page). A test (src/lib/guards/cfConfig.spec.js) checks that this list has every page.
const PAGE_FILES = ['/index.html', '/admin.html', '/calendar.html', '/settings.html'];

/**
 * The SvelteKit adapter of the target. Only the chosen one is loaded, so a Cloudflare build never starts the Netlify
 * adapter and the other way round. Vitest gets no adapter: its Vite plugins would start workerd for every test run.
 */
async function pickAdapter() {
	if (process.env.VITEST) return undefined;
	if (TARGET === 'netlify') {
		// The old Netlify site: a serverless function for /api (and nothing else), the prerendered pages as files in
		// build/ (netlify.toml: publish = "build"). The version is pinned in package.json: it is the one the old site
		// was last deployed with.
		const { default: adapter } = await import('@sveltejs/adapter-netlify');
		return adapter();
	}
	// Cloudflare Pages (see wrangler.jsonc: pages_build_output_dir). The adapter stays on the 8.x line,
	// the last one that can build for Pages; 9.x builds for Workers only.
	// remoteBindings: false means `vite dev` can only ever use local, emulated bindings, never the account's.
	const { default: adapter } = await import('@sveltejs/adapter-cloudflare');
	return adapter({
		platformProxy: { remoteBindings: false },
		// "<all>" is every file and prerendered page, which the adapter keeps out of the Worker (static files
		// are free and unlimited on Pages; only /api/* and unknown addresses run it)
		routes: { include: ['/*'], exclude: ['<all>', ...PAGE_FILES] }
	});
}

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: await pickAdapter()
		})
	],
	resolve: {
		alias: [{ find: /^#host$/, replacement: hostFile(TARGET) }]
	},
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.js',
				test: {
					name: 'server',
					environment: 'node',
					// The engine's invariant sweeps are CPU-heavy: on a busy machine the 5 s default
					// failed them while no code was wrong.
					testTimeout: 30_000,
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}', 'src/**/*.netlify.spec.js']
				}
			},
			{
				// The same server code as a Netlify build has it: `#host` is the Netlify file. Only *.netlify.spec.js run here.
				extends: './vite.config.js',
				resolve: { alias: [{ find: /^#host$/, replacement: hostFile('netlify') }] },
				test: {
					name: 'netlify',
					environment: 'node',
					testTimeout: 30_000,
					include: ['src/**/*.netlify.spec.js']
				}
			}
		]
	}
});

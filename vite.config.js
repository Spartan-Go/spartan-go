import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';

// A prerendered page is also a file (calendar.html), and Pages answers a request for that file by sending the browser
// to the page's own address (/calendar). Only a request that does not reach the Worker gets that: the adapter keeps
// the pages' own addresses out of the Worker, and these file names have to be kept out by hand (the old host answered
// them with the page). A test (src/lib/guards/cfConfig.spec.js) checks that this list has every page.
const PAGE_FILES = ['/index.html', '/admin.html', '/calendar.html', '/settings.html'];

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// Cloudflare Pages (see wrangler.jsonc: pages_build_output_dir). The adapter stays on the 8.x line,
			// the last one that can build for Pages; 9.x builds for Workers only.
			// remoteBindings: false means `vite dev` can only ever use local, emulated bindings, never the account's.
			// Vitest gets no adapter: its Vite plugins would start workerd for every test run.
			adapter: process.env.VITEST
				? undefined
				: adapter({
						platformProxy: { remoteBindings: false },
						// "<all>" is every file and prerendered page, which the adapter keeps out of the Worker (static files
						// are free and unlimited on Pages; only /api/* and unknown addresses run it)
						routes: { include: ['/*'], exclude: ['<all>', ...PAGE_FILES] }
					})
		})
	],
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
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});

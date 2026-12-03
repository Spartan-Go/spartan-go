/**
 * The pages that talk about the old Netlify address (docs/privacy.md, docs/bridge.md, docs/moving-hosts.md, .dev.vars.example and
 * the READMEs) are held to what the code and the runbook say, so a later edit cannot drift unnoticed: the Netlify facts on the
 * privacy page match the code, no page states which version the old address runs (that goes false on the owner's first deploy),
 * the Netlify settings page has one name everywhere, and the numbers a reader is told (how long `npm run gates` takes) agree.
 * It reads files only.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { STORE_NAME } from '../server/statsBlobsStore.js';

const root = path.resolve(import.meta.dirname, '../../..');
const read = (/** @type {string} */ rel) => readFileSync(path.join(root, rel), 'utf8');
const flatOf = (/** @type {string} */ rel) => read(rel).replace(/\s+/g, ' ');

describe('the pages that talk about the old address: their Netlify facts match the code, and none goes stale after a deploy', () => {
	const privacy = flatOf('docs/privacy.md');
	const runbook = flatOf('docs/deploying-netlify.md');

	it('docs/privacy.md names the Blobs store the code opens, says the two sets of counters are never added together, and how to empty the Blobs one', () => {
		expect(privacy).toContain(`in one store named \`${STORE_NAME}\``);
		expect(privacy).toContain('Netlify Blobs');
		expect(privacy).toContain('never added together');
		expect(privacy).toContain(`delete the store named \`${STORE_NAME}\``);
		expect(privacy).toContain('The maker uses no Netlify analytics add-on either.');
	});

	it('docs/privacy.md says each address counts into its own store: Blobs at the old one, D1 at the main one', () => {
		expect(privacy).toMatch(/On the old address \(Netlify\) they live in Netlify Blobs/);
		expect(privacy).toMatch(/On the main address they live in Cloudflare D1/);
	});

	it('no page says which version the old address runs (that would be false the day the owner deploys)', () => {
		for (const f of ['docs/bridge.md', 'docs/privacy.md'])
			expect(read(f), f).not.toMatch(/\b2\.3\b/);
		const status = read('docs/moving-hosts.md').split('\n\n')[1]; // the "Status" box at the top
		expect(status).toContain('ON HOLD');
		expect(status).not.toMatch(/\b2\.3\b/);
		// the runbook names 2.3 once, as what the old site was frozen at, in the past tense and with its date
		expect(runbook).toContain('was frozen at version 2.3 (deployed 2026-11-20)');
		expect(runbook.match(/\b2\.3\b/g)).toHaveLength(1);
	});

	it('names the Netlify settings page the same way everywhere: Project configuration, and "Site configuration" only as the older name', () => {
		expect(runbook).toContain('older ones said **site**');
		for (const f of [
			'docs/deploying-netlify.md',
			'docs/privacy.md',
			'.dev.vars.example',
			'docs/moving-hosts.md'
		]) {
			const text = read(f).replace(/[\s#]+/g, ' ');
			expect(text, f).toContain('Project configuration');
			expect(text.replace(/older screens:? [^.;)]{0,60}/g, ''), f).not.toContain(
				'Site configuration'
			);
		}
	});
});

describe('the short pages that point at the Netlify build agree with the runbook', () => {
	it('every page that says how long `npm run gates` takes says 20 to 30 minutes', () => {
		for (const f of ['docs/deploying-netlify.md', 'docs/development.md', 'scripts/README.md']) {
			const text = flatOf(f);
			expect(text, f).toContain('20 to 30 minutes');
			expect(text, f).not.toContain('15 to 20');
		}
	});

	it('the README and scripts/README.md name the new files, in one line each', () => {
		expect(read('README.md')).toMatch(
			/^netlify\.toml {6}build settings for the old Netlify address/m
		);
		const scripts = read('scripts/README.md');
		expect(scripts).toMatch(/\| `gates\.mjs` +\| `npm run gates` +\| Every check for both hosts/);
		expect(scripts).toContain('`DEPLOY_TARGET=netlify` left over');
	});

	it('docs/contracts.md lists the hosting rules and points at the runbook for the full list', () => {
		const contracts = flatOf('docs/contracts.md');
		expect(contracts).toContain('`@sveltejs/adapter-netlify` stays pinned at 7.0.1');
		expect(contracts).toContain('(deploying-netlify.md#rules-that-must-not-change)');
		expect(flatOf('docs/deploying-netlify.md')).toContain('## Rules that must not change');
	});
});

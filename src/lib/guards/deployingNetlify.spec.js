/**
 * The owner's runbook for the old Netlify site (docs/deploying-netlify.md) is typed command by command by someone who may never have
 * deployed before, so it is held to what that needs: every command pastes in zsh, nothing changes the real site before the one `--prod` line, that line comes after the draft
 * and its checks and does not depend on a variable from an earlier block, the setting names are the ones the code reads, and
 * what could not be checked is said. It reads files only.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../..');
const read = (/** @type {string} */ rel) => readFileSync(path.join(root, rel), 'utf8');
const doc = read('docs/deploying-netlify.md');
const flat = doc.replace(/\s+/g, ' ');
/** The fenced blocks of the guide, with the language and the text. */
const blocks = [...doc.matchAll(/^[ \t]*```(\w*)\n([\s\S]*?)^[ \t]*```/gm)].map((m) => ({
	lang: m[1],
	text: m[2],
	at: m.index ?? 0
}));
const bash = blocks.filter((b) => b.lang === 'bash');

describe('docs/deploying-netlify.md: commands the owner pastes', () => {
	it('has bash blocks to check, and no <placeholder> in any of them (a <name> does not paste in zsh)', () => {
		expect(bash.length).toBeGreaterThanOrEqual(4);
		for (const b of bash) expect(b.text).not.toMatch(/<[a-z][a-z -]*>/i);
	});

	it('no command line ends in a "# note" and no line is a comment (zsh passes the "#" on as part of the command)', () => {
		for (const b of bash)
			for (const line of b.text.split('\n')) {
				expect(line, line).not.toMatch(/\S\s+#\s/);
				expect(line, line).not.toMatch(/^\s*#/);
			}
	});

	it('uses one pinned Netlify CLI version everywhere, never "latest" or none', () => {
		const versions = [...doc.matchAll(/netlify-cli@([^\s`"]+)/g)].map((m) => m[1]);
		expect(versions.length).toBeGreaterThanOrEqual(3);
		expect(new Set(versions).size).toBe(1);
		expect(versions[0]).toMatch(/^\d+\.\d+\.\d+$/);
		expect(doc).not.toMatch(/netlify-cli(?!@)\b[^\n]*(deploy|login)/);
	});

	it('every block that deploys sets NETLIFY_SITE first, to the site NAME (public in its address): the real site id never goes in the repo', () => {
		expect(doc.match(/^\s*NETLIFY_SITE=spartan-go$/gm)).toHaveLength(2); // the draft and the real deploy
		expect(doc).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
		for (const b of bash.filter((x) => /deploy/.test(x.text)))
			expect(b.text.indexOf('NETLIFY_SITE='), b.text).toBeGreaterThanOrEqual(0);
		for (const b of bash.filter((x) => /\$NETLIFY_SITE/.test(x.text)))
			expect(b.text.indexOf('NETLIFY_SITE='), b.text).toBeLessThan(b.text.indexOf('$NETLIFY_SITE'));
	});

	it('step 1 says what the commands use for the site (its name) and where the id is, in case the name is not accepted', () => {
		const step1 = flat.slice(flat.indexOf('1. **Once: check'), flat.indexOf('2. **Once: set'));
		expect(step1).toContain('The commands below say `spartan-go`');
		expect(step1).toContain('Project configuration');
		expect(step1).toContain('"Project ID"');
		expect(step1).toContain('Never put an id in a file of this repo');
		// the old way (a placeholder to paste an id into, and `netlify link`, whose menu the guide never explained) is gone
		expect(doc).not.toContain('PASTE-YOUR-SITE-ID-HERE');
		expect(doc).not.toMatch(/netlify-cli@[\d.]+ (link|status)/);
	});

	it('says that the pinned CLI builds again by itself when it deploys, so step 3 is a rehearsal and the tree must stay clean', () => {
		const step3 = flat.slice(flat.indexOf('3. **Build it'), flat.indexOf('4. **Make a draft'));
		const step4 = flat.slice(
			flat.indexOf('4. **Make a draft'),
			flat.indexOf('5. **Check the draft')
		);
		expect(step3).toContain('This is a rehearsal');
		expect(step4).toContain('It builds once more before it uploads');
		expect(step4).toMatch(/runs the same `npm run netlify:build` that `netlify.toml` names/);
		expect(step4).toContain('`git status --short` must still print nothing');
	});

	it('names the words the pinned CLI prints, not an older tool’s', () => {
		expect(doc).toContain('Deployed draft to');
		expect(doc).not.toContain('Website draft URL');
	});
});

describe('docs/deploying-netlify.md: nothing changes the real site before the explicit yes', () => {
	const prod = bash.filter((b) => /--prod/.test(b.text));
	const draft = bash.filter(
		(b) => /netlify-cli@\S+ deploy --dir build/.test(b.text) && !/--prod/.test(b.text)
	);
	const checks = bash.find((b) => /^\s*D=/m.test(b.text));

	it('`--prod` is in exactly one block, on exactly one line, and nothing else is in that block but the site id', () => {
		expect(prod).toHaveLength(1);
		const lines = prod[0].text
			.split('\n')
			.map((l) => l.trim())
			.filter(Boolean);
		expect(lines.filter((l) => /--prod/.test(l))).toHaveLength(1);
		expect(lines.filter((l) => !/--prod|^NETLIFY_SITE=/.test(l))).toEqual([]);
	});

	it('the draft comes first, then its checks, then the one `--prod` block, and the text says to wait for a yes', () => {
		expect(draft).toHaveLength(1);
		expect(checks).toBeDefined();
		expect(draft[0].at).toBeLessThan(/** @type {any} */ (checks).at);
		expect(/** @type {any} */ (checks).at).toBeLessThan(prod[0].at);
		expect(flat).toMatch(/only when you have said yes/i);
		expect(flat).toMatch(
			/Run it only after the draft checks above all looked right and you have decided/
		);
		// the build block (npm ci, netlify:build) is before the draft: nothing is uploaded by it
		const build = bash.find((b) => /npm run netlify:build/.test(b.text));
		expect(build?.at).toBeLessThan(draft[0].at);
		expect(build?.text).not.toMatch(/deploy|login|--prod/);
	});

	it('the steps are numbered 1 to 6 in order, and the settings are called step 2 wherever they are mentioned', () => {
		expect([...doc.matchAll(/^(\d)\. \*\*/gm)].map((m) => Number(m[1]))).toEqual([
			1, 2, 3, 4, 5, 6
		]);
		for (const m of flat.matchAll(/environment variables in step (\d)/gi)) expect(m[1]).toBe('2');
		expect(flat).toContain('(step 2)');
		// the way back refers to what step 1 asks to write down
		expect(flat).toMatch(/the deploy you wrote down in step 1/);
	});

	it('step 1 checks that the site is not linked to Git before anything is deployed (netlify.toml would make a push publish)', () => {
		const step1 = doc.slice(doc.indexOf('1. **Once: check'), doc.indexOf('2. **Once: set'));
		expect(step1).toMatch(/Continuous deployment/);
		expect(step1).toMatch(/If a repository is linked, stop and ask/);
		expect(step1.replace(/\s+/g, ' ')).toContain('**Publish deploy**');
	});
});

describe('docs/deploying-netlify.md: warnings a first-time deployer needs, in the places they are needed', () => {
	const stepText = (/** @type {string} */ from, /** @type {string} */ to) =>
		flat.slice(flat.indexOf(from), flat.indexOf(to));

	it('step 6 tells the owner to answer No if the CLI offers to unlock deployments (that changes a setting of the site)', () => {
		const step6 = stepText('6. **Publish', '## The way back');
		expect(step6).toContain('Would you like to unlock deployments');
		expect(step6).toMatch(/answer \*\*No\*\*/);
	});

	it('says never to export DEPLOY_TARGET, and that cf:check refuses to go on while it is set', () => {
		expect(flat).toContain('Do not `export DEPLOY_TARGET` in a terminal.');
		expect(flat).toContain('`npm run cf:check`');
		expect(flat).toContain('`unset DEPLOY_TARGET`');
		expect(read('scripts/cf-check.mjs')).toContain('unset DEPLOY_TARGET');
	});

	it('says which values of LLM_ALLOW_PAID turn the paid chain on: the same ones the code reads', () => {
		expect(read('src/lib/server/llm.js')).toContain('/^(1|true|yes)$/i');
		expect(flat).toContain('it must not be `1`, `true` or `yes`');
	});

	it('says a draft counts into the same counters as the live site, and that Google keys cannot be got back once deleted', () => {
		expect(flat).toContain('A draft counts into the same counters as the live site.');
		expect(flat).toContain('deleting cannot be undone');
	});

	it('says a full `npm run gates` takes about 20 to 30 minutes, longer on a busy computer, and that `--no-smokes` is the short one', () => {
		expect(flat).toContain('takes **about 20 to 30 minutes** (longer if the computer is busy');
		expect(flat).toContain('`npm run gates -- --no-smokes` skips those');
	});
});

describe('docs/deploying-netlify.md: names and claims match the code', () => {
	it('every setting it names is one the code reads, and the app is told counting is OFF until both are set', () => {
		const llm = read('src/lib/server/llm.js');
		expect(doc).toContain('`ZHIPU_API_KEY`');
		expect(llm).toContain('ZHIPU_API_KEY');
		expect(doc).toContain('`LLM_ALLOW_PAID`');
		expect(llm).toContain('LLM_ALLOW_PAID');
		expect(read('src/lib/server/statsService.js')).toContain('STATS_ENABLED');
		expect(read('src/routes/api/stats/summary/+server.js')).toContain('STATS_KEY');
		expect(doc).toContain('`STATS_ENABLED` and `STATS_KEY`');
		expect(doc).toContain('**Leave both out for now.**');
		expect(doc).toMatch(/16 or more characters/);
		expect(doc).toMatch(/"enabled":false/);
		// the two Google names are ones the code ignores on purpose
		expect(llm).toMatch(/GOOGLE_API_KEY and\s+\/\/ GEMINI_API_KEY are ignored/);
	});

	it('says what could not be checked, and the limits, and the way back', () => {
		for (const needle of [
			'## What could not be checked here',
			'`context.waitUntil`',
			"Blobs with the site's own settings",
			'whether Netlify offers **Publish deploy**',
			'the deploy command itself',
			'## The way back',
			'## Two limits to know',
			'Netlify stops a function after 10 seconds',
			'## Every server change is tested twice'
		])
			expect(flat, needle).toContain(needle.replace(/\s+/g, ' '));
	});

	it('says in its title and its first paragraph that it is about the OLD site (cfConfig.spec.js leaves this page out of its "Netlify is only called old" check)', () => {
		expect(doc.split('\n')[0]).toBe('# Deploying to the old Netlify site');
		const first = flat.slice(
			flat.indexOf('For the owner.'),
			flat.indexOf('## How the two hosts differ')
		);
		expect(first).toContain('**old Netlify site**');
		expect(first).toContain('both stay up');
	});

	it('the README points at it, in one place, and does not repeat the runbook', () => {
		const readme = read('README.md');
		expect(readme).toContain('docs/deploying-netlify.md');
		expect(readme).not.toMatch(/netlify-cli@/);
		expect(readme).not.toMatch(/^## Deploying to the old Netlify site/m);
	});
});

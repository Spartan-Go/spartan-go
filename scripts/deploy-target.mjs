/**
 * Which host a build is made for. Read by vite.config.js and by the scripts. One word, from the environment:
 *
 *   DEPLOY_TARGET=cloudflare   Cloudflare Pages (the default: nothing set means this)
 *   DEPLOY_TARGET=netlify      the old Netlify site (spartan-go.netlify.app)
 *
 * Anything else stops the build with a sentence, so a typo never quietly builds for the wrong host. A Netlify build
 * machine (it sets NETLIFY=true) that was not told to build for Netlify stops too: the Cloudflare build writes its
 * files where Netlify does not look, and the deploy would be an empty site.
 */

export const TARGETS = /** @type {const} */ (['cloudflare', 'netlify']);

/**
 * @param {Record<string, string | undefined>} [env]
 * @returns {'cloudflare' | 'netlify'}
 */
export function deployTarget(env = process.env) {
	const given = (env.DEPLOY_TARGET ?? '').trim().toLowerCase();
	if (given !== '' && !TARGETS.includes(/** @type {any} */ (given)))
		throw new Error(
			`DEPLOY_TARGET is "${env.DEPLOY_TARGET}". It must be ${TARGETS.join(' or ')}, or not set (that means cloudflare).`
		);
	const target = /** @type {'cloudflare' | 'netlify'} */ (given || 'cloudflare');
	if (target === 'cloudflare' && env.NETLIFY === 'true')
		throw new Error(
			'This looks like a Netlify build machine (NETLIFY=true) but DEPLOY_TARGET is not netlify, so this would build ' +
				'for Cloudflare. Build with `npm run netlify:build` (netlify.toml does).'
		);
	return target;
}

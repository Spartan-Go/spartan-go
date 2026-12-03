/**
 * The parts of the server that depend on WHERE it runs: this file is Cloudflare Pages (the default host).
 * `vite.config.js` points the import `#host` here, unless DEPLOY_TARGET=netlify points it at ./netlify.js. The two files
 * export exactly the same names (a test checks that), and nothing else in the app imports `cloudflare:workers`, `caches`
 * or `@netlify/blobs`. So a Cloudflare build contains no Netlify code, and a Netlify build contains no Cloudflare code.
 *
 * What the routes ask a host for:
 *  - edgeCache(platform)       where the calendar answer is kept between requests (or null: nowhere)
 *  - afterResponse(platform)   a way to finish work after the answer is sent (or null: there is none)
 *  - d1Binding()               the D1 database of the counters (Cloudflare only; null elsewhere)
 *  - blobsStore(platform)      the Blobs store of the counters (Netlify only; null elsewhere)
 *  - STALE_WHEN_RENEWAL_FAILS  see the calendar route
 */
/* eslint-disable no-unused-vars -- every host file takes the same arguments (see the other one), and this host does not need some of them */
import { inWorkerd } from '../runtime.js';

export const HOST = 'cloudflare';

/**
 * Whether an old calendar answer is still handed out when it could not be renewed while the student waited. On
 * Cloudflare the renewal always runs after the response (waitUntil), so this case does not come up there.
 */
export const STALE_WHEN_RENEWAL_FAILS = false;

/**
 * The cache this request may use, or null. In dev the adapter also fakes `caches`, so the Worker is asked for by name.
 * @param {unknown} [_platform] not used: the Cloudflare adapter hands the app no platform, the Worker is asked directly
 * @returns {{ match: Function, put: Function } | null}
 */
export function edgeCache(_platform) {
	try {
		return inWorkerd() && typeof caches !== 'undefined'
			? /** @type {any} */ (caches).default
			: null;
	} catch {
		return null;
	}
}

/**
 * Cloudflare's `waitUntil` (keeps the Worker alive for a job after the response is sent), or null where there is
 * none. The adapter does not hand the request's context to the app, so it is read from `cloudflare:workers`.
 * @param {unknown} [_platform]
 * @returns {Promise<((job: Promise<unknown>) => void) | null>}
 */
export async function afterResponse(_platform) {
	if (!inWorkerd()) return null;
	try {
		const { waitUntil } = await import('cloudflare:workers');
		return typeof waitUntil === 'function' ? waitUntil : null;
	} catch {
		return null;
	}
}

/**
 * The D1 binding of this Worker (named STATS_DB), or null when the project has none. It comes from the Worker's
 * environment (`cloudflare:workers`), the only place an adapter-cloudflare 8 app can read bindings from.
 * @param {string} binding the binding's name
 * @returns {Promise<any | null>}
 */
export async function d1Binding(binding) {
	try {
		const { env } = await import('cloudflare:workers');
		const db = /** @type {Record<string, any>} */ (env)?.[binding];
		return db && typeof db.prepare === 'function' && typeof db.batch === 'function' ? db : null;
	} catch {
		return null;
	}
}

/**
 * There are no Blobs on Cloudflare.
 * @param {unknown} [_platform]
 * @returns {Promise<null>}
 */
export async function blobsStore(_platform) {
	return null;
}

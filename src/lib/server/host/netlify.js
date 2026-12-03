/**
 * The parts of the server that depend on WHERE it runs: this file is Netlify (the old address,
 * spartan-go.netlify.app). `vite.config.js` points the import `#host` here when DEPLOY_TARGET=netlify. See
 * ./cloudflare.js for the list of what a host provides; both files export the same names.
 *
 * A request is a Netlify request when the adapter hands it `platform.context`, the Netlify Functions context. Nothing
 * here guesses from the environment: no context (vite dev, vite preview, a test) means no cache, no way to work after
 * the response, and the counters in files, exactly as on Cloudflare outside the Worker.
 */
/* eslint-disable no-unused-vars -- every host file takes the same arguments (see the other one), and this host does not need some of them */
import { createMemoryCache } from '../memoryCache.js';

export const HOST = 'netlify';

/**
 * Whether an old calendar answer is still handed out when it could not be renewed while the student waited. A
 * Netlify function can be frozen the moment its response is sent, so where `waitUntil` is missing the renewal runs
 * while the student waits, and a feed that is down must not turn a good old answer into an error.
 */
export const STALE_WHEN_RENEWAL_FAILS = true;

/** @param {unknown} platform the request's platform. @returns {Record<string, any> | null} Netlify's context, or null */
function contextOf(platform) {
	const c = /** @type {any} */ (platform)?.context;
	return c && typeof c === 'object' ? c : null;
}

/** @type {import('../memoryCache.js').MemoryCache | null} one per server instance, made on the first Netlify request */
let memory = null;

/**
 * The calendar answers of this instance, or null when this is not a Netlify request.
 * @param {unknown} [platform]
 */
export function edgeCache(platform) {
	if (!contextOf(platform)) return null;
	return (memory ??= createMemoryCache());
}

/**
 * Netlify's `context.waitUntil`, which keeps the function running for a job after the response is sent. It is looked
 * up on every request and never assumed: without it the route reads the feed while the student waits.
 * @param {unknown} [platform]
 * @returns {Promise<((job: Promise<unknown>) => void) | null>}
 */
export async function afterResponse(platform) {
	const context = contextOf(platform);
	if (!context || typeof context.waitUntil !== 'function') return null;
	return (job) => context.waitUntil(job);
}

/**
 * There is no D1 on Netlify.
 * @param {string} [_binding]
 * @returns {Promise<null>}
 */
export async function d1Binding(_binding) {
	return null;
}

/** @type {Promise<import('../statsStore.js').StatsStore> | null} the one store of this instance, made on the first request that needs it */
let blobs = null;

/**
 * The counters' store: Netlify Blobs, a store named "stats". The Netlify runtime puts the site id and token in the
 * environment of the function, so `getStore` needs only the name. Loaded only on a Netlify request: development and
 * tests never touch the Blobs client. The first requests of a fresh instance arrive together (the bell), so what is
 * kept is the promise: they all wait for one store instead of each making their own.
 * @param {unknown} [platform]
 * @returns {Promise<import('../statsStore.js').StatsStore | null>}
 */
export async function blobsStore(platform) {
	if (!contextOf(platform)) return null;
	blobs ??= Promise.all([import('@netlify/blobs'), import('../statsBlobsStore.js')]).then(
		([{ getStore }, { createBlobsStore }]) => createBlobsStore(/** @type {any} */ (getStore))
	);
	try {
		return await blobs;
	} catch (e) {
		blobs = null; // a failed load is tried again by the next request
		throw e;
	}
}

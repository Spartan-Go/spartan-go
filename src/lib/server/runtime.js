/**
 * Which runtime this server code is running in. Two places care: the counters (D1 in the Worker, files elsewhere)
 * and the calendar route (a cache only the Worker has).
 */

/**
 * Whether this code is running inside Cloudflare's runtime (workerd: the deployed Worker, and `wrangler pages
 * dev`), which names itself in navigator.userAgent. Node (vite dev, vite preview, vitest, scripts) says
 * something else, even when the Cloudflare adapter fakes a few of the Worker's globals for development.
 */
export function inWorkerd() {
	return globalThis.navigator?.userAgent === 'Cloudflare-Workers';
}

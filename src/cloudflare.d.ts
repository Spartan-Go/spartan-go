// The Worker's environment, as the only code that reads it (src/lib/server/statsStore.js) needs it. Cloudflare's
// runtime provides this module; Node and the type checker do not know it, so it is declared here. Plain strings
// (the AI key, STATS_ENABLED, STATS_KEY) are read from process.env instead (compatibility flag nodejs_compat).
declare module 'cloudflare:workers' {
	export const env: Record<string, unknown>;
	/** Keeps the Worker running for this job after the response is sent (src/routes/api/calendar/+server.js). */
	export function waitUntil(job: Promise<unknown>): void;
}

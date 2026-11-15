import { json } from '@sveltejs/kit';
import { isEnabled } from '#lib/server/statsService.js';
import { STATS_HEADERS } from '#lib/server/statsHttp.js';

export const prerender = false;

/**
 * Whether usage counts are being collected right now. A phone asks this before it sends anything, and sends
 * nothing at all unless the answer is { enabled: true }. It is true only while the server's STATS_ENABLED is
 * "1". The answer says nothing else: not how many users there are, not whether a dashboard key is set.
 * @type {import('./$types').RequestHandler}
 */
export function GET() {
	return json({ enabled: isEnabled() }, { headers: STATS_HEADERS });
}

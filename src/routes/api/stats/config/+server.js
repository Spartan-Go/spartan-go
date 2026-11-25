import { json } from '@sveltejs/kit';
import { isEnabled } from '#lib/server/statsService.js';
import { hasStatsStore } from '#lib/server/statsStore.js';
import { STATS_HEADERS, NO_DATABASE_LINE } from '#lib/server/statsHttp.js';

export const prerender = false;

/**
 * Whether usage counts are being collected right now. A phone asks this before it sends anything, and sends
 * nothing at all unless the answer is { enabled: true }. It is true only while the server's STATS_ENABLED is
 * "1". The answer says nothing else: not how many users there are, not whether a dashboard key is set. While
 * collection is off nothing else is looked at. With it on but no database bound to the project (there is nowhere to
 * count into) the answer is a plain 503, and a phone treats that as "do not send".
 * @type {import('./$types').RequestHandler}
 */
export async function GET() {
	if (!isEnabled()) return json({ enabled: false }, { headers: STATS_HEADERS });
	if (!(await hasStatsStore())) {
		console.error(NO_DATABASE_LINE);
		return json({ error: 'unavailable' }, { status: 503, headers: STATS_HEADERS });
	}
	return json({ enabled: true }, { headers: STATS_HEADERS });
}

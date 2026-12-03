import { json } from '@sveltejs/kit';
import { keyMatches, keyIsUsable, MIN_KEY_CHARS } from '#lib/server/stats.js';
import { isEnabled, loadSummary } from '#lib/server/statsService.js';
import { getStatsStore, StatsStoreUnavailable } from '#lib/server/statsStore.js';
import { STATS_HEADERS, NO_DATABASE_LINE, errorKind, errorHint } from '#lib/server/statsHttp.js';

export const prerender = false;

let warned = false;

/**
 * The totals the owner's dashboard shows, built from the counters. Needs the dashboard key in the x-stats-key
 * header (never in the URL, which would end up in logs), compared in constant time with the server's STATS_KEY.
 * Without the right key the answer is a plain 401, at once: a missing, empty, too-short or wrong key look exactly
 * the same, so the answer never says whether STATS_KEY is set. There is no delay on purpose. A delay is kept per
 * server instance, cannot slow guesses that arrive together, and holds a function open for as long as it lasts;
 * what protects the dashboard is a long random key (STATS_KEY must be at least 16 characters, or it is ignored).
 * A right key gets the summary whether or not collection is switched on (the `collecting` field says which), so
 * the owner can still read the totals after turning it off. If the project has no database bound, the answer is 503.
 * @type {import('./$types').RequestHandler}
 */
export async function GET({ request, platform }) {
	const expected = process.env.STATS_KEY;
	if (!keyMatches(request.headers.get('x-stats-key'), expected)) {
		// Said once, in the server's own log, so the owner can find out why the dashboard is closed. Never in the answer.
		if (expected && !keyIsUsable(expected) && !warned) {
			warned = true;
			console.error(
				`stats: STATS_KEY is shorter than ${MIN_KEY_CHARS} characters, so the dashboard stays closed`
			);
		}
		return json({ error: 'unauthorized' }, { status: 401, headers: STATS_HEADERS });
	}
	try {
		const summary = await loadSummary(await getStatsStore(platform), { enabled: isEnabled() });
		return json(summary, { headers: STATS_HEADERS });
	} catch (e) {
		if (e instanceof StatsStoreUnavailable) {
			console.error(NO_DATABASE_LINE);
			return json({ error: 'unavailable' }, { status: 503, headers: STATS_HEADERS });
		}
		console.error('stats: could not read the counts (' + errorKind(e) + ')' + errorHint(e));
		return json({ error: 'unavailable' }, { status: 500, headers: STATS_HEADERS });
	}
}

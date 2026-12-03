import { MAX_BODY_BYTES } from '#lib/stats/stats-shared.js';
import { validatePing } from '#lib/server/stats.js';
import { isEnabled, recordPing } from '#lib/server/statsService.js';
import { getStatsStore, StatsStoreUnavailable } from '#lib/server/statsStore.js';
import { STATS_HEADERS, NO_DATABASE_LINE, errorKind, errorHint } from '#lib/server/statsHttp.js';

export const prerender = false;

/** @param {number} status */
const reply = (status) =>
	new Response(status === 204 ? null : status === 503 ? 'Unavailable' : 'Not accepted', {
		status,
		headers: STATS_HEADERS
	});

/**
 * One anonymous usage ping from a phone, once a day. Nothing about the request is kept: not the body, not the
 * address, not the headers. It is checked against a strict list, added into counters (docs/privacy.md says which)
 * and dropped. While collection is off, the answer is 204 and nothing is read or stored. A ping that is not
 * valid gets a 400 that does not repeat any of what was sent. With collection on but no database bound to the
 * project, nothing is read or kept and the answer is a plain 503 (the log says why, in one line).
 * @type {import('./$types').RequestHandler}
 */
export async function POST({ request, platform }) {
	if (!isEnabled()) return reply(204);

	const declared = Number(request.headers.get('content-length') ?? 0);
	if (declared > MAX_BODY_BYTES) return reply(413);
	const text = await request.text();
	if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return reply(413);

	/** @type {unknown} */
	let body;
	try {
		body = JSON.parse(text);
	} catch {
		return reply(400);
	}
	const checked = validatePing(body);
	if (!checked.ok) return reply(400);

	try {
		await recordPing(await getStatsStore(platform), checked.ping);
	} catch (e) {
		if (e instanceof StatsStoreUnavailable) {
			console.error(NO_DATABASE_LINE);
			return reply(503);
		}
		// Only the kind of error is logged. Never the ping, and never anything from the request.
		console.error('stats: could not save a count (' + errorKind(e) + ')' + errorHint(e));
		return reply(500);
	}
	return reply(204);
}

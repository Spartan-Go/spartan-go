/**
 * The headers every /api/stats response carries. No CORS headers on purpose: only this site's own pages can read
 * these answers, so nothing here ever sets Access-Control-Allow-Origin. noindex keeps them out of search, and
 * no-store keeps a phone, a proxy or the service worker from keeping an old answer.
 */
export const STATS_HEADERS = Object.freeze({
	'Cache-Control': 'no-store',
	'X-Robots-Tag': 'noindex, nofollow'
});

/**
 * What a log line may say about a failure: the kind of error, nothing else. Never the request, the ping or the
 * error's own message (which could quote a URL or a value).
 * @param {unknown} e
 */
export const errorKind = (e) => (e instanceof Error ? e.name : 'Error');

/**
 * The one line the server log gets when the counters are needed but the project has no database to keep them in.
 * It names the binding to fix, and nothing from any request.
 */
export const NO_DATABASE_LINE =
	'stats: no STATS_DB database is bound to this project, so the counters cannot be used (answering 503)';

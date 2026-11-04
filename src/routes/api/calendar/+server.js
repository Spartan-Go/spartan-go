import { json } from '@sveltejs/kit';
import { syncFeed } from '#lib/server/calendar.js';

// The root layout prerenders pages; this must stay live, or the calendar
// would be frozen into a static file at build time.
export const prerender = false;

/** Server-side so it dodges CORS and the bot protection on the LCUSD pages. */
/** @type {import('./$types').RequestHandler} */
export async function GET({ url }) {
	const r = await syncFeed(url.searchParams.get('id') ?? '');
	return json(r.body, { status: r.status, headers: { 'Cache-Control': r.cacheControl } });
}

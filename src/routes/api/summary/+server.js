import { json } from '@sveltejs/kit';
import { chat } from '#lib/server/llm.js';
import { SYSTEM, buildPrompt } from '#lib/server/summary.js';

export const prerender = false;

/**
 * The daily briefing. The client sends facts it already computed; the model
 * only rephrases them, so it cannot invent a bell time or a day off.
 * @type {import('./$types').RequestHandler}
 */
export async function POST({ request }) {
	/** @type {Record<string, any>} */
	let ctx = {};
	try {
		ctx = await request.json();
	} catch {
		/* handled below */
	}
	// Don't spend quota on an empty context — it produced "Today is ." (BUG-API-10).
	if (!ctx || !ctx.date)
		return json(
			{ summary: null, error: 'no context' },
			{ status: 400, headers: { 'Cache-Control': 'no-store' } }
		);

	let summary = null,
		provider = null,
		error = null;
	try {
		// Reasoning models can burn the budget on half a sentence, so require a
		// complete, sensibly sized reply — anything else falls to the next provider.
		const looksComplete = (/** @type {string} */ t) => {
			const clean = t.replace(/^["'`\s]+|["'`\s]+$/g, '');
			const words = clean.split(/\s+/).filter(Boolean).length;
			return words >= 25 && words <= 110 && /[.!?]$/.test(clean);
		};
		const res = await chat(buildPrompt(ctx), {
			system: SYSTEM,
			maxTokens: 600,
			validate: looksComplete
		});
		if (res) {
			summary = res.text.replace(/^["'`\s]+|["'`\s]+$/g, '').replace(/\s*\n+\s*/g, ' ');
			provider = res.provider;
		} else error = 'no provider available';
	} catch (e) {
		error = String(/** @type {Error} */ (e).message || e);
	}
	// no-store: this is a POST, and one student's briefing must never be served to another (BUG-API-07).
	return json(
		{ summary, provider, error, generated: new Date().toISOString() },
		{ status: summary ? 200 : 503, headers: { 'Cache-Control': 'no-store' } }
	);
}

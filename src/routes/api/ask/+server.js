import { json } from '@sveltejs/kit';
import { chat } from '#lib/server/llm.js';
import { SYSTEM, buildPrompt } from '#lib/server/ask.js';

export const prerender = false;

/**
 * Grounded Q&A. The client sends a question plus a fact sheet built from the
 * bell schedule and the live calendar; the model may only answer from it.
 * @type {import('./$types').RequestHandler}
 */
export async function POST({ request }) {
	let q = '',
		facts = '';
	try {
		const b = await request.json();
		q = String(b.question || '')
			.slice(0, 400)
			.trim();
		facts = String(b.facts || '').slice(0, 20000);
	} catch {
		/* falls through to the empty-question guard */
	}
	if (!q) return json({ answer: null, error: 'no question' }, { status: 400 });

	let answer = null,
		provider = null,
		error = null;
	try {
		// Reject empty, runaway or TRUNCATED replies, so a half sentence
		// ("...the holiday is on 0") falls through to the next provider.
		const ok = (/** @type {string} */ t) => {
			const clean = t.replace(/^["'`\s]+|["'`\s]+$/g, '');
			const words = clean.split(/\s+/).filter(Boolean).length;
			if (words < 3 || words > 120) return false;
			if (!/[.!?]$/.test(clean)) return false;
			if (/\b(is on|are|at|from|until|by|the)\s*\d*$/i.test(clean.replace(/[.!?]+$/, '')))
				return false;
			return true;
		};
		const res = await chat(buildPrompt(q, facts), { system: SYSTEM, maxTokens: 700, validate: ok });
		if (res) {
			answer = res.text.replace(/^["'`\s]+|["'`\s]+$/g, '').replace(/\s*\n+\s*/g, ' ');
			provider = res.provider;
		} else error = 'no provider available';
	} catch (e) {
		error = String(/** @type {Error} */ (e).message || e);
	}
	return json(
		{ answer, provider, error },
		{ status: answer ? 200 : 503, headers: { 'Cache-Control': 'no-store' } }
	);
}

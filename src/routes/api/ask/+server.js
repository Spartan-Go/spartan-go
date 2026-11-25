import { json } from '@sveltejs/kit';
import { chat } from '#lib/server/llm.js';
import {
	SYSTEM,
	buildPrompt,
	validAnswer,
	cleanAnswer,
	MAX_QUESTION,
	MAX_FACTS
} from '#lib/ai/prompt.js';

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
			.slice(0, MAX_QUESTION)
			.trim();
		facts = String(b.facts || '').slice(0, MAX_FACTS);
	} catch {
		/* falls through to the empty-question guard */
	}
	if (!q)
		return json(
			{ answer: null, error: 'no question' },
			{ status: 400, headers: { 'Cache-Control': 'no-store' } }
		);

	let answer = null,
		provider = null,
		error = null;
	try {
		const res = await chat(buildPrompt(q, facts), {
			system: SYSTEM,
			maxTokens: 700,
			validate: validAnswer
		});
		if (res) {
			answer = cleanAnswer(res.text);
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

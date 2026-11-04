// @ts-nocheck — ported from the Netlify function (plain JS, untyped).
// =============================================================================
// Spartan Go — grounded Q&A (Netlify Function)
//
// The client POSTs a question plus a FACT SHEET it built locally from the bell
// schedule and the school's calendar feed. The model may only answer from that
// sheet. It is never asked to recall anything about the school, so it cannot
// invent a bell time, a day off, or an event.
//
//   POST { question: string, facts: string }
//   ->   { answer: string, provider, error }
//
// If the model chain is unavailable the client falls back to its own local
// answers for the common questions, so the feature degrades instead of breaking.
// =============================================================================

const SYSTEM =
	"You answer a high-school student's questions about their own class schedule.\n" +
	'RULES:\n' +
	'- Use ONLY the FACTS provided. They are complete and authoritative.\n' +
	'- If the facts do not contain the answer, say so plainly in one sentence and ' +
	'suggest what the student could check instead. Never guess a time or a date.\n' +
	'- Answer in 1-3 sentences. Lead with the direct answer, then the detail.\n' +
	'- Use the exact times and dates as written in the facts.\n' +
	'- Plain sentences. No greetings, no sign-offs, no emoji, no markdown, no bullet lists.';

function buildPrompt(question, facts) {
	return (
		'FACTS (authoritative, complete):\n' +
		facts +
		'\n\nQUESTION: ' +
		question +
		'\n\nAnswer using only the facts above.'
	);
}

export { SYSTEM, buildPrompt };

/**
 * The grounded-Q&A contract, shared by the server (/api/ask) and the on-device
 * model in the browser, so both answer under the same rules and a reply has
 * to pass the same check before a student sees it.
 */

/** Input caps. The server has always clamped to these; on-device uses the same. */
export const MAX_QUESTION = 400;
export const MAX_FACTS = 20000;

export const SYSTEM =
	"You answer a high-school student's questions about their own class schedule.\n" +
	'RULES:\n' +
	'- Use ONLY the FACTS provided. They are complete and authoritative.\n' +
	'- If the facts do not contain the answer, say so plainly in one sentence and ' +
	'suggest what the student could check instead. Never guess a time or a date.\n' +
	'- Answer in 1-3 sentences. Lead with the direct answer, then the detail.\n' +
	'- Use the exact times and dates as written in the facts.\n' +
	'- Plain sentences. No greetings, no sign-offs, no emoji, no markdown, no bullet lists.';

/** @param {string} question @param {string} facts */
export function buildPrompt(question, facts) {
	return (
		'FACTS (authoritative, complete):\n' +
		facts +
		'\n\nQUESTION: ' +
		question +
		'\n\nAnswer using only the facts above.'
	);
}

/** @param {string} t */
const unquote = (t) => t.replace(/^["'`\s]+|["'`\s]+$/g, '');

/**
 * Reject empty, runaway or TRUNCATED replies, so a half sentence
 * ("...the holiday is on 0") falls through to the next provider.
 * @param {string} t
 */
export function validAnswer(t) {
	const clean = unquote(t);
	const words = clean.split(/\s+/).filter(Boolean).length;
	if (words < 3 || words > 120) return false;
	if (!/[.!?]$/.test(clean)) return false;
	if (/\b(is on|are|at|from|until|by|the)\s*\d*$/i.test(clean.replace(/[.!?]+$/, ''))) return false;
	return true;
}

/** One line, no wrapping quotes: the answer card is a single paragraph. @param {string} t */
export const cleanAnswer = (t) => unquote(t).replace(/\s*\n+\s*/g, ' ');

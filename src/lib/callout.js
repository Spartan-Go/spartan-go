/**
 * A callout opens with a short bold lead clause and then says what to do (components/callout: "Open with a bold lead
 * clause in <strong>, then the guidance"). The owner dashboard's problems are one or two plain sentences, so the lead
 * clause is the first sentence and the guidance is whatever follows it (empty when there is nothing after it).
 * @param {string} text
 * @returns {{ lead: string, rest: string }}
 */
export function leadAndRest(text) {
	const t = (text ?? '').trim();
	const m = /^(.+?[.!?])(?:\s+([\s\S]*))?$/.exec(t);
	return m ? { lead: m[1], rest: m[2] ?? '' } : { lead: t, rest: '' };
}

/**
 * Line breaking for a short line made of parts joined by " · " ("Mon, Nov 23 · in 7 days", "11:46 AM · in 56 minutes").
 *
 * Quicksand is wider than the face these lines were fitted to, so in a 128px cell they now wrap. Left alone, the browser
 * breaks anywhere ("Mon, Nov 23 · in 7" over "days"; or, balanced, "Mon, Nov" over "23 · in 7 days"). This keeps every part
 * but the last whole (a no-break space inside it) and keeps its "·" with it, so the only place left to break is
 * between the parts: "Mon, Nov 23 ·" over "in 7 days". The last part stays breakable, because it is the one that can be
 * long ("in 117 school days"), and the cell's own overflow-wrap is still there for a part that is wider than the cell.
 * The text, read as text, is the same (a no-break space is a space), so nothing that reads it changes.
 *
 * @param {string} s
 */
export function keepParts(s) {
	const parts = s.split(' \u00b7 ');
	return parts
		.map((p, i) => (i < parts.length - 1 ? p.replaceAll(' ', '\u00a0') + '\u00a0\u00b7' : p))
		.join(' ');
}

import { fmtDate } from '#lib/schedule/time.js';
import { typeLabel } from '#lib/schedule/engine.js';

/**
 * The name a screen reader gets for one day of the Home week strip. The button shows "M16" and a colour bar, which
 * says little aloud; this is the whole day, named as the calendar's cells are ("Monday, November 16, 1 event"), plus
 * what the bar and the dot only show: that it is today, which schedule it runs and how many events it has
 * (foundations/accessibility: no meaning rests on colour alone).
 * @param {{ y: number, m: number, d: number, t: string, today?: boolean, evs?: number }} x
 * @returns {string}
 */
export function dayLabel(x) {
	const date = fmtDate(x.y, x.m, x.d, { weekday: 'long', month: 'long', day: 'numeric' });
	const parts = [date];
	if (x.today) parts.push('today');
	parts.push(typeLabel(x.t));
	if (x.evs) parts.push(`${x.evs} ${x.evs === 1 ? 'event' : 'events'}`);
	return parts.join(', ');
}

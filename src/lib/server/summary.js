// @ts-nocheck — plain JS, untyped (it began as a standalone serverless function).
// =============================================================================
// Spartan Go — daily briefing (server route /api/summary)
//
// The app POSTs the facts it already knows about today (schedule type, periods,
// events, what's coming up) and this turns them into two or three plain
// sentences. The model is never asked to *look anything up* — only to phrase
// facts it was handed — so it cannot invent a bell time or a day off.
//
// The client caches the result per day, so this runs about once per student per
// day, well inside every free tier. If it fails, the app composes its own
// summary locally and the student sees no difference.
// =============================================================================

const SYSTEM =
	'You write a two-or-three sentence briefing for a high-school student opening ' +
	'their bell-schedule app. Use ONLY the facts given. Never invent times, dates ' +
	'or events. Be concrete and specific. No greetings, no sign-offs, no emoji, no ' +
	'exclamation marks, no motivational filler. Write plainly, like a friend who ' +
	'checked the schedule for you.';

function buildPrompt(c) {
	const lines = [];
	lines.push(`Today is ${c.dayName || ''} ${c.date || ''}.`.trim());
	if (c.scheduleType) lines.push(`Schedule: ${c.scheduleType}.`);
	if (c.periods && c.periods.length) lines.push(`Periods today: ${c.periods.join('; ')}.`);
	if (c.note) lines.push(`Note: ${c.note}.`);
	if (c.todayEvents && c.todayEvents.length)
		lines.push(`Events today: ${c.todayEvents.join('; ')}.`);
	if (c.upcoming && c.upcoming.length) lines.push(`Coming up: ${c.upcoming.join('; ')}.`);
	if (c.nextDayOff) lines.push(`Next day with no school: ${c.nextDayOff}.`);
	if (c.lastDay) lines.push(`Last day of school: ${c.lastDay}.`);
	if (c.weekAhead && c.weekAhead.length) lines.push(`This week: ${c.weekAhead.join('; ')}.`);

	return (
		lines.join('\n') +
		'\n\nWrite the briefing now. Lead with what matters most today. ' +
		'If a day off or a schedule change is coming, mention when. ' +
		'Three or four sentences, 45-85 words. Mention the current schedule and when the day ends, anything happening today, and the next thing that changes (a block day, assembly, minimum day or day off) with its date.'
	);
}

export { SYSTEM, buildPrompt };

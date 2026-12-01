/**
 * What the app shares, in plain words, written ONCE. The Settings switches, the "What is shared" dialog and
 * docs/privacy.md all use these exact sentences (privacy.spec.js fails if docs/privacy.md stops containing any
 * of them), so the screen and the page the school's IT team reads cannot drift apart.
 *
 * Words for a 12 year old: short sentences, no jargon.
 */
import { K_THRESHOLD, RETENTION_DAYS } from '#lib/stats/stats-shared.js';

export const PRIVACY = {
	stats: {
		label: 'Share anonymous usage counts',
		desc: "Once a day this phone tells the app's maker which grade group and settings it uses, and how many questions Ask answered. No name, no account, nothing you type, no class names."
	},
	classes: {
		label: 'Share my class names',
		desc: `Optional. Helps the maker see which classes and teachers the app is used in. A name only appears on the maker's dashboard when at least ${K_THRESHOLD} students share it. Turning it off stops future sharing; names already counted stay in the totals.`
	},
	notCollecting: 'Not collecting right now.',
	/** The one-time note shown the first time counting is on for a phone. Its first count goes a day later. */
	firstOpen: 'Anonymous usage counts are on. You can turn them off in Settings, under Privacy.',
	/** When the first count of a new phone goes. */
	timing:
		'A new phone shows that note first, and sends its first count on a later day, so there is time to turn it off.',
	/** The line in the About card that points at the Privacy card. */
	aboutLine: 'What this phone shares, and how to stop it, is in the Privacy card above.',

	/** Exactly what one daily count holds. `fields` are the technical names, for docs/privacy.md. */
	shared: [
		{
			name: 'App version',
			fields: 'v, first',
			text: 'Which version of the app this is, and whether this is the first time this phone has been counted.'
		},
		{
			name: 'Grade group',
			fields: 'band',
			text: 'Whether you picked 7 / 8 or 9–12 in Grade level.'
		},
		{
			name: 'Lunch',
			fields: 'lunch',
			text: 'Whether Lunch is set to Auto, Early or Late.'
		},
		{
			name: 'Period 0 and 24-hour time',
			fields: 'p0, h24',
			text: 'Whether Show Period 0 and 24-hour time are on or off.'
		},
		{
			name: 'Display',
			fields: 'nav, theme, accent',
			text: 'Top bar or sidebar, light, dark or auto, and which accent color you chose.'
		},
		{
			name: 'Wallpaper',
			fields: 'wallpaper',
			text: 'Only whether you have one set. Never the photo.'
		},
		{
			name: 'Class reminders',
			fields: 'notify',
			text: 'Whether Class reminders are on.'
		},
		{
			name: 'On-device AI',
			fields: 'ondevice',
			text: 'Only whether it is ready on this phone.'
		},
		{
			name: 'Ask',
			fields: 'asks',
			text: 'How many of your questions were answered instantly, by AI, on this phone, or not answered. Only the counts, never what you typed.'
		}
	],
	/** Sent only when the second switch is on. */
	optIn: {
		name: 'Class and teacher names',
		fields: 'classes, teachers',
		text: 'Only if you turn on Share my class names: your class and teacher names, each counted once, added into totals. A name that does not look like a class or a teacher is dropped. Never rooms.'
	},
	never: [
		'Your name, an account, an email or a phone number.',
		'Anything you type into Ask, or the answers you get.',
		'Your photos, including your wallpaper.',
		'Room numbers.',
		'Your IP address, your location or what kind of phone you have. The app does not save them.',
		'An ID, a cookie or anything else that follows this phone from one day to the next.'
	],
	/** Not part of the counts, but a student asking "what leaves my phone" should hear it here. */
	separate: {
		name: 'Ask and the daily briefing are separate',
		text: "When Ask cannot answer from your schedule, the question you typed and your schedule go to an AI service to write the answer, including the class names, rooms and teachers you saved. The daily briefing sends the day's schedule and your class names. None of that is part of these counts, and none of it has your name or an account. Chrome's on-device AI, if you use it, stays on your phone."
	},
	rules: {
		summary: `Counts are added together and only shown after a day is over. A class or teacher name shows only when at least ${K_THRESHOLD} students share it.`,
		retention: `Daily counts are deleted after ${RETENTION_DAYS} days.`
	}
};

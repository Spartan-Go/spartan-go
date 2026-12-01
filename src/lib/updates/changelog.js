/**
 * Newest first. `items` is the detailed update log. It may contain this trusted markup (authored here, shown with
 * {@html} in LogModal.svelte), and nothing else: <b> for a bold lead; <a> for a link (class="link", target="_blank",
 * rel="noopener"); <ul>, <ol> and <li> for a list inside an item; and class="addr" on a web address, so that it stays on
 * one line.
 *
 * `size` decides whether the "What's new" card appears (src/lib/updates/whatsnew.js): 'large' or 'medium' shows
 * it once, 'small' never does. A large or medium entry also needs a plain-language `headline` and 2 to 4
 * `highlights`: an `icon` (a name in icons.js), a 3 to 6 word `title`, and ONE short `text` sentence a
 * 12 year old understands, no jargon and no markup. whatsnew.spec.js fails if one is missing.
 */
export const APP_VERSION = '2.4';
/** @type {import('./whatsnew.js').ChangelogEntry[]} */
export const CHANGELOG = [
	{
		v: '2.4',
		date: 'November 30, 2026',
		title: 'A second address, and a plain countdown again',
		size: 'medium',
		headline: 'Spartan Go 2.4',
		highlights: [
			{
				icon: 'pin',
				title: 'A second address',
				text: 'spartan-go.pages.dev is the new address for Spartan Go.'
			},
			{
				icon: 'check',
				title: 'Both addresses stay up',
				text: 'The old and the new address will both stay up and keep getting updates for the next few months.'
			},
			{
				icon: 'copy',
				title: 'Bring your classes along',
				text: 'A share link from Settings brings your settings, class names, rooms and teachers over.'
			},
			{
				icon: 'clock',
				title: 'A plain countdown again',
				text: 'The big countdown has plain numbers again, and on a big screen it sits under the title.'
			}
		],
		items: [
			'<b>A second address.</b> Spartan Go is now also at <a class="link addr" href="https://spartan-go.pages.dev" target="_blank" rel="noopener">spartan-go.pages.dev</a>. It is the same Spartan Go, under a new address.',
			'<b>Both addresses stay up.</b> The old address and the new address will both stay up and both keep getting updates for the next few months.',
			'<b>Your things do not move by themselves.</b> Your settings, class names, rooms and teachers are saved in your browser, one address at a time. The new address starts empty, even on the same phone.',
			'<b>What comes over with a share link:</b><ul><li>Your settings, such as grade level, lunch, Period 0, 24-hour time, navigation, theme and accent color.</li><li>The Class reminders switch and how early to remind you.</li><li>Your class names.</li><li>Your rooms and teachers.</li></ul>',
			'<b>What stays behind, so set it up again at the new address:</b><ul><li>Your wallpaper. A photo is too big to fit in a web address.</li><li>The saved copy of the school calendar and of today’s briefing. The new address makes its own by itself.</li><li>Your privacy choices. A link never carries them. The new address starts with the usual choices: Share anonymous usage counts on and Share my class names off. Check them in Settings, under Privacy.</li><li>The permission for Class reminders. Your browser asks again when you turn them on. The switch comes over already on, so turn it off and on again.</li><li>The record of which What’s new cards you have seen, so you may see one twice.</li></ul>',
			'<b>How to bring your things over:</b><ol><li>On the old address, open Settings and press Copy share link.</li><li>Paste the link where you can edit it, such as a note to yourself.</li><li>Change the start of the link, <b class="addr">spartan-go.netlify.app</b>, to <b class="addr">spartan-go.pages.dev</b>. Leave everything from the # on just as it is.</li><li>Open that link in your browser. Nothing pops up when it works, so look in Settings.</li></ol>Do this before you type anything in at the new address, because the link replaces the settings, class names, rooms and teachers saved there.',
			'<b>The link stays private.</b> The code in a share link comes after the #, and your browser never sends that part to a website. So opening the link does not send your class names to either website, and the two websites do not send anything to each other. Anyone who has the link can read what is in it. Ask and the daily briefing still send your class names to write their answers, as Settings says under Privacy.',
			'<b>A plain countdown again.</b> The numbers in the big countdown are plain, not glass. The first part is in the main text color and the next part is grey, both the same size: black and grey in the light theme, white and grey in the dark one. With a wallpaper on, both parts take the same color and sit on a frosted capsule, so you can read them on any photo.',
			'<b>The top of Home is one column again.</b> On a big screen the title, the countdown and the day bar stack in one column, as in the older version, instead of the title and the countdown sitting side by side. A phone was one column already.',
			'<b>This replaces the 2.3 look.</b> The 2.3 note below talks about tinted glass digits and a title with the countdown beside it. Both are gone. That note stays as it is, as the record of that day.',
			'<b>A long class name no longer pushes the page sideways.</b> A class name with one very long word could make the page wider than a small phone. The word now breaks onto the next line.'
		]
	},
	{
		v: '2.3',
		date: 'November 20, 2026',
		title: 'A glass countdown, the design system’s fonts, and a layout that fits big screens',
		size: 'small',
		items: [
			'<b>Minutes, then seconds.</b> The big countdown counts whole minutes, rounded up, so it never says 0 min before the bell. In the last minute it counts seconds, so you can watch the bell come. The “in 12 min” in the Next card stays in minutes.',
			'<b>A glass countdown.</b> With a wallpaper on, the digits are cut out of your photo, as in the design system’s glass text. With no wallpaper they are tinted glass on the plain page: dark ink glass in the light theme, milky glass in the dark one. When a photo is too bright or too busy for that, or the screen is too narrow for big digits, they sit on a glass capsule instead; reduced transparency and high contrast give a solid capsule over a wallpaper and plain solid digits without one.',
			'<b>A liquid glass change.</b> When the countdown ticks over, only the digits that changed move: the old one melts away and the new one drops in, in a third of a second. With reduced motion it is a short fade, and it never plays while the tab is in the background.',
			'<b>The design system’s fonts.</b> Quicksand sets the text and Nunito sets the titles and every number that ticks or lines up, such as the countdown, the bell times and the calendar days. Both come with the app, so nothing is loaded from another site and they work offline.',
			'<b>Updated controls.</b> Settings switches, segmented choices, the Ask field and its answers, dialogs, notices and the focus ring follow the design system’s newest rules, and every control can be used from the keyboard.',
			'<b>Made for bigger screens.</b> The page uses more of a large monitor, the Home title and the countdown sit side by side, Settings and the Calendar fit the window with the sidebar on, and text steps up a size on big screens. Phones keep the same layout.'
		]
	},
	{
		v: '2.2',
		date: 'November 8, 2026',
		title: 'The newest design system, with glass you can press',
		size: 'large',
		headline: 'Spartan Go 2.2',
		highlights: [
			{
				icon: 'photo',
				title: 'Wallpapers are back',
				text: 'Put a photo behind the app in Settings, and one you saved before shows up again by itself.'
			},
			{
				icon: 'layers',
				title: 'A new glass look',
				text: 'The top bar and the Ask button now bend the page behind them in Chrome and Edge.'
			},
			{
				icon: 'spark',
				title: 'Buttons answer a press',
				text: 'Buttons grow a little under your finger and spring back.'
			},
			{
				icon: 'shield',
				title: 'Choose what you share',
				text: 'Settings has a new Privacy card where you decide what this phone shares.'
			}
		],
		items: [
			'<b>Updated to the design system’s version 19.</b> Same layout, same grey ground and white cards, with its newest rules for text sizes, corners, spacing and colour behind every screen.',
			'<b>The top bar and the Ask button are clear glass.</b> They are see-through with a soft blur band behind the bar. The sidebar and pop-ups stay the frosted kind. On a phone, Home, Calendar and Settings stay in the top bar.',
			'<b>Buttons answer a press.</b> They grow a little under your finger, light up where you touch and spring back. With reduced motion on they take one small step instead.',
			'<b>Switches follow the design system.</b> A 52 by 32 track with a white knob that springs across, no outline. They still work with the keyboard and a screen reader.',
			'<b>Small notices are toasts.</b> “Copied”, “Updated” and the on-device AI download messages now show as a little glass pill above the Ask button instead of changing a button’s label.',
			'<b>Text sized for the screen.</b> A step smaller on a laptop than on a phone, from the design system’s two size columns.',
			'<b>The glass bends what is behind it.</b> In Chrome and Edge the top bar, the Ask button and the Ask box now refract the page at their rim, so the countdown and day bar curve a little at the edge as they slide underneath. Other browsers keep the plain blur, and reduced transparency turns it off.',
			'<b>Easier to read.</b> Settings fields have labels, links are underlined in the system blue, and turning on reduced transparency or high contrast makes all glass solid.',
			'<b>Wallpapers are back.</b> Settings → Appearance → Wallpaper puts a photo of yours behind the app, and if you set one before version 1.4 took them out, it is still saved on your device and shows again by itself. Your schedule stays readable on any photo: the countdown and titles sit on frosted glass, and the cards stay solid.',
			'<b>A card for big updates.</b> A short card now tells you what changed after a big update.',
			'<b>New Privacy card in Settings:</b> choose what this phone shares.',
			'<b>Share links are more private.</b> A new share link keeps your class names, rooms and teachers after a # in the address, which your browser never sends to the website. Links you made before still work.',
			'<b>Fixed:</b> turning on Class reminders when notifications were blocked left the switch showing on.'
		]
	},
	{
		v: '2.1',
		date: 'November 7, 2026',
		title: 'Ask works offline, and the glass is back',
		size: 'large',
		headline: 'Spartan Go 2.1',
		highlights: [
			{
				icon: 'ask',
				title: 'Ask works offline',
				text: 'Bell times, classes, rooms and days off are answered on your phone with no signal.'
			},
			{
				icon: 'calendar',
				title: 'Calendar saved on your phone',
				text: 'Minimum days and days off are still right when you open the app with no signal.'
			},
			{
				icon: 'layers',
				title: 'The glass is back',
				text: 'The blur behind the top bar, the Ask button and pop-ups works again in Chrome and Edge.'
			},
			{
				icon: 'gear',
				title: 'Cleaner Settings and Calendar',
				text: 'Settings are grouped into cards, and the calendar is easier to read on a phone.'
			}
		],
		items: [
			'<b>Ask works with no internet.</b> Bell times, classes, rooms, days off, breaks, finals and what is on the school calendar are answered on your device, straight from the schedule. If it is not sure, it says so or passes the question to the AI instead of guessing — a wrong bell time is worse than no answer.',
			'<b>The calendar is saved on your device.</b> Open the app with no signal and minimum days, assemblies and days off are still right as of your last sync.',
			'<b>On-device AI (Chrome).</b> Settings → Offline can download the AI built into Chrome, so even open-ended questions get answered with no internet. It is a one-time download of a few GB and entirely optional.',
			'<b>Glass fixed.</b> The blur behind the top bar, the Ask button and dialogs was missing in Chrome and Edge because the build dropped the standard form of the style. It is back, and it also works in Safari.',
			'<b>A softer ground.</b> Light mode now uses the design system’s grey ground with white cards, so the glass has something to sit on.',
			'<b>Dialogs are glass.</b> Event and log pop-ups float over a dimmed page, close with Escape or a tap outside, and give focus back where you were.',
			'<b>Rebuilt Settings and Calendar.</b> Settings are grouped cards of rows with 44px touch targets. The Calendar grid is readable on a phone, and a long events list collapses behind “Show all”.',
			'<b>Fixed:</b> the wordmark read “SpartanGo”, and the first screen no longer fades in from white.'
		]
	},
	{
		v: '2.0',
		date: 'November 3, 2026',
		title: 'Rebuilt on SvelteKit',
		size: 'large',
		headline: 'Spartan Go 2.0',
		highlights: [
			{
				icon: 'refresh',
				title: 'Rebuilt from the ground up',
				text: 'It looks the same, but it is now built in a way that is easier to keep correct.'
			},
			{
				icon: 'check',
				title: 'Checked against the old app',
				text: 'Every school day was compared with the old version, and the bell times matched.'
			},
			{
				icon: 'gear',
				title: 'Your classes carry over',
				text: 'Your class names and settings are still there, with nothing to type in again.'
			}
		],
		items: [
			'<b>Same app, new foundation.</b> Spartan Go was one 1,800-line file. It is now a SvelteKit app split into components, so a change to one part of the page can no longer quietly break another.',
			'<b>Checked against the old version, day by day.</b> Before the switch, the new schedule engine and the old one were run side by side on every day of the school year, for both grade bands, every lunch setting and Period 0 on and off — 4,800 comparisons, all identical.',
			'<b>Tested.</b> The bell times students rely on are now pinned by automated tests, so a mistake like the one that broke Ask for two months gets caught before it ships.',
			'<b>Real page addresses.</b> Calendar and Settings have their own links, and the back button works between them.',
			'<b>Your classes and settings carry over.</b> Nothing to re-enter.',
			'<b>Fixed:</b> the Calendar icon in the sidebar was blank.'
		]
	},
	{
		v: '1.4',
		date: 'October 31, 2026',
		title: 'Rebuilt on the new design system',
		size: 'large',
		headline: 'Spartan Go 1.4',
		highlights: [
			{
				icon: 'layers',
				title: 'Glass only where it belongs',
				text: 'Bars, pop-ups and the Ask button are glass, and every card is solid.'
			},
			{
				icon: 'grid',
				title: 'New icons everywhere',
				text: 'Every icon was redrawn in one matching style.'
			},
			{
				icon: 'sun',
				title: 'Dark mode rebuilt',
				text: 'Dark mode was rebuilt using the new set of colours.'
			}
		],
		items: [
			'<b>Glass only where it belongs.</b> Bars, the sidebar, dialogs and the Ask button are glass. Every card, tile and settings row is now a solid surface — the design system reserves glass for the functional layer.',
			'<b>New icons.</b> Every icon is now a Solar line-duotone glyph at the house tone, replacing hand-drawn ones.',
			'<b>White background.</b> App screens use a white ground with raised surfaces, replacing the old grey.',
			'<b>Type on a scale.</b> Every size and weight now comes from the design system’s ladder instead of hand-picked pixel values.',
			'<b>Wallpapers removed.</b> The design system requires a flat, solid background, so the photo-import option is gone.',
			'<b>Dark mode rebuilt</b> on the new colour tokens.'
		]
	},
	{
		v: '1.3',
		date: 'October 30, 2026',
		title: 'The assistant answers again',
		size: 'medium',
		headline: 'Spartan Go 1.3',
		highlights: [
			{
				icon: 'ask',
				title: 'Ask works again',
				text: 'Unusual questions get an answer again instead of an error.'
			},
			{
				icon: 'clock',
				title: 'Answers come back faster',
				text: 'A reply now takes about a second instead of five to ten.'
			},
			{
				icon: 'spark',
				title: 'Your daily briefing is back',
				text: 'The short summary of your day works again.'
			}
		],
		items: [
			'<b>Unique questions work.</b> Anything beyond the common ones had been answering “I couldn’t reach the assistant” since August. The code that built each question’s fact sheet had been deleted by mistake, so unusual questions failed before ever reaching the network — and the error message blamed the connection.',
			'<b>Class-by-class answers.</b> “Do I have Chemistry on Wednesday?” now knows a block day only runs half your periods, instead of guessing from the day type.',
			'<b>Daily briefing restored.</b> It had been timing out while the app tried nine retired AI models before reaching the one that still answers.',
			'<b>Faster.</b> About 1 second, down from 5–10 seconds or an outright failure.',
			'<b>Model list refreshed.</b> Several of the free models the app relied on were retired over the past two months.'
		]
	},
	{
		v: '1.2',
		date: 'August 22, 2026',
		title: 'Ask anything, read anything',
		size: 'small',
		items: [
			'<b>Ask your schedule.</b> Type a question — “when does lunch end?”, “do I have Chemistry tomorrow?” — and get an answer. Common questions are answered instantly from the bell schedule itself, with no network call, so they cannot be wrong.',
			'<b>Ask follows you.</b> A button in the corner (or the <b>/</b> key) opens it from any page.',
			'<b>One AI panel.</b> The briefing and the ask box now share a card at the top of the page, instead of the briefing sitting halfway down.',
			'<b>Thicker day bar.</b> The bar under the countdown is tall enough to read the shape of the day — long blocks against short ones — at a glance.',
			'<b>This week, rebuilt.</b> It was drawing five identical blue blocks. Every day is now split into its real periods on one shared clock, so a block day cannot look like a regular day and an early release is visibly short.',
			'<b>Calendar redesign.</b> Thirty tiny label pills are gone. Each day carries a colour spine instead, and a word only appears when that weekday is running something other than its usual schedule.',
			'<b>Month at a glance.</b> School days, days off the usual schedule, early releases and days off, counted above the grid.',
			'<b>Day view matches the home screen.</b> Tap any date to get the same big heading, the same coloured day bar and the same period list.',
			'<b>Weekends and holidays point forward.</b> A day off used to print “No School” three times over an empty screen. It now shows the next school day — its schedule, its periods, its events, and the countdown to first bell. Works the same for a holiday or for summer.',
			'<b>“Now” is now “Home.”</b> And the sidebar finally has an icon for it.',
			'<b>The wheel view is gone.</b> It broke in the redesign and the timeline does the job better.',
			'<b>This week, rebuilt again.</b> A hairline of colour per day and a word only when that weekday is running something other than its usual schedule — replacing five stacked rainbows that looked identical on a normal week.',
			'<b>Three facts under the countdown.</b> What is next, when you get out, and the next day off.',
			'<b>Colour key on the calendar.</b> Only the schedule types that actually appear that month.',
			'<b>Finals week had no name.</b> Six days of the year printed the raw word FINALS, and the exam blocks showed as FINALS_AM and FINALS_PM with no colour. Fixed, along with next summer’s break label.',
			'<b>Fixed a stale-data bug.</b> When the live school feed added a schedule change, the home screen could keep showing the old week.',
			'<b>Wider calendar and settings, rounder chips.</b>',
			'<b>Colours off the developer palette.</b> Every colour in the app was a default from a CSS framework. They now come from one system palette, and La Cañada’s cardinal is available as an accent in Settings.',
			'<b>The clock moves.</b> The marker on the day bar used to jump once a second. It travels now.',
			'<b>Less glass, more legible.</b> Seven controls were frosting a surface that was already frosted — buttons, chips and toggles inside cards are flat now, which is what made everything look slightly muddy.',
			'<b>8KB lighter.</b> Removed the leftover code from two view modes that no longer exist.'
		]
	},
	{
		v: '1.1',
		date: 'August 19, 2026',
		title: 'Smarter schedules',
		size: 'small',
		items: [
			'<b>Fixed wrong “No School” days.</b> Evening concerts and staff luncheons with “Holiday” in the name were marking school days as closed — including two this December.',
			'<b>Block days in any order.</b> “Block Day 3,1,5” now reads the same as “1,3,5” instead of falling back to a normal day.',
			'<b>Assemblies and finals detected.</b> Events like “Homecoming Assembly” and finals weeks no longer show regular bell times.',
			'<b>Early-release times shown.</b> When the calendar says “Early Release 1:05pm,” the day now says so.',
			'<b>2026–27 school year.</b> New breaks, holidays, block-day rotation, and finals weeks.',
			'<b>Fixed lunch and 4th period.</b> 9–12 was showing the 7/8 lunch time — an hour early. Both grade bands now match the official 2026–27 bell schedule.',
			'<b>Lunch swap button.</b> 7/8 and 9–12 trade the early lunch slot each year, so you can now switch it yourself.',
			'<b>Finals schedule added.</b> Finals weeks use their own bell times instead of a normal day.',
			'<b>Daily briefing.</b> A short summary of your day — schedule, events, and what’s coming — written fresh each day.',
			'<b>Smarter schedule detection.</b> Event titles the old rules misread are now understood, with 11 free AI endpoints as backup so it keeps working under load.',
			'<b>Redesigned calendar.</b> Event counts per day, clearer block-day labels, and a Today button.',
			'Typography and spacing updated to the current design system.'
		]
	},
	{
		v: '1.0',
		date: 'May 28, 2026',
		title: 'First release',
		size: 'small',
		items: [
			'Live countdown to the end of the current period, on a colour-coded day bar.',
			'Auto-syncing school calendar — special schedules apply themselves.',
			'Your own class names, rooms, and teachers.',
			'Week at a glance, countdowns, and tappable event details.',
			'Install as an app, works offline, and share your setup with a friend.'
		]
	}
];

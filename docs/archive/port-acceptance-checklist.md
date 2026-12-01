# Spartan Go: SvelteKit port acceptance checklist

> Historical checklist. Note, 2026-11-14: Gemini was removed from the AI chain by the owner's decision, so API-33, API-35 and API-36 no longer describe it (the free chain is GLM, plus an optional custom provider); BUG-API-03 is fixed in `src/lib/server/llm.js`.

> Note, 2026-11-24: hosting moved to Cloudflare Pages. The checklist was written for the legacy app, which another host served from its own function paths; the items below that named those paths now name the SvelteKit routes that replaced them (`/api/calendar`, `/api/summary`, `/api/ask`), and `_headers` (a Pages file that reaches static files only) replaces the legacy host's header file, so each `/api` route sets its own Cache-Control in code.

> Note, 2026-11-16: the forms, dialogs and content surfaces follow the design system's v19 recipes, so some items below describe the old look. CAL-20: the day's event count is the neutral Label (fill-subtle, ink), not an accent pill. CAL-59: the footer status is a success Badge ("Live", with a check icon) beside the sentence "Synced from the school calendar", not a pill with a glowing dot, and the button reads "Update calendar". AI-02: the briefing tag is a Label. The Ask field is a solid text-field capsule (no glass inside the card), its send button appears only with text, and the answer is bare text with the model name under it, not a tile. The Settings switches are `button role="switch"` with `aria-checked`, and the segmented controls and the accent swatches are radiogroups.

This list is the acceptance gate for the port. The port is not done until every item outside the LEGACY BUGS section passes. Each LEGACY BUG item needs an explicit decision (fix, keep as-is, or drop) recorded against its ID before sign-off. None may be dropped silently.

Unless another file is named, every `src:` line number refers to `legacy/index.html` (1846 lines). Abbreviations: SW = `legacy/serviceWorker.js`, MF = `legacy/manifest.json`, NT = the legacy host's config file (`legacy/`). Function files are in the legacy host's functions folder, also under `legacy/`: `calendar.js`, `summary.js`, `ask.js` and `_llm.js`.

Priorities:
- **[P0]** a student would notice within a day.
- **[P1]** noticeable.
- **[P2]** polish.

---

## PLAT: platform, shell, schedule engine, boot

### Clock and test fixtures
- [ ] **PLAT-01 [P0]** Every date and time calculation uses the America/Los_Angeles wall clock, whatever the device time zone. With the device set to New York at 11:00 ET, the app shows the 8:00 AM PT state. The port must let acceptance tests fake "now".  — src: TZ@974, partsInTZ@975, nowParts@976
- [ ] **PLAT-02 [P0]** A 1000ms interval starts at boot and keeps running. On each tick, `renderNow()` runs only while Home is the current page, and `checkNotifications()` runs on every page. Home does not update while Calendar or Settings is showing. Going back to Home renders it immediately.  — src: setInterval@1842, showPage@1791

### Schedule engine (shared by every page)
- [ ] **PLAT-03 [P0]** A day's schedule type is chosen in this order:
  1. live calendar override
  2. static `SCHEDULE.overrides.all`
  3. break date range
  4. custom-week range by weekday (BLOCK_SWITCH 01/06/2027–02/16/2027)
  5. weekday default: Mon/Tue/Fri Regular, Wed Block odd, Thu Block even, Sat/Sun none

  A live override can replace a hard-coded NONE. Home, Calendar, Ask, the briefing and notifications all follow this order.  — src: scheduleTypeFor@985
- [ ] **PLAT-04 [P0]** A day counts as "no school" when its type is NONE or any break name.  — src: isNoSchool@986
- [ ] **PLAT-05 [P0]** A passing period is inserted wherever a block's start is later than the previous block's end. It is named "Passing" and has no room line. Back-to-back blocks get no passing period.  — src: buildPeriods@987
- [ ] **PLAT-06 [P0]** When a schedule type has no table for the selected grade (for example CAASPP for middle school), the high-school table is used. If that is missing too, the grade's REGULAR table is used.  — src: buildPeriods@987

### Page switching and shell
- [ ] **PLAT-07 [P0]** Clicking any `[data-page]` element (a header tab or sidebar link) shows that page and adds `.hidden` to the others. It sets `<html data-view>`, marks the matching header tab and sidebar link `.on`, and freshly renders Calendar, Settings or Home.  — src: showPage@1791
- [ ] **PLAT-08 [P2]** Each page fades in with a rise (`fade`, 0.32s) every time it is shown.  — src: CSS .page@272-274
- [ ] **PLAT-09 [P2]** At boot every `[data-icon]` element gets an inline 17px Solar SVG. If the element already has text, the icon is added before the text. If it is empty, its content is replaced. The glyphs used are spark, refresh, ask, right, the pin, the nav icons and others.  — src: boot@1837, icon@1551-1567
- [ ] **PLAT-10 [P1]** `prefers-reduced-motion: reduce` turns off all transitions and animations, including the urgent pulse, progress-bar and marker transitions, page fade and button press scaling.  — src: CSS@153-156, @665
- [ ] **PLAT-11 [P2]** The viewport meta is `width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no`, so pinch zoom is blocked. The body sets `overscroll-behavior:none` and `overflow-x:hidden`.  — src: @5, CSS@157-158
- [ ] **PLAT-12 [P1]** `main` has 92px bottom padding so the last content can scroll clear of the floating Ask pill.  — src: CSS@269

### URL parameters and deep links
- [ ] **PLAT-13 [P0]** With no `?calendar` or `?settings` parameter, the app opens on Home (`page-now`).  — src: boot initialPage@1822-1835
- [ ] **PLAT-14 [P1]** `?calendar` (with any value or none) opens the Calendar page first, and `?settings` opens Settings. If both are present, Calendar wins. Either one combines with `?import`.  — src: boot@1833
- [ ] **PLAT-15 [P0]** `?import=<code>` is decoded with `JSON.parse(decodeURIComponent(escape(atob(code))))`. If `s` is an object, settings become `{...DEFAULT_SETTINGS, ...s}`, a full replace. If `n` or `m` is an object, names or meta are replaced wholesale, not merged. All three are written to storage before the first render, with no confirmation prompt.  — src: boot@1826-1831
- [ ] **PLAT-16 [P0]** A link made by the legacy share button must still import after the port, so the encoding must stay backward-compatible (see BUG-SET-01 for the `+` problem).  — src: buildShareLink@1774, boot@1827
- [ ] **PLAT-17 [P1]** A malformed `?import=` is ignored silently, and the app boots with its existing data.  — src: boot try/catch@1824-1834
- [ ] **PLAT-18 [P1]** Whenever there is a query string, the address bar is rewritten to the bare pathname with `history.replaceState`, so a reload does not import again. This also drops any `#hash` in that case.  — src: boot@1835

### Theme before first paint, applyTheme, applyNav
- [ ] **PLAT-19 [P0]** An inline `<head>` script runs before the CSS and body. It reads `spartan.settings` and sets `<html data-theme>`: dark when appearance is `dark`, or when it is `system` and the OS is dark; light otherwise. It also sets `<html data-nav>` to `s.nav`, or "top". A dark-mode or sidebar user sees no light or top-bar flash. The script never throws, even when storage is blocked, empty or holds bad JSON.  — src: head script@12-17
- [ ] **PLAT-20 [P2]** `<html>` has root `color-scheme: light dark`, set to `light` or `dark` explicitly for each `data-theme`.  — src: CSS@21, @118-120
- [ ] **PLAT-21 [P0]** `applyTheme` sets `data-theme`, sets the inline `--accent` (using the dark map in dark mode) and the `theme-color` meta, then calls `rerenderAll`. Home and Calendar repaint, and the passing segments of the day bar take the new theme's track colour.  — src: applyTheme@1732-1733, segColor/getCSS@991-992
- [ ] **PLAT-22 [P1]** `applyNav` only writes `data-nav`. All layout switching happens in CSS.  — src: applyNav@1734

### Edge-blur bands
- [ ] **PLAT-23 [P2]** A fixed top progressive-blur band (`.nav-blur-band`) sits behind the header at full width. It is 96px tall in top mode and 72px in side mode. It stacks 5 layers with backdrop blurs of 1, 1.5, 2.5, 4 and 8px, masked to fade downward at 100/78/56/38/22%. It has `z-index:99`, `pointer-events:none` and `aria-hidden`.  — src: CSS@214-224, markup@670
- [ ] **PLAT-24 [P2]** A fixed 74px bottom band (`.edge-bottom`) uses the same 5-layer stack fading upward. It is always shown, with `z-index:90`, `pointer-events:none` and `aria-hidden`. Content scrolling under either band blurs progressively, and taps pass through.  — src: CSS@227-235, markup@671

### Boot order (must be kept)
- [ ] **PLAT-25 [P0]** Boot runs in this order:
  1. head theme/nav script
  2. settings, names and meta loaded from storage
  3. system-theme listener attached
  4. `?import` applied and saved, `?calendar`/`?settings` read
  5. query string removed
  6. icons injected
  7. `applyNav`
  8. `showPage(initialPage)`
  9. `applyTheme`
  10. `syncCalendar()` (async and silent; on success, `rerenderAll` and a forced briefing)
  11. 1s tick started
  12. service worker registered on `window.load`

  Because steps 7 and 9 run after the import, an imported theme, nav and accent take effect on the same load.  — src: @12-17, @966-968, @1819, @1823-1843
- [ ] **PLAT-26 [P1]** When the page is not served over http(s) (for example `file://`), the calendar sync, briefing fetch and Ask fetch are all skipped.  — src: syncCalendar@1763, loadBrief@1639, askSubmit@1123

### Service worker
- [ ] **PLAT-27 [P0]** The service worker is registered at `/serviceWorker.js` (root scope) after `window.load`, only when supported, and registration errors are swallowed. The port must serve a worker at this same URL, or existing installs keep running the legacy worker.  — src: boot@1843
- [ ] **PLAT-28 [P1]** The cache name is `spartan-go-v2`. Install precaches `/`, `/index.html`, `/manifest.json`, `/icon.svg` and `/icon-mask.svg`. A failed precache does not block install, and `skipWaiting()` runs straight away.  — src: SW@2-8
- [ ] **PLAT-29 [P1]** Activate deletes every cache except the current one and calls `clients.claim()`, so a new deploy takes over open tabs without a second reload. The next online load after a deploy shows the new code.  — src: SW@10-18
- [ ] **PLAT-30 [P0]** Only same-origin GET requests are intercepted. Cross-origin requests and non-GET requests (the summary and ask POSTs) pass straight through. Nothing under `/api/` (or Cloudflare's own `/cdn-cgi/`) is intercepted or cached, so calendar, summary and ask are always live, and offline use falls back locally.  — src: SW@21-22
- [ ] **PLAT-31 [P0]** The worker is network-first. A successful fetch is returned and a copy is cached. When the network fails, the cached copy for that exact URL is served, and otherwise `/index.html`. Offline, the app shell still loads, including through the `/?calendar` and `/?settings` shortcut URLs.  — src: SW@23-31

### Manifest, icons, install
- [ ] **PLAT-32 [P1]** The page has `<link rel="manifest" href="/manifest.json">`, `<link rel="icon" href="/icon.svg" type="image/svg+xml">` and `<link rel="apple-touch-icon" href="/icon.svg">`. The `<title>` is "Spartan Go". The meta description is "A smarter bell schedule for La Cañada — live countdown, a day timeline, and an auto-syncing calendar."  — src: @6-11
- [ ] **PLAT-33 [P1]** The manifest has:
  - name and short_name "Spartan Go", plus the same description
  - `start_url "/"`, `scope "/"`
  - `display "standalone"` and `display_override ["standalone","minimal-ui"]`
  - `orientation "portrait"`
  - theme and background colour `#e5e5e7` (see BUG-PLAT-02)
  - categories education and productivity

  — src: MF@1-17
- [ ] **PLAT-34 [P1]** The manifest lists `/icon.svg` (purpose any) and `/icon-mask.svg` (purpose maskable), both `sizes:"any"`. Both files ship at the site root.  — src: MF@18-31
- [ ] **PLAT-35 [P1]** The manifest shortcuts are "Calendar" → `/?calendar` and "Settings" → `/?settings`. Long-pressing the installed app icon and picking one opens that page.  — src: MF@32-43

### Hosting and deploy
- [ ] **PLAT-36 [P0]** Cloudflare Pages serves the site and runs the server routes. The client paths `/api/calendar?id=N` (GET), `/api/summary` (POST JSON) and `/api/ask` (POST JSON) replace the legacy host's function paths, and the client URLs were updated to match (the second way this item allows).  — src: NT@5-7, @1640, @1766
- [ ] **PLAT-37 [P0]** The functions are CommonJS (`require` / `exports.handler`). If the SvelteKit `package.json` sets `"type":"module"`, they must be renamed to `.cjs` or converted, or every function breaks.  — src: ask.js@16,38; summary.js@14,43; calendar.js@112,209

---

## HOME: Home page (Stage, day rail, Coming up, This week, facts)

### Render model
- [ ] **HOME-01 [P2]** Before the JS runs, the headline shows a "—" placeholder.  — src: markup #stageTitle@710
- [ ] **HOME-02 [P0]** After a successful calendar sync, live overrides and events are applied and Home fully re-renders straight away. A schedule change from the feed (for example a new Minimum day) shows without a reload. Over `file://`, or when sync fails, Home uses the built-in schedule and EVENTS_FALLBACK.  — src: syncCalendar@1761-1771, rerenderAll@1792
- [ ] **HOME-03 [P0]** These changes clear the render key so the next tick does a full render: any setting change (grade, showP0, h24, lunchSlot), an appearance or accent change, a calendar sync, and edits to class names, rooms or teachers.  — src: rerenderAll@1792, setSetting@1793, saveMeta@1544
- [ ] **HOME-04 [P1]** **Fast path.** Each second a key is built from: current block key, state, headline, today's type, block count, and next school day (days away @ type). When the key is unchanged, only the clock, the day bar and ends, and the current rail row's progress width update. The eyebrow, greeting, headline, meta, rail rows, week strip, facts, Coming up and Ask chips are left alone, so text selection in them survives and the headline animation does not replay.  — src: renderNow@1355-1360
- [ ] **HOME-05 [P0]** **Full render.** When the key changes (a period boundary, a state change, midnight on a weekend or break, or a schedule change), these are rebuilt: eyebrow, greeting, state, headline (with the `in` class retriggered), meta, clock, bar, day rail (with auto-scroll), week strip, facts, Coming up and Ask chips.  — src: renderNow@1361-1384

### Layout
- [ ] **HOME-06 [P1]** Above 1080px wide, the Stage is two columns: main 1.35fr and side .65fr (side at least 300px), with a minimum height of `100svh - 300px`. At 1080px or narrower it is one column, with the day rail and Coming up below the fact row.  — src: CSS .stage@445-447
- [ ] **HOME-07 [P2]** The left column is bare text on the page background, not a card. The day rail, Coming up and the fact row are glass "surface" cards.  — src: markup@699-741

### Stage: eyebrow, greeting, state, headline, meta
- [ ] **HOME-08 [P1]** The eyebrow reads today's date as "Tuesday, November 3" (uppercased by CSS). After it come a 9px round swatch in today's schedule-type colour and today's schedule label ("Regular", "Block (odd)", "No School", "Fall Break"). An unknown type shows its raw string with `--text-2` colour.  — src: renderNow@1363-1367, SCHEDTYPE_COLORS@958, CSS .stage-eyebrow@449
- [ ] **HOME-09 [P1]** The greeting uses the LA hour: before 12 "Good morning", 12–17 "Good afternoon", 18 or later "Good evening". (See BUG-HOME-04.)  — src: renderNow@1368-1369
- [ ] **HOME-10 [P0]** The state line is uppercase in the accent colour and reads exactly one of: "School starts in", "Right now", "Passing to", "Done for today", "Next school day", "No school".  — src: stageModel@1183-1197, CSS .stage-state@452
- [ ] **HOME-11 [P2]** The headline font scales from 40px to 92px (clamp 7.5vw). Line-height is .95 with an explicit bottom margin, so descenders ("Monday") do not overlap the meta line.  — src: CSS .stage-title@456
- [ ] **HOME-12 [P1]** Meta during a real period reads "Room · Teacher · ends 10:29 AM", with the room part left out when there is none.  — src: renderNow@1374
- [ ] **HOME-13 [P1]** Meta before the first bell on a school day reads "first bell 8:30 AM", or 7:28 AM with Period 0 on.  — src: renderNow@1375
- [ ] **HOME-14 [P1]** On a no-school day with a next school day, meta reads "<Label> schedule · 8:30 AM – 3:15 PM · N periods" for that day.  — src: renderNow@1376-1380
- [ ] **HOME-15 [P1]** Meta is empty during a passing period, after dismissal, and when there is no next school day.  — src: renderNow@1372-1381

### Stage: states
- [ ] **HOME-16 [P0]** **Before the first bell on a school day**, including just after midnight:
  - state: "School starts in"
  - headline: the first period's name ("Period 1", or "Period 0" when shown)
  - clock: counts down to the first bell
  - label: "until first bell"

  At 00:30 the clock shows "7:59:xx".  — src: stageModel@1193
- [ ] **HOME-17 [P0]** **During a period** (including Break, Lunch, Advisory, Assembly and finals):
  - state: "Right now"
  - headline: the period name (a custom name if set, "Lunch", and so on)
  - clock: counts down to the period's end
  - label: "until the bell"

  — src: stageModel@1197
- [ ] **HOME-18 [P0]** **During a passing period:**
  - state: "Passing to"
  - headline: the name of the period starting when the passing period ends ("Next" if none is found)
  - clock: counts down to the end of the passing period
  - label: "until the bell"

  — src: stageModel@1195-1196
- [ ] **HOME-19 [P0]** **After the last block on a school day:**
  - state: "Done for today"
  - headline: "School's out"
  - clock: empty
  - label: "dismissed 3:15 PM", using that day's real end time (for example 1:03 PM on a Minimum day)

  — src: stageModel@1194, paintClock@1214
- [ ] **HOME-20 [P0]** **On a weekend, holiday or break day with a school day ahead**, the state is "Next school day". The headline is "Tomorrow" when that day is 1 day away, the full weekday name ("Monday") when it is 2–6 days away, and "Nov 30" (short month and day) when it is 7 or more days away.  — src: stageModel@1184-1190, relativeDayName@1159
- [ ] **HOME-21 [P0]** On a no-school day the label reads "until first bell tomorrow" when the next school day is 1 day away. Otherwise it reads "until first bell on Monday, Nov 9".  — src: stageModel@1190, longDateLine@1165
- [ ] **HOME-22 [P0]** **Fixture, single holiday:** on Wed 11/11/2026 (NONE), the headline is "Tomorrow" (Thu 11/12) and the meta shows Thursday's Block (even) schedule.  — src: stageModel@1183-1190, nextSchoolDay@1145
- [ ] **HOME-23 [P0]** **Fixture, multi-week break:** on 12/21/2026 (Winter Break), the next school day skips the break and the 01/04/2027 NONE override, and lands on Tue 01/05/2027. The headline reads "Jan 5" and the clock reads about "15d" plus hours.  — src: nextSchoolDay@1145, relativeDayName@1159
- [ ] **HOME-24 [P1]** The next-school-day search looks at most 260 days ahead. A day counts only when it has at least one non-passing block with end > start.  — src: nextSchoolDay@1147-1151
- [ ] **HOME-25 [P1]** **When no school day exists in the next 260 days:** the state is "No school", the headline is today's schedule label ("Summer Break", "No School") or "No school", and the clock and label are empty.  — src: stageModel@1191

### Stage: big clock
- [ ] **HOME-26 [P0]** **Short countdown (school day).** Under 1 hour it shows minutes, then a dimmed ":ss" ("12" then ":07"). At 1 hour or more it shows "h:mm" then ":ss" ("1:05" then ":23"). The value is rounded to whole seconds and never goes below zero. Digits are tabular, so the width stays steady.  — src: clockParts@1201, paintClock@1218-1220, CSS .stage-clock@459
- [ ] **HOME-27 [P1]** With 1 minute or less left to the current target (first bell, period end or passing end), the clock turns the accent colour and the seconds pulse (opacity 1 → .72, 1s loop). It returns to normal above 1 minute.  — src: paintClock@1221, CSS .urgent@462-464
- [ ] **HOME-28 [P0]** **Long countdown (no school today, next school day exists).** It counts to the next day's first bell:
  - 1 day or more: "2d", a thin space, then a dimmed zero-padded "14h"
  - 1 hour or more: "14h" then "05m"
  - under 1 hour: "45" then "min"

  It never shows seconds and never turns urgent.  — src: longCountdown@1169, paintClock@1210-1216
- [ ] **HOME-29 [P1]** The clock label (small, `--text-3`) is always the state's label text and updates every second with the clock.  — src: paintClock@1216/1222
- [ ] **HOME-30 [P2]** The clock font scales from 64px to 168px (clamp 13vw).  — src: CSS .stage-clock@459

### Stage: 22px day bar and ends
- [ ] **HOME-31 [P0]** On a school day, the 22px pill bar draws one segment per block and per passing period, in time order:
  - Each width is the segment's share of the day (flex-basis %), with a minimum of 3px and a 2px gap.
  - The first and last segments have rounded pill ends.
  - Segments are coloured by period from PERIOD_COLORS: P0–P6, Break, Lunch and Advisory, with finals and assembly mapped to `--blk-*`.
  - Passing segments use `--ring-track`.

  — src: paintRail@1224-1236, PERIOD_COLORS@956, CSS .stage-rail@468-473
- [ ] **HOME-32 [P1]** Past segments are at opacity .34, future segments at .55, and the current segment at full opacity.  — src: paintRail@1234, CSS@473
- [ ] **HOME-33 [P1]** Between the first bell and dismissal (inclusive), a 3px now-marker in the text colour, with a ring in the background colour, sits at the current time's % position (clamped to 0–100). It sticks out 5px above and below the bar. It is not shown before the first bell or after dismissal. It is meant to slide (`transition:left 1s linear`; see BUG-HOME-02).  — src: paintRail@1237-1238, CSS .nowmark@474-475
- [ ] **HOME-34 [P1]** The ends row under the bar shows the day's start time on the left and end time on the right, in the user's 12h/24h format.  — src: paintRail@1240, CSS .stage-ends@476
- [ ] **HOME-35 [P0]** On a no-school day with a next school day, the bar previews that day's segments, all at future opacity, with no marker. The ends show that day's start and end times.  — src: paintRail@1227-1228
- [ ] **HOME-36 [P1]** When there is no next school day, the bar is hidden (`display:none`) and the ends row is empty. The bar comes back (`display:flex`) when data returns.  — src: paintRail@1229-1230
- [ ] **HOME-37 [P1]** The bar and ends repaint every second, including on the fast path.  — src: renderNow@1357

### Day rail (right column)
- [ ] **HOME-38 [P0]** The rail title reads "Today" on a school day. On a no-school day with a next school day, it reads that day's long date ("Monday, Nov 9"). With no next school day, it reads "Today".  — src: renderDayRail@1247
- [ ] **HOME-39 [P1]** The subtitle reads "N periods · out 3:15 PM" for the day shown (today or the preview), and is empty when there is nothing to show.  — src: renderDayRail@1250-1252
- [ ] **HOME-40 [P1]** With no school today and none ahead, the rail body reads "No classes scheduled."  — src: renderDayRail@1248-1249
- [ ] **HOME-41 [P1]** Only when previewing a future day, a top rail-note shows a swatch in that day's schedule-type colour and "<Label> schedule" ("Block (odd) schedule"), with a hairline under it. It never appears for today.  — src: renderDayRail@1254-1258, CSS .rail-note@501
- [ ] **HOME-42 [P0]** There is one row per real block (passing periods are skipped). Each row has the start time, a 3px coloured spine, the name, and a room/teacher line when one is set.  — src: renderDayRail@1259-1269, CSS .rail-row@493-497
- [ ] **HOME-43 [P0]** On a school day, ended rows get `done` (opacity .38). The current block's row gets `now` (filled background) and a 6px progress bar in the block's colour at the elapsed % (clamped 0–100). During a passing period no row is highlighted and there is no progress bar. In preview mode no row is done or now.  — src: renderDayRail@1260-1268, CSS@498-505
- [ ] **HOME-44 [P1]** Each second the current row's progress width is updated in place (fast path) and animates (`transition:width 1s linear`).  — src: renderNow@1358-1359, CSS .rail-prog>i@505
- [ ] **HOME-45 [P1]** On each full render the current row scrolls to the centre of the rail. Fast-path ticks do not scroll it. (See BUG-HOME-10.)  — src: renderDayRail@1272-1273
- [ ] **HOME-46 [P2]** Above 1080px, the rail height is capped at `100svh - 430px` (min 220px) and it scrolls on its own, with overscroll contained. At 1080px or narrower there is no cap.  — src: CSS .day-rail@480-482

### Coming up
- [ ] **HOME-47 [P0]** The "Coming up" card lists up to 5 events dated today or later, sorted by date. It merges live events with EVENTS_FALLBACK, and duplicate titles on the same day appear once.  — src: renderComing@1477, upcomingEvents@1475, eventsFor@1470
- [ ] **HOME-48 [P1]** Chip date labels read "Today", "Tomorrow", "in N days" (2–6), otherwise "Tue, Nov 30".  — src: evDateLabel@1474
- [ ] **HOME-49 [P1]** With no upcoming events the card is hidden completely (`display:none`). It reappears when events arrive.  — src: renderComing@1477
- [ ] **HOME-50 [P2]** In the side column, chips stack vertically at full width and left-aligned. The date column is at least 62px, and long titles end with an ellipsis.  — src: CSS .stage-side .chip-rail/.ev-chip@484-490
- [ ] **HOME-51 [P1]** Clicking a chip opens the shared event modal (CAL-50 to CAL-58).  — src: click handler@1805, openEventDetail@1480

### This week strip
- [ ] **HOME-52 [P0]** "This week" shows Monday to Friday of the current week. On Saturday or Sunday it shows the coming Monday to Friday.  — src: renderWeekBars@1278-1284
- [ ] **HOME-53 [P1]** Each cell shows the weekday letter (M T W T F) and the date number in bold. A small dot follows when the day has any event.  — src: renderWeekBars@1291/1300, CSS .wk-cell .dot@579
- [ ] **HOME-54 [P1]** Each cell has a 4px bar in its schedule-type colour. On a no-school day the bar is grey (track colour) and the cell is at opacity .45.  — src: renderWeekBars@1301, CSS@576/583
- [ ] **HOME-55 [P1]** Today's cell shows its letter and number in the accent colour, with a 6px bar. On a weekend no cell is marked as today.  — src: renderWeekBars@1290/1299, CSS@581-582
- [ ] **HOME-56 [P1]** A label appears under a cell only when the day is off or its type differs from that weekday's default. The labels are the same as Calendar cell labels (CAL-24). Normal days show no label but keep the 14px height so cells line up. In BLOCK_SWITCH weeks, Wed shows "2·4·6" and Thu shows "1·3·5".  — src: renderWeekBars@1288/1302, cellLabel@1430, shortLabel@1463
- [ ] **HOME-57 [P1]** The header hint reads "N not the usual · M off", with only the parts that apply. Off days are not counted as not-usual. A normal week reads "all normal", or "next week · all normal" on a weekend.  — src: renderWeekBars@1293-1296
- [ ] **HOME-58 [P2]** Hovering a cell makes its label text full-strength.  — src: CSS .wk-cell:hover@584
- [ ] **HOME-59 [P1]** Clicking a cell (`data-goday="M/D/YYYY"`) switches to Calendar with that date selected and its day detail open. (See BUG-CAL-04.)  — src: click handler@1802-1804

### Fact row
- [ ] **HOME-60 [P1]** The fact row is one glass card of up to 4 cells. Each cell has a small uppercase key, a bold single-line value (with ellipsis) and a detail line. A cell is never shown without a value. With 0 cells the row is hidden (`:empty`).  — src: renderFacts@1349-1352, CSS .stage-facts@587-596
- [ ] **HOME-61 [P2]** Cells use `repeat(auto-fit,minmax(168px,1fr))` with hairline dividers. At 760px or narrower they stack in one column with top dividers.  — src: CSS@587-600
- [ ] **HOME-62 [P0]** **NEXT (school day, a later block today).** The value is the next non-passing block that starts after now. The detail reads "10:44 AM · in 3:12 · Room · Teacher" (the room part is left out when there is none). At 1 hour or more away it reads "in 1:05:23".  — src: renderFacts@1311-1314
- [ ] **HOME-63 [P0]** **NEXT (no school today, next school day exists).** The value is the next day's first block name and the detail reads "Monday · 8:30 AM · Room".  — src: renderFacts@1315-1318
- [ ] **HOME-64 [P1]** NEXT is left out during the last block and after dismissal (there is no next-day fallback on school days; see BUG-HOME-12).  — src: renderFacts@1311-1319
- [ ] **HOME-65 [P0]** **OUT AT (school day).** The value is today's dismissal time and the detail reads "N periods today".  — src: renderFacts@1320
- [ ] **HOME-66 [P1]** **OUT AT (no school today).** The value is the next school day's end time and the detail reads "on Monday", "on Tomorrow" or "on Nov 30".  — src: renderFacts@1321-1322
- [ ] **HOME-67 [P1]** **Third cell, case 1** (only on a school day or when there is no next school day): when the next school day's type differs from today's, the key is its relative name ("Tomorrow", "Thursday", "Nov 30"), the value is its schedule label ("Block (even)"), and the detail reads "8:30 AM – 3:13 PM · N periods".  — src: renderFacts@1324-1328
- [ ] **HOME-68 [P1]** **Third cell, case 2** (otherwise, including all no-school days): NEXT DAY OFF is the first weekday from tomorrow onward, within 170 days, that is NONE or a break.  — src: renderFacts@1329-1339, nextDayOff@1482
- [ ] **HOME-69 [P1]** The day-off name is the first event title on that date, or else the schedule label. It is cleaned with holidayLabel:
  - "Thanksgiving Break - No School" → "Thanksgiving Break"
  - "No School - Teacher Workday" → "Teacher Workday"
  - "Memorial Day — No School" → "Memorial Day"
  - empty, "none" or "no school" → "Next holiday"

  — src: holidayLabel@1488
- [ ] **HOME-70 [P1]** With a real name, the value is the name and the detail reads "Wed, Nov 11 · in 8 days" (or "· tomorrow"). With the generic "Next holiday", the value is "Wed, Nov 11" and the detail reads "in 8 days" or "tomorrow". When no day off is found within 170 days, the cell is left out.  — src: renderFacts@1332-1338
- [ ] **HOME-71 [P1]** **SUMMER** appears when an event dated today or later contains "last day of school" (case-insensitive; the earliest one is used) and at least 1 school day remains. The value is "Jun 3" and the detail reads "in N school days" ("in 1 school day" when singular). The count is weekday school days from tomorrow through the last day, inclusive. The cell is hidden on the last day itself.  — src: renderFacts@1341-1347, lastDayOfSchool@1483, schoolDaysUntil@1484
- [ ] **HOME-72 [P1]** Cell order is always NEXT, OUT AT, tomorrow or day off, SUMMER, with at most 4 cells.  — src: renderFacts@1349

---

## AI: Briefing, Ask, floating Ask pill

### AI card layout
- [ ] **AI-01 [P1]** Home has one full-width AI card (`#briefCard`, classes `surface card brief m12 aipanel`) holding the briefing on top and the Ask box below it.  — src: markup@749-767
- [ ] **AI-02 [P2]** The header reads "TODAY'S BRIEFING" (uppercase, letter-spaced, `--text-3`) with an accent spark icon on the left. On the right is a 32px round refresh button with `aria-label="Rewrite briefing"`.  — src: markup@750-753, CSS .brief-badge@615, .brief-refresh@620
- [ ] **AI-03 [P1]** Before any briefing loads, the body shows two pulsing skeleton bars, each 16px tall, the second at 72% width (`pulse` 1.4s).  — src: markup@754, CSS .brief-skel@629-631
- [ ] **AI-04 [P2]** A divider row with a top hairline reads "ASK A FOLLOW-UP" on the left. On the right is the source label `#askSrc`, which is not uppercased.  — src: markup@756, CSS .aipanel-split@531-534
- [ ] **AI-05 [P1]** The Ask field is a 54px pill with a chat icon, an input (`placeholder="Ask anything"`, `enterkeyhint="go"`, `autocomplete="off"`) and a 38px round send button with a right-arrow icon and `aria-label="Ask"`. On focus, the border turns the accent colour and a 3px focus ring appears.  — src: markup@758-763, CSS@535-544
- [ ] **AI-06 [P2]** The chip row under the field scrolls sideways with no visible scrollbar, and chips do not wrap.  — src: CSS .ask-chips@545-550
- [ ] **AI-07 [P1]** The answer box (`#askAnswer`) stays hidden until the first question.  — src: markup@765

### Briefing: context sent to the AI (briefContext)
- [ ] **AI-08 [P1]** The request sends `dayName` ("Tuesday") and `date` ("November 3, 2026") for today in LA time.  — src: briefContext@1576
- [ ] **AI-09 [P1]** It sends `scheduleType` as the human label ("Block (odd)"), and `periods` as "Name 8:00 AM-8:50 AM" strings for every non-passing period. Names are the student's custom names, and times follow the 24h setting.  — src: briefContext@1576
- [ ] **AI-10 [P1]** It sends `note` as today's live calendar note (`liveNotes[MM/DD/YYYY]`), or "" when there is none.  — src: briefContext@1576-1590
- [ ] **AI-11 [P1]** It sends `todayEvents` (titles) and `upcoming`, the next 4 events labelled "Today: X", "Tomorrow: X", "in N days: X" or "Mon, Nov 9: X".  — src: briefContext@1576, evDateLabel@1474
- [ ] **AI-12 [P1]** It sends `nextDayOff` as "{raw name} in N day(s)" (raw feed title, not cleaned), and `lastDay` as "June 4, 2027" when a "last day of school" event exists.  — src: briefContext@1576-1594
- [ ] **AI-13 [P1]** It sends `weekAhead` as Mon–Fri of the current week: "Mon Regular", "Tue Block (odd)" and so on.  — src: briefContext@1583-1586

### Briefing: local fallback text (localBrief), exact wording
- [ ] **AI-14 [P0]** On a school day the fallback starts "{Label} schedule today — first bell {t}, out at {t}.", using the first and last non-passing periods.  — src: localBrief@1600
- [ ] **AI-15 [P1]** If today has a LUNCH period, it adds "Lunch is {start}–{end}." (en dash, no spaces).  — src: localBrief@1600
- [ ] **AI-16 [P0]** On a no-school day it starts "No school today — {label lowercased}." For example: "No school today — thanksgiving break."  — src: localBrief@1600-1605
- [ ] **AI-17 [P1]** If today has a live note, it adds "{note}."  — src: localBrief@1600-1611
- [ ] **AI-18 [P1]** With one event today it adds "{event} today.". With two or more it adds "{e1} and {e2} today." (only the first two are named).  — src: localBrief@1600
- [ ] **AI-19 [P1]** If a day off is found, it adds "Next day off: {raw name} tomorrow." when that is 1 day away, otherwise "Next day off: {raw name} in N days."  — src: localBrief@1600-1614, nextDayOff@1482
- [ ] **AI-20 [P2]** The sentences are joined with single spaces into one paragraph.  — src: localBrief@1600

### Briefing: rendering
- [ ] **AI-21 [P0]** The briefing text is HTML-escaped inside `<p class="brief-text">`, so a title containing `<b>` shows literally.  — src: renderBrief@1618
- [ ] **AI-22 [P2]** Every render replays the entry animation: a fade in from 6px below, 0.45s, cubic-bezier(.2,.9,.3,1). The `in` class is removed, a reflow is forced, and `in` is added again.  — src: renderBrief@1621-1622, CSS@632-633
- [ ] **AI-23 [P2]** The text column is capped at 68ch, with line-height 1.55.  — src: CSS .brief-text@618

### Briefing: load, cache, refresh (loadBrief)
- [ ] **AI-24 [P0]** The cache key is exactly `spartan.brief.{MM/DD/YYYY}.{grade}.{activeLunchSlot}`, for example `spartan.brief.11/03/2026.highSchool.late`. The value is JSON `{"t":"<text>","s":""}`.  — src: loadBrief@1627, 1646
- [ ] **AI-25 [P1]** In non-force mode a cache hit renders at once with no network call. A corrupt cache entry is silently ignored.  — src: loadBrief@1629
- [ ] **AI-26 [P1]** In non-force mode a cache miss renders localBrief straight away, so the card is never empty, then upgrades to the AI version.  — src: loadBrief@1634
- [ ] **AI-27 [P1]** In force mode the current content (skeleton or the previous text) stays on screen while loading and is not replaced by localBrief first.  — src: loadBrief@1634
- [ ] **AI-28 [P2]** While loading, `#briefCard` gets `.thinking`: the badge spark spins (1.6s per turn) and the text dims to 62% opacity. The refresh button gets `.spin` and its icon rotates every 900ms. Both states are always cleared when the request finishes, whether it succeeds or fails.  — src: loadBrief@1635-1636, 1650, CSS@627-635
- [ ] **AI-29 [P0]** The briefing is a POST of the briefContext JSON to `/api/summary` with `Content-Type: application/json`. A `{summary}` response is rendered and written to the cache.  — src: loadBrief@1640-1646
- [ ] **AI-30 [P1]** On success, every other localStorage key starting with `spartan.brief.` is deleted, so only today's key for the current grade and lunch slot remains.  — src: loadBrief@1645
- [ ] **AI-31 [P0]** A non-OK status (503 when no model answers), an empty `summary`, a network error, being offline, or `file://` (no fetch is attempted) all render localBrief. Nothing is cached on failure, and the student never sees an error.  — src: loadBrief@1639-1649
- [ ] **AI-32 [P1]** Clicking refresh (`data-action="brief-refresh"`) calls `loadBrief(true)`, which skips the cache and asks the AI again.  — src: click handler@1808
- [ ] **AI-33 [P1]** After every successful calendar sync (at boot, on a grade change, or from the Calendar "Update" button), the briefing reloads in force mode.  — src: syncCalendar@1771
- [ ] **AI-34 [P2]** The server's `provider` value is never shown on the briefing card.  — src: loadBrief@1643

### Ask: submit flow (askSubmit)
- [ ] **AI-35 [P0]** Pressing Enter in `#askInput` submits the trimmed value and prevents the default action. Clicking send (`data-action="ask-send"`) submits the input's value.  — src: keydown@1813, click handler@1808
- [ ] **AI-36 [P1]** An empty or whitespace-only question does nothing: no answer box and no request.  — src: askSubmit@1114
- [ ] **AI-37 [P1]** The input is overwritten with the trimmed question, so a chip click fills it with the chip text. It is not cleared after asking.  — src: askSubmit@1116
- [ ] **AI-38 [P2]** The first submit unhides the answer box, which fades and slides in (briefIn, 0.4s). It is never hidden again.  — src: askSubmit@1117, CSS .ask-answer@551-552
- [ ] **AI-39 [P0]** A question askLocal can answer is answered at once in normal text colour, the source label reads "answered instantly", and no request is made.  — src: askSubmit@1118-1119
- [ ] **AI-40 [P1]** Any other question shows "Thinking…" in grey (`.thinking`, `--text-3`) and clears the source label while the request is in flight.  — src: askSubmit@1120
- [ ] **AI-41 [P0]** Ask sends a POST of `{question, facts: askFacts()}` to `/api/ask`. An `answer` is shown as plain text (no HTML) and the source label is set to "AI".  — src: askSubmit@1123-1127
- [ ] **AI-42 [P0]** A missing answer (503 or 400), a network error, a JSON parse error, or `file://` all show exactly "I couldn't reach the assistant. Try the Calendar tab for that date." with an empty source label. The client never checks `r.ok`; it always parses the JSON.  — src: askSubmit@1128-1132

### Ask: local answers (askLocal), case-insensitive, in this precedence order
- [ ] **AI-43 [P0]** **Next class.** Triggered by `next|upcoming` … `class|period`, or "what's next" / "whats next" / "what’s next" (curly apostrophe). The answer is "{Name} at {start}, in {m}:{ss}." (or "{h}:{mm}:{ss}" at 1 hour or more), plus " {room · teacher}." when set. It uses the first non-passing period starting after now.  — src: askLocal@1009-1014, clockParts@1201
- [ ] **AI-44 [P1]** **Next class with nothing left today:** "Nothing left today — school ends at {dayEnd}."  — src: askLocal@1011
- [ ] **AI-45 [P0]** **Lunch** (any question containing "lunch"). The answers are:
  - no LUNCH period today: "There's no lunch period on today's {Label} schedule."
  - question contains end/over/finish: "Lunch ends at {t}."
  - question contains start/begin/when (and no end word): "Lunch starts at {t}."
  - otherwise: "Lunch is {start} to {end}."

  Times follow the active lunch slot.  — src: askLocal@1016-1021, activeLunchSlot@951
- [ ] **AI-46 [P0]** **Right now** ("right now", "current class", "what class am i"). During a class: "{Name} until {end}." plus " {room · teacher}." when set. Otherwise: "{state} — {title}." ("Passing to — Chemistry.", "Done for today — School's out.", "Next school day — Monday.").  — src: askLocal@1023-1027
- [ ] **AI-47 [P0]** **Day off.** Triggered by (day off / no school / holiday / break) together with (next / when / how many / how long). The answer is "{holidayLabel name} is in N day(s)." If no weekday off is found in 170 days: "No day off found in the next few months." The search starts tomorrow, skips weekends, and counts NONE or break days. It uses the first event title on the day, otherwise the schedule label.  — src: askLocal@1028-1032, nextDayOff@1482, holidayLabel@1488
- [ ] **AI-48 [P1]** **School end** ("school end/out/over", "last bell", "dismiss") on a school day: "School ends at {t} today." **School start** ("school start", "first bell") on a school day: "First bell is {t} today." On a no-school day both go to the AI.  — src: askLocal@1033-1034
- [ ] **AI-49 [P1]** Anything else returns null and goes to the AI. Precedence is next class > lunch > right now > day off > school end > school start. For example, "what's my next class after lunch" gets the next-class answer.  — src: askLocal@1006-1035
- [ ] **AI-50 [P1]** All local times use fmtTime and follow `h24`. Names use `spartan.names`, and room and teacher come from `spartan.meta`.  — src: fmtTime@981, nameOf@993, roomLine@994

### Ask: suggestion chips (askChips)
- [ ] **AI-51 [P1]** The chips are, in order:
  1. "What's my next class?" (school day only)
  2. "When does lunch end?" (only if today has LUNCH)
  3. "When's the next day off?" (always)
  4. "Do I have {name of first key in spartan.names} tomorrow?" if any class is named, otherwise "What's different about this week?"

  At most 4 are shown. A no-school day has 2 chips, and a school day with no lunch has 3.  — src: askChips@1042-1047
- [ ] **AI-52 [P1]** Chip text is HTML-escaped and the data attribute is attribute-escaped. Clicking a chip submits its exact text.  — src: askChips@1047, escAttr@1479, click handler@1801
- [ ] **AI-53 [P1]** Chips refresh on every full Stage render.  — src: renderNow@1384
- [ ] **AI-54 [P1]** **Routing fixture:** "What's my next class?", "When does lunch end?" and "When's the next day off?" answer instantly. "Do I have X tomorrow?" and "What's different about this week?" go to the AI.  — src: askLocal@1006

### Ask: fact sheet sent to the AI (askFacts), line by line
- [ ] **AI-55 [P1]** "TODAY: {Weekday, Month D, YYYY}, current time {t}."  — src: askFacts@1059
- [ ] **AI-56 [P1]** "The student is in grade band {7-8|9-12} and has the {early|late} lunch."  — src: askFacts@1060-1061
- [ ] **AI-57 [P1]** "Today's schedule type: {Label}."  — src: askFacts@1065
- [ ] **AI-58 [P1]** On a school day, "Today's periods, in order:" followed by "  - {Name}: {start} to {end}", plus " ({room · teacher})" when set, for each period. Zero-length periods are left out, and P0 appears only with showP0. Then "School starts at {t} and ends at {t}." On a no-school day these lines are replaced by "There is no school today."  — src: askFacts@1066-1072
- [ ] **AI-59 [P1]** "Events today: a; b." (when there are any).  — src: askFacts@1075-1076
- [ ] **AI-60 [P1]** "The student's named classes: {Period label} is \"{name}\"; …." Only non-empty names are listed.  — src: askFacts@1079-1081
- [ ] **AI-61 [P1]** "The next 21 days:" followed by 21 lines starting today: "  - {Weekday, Month D, YYYY}: {Label}, {start} to {end}", or ", no school". For days 0–7, school-day lines add ". Classes that meet: {Name} {start}; …", and block days list only the periods that meet. Any of the 21 days with events adds ". Events: a; b".  — src: askFacts@1086-1097
- [ ] **AI-62 [P1]** "A class only meets on a day if it is listed under \"Classes that meet\" for that day."  — src: askFacts@1099
- [ ] **AI-63 [P1]** "Next day with no school: {full date} ({holidayLabel name}), in N day(s)." when one is found. "Last day of school: {full date}." when one is found.  — src: askFacts@1101-1105
- [ ] **AI-64 [P1]** The sheet always ends with "If the answer is not in these facts, say so rather than guessing." Once sync has finished, the facts reflect live overrides, events and notes.  — src: askFacts@1107

### Floating Ask pill, focusAsk, "/" shortcut
- [ ] **AI-65 [P1]** A floating "Ask" pill (`#askFab`, `aria-label="Ask your schedule"`) is fixed at the bottom centre, above the safe-area inset, on every page. It shows an accent chat icon, the label "Ask" and a `/` keycap.  — src: markup@888-890, CSS .ask-fab@511-525
- [ ] **AI-66 [P2]** The pill is medium glass in both themes, with a capsule shadow. It lifts 2px on hover and scales to 0.97 on press, staying centred in both states. It sits below the nav (z-index 90 vs 100).  — src: CSS@511-527
- [ ] **AI-67 [P1]** At 520px wide or less, the pill becomes a 50px round icon-only button with no label or keycap.  — src: CSS@528-529
- [ ] **AI-68 [P1]** Clicking the pill runs focusAsk:
  1. From Calendar or Settings, it switches to Home (data-view and the nav highlight update).
  2. It smooth-scrolls the AI card to the vertical centre of the viewport.
  3. It flashes a 3px glow on the Ask field for 700ms.
  4. After 160ms it focuses the input with `preventScroll`.

  — src: click handler@1800, focusAsk@1784-1789, CSS .ask-field.flash@530
- [ ] **AI-69 [P1]** Pressing "/" anywhere runs focusAsk and the "/" is not typed. It is ignored while typing in an INPUT, TEXTAREA or contentEditable element (including the Ask field), and when Cmd, Ctrl or Alt is held. Shift is allowed.  — src: keydown@1815-1816

---

## CAL: Calendar page, event modal, live sync

### Getting there and layout
- [ ] **CAL-01 [P0]** "Calendar" in the top nav or the sidebar (`data-page="cal"`) opens the Calendar page and marks that button `.on`. `?calendar` opens it at boot (PLAT-14). Each time the page is entered, the grid, stats, legend and Events list are redrawn.  — src: showPage@1791
- [ ] **CAL-02 [P0]** On the first open of the current month, today's day detail renders straight away. The placeholder "Tap any day to see its schedule and events." never stays on screen.  — src: renderCalendar@1423, markup@788
- [ ] **CAL-03 [P1]** While on Calendar, `<html data-view="cal">` widens `main` to `min(97vw,1560px)`. Other pages use `min(96vw,1200px)`.  — src: CSS@269-271
- [ ] **CAL-04 [P1]** Above 820px the page is two columns: the month card (1.75fr) and a right column (1fr), aligned to the top. The right column has Day detail above "Events in <month>", with a `--space-3` gap. At 820px or narrower everything stacks: month card, Day detail, Events list.  — src: CSS .cal-wrap@327-329, markup@787-793
- [ ] **CAL-05 [P2]** The month card contains, top to bottom: the header (prev, month label, Today, next), the stat row, the Sun–Sat row, the grid, the legend, and the footer (sync pill and Update button).  — src: markup@775-786

### Month header and navigation
- [ ] **CAL-06 [P0]** The month label reads "<Month> <Year>" ("November 2026"), centred.  — src: renderCalendar@1391
- [ ] **CAL-07 [P0]** "Previous month" goes back one month, clears the selection and redraws, wrapping January to the previous December. "Next month" goes forward, wrapping December to the next January.  — src: click handler@1808 (cal-prev/cal-next), renderCalendar@1390
- [ ] **CAL-08 [P0]** The "Today" pill is always visible. It returns to the current month and selects and shows today, even when already on the current month.  — src: click handler@1808 (cal-today), renderCalendar@1423
- [ ] **CAL-09 [P1]** Navigation has no limit. Months past the bundled data use the weekday defaults.  — src: scheduleTypeFor@985
- [ ] **CAL-10 [P1]** The month being viewed (`calOffset`) is kept in memory across page switches, but not across a reload, so a reload returns to the current month.  — src: calOffset@1388

### Month grid
- [ ] **CAL-11 [P1]** A static header row reads Sun Mon Tue Wed Thu Fri Sat (uppercase, small, faint). Weeks start on Sunday.  — src: markup@782, CSS .dow@337-338
- [ ] **CAL-12 [P1]** There is one blank cell for each weekday before the 1st. Blank cells have no hover, a default cursor, and do nothing when clicked. No blank cells are added after the last day.  — src: renderCalendar@1393, CSS .cell.empty@357-358
- [ ] **CAL-13 [P2]** Day cells show a bold number, have a 1:0.92 aspect ratio, and lift 2px with a shadow on hover.  — src: CSS .cell@343-356
- [ ] **CAL-14 [P0]** **Spine.** Every weekday cell, and any weekend cell with school, gets a 3px left colour bar from SCHEDTYPE_COLORS:
  - Regular `--blk-1`
  - Block odd `--blk-6`
  - Block even `--blk-0`
  - Assembly `--blk-advisory`
  - Minimum `--blk-4`
  - Finals `--lchs-cardinal`
  - all CAASPP types `--blk-2`
  - NONE and all breaks `--blk-none`
  - unknown types `--blk-none`

  Weekend cells with no school have no spine.  — src: renderCalendar@1412-1413, SCHEDTYPE_COLORS@958
- [ ] **CAL-15 [P1]** Weekday no-school and break cells get `quiet`: the spine is at 40% opacity and the label uses the faint colour.  — src: renderCalendar@1410, CSS@349/363
- [ ] **CAL-16 [P1]** Weekend cells show at 42% opacity but can still be clicked.  — src: CSS .cell.weekend@359
- [ ] **CAL-17 [P0]** A weekday shows a bottom label only when its type differs from `SCHEDULE.defaults[weekday]` or it is a no-school or break day. Normal weekdays show no label, and weekends never do. Fixtures:
  - Wed 12/09/2026 (REGULAR) shows "Regular"
  - Tue 11/10/2026 (BLOCK_ODD) shows "1·3·5"
  - Wed 11/11/2026 (NONE) shows "No school"
  - in BLOCK_SWITCH weeks, Wed shows "2·4·6" and Thu shows "1·3·5"

  — src: renderCalendar@1403/1412
- [ ] **CAL-18 [P0]** **Today ring.** In the real current month only, today's cell has a 2px inset ring and its number in the accent colour.  — src: renderCalendar@1399/1410, CSS@360-361
- [ ] **CAL-19 [P1]** **Selected ring.** The selected cell has a 2px inset ring in `--text-3` plus a drop shadow. When the selected day is today, the ring is in the accent colour, with the shadow.  — src: renderCalendar@1410, CSS .cell.sel@362-363
- [ ] **CAL-20 [P1]** A day with events, weekends included, shows a small accent pill at the top right with the deduplicated event count.  — src: renderCalendar@1415, CSS .evcount@370-372
- [ ] **CAL-21 [P0]** Clicking any day cell, weekend included, selects it, redraws the grid with the selected ring, and shows that day in Day detail.  — src: renderCalendar@1417
- [ ] **CAL-22 [P2]** At 520px wide or less, cell padding and the day-number size shrink.  — src: CSS@373-377
- [ ] **CAL-23 [P1]** Long cell labels are cut off with an ellipsis.  — src: CSS .clabel@361-362
- [ ] **CAL-24 [P0]** **Cell and week-strip label text.** REGULAR "Regular", BLOCK_ODD "1·3·5", BLOCK_EVEN "2·4·6", ASSEMBLY "Assembly", MINIMUM "Minimum", FINALS "Finals", NONE "No school". Breaks use their name with " Break" removed ("Summer", "Fall", "Winter", "Spring"; SUMMER_BREAK_2027 → "Summer"). CAASPP types show "CAASPP". Any other type shows its raw code.  — src: CELL_LABELS@1428, cellLabel@1430, shortLabel@1463-1465

### Month stat row
- [ ] **CAL-25 [P1]** **School days** is the count of Mon–Fri days that are not no-school. It is always shown (even at 0), with no dot, as "1 school day" or "N school days".  — src: renderCalendar@1405, renderCalStats@1458
- [ ] **CAL-26 [P1]** **Off the usual schedule** is the count of school weekdays whose type differs from the weekday default, which includes BLOCK_SWITCH and CAASPP days. It is hidden at 0 and has a `--blk-6` dot.  — src: renderCalStats@1459
- [ ] **CAL-27 [P1]** **Out early** counts school weekdays with real periods whose last period ends more than 25 minutes before the month's latest end. Minimum days and Finals count; Block days at 3:13 vs 3:15 do not. It depends on the grade's bell times. It is hidden at 0 and has a `--blk-4` dot.  — src: renderCalendar@1406-1407/1420, renderCalStats@1460
- [ ] **CAL-28 [P1]** **No school** is the count of Mon–Fri NONE or break days (weekends are never counted). It is hidden at 0 and has a `--blk-none` dot.  — src: renderCalStats@1461
- [ ] **CAL-29 [P1]** **Events** is the total of deduplicated events on every day of the month, weekends included. A multi-day event counts once per day it spans. It is hidden at 0 and reads "1 event" or "N events".  — src: renderCalendar@1404, renderCalStats@1462
- [ ] **CAL-30 [P2]** Stats appear in this order: school days, off the usual, out early, no school, events. A Minimum day counts in both "off the usual" and "out early". Weekend school days are left out of every stat except events.  — src: renderCalStats@1458-1462, renderCalendar@1405

### Colour legend
- [ ] **CAL-31 [P1]** The legend has one chip (dot and full name) for each distinct schedule type found on a Mon–Fri day of the month, in order of first appearance. Types that occur only on weekends are left out. Regular is listed even though Regular cells have no label.  — src: renderCalLegend@1438-1450
- [ ] **CAL-32 [P1]** Chip names come from SCHEDULE_LABELS ("Regular", "Block (odd)", "Block (even)", "Assembly", "Minimum Day", "Finals Week", "No School", "CAASPP (odd)", "CAASPP (even)", "CAASPP rev (odd)", "CAASPP rev (even)", "Fall Break", "Winter Break", "Spring Break", "Summer Break"). Unknown types show their raw code. Types that share a colour still get separate chips.  — src: renderCalLegend@1444-1447, SCHEDULE_LABELS@954
- [ ] **CAL-33 [P2]** The legend has a hairline above it and collapses completely when empty.  — src: CSS .legend@307-309

### Day detail
- [ ] **CAL-34 [P0]** The header shows the weekday in small uppercase faint caps ("TUESDAY") beside a large "November 3" (no year). It works for any date, past or future.  — src: renderDayDetail@1498-1505
- [ ] **CAL-35 [P0]** The schedule pill shows a swatch (the SCHEDTYPE colour, falling back to `--text-2`) and the label. School days add " schedule" ("Regular schedule", "Minimum Day schedule", "Finals Week schedule"). No-school days have no suffix ("No School", "Fall Break"). A weekend shows "No School".  — src: renderDayDetail@1506-1507
- [ ] **CAL-36 [P0]** When the day has real periods, a 16px pill mini bar shows segments sized by duration from first to last bell. Passing periods are included in the track colour, and other periods use PERIOD_COLORS. Under the bar, the first-bell time is on the left and the last-bell time on the right, following h24.  — src: renderDayDetail@1509-1513, segColor@992, CSS .dd-rail@384-388
- [ ] **CAL-37 [P0]** P0 appears in the bar, the ends and the list only when showP0 is on. Lunch placement follows the lunch slot and grade.  — src: buildPeriods@987
- [ ] **CAL-38 [P1]** When the day has events, an events list appears between the bar and the periods. Each row has an orange (`--warning`) dot and the title, turns the accent colour on hover, and opens the event modal when clicked.  — src: renderDayDetail@1515-1516, CSS@283-284/392-394
- [ ] **CAL-39 [P0]** The period list has one row per non-passing period: a 3px colour spine, the name in bold (custom name, or "Period 1", "Lunch", "Break", "Advisory", "Morning Final" and so on), and "start – end" on the right. Room and teacher are not shown here.  — src: renderDayDetail@1517-1519, CSS .dd-mini@395-400
- [ ] **CAL-40 [P1]** A no-school day shows only the header, the pill and any events. There is no bar, ends or period list.  — src: renderDayDetail@1509/1517

### "Events in <month>" list
- [ ] **CAL-41 [P1]** The eyebrow reads "Events in <Month>" (no year) and updates when the month changes.  — src: renderMonthEvents@1478
- [ ] **CAL-42 [P0]** The list shows every event in the month being viewed, sorted by day number. Within a day, feed order is kept (live first, then fallback), and duplicate titles on a day are dropped. A multi-day event appears once per day it spans.  — src: eventsInMonth@1476, eventsFor@1470
- [ ] **CAL-43 [P1]** Each row shows "Tue 3" in a 96px column, then the title. Rows have hairline dividers, highlight on hover, and open the modal when clicked.  — src: renderMonthEvents@1478, CSS .ev-row@274-281
- [ ] **CAL-44 [P1]** With no events, the list reads "No events listed this month." in faint text.  — src: renderMonthEvents@1478
- [ ] **CAL-45 [P2]** The list is capped at `min(56vh,560px)` and scrolls inside the card with a thin scrollbar.  — src: CSS #monthEventsList@380

### Event data
- [ ] **CAL-46 [P0]** For each date, events are live events followed by EVENTS_FALLBACK, deduplicated by title. Plain strings are normalised to `{t}`.  — src: eventsFor@1470, evObj@1467
- [ ] **CAL-47 [P1]** When sync fails or the device is offline, the built-in fallback events still appear: 05/25/2026 "Memorial Day — No School", 05/29/2026 "Senior Awards Assembly", 06/04/2026 "Last Day of School — Minimum Day", 06/05/2026 "Graduation".  — src: EVENTS_FALLBACK@953
- [ ] **CAL-48 [P1]** Live event titles feed nextDayOff, lastDayOfSchool (`/last day of school/i`), upcomingEvents, askFacts and briefContext.  — src: @1482, @1483, @1475, askFacts@1054, briefContext@1576
- [ ] **CAL-49 [P1]** Live `notes` are used only in the briefing (`note` in the summary POST, and "{note}." in localBrief). They are not shown on the calendar, the Stage or in askFacts.  — src: briefContext@1590, localBrief@1611

### Event detail modal (shared by Home and Calendar)
- [ ] **CAL-50 [P0]** Clicking any `[data-ev]` element (a Day detail event row, an Events-list row or a Coming-up chip) opens one shared modal. A scrim dims the page behind and the modal fades in.  — src: click handler@1805, openEventDetail@1480, markup@892, CSS@286-287
- [ ] **CAL-51 [P1]** The date line is in small uppercase caps: "<Weekday>, <Month> <Day>" (no year). Timed events add " · <time>" ("TUESDAY, NOVEMBER 3 · 7 PM"). All-day events show no time. For a multi-day event, the modal shows the date of the day clicked.  — src: openEventDetail@1480, evData@1469
- [ ] **CAL-52 [P1]** The title is in large type, with right padding to clear the close button.  — src: CSS .modal-title@296
- [ ] **CAL-53 [P1]** If the location starts with http(s)://, it shows as an accent "Online link" (new tab, `rel=noopener`). Otherwise it shows a pin icon and the text. With no location, the row is omitted.  — src: openEventDetail@1480
- [ ] **CAL-54 [P1]** An http(s) `url` shows "View on school calendar" (new tab). A non-http URL, or none, omits the row. Fallback events show only the date and title.  — src: openEventDetail@1480
- [ ] **CAL-55 [P0]** The modal closes with the round X (`data-action="ev-close"`, aria-label "Close"), a click on the backdrop (`e.target.id==="evModal"`; a click inside the card does not close it), or Escape.  — src: click handler@1796-1797, keydown@1812
- [ ] **CAL-56 [P2]** The card is at most 400px wide, with medium glass and a dark-theme variant.  — src: CSS .modal-card@288-293
- [ ] **CAL-57 [P0]** Event text is HTML-escaped and links are attribute-escaped. Malformed event data makes the click do nothing, silently.  — src: escapeHTML@997, escAttr@1479, click handler@1805 try/catch

### Live sync status and Update button
- [ ] **CAL-58 [P0]** At app load, on any page, the client fetches `/api/calendar?id=3`, or `id=2` when `spartan.settings.grade==="middleSchool"`, with `cache:"no-store"`. A grade change syncs again with the other id. There is no periodic re-sync.  — src: syncCalendar@1761-1766, boot@1841, setSetting@1793
- [ ] **CAL-59 [P0]** On success, `liveEvents`, `liveOverrides` and `liveNotes` are replaced by the response fields (each defaults to `{}`) and `lastSyncOk` is set to true. The footer pill shows a glowing green dot and "Live — synced from the school calendar". The current page re-renders (`rerenderAll`), and the briefing is force-reloaded.  — src: syncCalendar@1768-1771
- [ ] **CAL-60 [P0]** On failure (an HTTP error including the function's 502, a network error, or bad JSON), the pill disappears with no error state, `lastSyncOk` is false, and all three live maps are reset to `{}` (see BUG-CAL-05). Over `file://` no fetch is attempted and no pill is shown.  — src: syncCalendar@1763-1772
- [ ] **CAL-61 [P1]** Clicking the Update button disables it and shows "Updating…". When the sync finishes it re-enables and shows "Updated" on success or "Couldn't reach the school calendar" on failure, then reverts to "Update" after 2.8s. A new click clears any pending revert. The button cannot be double-clicked while syncing. **v2.2:** the result is a toast ("Calendar updated", or "Couldn't reach the school calendar. Try again." as an alert); the button shows "Updating…" while it runs and is "Update" otherwise.  — src: refreshCalendarData@1775-1779
- [ ] **CAL-62 [P1]** Synced data is never stored on the device: there is no localStorage copy and the service worker skips `/api/`. The Worker keeps the calendar answer in Cloudflare's cache (the Cache API, keyed by the calendar id alone): fresh for 30 minutes, then handed out as `stale` for up to 3 days while a fresh one is read after the response.  — src: SW@22, NT@10-13
- [ ] **CAL-63 [P1]** The client never reads the response's `meta`, so provider and error information stay invisible to users.  — src: syncCalendar@1768

### Theming
- [ ] **CAL-64 [P1]** All cell, legend, stat, pill and modal colours come from CSS tokens and look right in both themes. In dark mode, `--blk-none` and `--blk-break` are #6a6a72.  — src: CSS@89-95/134

---

## SET: Settings page and per-user preferences

### Structure
- [ ] **SET-01 [P0]** Opening Settings (by nav, sidebar or `?settings`) re-renders the page from current state: accent swatches, segment `.on` states, checkboxes, lunch description, class rows and changelog.  — src: renderSettings@1524, showPage@1791
- [ ] **SET-02 [P1]** The page title reads "Settings". The cards appear in this order: Your school, Display, Appearance, Notifications, My classes, Share, About, Update log, then the footer.  — src: markup@799-882
- [ ] **SET-03 [P0]** Each segmented control (accent swatches included, since they form a `data-seg="accent"` group) has exactly one `.on` button: the one whose `data-v` equals `String(settings[key])`.  — src: syncSegs@1537
- [ ] **SET-04 [P0]** Clicking any `[data-v]` inside a `[data-seg]` saves the setting immediately (there is no Save button) and moves the highlight. Every change writes all settings to `spartan.settings` and survives a reload.  — src: click handler@1807, setSetting@1793, saveJSON@971
- [ ] **SET-05 [P0]** A setting change re-renders the visible Home or Calendar page (`rerenderAll`). Appearance and accent go through applyTheme, which also re-renders. Nav only calls applyNav.  — src: setSetting@1793

### Your school
- [ ] **SET-06 [P0]** The Grade segment offers "7 / 8" (`middleSchool`) and "9–12" (`highSchool`, the default). The description reads "7/8 and 9–12 have different bell times." Changing grade switches every bell time to that band's table (fallback in PLAT-06) and re-syncs the calendar with id 2 or 3. A successful sync force-reloads the briefing.  — src: markup@805-806, setSetting@1793, syncCalendar@1765-1771
- [ ] **SET-07 [P0]** The Lunch segment offers "Auto", "Early" and "Late" (`auto`, `early`, `late`; default auto). Auto resolves to early for 7/8 and late for 9–12, and a missing or empty `lunchSlot` counts as auto.  — src: markup@810, defaultLunchSlot@950, activeLunchSlot@951
- [ ] **SET-08 [P0]** Only on REGULAR and ASSEMBLY days does the slot swap the P3, P4 and Lunch times:
  - Regular early: Lunch 11:40–12:10, P4 12:15–1:11
  - Regular late: P4 11:46–12:42, Lunch 12:42–1:12
  - Assembly early: Lunch 12:03–12:33
  - Assembly late: Lunch 12:57–1:27

  Block, Minimum, Finals and CAASPP days ignore the setting.  — src: LUNCH_PATTERNS@940-949, buildPeriods@987
- [ ] **SET-09 [P1]** On render, the Lunch row's static description ("7/8 and 9–12 share a campus…") is replaced by "Your lunch on a regular day: 12:42 PM – 1:12 PM. 7/8 and 9–12 swap each year." It uses the resolved slot and respects 24h time ("12:42 – 13:12").  — src: renderSettings@1529-1532
- [ ] **SET-10 [P0]** The "Show Period 0" switch (`#setP0`) is off by default, with the description "Only if you have a zero period." When it is off, PERIOD_0 is left out of every built day: Home, Calendar, countdown, notifications, Ask and the briefing. When it is on, the first bell moves to 7:28. Toggling it while on Settings adds or removes the "Period 0" row in My classes at once.  — src: markup@812-815, buildPeriods@987, setSetting@1793, renderClasses@1538
- [ ] **SET-11 [P0]** The "24-hour time" switch (`#set24`) is off by default, with the description "Show 15:30 instead of 3:30 PM." When on, every time is a zero-padded `HH:MM` ("08:30", "15:30"). When off, times are `h:MM AM/PM` with no leading zero ("8:30 AM", "12:00 PM", "12:05 AM"). A rounded :60 rolls over to the next hour.  — src: fmtTime@981
- [ ] **SET-12 [P1]** Both switches are handled through the delegated `change` event and persist.  — src: change handler@1810

### Display: navigation
- [ ] **SET-13 [P1]** The Navigation segment offers "Top bar" (`top`, the default) and "Sidebar" (`side`). The description reads "Top bar, or a left sidebar on wide screens." A choice sets `<html data-nav>` at once, with no reload or re-render.  — src: markup@825-826, applyNav@1734
- [ ] **SET-14 [P0]** Top mode shows a fixed, centred glass pill header: 54px tall, max 940px wide, 14px from the top. It holds the brand "Spartan Go" (" Go" in the accent colour) and the tabs Home, Calendar and Settings, with the active tab highlighted. Below 540px the brand and tabs shrink, and below 360px the brand is hidden.  — src: CSS@191-204, @661-664, markup@674-683
- [ ] **SET-15 [P1]** Side mode above 860px hides the header and shows a fixed 212px glass sidebar (14px insets) with the brand and the Home, Calendar and Settings links with icons. `main` gets `padding-left:244px; padding-top:60px`. At 860px or narrower it falls back to the top header, and `main` padding returns to 20px / 124px.  — src: CSS@243-266, markup@686-695

### Appearance
- [ ] **SET-16 [P0]** The Theme segment offers "Light", "Dark" and "Auto" (`light`, `dark`, `system`; default system). The description reads "Light, dark, or match your device." The choice applies at once. Auto follows `prefers-color-scheme` and flips live when the OS changes; Light and Dark ignore OS changes. Older Safari is handled with an `addListener` fallback.  — src: markup@833-834, effectiveTheme@1731, applyTheme@1732, matchMedia listener@1819
- [ ] **SET-17 [P1]** On every theme apply, `<meta name="theme-color">` becomes `#1c1c1e` in dark mode and `#ffffff` in light mode.  — src: applyTheme@1733
- [ ] **SET-18 [P1]** Dark mode swaps the tokens: bg `#1c1c1e`, surface `#2c2c2e`, white text, darker glass tints, scrim, ring track and so on.  — src: CSS@119-145
- [ ] **SET-19 [P1]** The accent row has 8 round 26px swatches, built once, in this order: blue `#0071e3`, indigo `#5e5ce6`, purple `#af52de`, teal `#0fb5ba`, green `#34c759`, orange `#ff9500`, pink `#ff375f`, spartan `#9e0426`. Each `aria-label` is the key name. Swatch fills always use the light hex.  — src: ACCENTS@962, buildAccents@1536
- [ ] **SET-20 [P2]** The selected swatch has a double ring (`0 0 0 2px bg, 0 0 0 4px text`), and swatches grow 8% on hover. The description reads "Tints buttons, today, and highlights."  — src: CSS@426-430, markup@837
- [ ] **SET-21 [P0]** Choosing an accent sets the inline `--accent` on `<html>`. The brand " Go", switches, today cells, version badges, the Stage state line and so on repaint at once. In dark mode, spartan becomes `#e8637c`, indigo `#7d7bff` and teal `#22d3d8`; all other accents keep their light hex. An unknown or missing key falls back to blue `#0071e3`.  — src: applyTheme@1732-1733, ACCENTS_DARK@961

### Notifications
- [ ] **SET-22 [P1]** The "Class reminders" switch (`#setNotify`) is off by default, with the description "Alerts before each class — while Spartan Go is open in a tab."  — src: markup@844-847
- [ ] **SET-23 [P1]** Turning it on behaves as follows:
  - no Notification API: `alert("This browser doesn't support notifications.")`, the switch goes back off and `notify:false` is saved
  - permission `default`: the browser prompt appears; any answer other than granted turns the switch off and saves false silently, and granted keeps it on
  - permission `denied`: `alert("Notifications are blocked in your browser settings — enable them for this site first.")`, the switch goes off and false is saved
  - permission already `granted`: saves `notify:true` with no test notification

  Turning it off saves `notify:false` at once.  — src: enableNotify@1740-1744
- [ ] **SET-24 [P1]** The "Remind me before" segment offers "2 min", "5 min" and "10 min", stored as the strings `"2"`, `"5"` and `"10"` (default `"5"`). The description reads "How early to alert you." It can be changed even while reminders are off.  — src: markup@848-851
- [ ] **SET-25 [P0]** With notify on and permission granted, every tick (on any page) checks today's non-passing segments. When `start - lead <= now < start` (LA time) and the segment hasn't fired, a native notification is shown. The title is "<custom name or period label> in <lead> min" and the body is "Starts <fmtTime(start)>", plus " · <room>" when set (the teacher is not included). Every non-passing block fires, including Lunch, Break, Advisory, Assembly and finals. Passing periods never fire, and P0 fires only with showP0. Notifications need an open tab; there is no push.  — src: checkNotifications@1747-1757
- [ ] **SET-26 [P1]** Each segment fires at most once per page session. The dedupe key is `"MM/DD/YYYY|PERIOD_KEY"` in the in-memory `notifiedKeys` Set, which is not persisted. If permission is revoked later, the checks stop silently and the switch still shows on.  — src: notifiedKeys@1737, checkNotifications@1748-1755

### My classes
- [ ] **SET-27 [P0]** The description reads "Add your class name, room, and teacher for each period. Leave blank to reset." There is one row per period, Period 1–6, with Period 0 first when showP0 is on. The grid has 2 columns, dropping to 1 at 520px or narrower. Each row has a "Period N" label, a "Class name" input, and side-by-side "Room" and "Teacher" inputs, all pre-filled from storage.  — src: renderClasses@1538-1546, CSS@431-432
- [ ] **SET-28 [P0]** Typing a class name saves on every keystroke, trimmed, to `spartan.names[PERIOD_k]`. An empty or whitespace-only name deletes the key, and the default label returns. Home and Calendar re-render live.  — src: nameI.oninput@1540, nameOf@993
- [ ] **SET-29 [P0]** Typing a room or teacher saves on every keystroke to `spartan.meta[PERIOD_k] = {room?, teacher?}`, trimmed, with empty fields left out. When both are empty the entry is deleted. Each edit clears the render key.  — src: saveMeta@1544
- [ ] **SET-30 [P0]** Custom names replace "Period N" everywhere: the Home headline, rail and facts, Calendar Day detail, notifications, Ask and the briefing. Room and teacher show as "Room · Teacher", or either one alone. Names are HTML-escaped, so `<b>x</b>` shows literally.  — src: nameOf@993, roomLine@994, escapeHTML@997
- [ ] **SET-31 [P1]** Turning P0 off hides its row but keeps its stored name and meta.  — src: renderClasses@1538

### Share
- [ ] **SET-32 [P1]** The description reads "Send your classes + settings to a friend — opening the link sets up their app instantly." There is a "Copy share link" button and a hidden read-only input with the placeholder "Your link will appear here".  — src: markup@860-865
- [ ] **SET-33 [P0]** The click builds `origin + pathname + "?import=" + btoa(unescape(encodeURIComponent(JSON.stringify({s: settings, n: customNames, m: customMeta}))))`. The payload includes theme, nav, accent and notify. The input becomes visible, is filled with the link, then focused and fully selected.  — src: buildShareLink@1774, click handler@1808
- [ ] **SET-34 [P1]** If the clipboard write succeeds, the button reads "Copied" and reverts to "Copy share link" after 2200ms, with repeated clicks resetting the timer. If the write is rejected or there is no Clipboard API, it reads "Select the link above ↑". **v2.2:** the button label stays "Copy share link"; the result is a toast ("Share link copied", or "Couldn't copy. Select the link below and copy it." as an alert), and the link field below the button is labelled.  — src: click handler@1808

### Update log
- [ ] **SET-35 [P1]** The card reads "Update log", with the description "Everything that has changed, newest first." Its "View" button (`data-action="log-open"`) opens `#logModal`, whose header shows the eyebrow "Update log", the title "What's new" and an X close button.  — src: markup@874-880, @893-899, openLog@1726
- [ ] **SET-36 [P0]** The modal lists 5 releases, newest first: v1.4 (Oct 31 2026), v1.3 (Oct 30 2026), v1.2 (Aug 22 2026), v1.1 (Aug 19 2026), v1.0 (May 28 2026). Every title and item text carries over word for word, and the inline `<b>` markup keeps rendering.  — src: CHANGELOG@1655-1712
- [ ] **SET-37 [P1]** Each release is a native `<details>`/`<summary>`, and only the newest starts open. A summary shows a version pill (accent fill for the newest, grey for older), the title (one line, ellipsis), the date (hidden at 520px or narrower) and a chevron that turns 180° when open. The list is rebuilt on every open, so toggled sections reset.  — src: renderChangelog@1713-1725, openLog@1726, CSS@641-659
- [ ] **SET-38 [P1]** The modal closes with the X, a backdrop click (`e.target.id==="logModal"`) or Escape. The card is at most 580px wide. The list scrolls inside it (`max-height:min(82vh,780px)`, overscroll contained).  — src: click handler@1799, keydown@1812, CSS@639-640

### About and footer
- [ ] **SET-39 [P1]** The About card has 3 paragraphs:
  1. "**Spartan Go** is a student-built bell-schedule app for La Cañada, inspired by LCHS Go."
  2. "What's different: it **auto-syncs the school's live calendar**…install it like an app."
  3. a faint "Not an official school app. Schedule and events come from the LCUSD calendar feed."

  The footer reads "Made by a student · inspired by LCHS Go", centred and small.  — src: markup@867-882

---

## API: server routes (server contract)

### Platform config
- [ ] **API-01 [P0]** A GET to `/api/calendar` carries `Cache-Control: public, max-age=1800`, set by the route itself (the `_headers` file only reaches static files).  — src: NT@10-13, calendar.js@257

### calendar.js: request and fetch
- [ ] **API-02 [P0]** `GET ?id=<n>` accepts `0` District, `1` LCE, `2` LCHS 7/8, `3` LCHS 9-12, `4` PCR and `5` PCY. A missing or unknown id falls back to `2`, and `meta.id` is then `"2"`.  — src: ALLOWED@20, handler@211
- [ ] **API-03 [P0]** The server fetches `https://www.lcusd.net/apps/events/ical/?id=<id>` with `User-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36` and `Accept: text/calendar, text/plain, */*`.  — src: FEED_BASE@19, fetchFeed@198-207
- [ ] **API-04 [P0]** A non-2xx feed response returns 502 with empty `events`, `overrides` and `notes`, and `meta.error` set to `"HTTP <status>"`. A thrown error returns 502 with `meta.error` set to the exception message.  — src: fetchFeed@205, handler@254-256

### calendar.js: response
- [ ] **API-05 [P0]** The body is `{events, overrides, notes, meta:{id, calendar, error, ai, aiResolved, aiProvider, generated}}`. `calendar` is the ALLOWED name ("LCHS 9-12"), `error` is null on success, and `generated` is an ISO timestamp. The status is 200 when nothing threw and 502 otherwise. The headers are `Content-Type: application/json`, `Access-Control-Allow-Origin: *` and `Cache-Control: public, max-age=1800`.  — src: handler@256-258
- [ ] **API-06 [P0]** `events` is `{"MM/DD/YYYY": [{t, time?, loc?, url?}]}`, zero-padded, with empty optional fields left out. `overrides` is `{"MM/DD/YYYY": "MINIMUM"|"ASSEMBLY"|"FINALS"|"BLOCK_ODD"|"BLOCK_EVEN"|"NONE"}`; `REGULAR` is never emitted. `notes` is `{"MM/DD/YYYY": "Early release 1:05 PM"|"Dismissal 1:05 PM"}`.  — src: key@155, handler@245-251
- [ ] **API-07 [P2]** `meta.ai` is true whenever the LLM pass was attempted. `meta.aiResolved` counts the non-NONE types the LLM assigned, REGULAR included. `meta.aiProvider` is `"<providerId>:<model>"` or null.  — src: handler@230-237

### calendar.js: iCal parsing
- [ ] **API-08 [P0]** Folded lines (CRLF or LF followed by a space or tab) are unfolded. VEVENTs without SUMMARY or DTSTART are dropped. Property names are matched case-insensitively, and `;` parameters are ignored (for example `DTSTART;VALUE=DATE:`).  — src: unfold@153, parseICS@175-183
- [ ] **API-09 [P1]** SUMMARY and LOCATION are unescaped (`\n` becomes a space, `\,` → `,`, `\;` → `;`, `\\` → `\`) and trimmed. A non-empty LOCATION becomes `loc`, and URL becomes `url` (trimmed).  — src: unesc@156, parseICS@180-181
- [ ] **API-10 [P1]** A DTSTART with a time gives `time` in 12-hour form with no timezone conversion: `T150000` → "3 PM", `T153000` → "3:30 PM", `T000000` → "12 AM", `T120000` → "12 PM".  — src: fmt12@157, parseICS@177
- [ ] **API-11 [P0]** A date-only DTEND (`VALUE=DATE` or a bare 8 digits) is exclusive, so the last day is DTEND − 1. A timed DTEND (for example `T235959`) is inclusive. With no DTEND, a `DURATION` of more than 1 day (`P#W#D`) makes the last day start + days − 1. A 0- or 1-day duration, or an hours-only one, covers only the start day. A last day before the start collapses to the start day.  — src: parseICS@178-189
- [ ] **API-12 [P0]** A multi-day event appears on every day from start to last day inclusive, capped at 370 days, and its override and note apply to each of those days. Within a day, a duplicate title is not added again.  — src: eachDay@160-164, add@214, handler@243-252

### calendar.js: deterministic classification (order matters)
- [ ] **API-13 [P0]** First, a literal `\,` in the title is turned into `,`. Then NO_SCHOOL `/\b(no school|no classes|no students|not in session|non-?student day|school closed|campus closed|day off)\b/i` gives `NONE` (high) and beats every other rule. BREAK_DAY `/\b(winter|spring|fall|summer|thanksgiving)\s+break\b/i` also gives `NONE` (high). "Holiday" alone never cancels school, so "Holiday Choral Concert" gets no override.  — src: NO_SCHOOL@40, BREAK_DAY@41, ruleClassify@48-50
- [ ] **API-14 [P0]** `\bminimum day\b` gives `MINIMUM` (high). `\bno block\b` or `\bregular schedule\b` gives `REGULAR` (high), so no override is emitted.  — src: ruleClassify@51-52
- [ ] **API-15 [P0]** For a title containing `\bblock\b`, the set of digits 1–6 anywhere in the title is checked: {1,3,5} gives `BLOCK_ODD` and {2,4,6} gives `BLOCK_EVEN` (high). Order and repeats don't matter, so "Block Day 3,1,5" counts. Digits 0 and 7–9 are ignored. Any other set gets no block type.  — src: digitsIn@43, sameSet@44, ruleClassify@55-59
- [ ] **API-16 [P0]** `\bassembly schedule\b` gives `ASSEMBLY` (high). A bare `\bassembly\b`, `\bfinals?\b`/`\bfinal exam\b`, or `\bschedule\b`/`\bearly release\b`/`\bearly dismissal\b` gives type null with confidence "ask" and goes to the seed table, then the LLM. Every other title gets "none": it never reaches the LLM and never produces an override.  — src: ruleClassify@60-69, handler@226
- [ ] **API-17 [P0]** Only the deterministic rules may produce `NONE`. A NONE from the LLM is discarded.  — src: handler@235-236

### calendar.js: SEED_CLASSIFICATIONS
- [ ] **API-18 [P0]** "Ask" titles are first looked up exactly (case- and whitespace-sensitive) in the seed table. A seeded title never reaches the LLM, and every seeded title classifies correctly with no LLM key configured.  — src: handler@224-226, comment@81-83
- [ ] **API-19 [P0]** These titles map to **FINALS**: "1st Semester, 7-12 Final Exam Week Schedule | Early Release 1:05pm", "2nd Semester, 7-12 Final Exam Schedule | Early Release 1:05pm", "Final Exam (Periods 1 & 6)", "Final Exam (Periods 1&6)", "Final Exam (Periods 2 & 5)", "Final Exam (Periods 2&5)", "Final Exam (Periods 3 & 4)", "Final Exam (Periods 3&4)", "Finals (1,6)", "Finals (2,5)", "Finals (3,4)", "Finals Week (school ends at 1:03 PM)", "Senior Finals".  — src: SEED_CLASSIFICATIONS@84-98
- [ ] **API-20 [P0]** These titles map to **ASSEMBLY**: "Homecoming Assembly", "Welcome Back Assembly", "7/8 Musical - Matilda - Assembly", "Senior  Salute Assembly" (two spaces), "Senior Salute Assembly", "Spring Sports Assembly", "Winter Assembly", "Winter Sports Assembly", "Spring Assembly".  — src: SEED_CLASSIFICATIONS@97-106

### calendar.js: LLM classification
- [ ] **API-21 [P1]** The LLM pass runs only when askList is non-empty and `llmConfig()` finds a candidate. All leftover titles go into one batched prompt (verbatim text at llmClassify@117-130), with numbered titles and a JSON-only reply such as `{"1":"ASSEMBLY","2":"REGULAR"}`.  — src: handler@230-232, llmClassify@117-130
- [ ] **API-22 [P1]** The call uses callModel with `expectJson:true`, system prompt "You output JSON only. No prose.", temperature 0 and max_tokens 900. Reply keys are 1-based indexes. Values are uppercased and trimmed, and only VALID_TYPES are kept. The first candidate with at least one valid mapping wins; unparseable JSON moves on to the next candidate. Candidates are tried one after another, starting at a random offset (see BUG-API-01).  — src: llmClassify@134-148, callModel@107-113

### calendar.js: overrides and notes
- [ ] **API-23 [P0]** A day's override comes from the first classified event on that day, in feed order, and later events never replace it. REGULAR never sets an override.  — src: handler@250
- [ ] **API-24 [P1]** Note pattern 1, verbatim: `/(?:early release|early dismissal|dismissal|school ends at|ends at)\s*:?\s*(\d{1,2}:\d{2})\s*([ap])\.?m\.?/i` gives "Early release H:MM AM|PM" ("Early Release 1:05pm" → "Early release 1:05 PM"). When it fails, pattern 2 `/\((\d{1,2}:\d{2})\s*([ap])\.?m\.?\)/i` gives "Dismissal H:MM AM|PM". Notes are extracted from every title whatever its type, and the first note on a day wins.  — src: extractNote@74-77, handler@242,251

### summary.js
- [ ] **API-25 [P0]** `POST /api/summary` accepts `{dayName, date, scheduleType, periods[], note, todayEvents[], upcoming[], nextDayOff, lastDay, weekAhead[]}`, all optional. A body that isn't valid JSON is treated as `{}`. With no body, query parameters are used.  — src: handler@43-48, buildPrompt@23
- [ ] **API-26 [P1]** The prompt lines are emitted in this order, each only when its field is truthy or non-empty:
  - "Today is <dayName> <date>." (always, trimmed)
  - "Schedule: X."
  - "Periods today: a; b."
  - "Note: X."
  - "Events today: a; b."
  - "Coming up: a; b."
  - "Next day with no school: X."
  - "Last day of school: X."
  - "This week: a; b."

  The prompt ends with the verbatim instruction block at buildPrompt@35-40 ("Write the briefing now. … with its date."). The SYSTEM prompt is verbatim at @16-21.  — src: buildPrompt@24-40, SYSTEM@16-21
- [ ] **API-27 [P1]** The function calls `chat` with `maxTokens: 600`, batch 3 and a 9s timeout per call. A reply is accepted when, after stripping outer `"`, `'`, backticks and whitespace, it has 25–110 words and ends in `.`, `!` or `?`. The accepted text has outer quotes and backticks stripped and newline runs collapsed to one space.  — src: handler@54-62
- [ ] **API-28 [P0]** The response is `{summary, provider, error, generated}`: 200 when summary is non-null, otherwise 503 with `error:"no provider available"` or the exception message. The headers are Content-Type JSON, ACAO `*`, `Access-Control-Allow-Headers: Content-Type` and `Cache-Control: public, max-age=3600` (see BUG-API-07).  — src: handler@64-78

### ask.js
- [ ] **API-29 [P0]** `POST /api/ask` takes `{question, facts}`, falling back to query parameters when there is no body. The question is trimmed and cut to 400 characters, and facts to 20000. An empty or missing question, or an unparseable body, returns 400 `{answer:null, error:"no question"}` with only Content-Type and ACAO `*` headers.  — src: handler@42-53
- [ ] **API-30 [P1]** The prompt, verbatim: "FACTS (authoritative, complete):\n<facts>\n\nQUESTION: <question>\n\nAnswer using only the facts above." The SYSTEM prompt is verbatim at @18-26. The call uses `maxTokens: 700`.  — src: buildPrompt@28-36, SYSTEM@18-26, handler@68
- [ ] **API-31 [P1]** A reply is accepted when, after stripping outer quotes, it has 3–120 words and ends in `[.!?]`. It is rejected if, with the final punctuation removed, it matches `/\b(is on|are|at|from|until|by|the)\s*\d*$/i`. An accepted answer has quotes stripped and newlines collapsed.  — src: ok@60-65, handler@70
- [ ] **API-32 [P0]** The response is `{answer, provider, error}`: 200 with an answer, otherwise 503. The headers are Content-Type JSON, ACAO `*`, `Access-Control-Allow-Headers: Content-Type` and `Cache-Control: no-store`.  — src: handler@77-86

### _llm.js: providers and keys
- [ ] **API-33 [P0]** The free chain is fixed: GLM, then Gemini. Its candidates are `glm-4.5-flash`, `glm-4.7-flash`, `gemini-flash-lite-latest`, `gemini-2.5-flash`, `gemini-3.1-flash-lite` and `gemini-3-flash-preview`.
  - GLM keys: `ZHIPU_API_KEY`, `GLM_API_KEY`, `LLM_API_KEY`; base URL `https://api.z.ai/api/paas/v4`
  - Gemini keys: `GOOGLE_API_KEY`, `GEMINI_API_KEY`; base URL `https://generativelanguage.googleapis.com/v1beta/openai`

  A provider with a missing or blank key is skipped.  — src: PROVIDERS@21-43, llmCandidates@93-94
- [ ] **API-34 [P1]** Paid providers are appended only when `LLM_ALLOW_PAID` matches `/^(1|true|yes)$/i`:
  - mimo: key `XIAOMI_API_KEY`, `https://api.xiaomimimo.com/v1`, models `mimo-v2.5-pro-ultraspeed`, `mimo-v2.5`
  - kimi: key `MOONSHOT_API_KEY` or `KIMI_API_KEY`, `https://api.moonshot.ai/v1`, models `kimi-k2.6`, `kimi-k2.5`
  - qwen: key `DASHSCOPE_API_KEY` or `QWEN_API_KEY`, `https://dashscope-intl.aliyuncs.com/compatible-mode/v1`, models `qwen3.7-flash`, `qwen-flash`

  — src: PAID_PROVIDERS@56-66, llmCandidates@90-91
- [ ] **API-35 [P1]** When `LLM_API_KEY` and `LLM_BASE_URL` are both set, each comma-separated model in `LLM_MODEL` (trimmed, blanks dropped) becomes a `custom` candidate placed before all built-in providers, and one trailing `/` is stripped from the base URL. The per-provider override `<ID>_BASE_URL` (`GLM_BASE_URL`, `GEMINI_BASE_URL`, `MIMO_BASE_URL`, `KIMI_BASE_URL`, `QWEN_BASE_URL`) is exact uppercase only, with one trailing slash stripped.  — src: llmCandidates@84-97
- [ ] **API-36 [P1]** envKey first tries each name as an exact, case-sensitive match, in list order, then does a case-insensitive pass. Values are trimmed, and whitespace-only counts as missing, so `google_api_key` still works. `llmConfig()` returns the first candidate, or null.  — src: envKey@68-79, llmConfig@103

### _llm.js: callModel, chat
- [ ] **API-37 [P0]** callModel POSTs to `<base>/chat/completions` with `Authorization: Bearer <key>` and `{model, temperature:0, max_tokens: o.maxTokens||900, messages:[system (o.system||"You output JSON only. No prose."), user]}`. A model matching `/^glm-5/i` gets `thinking:{type:"enabled"}` and `reasoning_effort:"low"`. Any other `/^glm/i` model, custom providers included, gets `thinking:{type:"disabled"}`.  — src: callModel@107-129
- [ ] **API-38 [P0]** callModel aborts after `o.timeoutMs` (default 9000; no caller passes one). A non-2xx response, timeout or exception returns null. Only `choices[0].message.content` is read. Reasoning tags (`<thought|think|thinking>`) are stripped in three steps: closed blocks, then an unclosed tag and everything after it, then stray tags. A reply that is blank afterwards returns null. With `expectJson`, the greedy first-`{`-to-last-`}` match is returned, or null.  — src: callModel@122-141
- [ ] **API-39 [P0]** `chat` walks candidates in fixed order, in batches of `o.batch` (default 3). Within a batch, the fastest valid reply wins and the losers are not aborted. If a batch yields nothing, the next batch runs. `o.validate(text)` returning false counts as a failure. The result is `{text, provider:"<id>:<model>"}` or null. firstSuccess resolves null for an empty list, or when every promise is falsy or rejects.  — src: chat@168-188, firstSuccess@149-162
- [ ] **API-40 [P2]** The exports used by local tests are kept: from _llm.js, PROVIDERS, PAID_PROVIDERS, envKey, llmCandidates, llmConfig, callModel and chat. From calendar.js, parseICS, detectType, ruleClassify, extractNote, llmClassify, llmConfig and SEED_CLASSIFICATIONS. buildPrompt from both summary.js and ask.js.  — src: _llm.js@191, calendar.js@263-269, summary.js@82, ask.js@89
- [ ] **API-41 [P0]** The env vars are still read: `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`, `LLM_ALLOW_PAID`, `<PROVIDER>_BASE_URL`, and all the provider key names above.  — src: _llm.js@68-100

---

## LEGACY BUGS — do not port as-is

Each item needs a recorded decision before sign-off: fix, keep, or drop.

### Home
- [ ] **BUG-HOME-01 [P2]** The headline's `in` class has no CSS rule (only `.brief-text.in` exists), so the intended entrance animation never plays. Add it, or confirm with the owner that it should be dropped.  — src: renderNow@1371, CSS@632
- [ ] **BUG-HOME-02 [P2]** The day bar is rebuilt with innerHTML every second, so the now-marker is a new element on each tick. Its `transition:left 1s linear` never runs, and the marker jumps instead of sliding.  — src: paintRail@1239, CSS@475
- [ ] **BUG-HOME-03 [P1]** The fast path does not refresh the fact row, so NEXT's "in 3:12" stays frozen until the next period or state change.  — src: renderNow@1357-1360, renderFacts@1314
- [ ] **BUG-HOME-04 [P1]** The greeting is recalculated only on a full render. After dismissal it reads "Good afternoon" all evening, and it can read "Good morning" past noon in the middle of a period.  — src: renderNow@1369
- [ ] **BUG-HOME-05 [P1]** "N periods" counts Break, Lunch and Advisory, so a Regular day without P0 reads "8 periods". This affects OUT AT, the day-after cell, the Stage meta and the rail subtitle.  — src: renderFacts@1320/1328, renderNow@1379, renderDayRail@1252
- [ ] **BUG-HOME-06 [P1]** The long countdown assumes 1440-minute days, so it is off by 1 hour across a DST change (for example a weekend over the November fall-back).  — src: stageModel@1188-1189
- [ ] **BUG-HOME-07 [P1]** During a multi-day break, NEXT DAY OFF names the next weekday of the same break ("Winter Break · tomorrow"). The same `nextDayOff` result feeds Ask, askFacts and the briefing.  — src: nextDayOff@1482
- [ ] **BUG-HOME-08 [P1]** The day-off name comes from the first event title on that date, even an unrelated event (for example a game on a holiday).  — src: nextDayOff@1482
- [ ] **BUG-HOME-09 [P1]** On a weekend, NEXT is the next day's first block, and OUT AT reads "on Tomorrow" ("on" + relative name).  — src: renderFacts@1322
- [ ] **BUG-HOME-10 [P1]** `scrollIntoView({block:"center"})` on the current rail row also scrolls the page. At 1080px or narrower the page jumps to the rail at load and at every period change, even while the user is reading the briefing or typing in Ask.  — src: renderDayRail@1273
- [ ] **BUG-HOME-11 [P2]** (Dead code) `--facts-n` is set on the fact row, but no CSS reads it.  — src: renderFacts@1350
- [ ] **BUG-HOME-12 [P1]** (Quirk; confirm with the owner) After dismissal on a school day, the big clock is empty (no countdown to the next school day) and NEXT is missing. The no-school path shows both.  — src: stageModel@1194, renderFacts@1311-1319
- [ ] **BUG-HOME-13 [P2]** (Quirk) A school-day countdown of 1 hour or more before the first bell (for example at 00:30) reads "7:59:xx", which looks like a time of day rather than a duration.  — src: clockParts@1205
- [ ] **BUG-HOME-14 [P2]** (Quirk) Coming up and the week strip refresh only on a full render, so "Today", "Tomorrow" and "in N days" can go stale until the key changes.  — src: renderNow@1383-1384

### AI
- [ ] **BUG-AI-01 [P1]** Nothing ever calls `loadBrief(false)`; every caller forces. The per-day cache is written but never read, so the LLM is called on every app open, against summary.js's "about once per student per day" comment. Decide whether boot should use a non-forced load.  — src: syncCalendar@1771, click handler@1808, loadBrief@1629, summary.js comment@9-10
- [ ] **BUG-AI-02 [P0]** The briefing loads only after a successful calendar sync. If sync fails, or the page runs from `file://`, the card shows the pulsing skeleton forever, with no localBrief and no AI call.  — src: syncCalendar@1761-1773
- [ ] **BUG-AI-03 [P1]** Because every load is forced, the first paint keeps the skeleton until the network answers. The "never empty" localBrief-first path never runs.  — src: loadBrief@1631-1634
- [ ] **BUG-AI-04 [P1]** Changing the lunch slot or P0 re-renders the Stage but not the briefing, so its times can be stale. Only a grade change triggers a sync and briefing reload.  — src: setSetting@1793
- [ ] **BUG-AI-05 [P1]** The briefing never reloads at midnight. A tab left open shows yesterday's briefing.  — src: setInterval@1842
- [ ] **BUG-AI-06 [P1]** There is no guard for requests in flight. Clicking refresh twice, or a sync landing during a refresh, runs parallel requests: the first to finish clears the spinner, and the last to finish wins. In Ask, a slow earlier AI answer can overwrite a later instant answer.  — src: loadBrief@1624, askSubmit@1113
- [ ] **BUG-AI-07 [P2]** (Dead) The `renderBrief` `src` caption (`.brief-src`) and the cached `s` field are always "", so the briefing never says whether it came from the AI or the local fallback. The `.ask-answer .src` CSS is also dead.  — src: renderBrief@1620, loadBrief@1643-1649, CSS@553
- [ ] **BUG-AI-08 [P2]** The 700ms flash ring is replaced at once by `.ask-field:focus-within` (same specificity, declared later) when focus lands at 160ms. Both rings use a hard-coded `rgba(0,113,227,…)` that ignores the accent setting.  — src: CSS@530, 538, focusAsk@1788
- [ ] **BUG-AI-09 [P1]** Local answers ignore date words. "When does school start tomorrow?", "Is there lunch on Friday?" and "what's next on Monday" all get today's answer.  — src: askLocal@1006-1035
- [ ] **BUG-AI-10 [P1]** On a no-school day, "next class" answers "Nothing left today — school ends at 12:00 AM." (dayEnd is 0).  — src: askLocal@1011
- [ ] **BUG-AI-11 [P1]** Lunch sub-intents use raw substring matching: "end" matches "weekend" and "attend", "over" matches "overview", and "when" overrides everything except end words.  — src: askLocal@1019-1020
- [ ] **BUG-AI-12 [P2]** "Right now" outside a class reads awkwardly: "School starts in — Period 1.", "Passing to — Chemistry."  — src: askLocal@1024
- [ ] **BUG-AI-13 [P2]** The next-class countdown "in 12:30" is m:ss with no units and is not updated after it is shown.  — src: askLocal@1013
- [ ] **BUG-AI-14 [P1]** askChips uses `Object.keys(customNames)` without filtering empty values. A first stored name of "" gives "Do I have  tomorrow?". "First" means key insertion order, not period order.  — src: askChips@1044-1045
- [ ] **BUG-AI-15 [P1]** The fact sheet says a class "only meets on a day if it is listed under Classes that meet", but those lists exist only for days 0–7. For days 8–20 the model is told no class meets.  — src: askFacts@1093, 1099
- [ ] **BUG-AI-16 [P1]** On Saturday or Sunday, briefContext `weekAhead` uses the Monday that just passed, so the weekend briefing describes the past week.  — src: briefContext@1583
- [ ] **BUG-AI-17 [P2]** localBrief and briefContext use the raw day-off name ("Next day off: No School - Teacher Workday in 4 days."), while askLocal and askFacts clean it with holidayLabel. On a no-school day localBrief can also read "No school today — no school."  — src: localBrief@1605/1614, briefContext@1594
- [ ] **BUG-AI-18 [P2]** Every unanswered question gets "Try the Calendar tab for that date.", even when it has nothing to do with a date.  — src: askSubmit@1128, 1131
- [ ] **BUG-AI-19 [P2]** Enter submits during IME composition (there is no `e.isComposing` check).  — src: keydown@1813
- [ ] **BUG-AI-20 [P2]** "/" runs focusAsk while the event or changelog modal is open, scrolling and focusing the field behind the modal.  — src: keydown@1816
- [ ] **BUG-AI-21 [P2]** The answer box animates only on the first unhide. Later answers swap text with no animation.  — src: askSubmit@1117, CSS@552
- [ ] **BUG-AI-22 [P2]** Changelog v1.2 says the Ask button is "in the corner", but it is centred at the bottom. (The changelog text must still carry over word for word; flag it to the owner.)  — src: CHANGELOG@1671, CSS@511

### Calendar
- [ ] **BUG-CAL-01 [P1]** Prev, Next, and Today (when not on the current month) set `calSelected=null` but don't redraw Day detail. The right card keeps showing a day from another month with nothing selected.  — src: click handler@1808, renderCalendar@1423
- [ ] **BUG-CAL-02 [P0]** Day detail isn't redrawn after a sync or a settings change once a day is selected. After a live override arrives (for example today becomes Minimum), the cell updates but the pill, bar and periods show the old schedule. The same happens after changing h24, P0 or class names.  — src: renderCalendar@1423, rerenderAll@1792, showPage@1791
- [ ] **BUG-CAL-03 [P2]** On first open, `calSelected` is set after the cells are drawn, so today has the today ring but not the selected ring or shadow until the next redraw.  — src: renderCalendar@1410 vs 1423
- [ ] **BUG-CAL-04 [P1]** Clicking a week-strip day does not change `calOffset`. When the day is in another month, or the user had browsed away, the grid shows the wrong month while Day detail shows the clicked day, and no cell is highlighted.  — src: click handler@1802-1804, renderCalendar@1390
- [ ] **BUG-CAL-05 [P0]** A failed sync, including a failed Update click, wipes good `liveEvents`, `liveOverrides` and `liveNotes`. It also skips `rerenderAll`, so stale live data stays on screen until the next redraw, then vanishes. Live data is never persisted, so offline use gets hard-coded overrides only.  — src: syncCalendar@1772
- [ ] **BUG-CAL-06 [P1]** "Updated" shows even when the CDN served a response up to 30 minutes old. `cache:"no-store"` only bypasses the browser cache.  — src: refreshCalendarData@1778, NT@13
- [ ] **BUG-CAL-07 [P1]** The status pill only reports success. There is no failure, offline or "last synced" state, so a user can't tell built-in data from live data.  — src: syncCalendar@1772
- [ ] **BUG-CAL-08 [P2]** At 520px or narrower, cell left padding drops to 5px but the spine stays at `left:5px`, so the number can overlap the spine (check visually). The `.clabel` font-size override in that rule does nothing.  — src: CSS@344/348/373-377
- [ ] **BUG-CAL-09 [P2]** The Events stat dot is a hard-coded `#ffb300`, while Day detail bullets use `--warning` (#ff9500). The two don't match, and the raw hex breaks the token-only rule.  — src: renderCalStats@1462, CSS@394
- [ ] **BUG-CAL-10 [P2]** (Dead) `.ev-row .ev-date.is-today` exists in the CSS, but nothing applies `is-today`.  — src: CSS@279, renderMonthEvents@1478
- [ ] **BUG-CAL-11 [P2]** A weekend day overridden to school gets a spine but no label, and is left out of the school-day, off-usual and early counts.  — src: renderCalendar@1403-1405/1412
- [ ] **BUG-CAL-12 [P2]** "Out early" is relative to the month, so a month where every school day ends early counts 0.  — src: renderCalendar@1420
- [ ] **BUG-CAL-13 [P2]** Months past the bundled data (after summer 2027) show a normal Regular/Block week all year round, summer included.  — src: scheduleTypeFor@985
- [ ] **BUG-CAL-14 [P1]** (Stale data) EVENTS_FALLBACK holds only May/June 2026 dates, which are past. Without a live sync, Coming up is hidden and SUMMER never appears for 2026–27.  — src: EVENTS_FALLBACK@953, lastDayOfSchool@1483
- [ ] **BUG-CAL-15 [P2]** Capitalisation is inconsistent: cells say "No school", while the legend and pill say "No School".  — src: CELL_LABELS@1428, SCHEDULE_LABELS@954
- [ ] **BUG-CAL-16 [P1]** Modal accessibility gaps: no `role="dialog"` or `aria-modal`, no focus move or trap, no focus return to the opener, and no scroll lock. Day cells and Events-list rows have no keyboard access.  — src: markup@892, renderCalendar@1409, renderMonthEvents@1478
- [ ] **BUG-CAL-17 [P2]** `liveNotes` (for example "Early release 1:05 PM") are never shown in Day detail or the modal.  — src: syncCalendar@1768, briefContext@1590

### Settings and platform
- [ ] **BUG-SET-01 [P0]** Share links containing `+` break on import. The base64 is put in the URL without encoding, `URLSearchParams.get` turns `+` into a space, and the import fails silently. The port should emit URL-safe links and, for old links, turn spaces back into `+` before decoding.  — src: buildShareLink@1774, boot@1827
- [ ] **BUG-SET-02 [P1]** A malformed `?import` shares a try block with the `?calendar`/`?settings` check, so it also cancels the deep link.  — src: boot@1824-1834
- [ ] **BUG-SET-03 [P1]** Changing Lunch, Grade or 24h while on Settings doesn't refresh the "Your lunch on a regular day…" text. It updates only when Settings is reopened.  — src: setSetting@1793 vs renderSettings@1529-1532
- [ ] **BUG-SET-04 [P2]** The sidebar Calendar link uses `data-icon="grid"`, but `icon()` has no `grid` glyph, so an empty SVG renders. `calendar` was probably intended.  — src: markup@691, icon@1553-1567
- [ ] **BUG-SET-05 [P1]** The CSS dark token `--accent:#3D9BFF` (and its variants) is overridden by the inline `--accent`, so dark mode with blue uses `#0071e3`. Blue is missing from ACCENTS_DARK.  — src: CSS@124, applyTheme@1733, ACCENTS_DARK@961
- [ ] **BUG-SET-06 [P1]** These accent-derived tokens stay blue whatever accent is chosen: `--accent-hover`, `--accent-soft`, `--accent-fill`, `--accent-on-tint`, `--tint-accent`, `--focus-ring`, and the hard-coded `rgba(0,113,227,…)` focus and flash rings.  — src: CSS@36-41,112,530,538
- [ ] **BUG-SET-07 [P2]** The head script doesn't set the accent, so a non-blue accent flashes blue on load. The theme-color meta starts as `#ffffff` even in dark mode.  — src: head script@12-17, meta@7
- [ ] **BUG-SET-08 [P1]** The notification title always says "in <lead> min", even when it fires late in the window (a tab opened 1 minute before class says "in 5 min").  — src: checkNotifications@1754
- [ ] **BUG-SET-09 [P1]** `notifiedKeys` lives in memory, so a reload inside the lead window repeats the notification. The Set is never pruned, and changing notifyMin after a notification fired never re-alerts.  — src: notifiedKeys@1737
- [ ] **BUG-SET-10 [P0]** `new Notification()` throws on Android Chrome (it needs `ServiceWorkerRegistration.showNotification`). The error is swallowed, so the switch stays on and no alerts ever show.  — src: notify@1738
- [ ] **BUG-SET-11 [P2]** On callback-only Safari, `Notification.requestPermission().then` throws, so the switch stays on without permission.  — src: enableNotify@1743
- [ ] **BUG-SET-12 [P2]** An imported link can carry `notify:true` with no permission, leaving reminders silently inactive.  — src: boot@1828
- [ ] **BUG-SET-13 [P2]** After a clipboard failure the Share button shows "Select the link above ↑" and never reverts.  — src: click handler@1808
- [ ] **BUG-SET-14 [P2]** On 7/8 assembly days, `PERIOD_2_OR_ASSEMBLY_7/8` segments never show the student's Period 2 name or room and never fire notifications with it.  — src: nameOf@993, @921
- [ ] **BUG-SET-15 [P2]** (Dead) `APP_VERSION = "1.4"` is never read.  — src: @1654
- [ ] **BUG-PLAT-01 [P2]** The 1s tick never pauses, on any page, even in hidden tabs.  — src: @1842
- [ ] **BUG-PLAT-02 [P2]** The manifest `theme_color`/`background_color` `#e5e5e7` is out of date, so the splash screen and title bar don't match the `#ffffff`/`#1c1c1e` grounds.  — src: MF@13-14
- [ ] **BUG-PLAT-03 [P1]** The service worker caches every same-origin GET response, including 404s and 500s, and stores each `?import=…` URL as a separate entry. Its header comment says "cache-first", which is wrong.  — src: SW@1, SW@24-28
- [ ] **BUG-PLAT-04 [P1]** The offline fallback serves `/index.html` for any failed same-origin request, including the manifest, icons and assets.  — src: SW@30
- [ ] **BUG-PLAT-05 [P1]** The `apple-touch-icon` is an SVG, which iOS doesn't support, so the home-screen icon is a page screenshot. There are no PNG 192/512 manifest icons.  — src: @11, MF@18-31
- [ ] **BUG-PLAT-06 [P2]** In side mode at 860px or narrower, the top blur band stays at 72px instead of 96px.  — src: CSS@216 vs @262-266

### Backend
- [ ] **BUG-API-01 [P0]** `llmClassify` starts at a random offset and walks candidates one after another, ignoring `chat`'s fixed order and batch racing. Six candidates at 9s each can take 54s, far past the old host's 10s function limit, and a timeout loses the whole calendar response, deterministic results included.  — src: calendar.js llmClassify@132-136
- [ ] **BUG-API-02 [P1]** `chat` can also outrun a 10s limit: if batch 1 times out at 9s, batch 2 starts with almost no time left.  — src: _llm.js chat@178-187
- [ ] **BUG-API-03 [P1]** `LLM_API_KEY` is also in GLM's key list, so a key meant for a custom endpoint is sent to api.z.ai, leaking it to a third party. Without `LLM_BASE_URL`, it is silently used as a GLM key.  — src: _llm.js PROVIDERS@26, llmCandidates@84
- [ ] **BUG-API-04 [P2]** When `LLM_BASE_URL` and `LLM_API_KEY` are set but `LLM_MODEL` is empty, no custom candidate is added, with no warning.  — src: _llm.js llmCandidates@86
- [ ] **BUG-API-05 [P2]** Stale comments: the "Excluded" note lists `gemini-flash-lite-latest`, which is in fact the first Gemini model, and a duplicate firstSuccess comment describes "a rotating offset".  — src: _llm.js@38,48,145-147
- [ ] **BUG-API-06 [P0]** Calendar 502 errors carry `Cache-Control: public, max-age=1800`, so a brief feed failure is edge-cached for 30 minutes.  — src: calendar.js@257, NT@13
- [ ] **BUG-API-07 [P1]** summary sets `Cache-Control: public, max-age=3600` on POST responses, 503s included. It has no effect, but if copied to a GET endpoint it could serve one student's briefing to another.  — src: summary.js@76
- [ ] **BUG-API-08 [P2]** The summary prompts contradict each other: SYSTEM says "two-or-three sentence", the user prompt says "Three or four sentences, 45-85 words", and the validator accepts 25–110 words.  — src: summary.js@17, @39, @57
- [ ] **BUG-API-09 [P2]** The summary GET/query-string path is broken: array fields arrive as strings, so `.join` throws and the response is 503.  — src: summary.js@47, buildPrompt@27
- [ ] **BUG-API-10 [P2]** An unparseable summary body still calls the LLM with an empty context ("Today is ."), wasting quota.  — src: summary.js@48
- [ ] **BUG-API-11 [P2]** None of the functions handle OPTIONS or send `Access-Control-Allow-Methods`, so a cross-origin JSON POST fails (ask answers the preflight with 400). It works today only because the client is same-origin.  — src: ask.js@47, summary.js handler
- [ ] **BUG-API-12 [P1]** The ask truncation regex rejects good endings ("...here they are.", "...ends at 3."), so those answers can fall through to the "couldn't reach" message.  — src: ask.js ok@65
- [ ] **BUG-API-13 [P0]** When events on one day classify differently, the first one wins, so a NONE ("No School") listed after an ASSEMBLY event on the same day is ignored.  — src: calendar.js handler@250
- [ ] **BUG-API-14 [P1]** `extractNote` matches generic "ends at" and "dismissal" in any title, so "Game ends at 5:00pm" becomes the note "Early release 5:00 PM", which reaches the briefing.  — src: calendar.js extractNote@74
- [ ] **BUG-API-15 [P1]** The block digit set includes digits from dates in the title, so "Block Day 1,3,5 – Jan 2" gives {1,2,3,5} and no override.  — src: calendar.js digitsIn@43, ruleClassify@56
- [ ] **BUG-API-16 [P1]** RRULE (recurring) events show only on their first date. DTSTART times ending in `Z` show raw UTC hours. A timed DTEND at `T000000` the next day adds an extra day.  — src: calendar.js parseICS@166-193
- [ ] **BUG-API-17 [P2]** `meta.ai` is true even when every candidate failed, and `aiResolved` counts REGULAR answers, which produce no override.  — src: calendar.js@231,236
- [ ] **BUG-API-18 [P2]** An invalid `?id` silently serves the 7/8 calendar instead of returning a 400.  — src: calendar.js@211
- [ ] **BUG-API-19 [P2]** (Dead) `ruleClassify` replaces `\,` after `unesc` has already removed it, and `detectType` is exported but never called in the handler.  — src: calendar.js@48,196

---

## STORAGE CONTRACT

The port **MUST** read and write exactly these localStorage keys, with these shapes, so existing users keep their classes and settings. There must be no renames, no namespacing changes, and no migration that drops unknown fields. All access must be SSR-safe: browser-only, and not during SvelteKit server render.

| Key | Exact shape | Written by | Notes |
|---|---|---|---|
| `spartan.settings` | `{grade:"highSchool"\|"middleSchool", showP0:boolean, h24:boolean, appearance:"light"\|"dark"\|"system", lunchSlot:"auto"\|"early"\|"late", nav:"top"\|"side", accent:"blue"\|"indigo"\|"purple"\|"teal"\|"green"\|"orange"\|"pink"\|"spartan", notify:boolean, notifyMin:"2"\|"5"\|"10"}` (notifyMin is a **string**) | setSetting@1793, enableNotify@1740-1744, `?import`@1831 | Defaults are `{grade:"highSchool", showP0:false, h24:false, appearance:"system", lunchSlot:"auto", nav:"top", accent:"blue", notify:false, notifyMin:"5"}` (DEFAULT_SETTINGS@965). On load it is merged over the defaults, so missing keys get defaults. Unknown or old keys are kept and written back. The `<head>` script also reads `appearance` and `nav` from it before first paint (@12-17). |
| `spartan.names` | `{PERIOD_0?..PERIOD_6?: string}` | name input oninput@1540, `?import` | Only non-empty trimmed names are present. An empty input deletes the key. `?import` replaces the whole object. |
| `spartan.meta` | `{[PERIOD_k]: {room?: string, teacher?: string}}` | saveMeta@1544, `?import` | Empty fields are left out. When both are empty the period entry is deleted. `?import` replaces the whole object. |
| `spartan.brief.<MM/DD/YYYY>.<grade>.<early\|late>` | `{t: string, s: ""}` | loadBrief@1646 | A per-day briefing cache. The lunch part is the resolved slot (activeLunchSlot), never "auto". After a successful fetch, every other `spartan.brief.*` key is deleted. Without force, a cache hit renders with no network call. |

Rules:
- **STORE-01 [P0]** Corrupt, non-object or unreadable values fall back silently to defaults or `{}`. A write that throws (private mode, quota) is swallowed, and the app keeps working.  — src: loadJSON@970, saveJSON@971
- **STORE-02 [P0]** A user with existing legacy data opens the ported app and sees the same grade, lunch, P0, 24h, theme, nav, accent, reminder settings, class names, rooms and teachers. No first-run reset, no onboarding overwrite.
- **STORE-03 [P0]** The share/import payload `{s: settings, n: names, m: meta}`, base64 of UTF-8 JSON, keeps the same field names so links made by the legacy app still work (PLAT-15, PLAT-16, BUG-SET-01).
- **STORE-04 [P1]** These are **not** persisted, and the port must not start relying on persisted copies without an owner decision: live calendar data (`liveEvents`, `liveOverrides`, `liveNotes`), `calOffset`, `calSelected`, and `notifiedKeys`.
- **STORE-05 [P1]** The service worker cache name is `spartan-go-v2`. A new name is fine, because activate deletes old caches. The worker URL must stay `/serviceWorker.js` (PLAT-27).
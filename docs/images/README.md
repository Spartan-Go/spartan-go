# Screenshots

Small pictures used by the README. Made on 2026-11-30, from made-up data only. Nothing in them belongs to a real student: no real class names, no teachers, no rooms, no wallpaper, no saved settings, no real calendar feed.

**Rules for any new picture here:** made-up data only; small (each file under 200 KB, so the repo stays light and the README loads fast); and never in `static/`, because a file in `static/` is served on the live site and kept by the service worker. These pictures are for GitHub only.

| File                   | Size in pixels | Bytes   | Shows                                                                                                                            |
| ---------------------- | -------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `home-phone-light.png` | 780 x 1744     | 127,005 | Home on a phone (390 x 872 CSS pixels at 2x), light theme: the countdown, today's periods as a bar, the week, the next-bell card |
| `home-phone-dark.png`  | 780 x 1744     | 129,453 | The same screen in the dark theme                                                                                                |
| `calendar-desktop.png` | 1440 x 1040    | 123,440 | The Calendar page on a laptop (1440 x 1040 at 1x), light theme: the November month grid, the day card and the events list        |

## The method

1. Build the app (`npm run build`) and serve the build with `npx vite preview --host 127.0.0.1` on a spare port. The build was made from the code of release 2.4.
2. Drive a real headless Google Chrome over the DevTools protocol. Every shot gets a brand-new browser context, so no cookies, storage or service worker from anywhere else are present. No packages are needed: the helper is about 50 lines of Node that opens the DevTools WebSocket. It is not kept in the repo; `scripts/clock-smoke.mjs` shows the same technique, including how to fix the clock.
3. **A fake school clock.** Before the page loads, the script replaces `Date` so that "now" is **Monday, 2026-11-16, 10:50 AM Pacific time**, and it catches the app's one-second timer so the clock never ticks. The screen is therefore frozen at "Period 3, 50 minutes left" and every shot of the same screen is identical. On that Monday the real bell table gives Period 3 from 10:44 to 11:40.
4. **Made-up class names**, saved in the page's own storage before it loads (key `spartan.names`), with no teachers or rooms:
   `PERIOD_1` English 10, `PERIOD_2` Geometry, `PERIOD_3` AP Biology, `PERIOD_4` US History, `PERIOD_5` Spanish 3, `PERIOD_6` Ceramics.
5. **Settings** saved before the page loads (key `spartan.settings`): `{"grade":"highSchool","nav":"top","accent":"blue","appearance":"light"}` (or `"dark"` for the dark shot). Wallpaper: none. The "What's new" card is kept closed by saving a newer version number (`spartan.seen` = `9.9`). No dialog or toast is open.
6. **The network.** Requests to `/api/*` are intercepted. Every one of them gets an empty `503`, so the Ask box, the briefing's online part and the usage counts all stay off, and nothing leaves the machine. The one exception is `/api/calendar`, which answers with this small invented feed (the same shape the real route returns):

   ```json
   {
     "events": {
       "11/03/2026": [{ "t": "Club Fair", "time": "12:15 PM", "loc": "Quad" }],
       "11/05/2026": ["Picture Retake Day"],
       "11/12/2026": [{ "t": "Band Concert", "time": "6:30 PM", "loc": "Auditorium" }],
       "11/16/2026": [{ "t": "Student Council Meeting", "time": "12:20 PM", "loc": "Library" }],
       "11/20/2026": [{ "t": "Fall Play", "time": "7:00 PM", "loc": "Theater" }]
     },
     "overrides": {},
     "notes": {}
   }
   ```

   Those five event titles are invented. That is also why the Calendar page shows the green "LIVE" badge: the made-up feed answered. The bell times, the Block and Regular day types, "No school" on Nov 11 and Fall Break (Nov 23 to 27) are not made up: they come from the app's own built-in schedule data, which follows the school's published bell schedule.
7. **The window.**
   - Phones: 390 x 872 CSS pixels, device pixel ratio 2, touch emulation on. The height is 872 on purpose: the floating Ask button and the soft fade at the bottom of every screen take the lowest 72 pixels, and at 872 they land in the gap between two cards instead of on top of any text.
   - Desktop: 1440 x 1040, device pixel ratio 1, mouse. The page is a little taller than 900 pixels, so 1040 is the smallest height at which nothing is cut off and the Ask button sits below the month card instead of over its footer. The events list is kept to five invented events for the same reason (a busy month shows eight and a "Show all" button).
8. Take the PNG with `Page.captureScreenshot` of the whole window. Scrollbars are hidden with Chrome's `--hide-scrollbars`.

## Size

The files are Chrome's own output, left as it wrote them (8-bit RGB, no extra metadata). A lossless re-encode (best row filter for every row, zlib level 9) found nothing smaller, so no tool was used to shrink them, and nothing lossy (color reduction) was applied. Each file is under 130 KB.

## Redoing them

Use the same steps. Change only the fixed date, the class names or the invented calendar above, never real ones. Keep these files out of `static/`: anything in `static/` is served on the live site and cached by the service worker. These pictures are only for the README.

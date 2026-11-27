# Spartan Go

A bell-schedule app for La Cañada High School, inspired by LCHS Go. It syncs
the school's live calendar so minimum days, assemblies and days off update
themselves, and it has a daily AI briefing and an Ask box.

Live: `https://<project-name>.pages.dev`, where the project name is `name` in `wrangler.jsonc` (it is `spartan-go`; the move
guide, `docs/moving-hosts.md`, has the full address). It goes live with the first deploy below. Until move day the app is
still served from its old address on Netlify, and then that address becomes a signpost to the new one (see "Moving to a new
address (the bridge)").

## Stack

- **SvelteKit 3 / Svelte 5** (runes), JavaScript with JSDoc types checked by `svelte-check`
- **Cloudflare Pages** via `@sveltejs/adapter-cloudflare`, pinned to the **8.x** line (9.x builds for Workers only):
  the pages are prerendered and served as static files, and `src/routes/api/*` run in the Pages Worker
  (`_worker.js`, on Cloudflare's `workerd` runtime). **Cloudflare D1** (a SQLite database) holds the optional usage
  counters (see "Privacy and stats"). Settings are in `wrangler.jsonc` and `_headers`
- **Vitest** for the schedule engine, **ESLint + Prettier** for style
- **Quicksand and Nunito**, the design system's two variable fonts, bundled with the app (see "Fonts")

## Run it

```bash
npm install
node dev-with-keys.js
npm run dev
```

What each line should print or do:

- `npm install`: Node 24 (the tests use node:sqlite, built into Node 22.13 and later)
- `node dev-with-keys.js`: Http://localhost:4180, with AI keys loaded
- `npm run dev`: Http://localhost:5173, without AI (local answers only)

| Script                     | What it does                                                                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`            | Type-checks every `.js` and `.svelte` file                                                                                                |
| `npm test`                 | Runs the engine tests                                                                                                                     |
| `npm run lint`             | Prettier + ESLint                                                                                                                         |
| `npm run build`            | Production build into `.svelte-kit/cloudflare/` (the folder that is uploaded)                                                             |
| `npm run cf:db:local`      | Makes the usage-counter table in the **local** D1 database (`.wrangler/state`, git-ignored). Never talks to Cloudflare                    |
| `npm run cf:dev`           | Builds, then serves the build in `workerd`, Cloudflare's own runtime, at http://localhost:8788, with a local D1 and your `.dev.vars`      |
| `npm run cf:check`         | Stops with a plain sentence if `wrangler.jsonc` is not ready to deploy (the database id is still the placeholder). Reads only             |
| `npm run cf:deploy`        | Checks `wrangler.jsonc`, builds, and uploads to Cloudflare Pages as the live (production) version. **You run this**, after "First deploy" |
| `npm run bridge:build`     | Builds the signpost site for the OLD address into `bridge-dist/` (not in git). Deploys nothing (see "Moving to a new address")            |
| `npm run bridge:e2e`       | Tests the move in a real Chrome: the old address (the signpost) and the new one (`vite preview`). Run `npm run build` first               |
| `npm run bridge:e2e:pages` | The same test with the new address on the Pages runtime itself (`wrangler pages dev`, local D1). No Cloudflare account is used            |

**Settings on this computer.** Copy `.dev.vars.example` to `.dev.vars` (git-ignored) and put made-up or your own values in it:
`npm run cf:dev` and `npm run dev` both read it (the Cloudflare adapter copies it into the server's environment; a variable
that is already set in your shell wins). `node dev-with-keys.js` loads your keys from `~/ai-server/start.sh` instead, the same
way as before. `npm run preview` (`vite preview`) does **not** read `.dev.vars`: give it variables on the command line.
`npm run cf:dev` is the closest to the real thing: the Worker really runs in `workerd`, the counters really go to a (local)
D1, and `/api/calendar` uses the real cache. `npm run dev` and `npm run preview` keep the counters in files under
`.stats-dev/` and use no cache, so they behave as they did before the move. The tests need no Cloudflare at all.

## Where things live

```
src/lib/schedule/   pure logic, no UI: bell tables (data.js), the day-type
                    engine, Home/Calendar/briefing models, and the offline
                    answer engine (answers.js). Tested.
src/lib/state/      shared $state: settings, live calendar (saved for offline),
                    clock, briefing, the Chrome on-device AI, the wallpaper
                    (wallpaper.svelte.js), the "What's new" card's saved
                    version (whatsnew.svelte.js), the anonymous usage counts (stats.svelte.js)
src/lib/ai/         the Ask prompt, answer validator and cleaner, shared by the
                    server and the on-device model
src/lib/components/ Stage, day rail, week strip, AI panel, modals, Toast, Wallpaper
                    (the fixed photo layer behind the app), WhatsNew (the
                    first-open card after a medium or large update)
src/lib/            glass-interact.js (press glass, vendored), toast.svelte.js (the toast state),
                    changelog.js (the update log and the card's text),
                    whatsnew.js (which update gets a card: pure, tested),
                    hero.js (the Home title's length tiers), callout.js (the bold lead clause of a Callout),
                    radio-group.js (arrow keys for segmented controls and swatches), focus-reveal.js (keyboard focus
                    scrolls a sideways row, the Ask chips, to show the whole chip), switch.svelte.js and
                    components/Switch.svelte (the Settings Switch), ai/model-label.js (the model named under an
                    Ask reply), schedule/daylabel.js (a day in words for a screen reader),
                    ds-tokens-v19.json (the design system's token values, a test fixture for chrome.spec.js)
src/lib/server/     server-only: iCal parsing, the free AI provider chain, and the usage counters
                    (stats.js: the rules, pure and tested; statsStore.js: the store interface and D1 on Cloudflare,
                    statsFileStore.js: files under .stats-dev/ everywhere else; statsService.js: what is written;
                    statsHttp.js; runtime.js: "am I in the Worker?"; d1Fake.js: a D1 stand-in for tests, real SQLite)
src/lib/            stats-shared.js (the ping schema and the name cleaning, shared by the phone and the
                    server), privacy.js (the plain-words text the Settings card, its dialog and
                    docs/privacy.md all use)
src/lib/            adminView.js (the owner's dashboard as pure functions: reads the summary, makes every figure and
                    the Impact sentences; tested), components/admin/ (its SVG chart and bar lists, no chart library)
src/routes/         Home, /calendar, /settings, /api/{calendar,summary,ask}, /api/stats/{config,ping,summary},
                    and /admin (the owner's dashboard, not linked from the app)
scripts/            seed-stats.mjs (fake usage counts for trying the dashboard: `npm run stats:seed`),
                    clock-smoke.mjs and layout-smoke.mjs (real-Chrome checks of the countdown and of the desktop layout,
                    against the production build: `CDP_PORT=9631 node scripts/layout-smoke.mjs http://127.0.0.1:4311`)
src/lib/assets/fonts/ the two font files; static/licenses/OFL.txt is their licence
wrangler.jsonc      the Cloudflare Pages settings: project name, compatibility date and flags, the D1 binding STATS_DB
_headers            response headers for the static files (the service worker, /admin); the adapter adds its own for /_app/
migrations/         the D1 table for the usage counters (0001_stats.sql), applied with wrangler
docs/               design-deviations.md (every place the app knowingly differs from the design system, with the
                    numbers), privacy.md (for the school's IT team), local-engine-spec.md (the Ask engine),
                    google-integrations.md; stage-spec.md and design-audit.md are HISTORICAL (the v2.1 design notes
                    and the v19 migration audit: they use token names that no longer exist)
static/             icons, manifest, and the service worker (offline support)
```

**Desktop layout:** the content box is one token, `--page-max` (1240px, 1400px from a 1680px window, 1560px from
2200px), shared by the capsule, `<main>` and every grid; with the sidebar the cap is on the box after the sidebar's
offset, centred in the free area. A page is a size container (`@container page`), so every layout switch (Home's two
columns at 800px, the Calendar's at 840px, Settings' two and three columns at 700px and 1360px) follows the width the page
is given, not the window's; the Home hero is its own container (`hero`, a composition from 640px, on any pointer: a tablet
too, with a long name clamped to three lines from a 651px window). The type roles
(`--type-body`, `--type-secondary`, `--type-fine`) are the desktop column on a fine pointer from 861px and step one rung up
from 1680px. `src/lib/layout.spec.js` pins the stylesheets and `scripts/layout-smoke.mjs` measures the result.

**Changing bell times:** edit `SCHEDULE` in `src/lib/schedule/data.js`, then run
`npm test`.

**Glass:** glass is only the functional layer: the top bar, sidebar, Ask button, dialogs and
toasts. Cards, rows and fields are solid, the Home Ask field (a text-field capsule inside its card) included. Every glass surface is `.glass` in `src/app.css` (blur on
`::before`, highlight on `::after`) and `data-material` picks Clear (blur 3: the top bar, the Ask button), the default Regular (blur 8: sidebar, dialogs, toasts) or Opaque (blur 22). Buttons are
grey glass pills; pressing one runs `src/lib/glass-interact.js`, vendored from the design system's
hand-off (do not edit its logic, re-copy it). The production minifier must keep both
`-webkit-backdrop-filter` (written first) and `backdrop-filter` in every rule, so after a CSS change
check the built CSS (`.svelte-kit/cloudflare/_app/immutable/assets/*.css`), not just the dev server: the counts of
`-webkit-backdrop-filter` and `backdrop-filter` must match, with the prefixed form first in each rule.

**Sizes are tokens:** a touch target is `--target-touch` (44px), a pointer target `--target-pointer` (28px), a button, an icon
button and a nav link with a pointer `--control-h` (36px, compact buttons included: `docs/design-deviations.md`), an event dot
`--dot-size`, and the system's control padding `--pad-control` (10px) and `--field-pad-x` (14px). `src/lib/sizes.spec.js` reads every
stylesheet and fails if a literal `44px` or `28px` comes back, or a listed declaration takes a raw size again.
Under reduced transparency or more contrast every glass surface becomes the 97% `--modal-bg`.

**Fonts:** the design system's two variable faces, kept on the site and never fetched from another one.
Quicksand (wght 300 to 700) sets the text through `--font-body`; Nunito (wght 200 to 1000) sets titles through
`--font-display` and every number that ticks or lines up in a column through `--font-numeric` (the display face
under a role name, not a third family). The reason is in the files: Quicksand's ten digits are ten different widths
(0.363 to 0.614 em) and neither font has a `tnum` feature, so a ticking number in Quicksand jitters, while Nunito's
ten digits are exactly 0.600 em wide at every weight (`src/lib/fonts.spec.js` reads that from the font bytes). So every
`font-variant-numeric: tabular-nums` rule also sets `font-family: var(--font-numeric)`, and a test fails if one does
not; set a new number that changes in place or sits in a column the same way (a figure inside a label, such as the count in
"Show all 50 events", is `<span class="digits">`). `--font-rounded` keeps the system stack for anything that wants it (nothing
reads it today: the system declares it, so the app does too). **Delivery:** `src/app.css` declares the `@font-face` rules as the design system does
(`font-display: swap`), Vite hashes the files into `_app/immutable/assets/`, which the Cloudflare adapter
serves `public, immutable, max-age=31536000` (it writes that rule into the build's `_headers`; nothing to add in ours, and a
replaced file cannot be served stale because its name changes); `src/hooks.server.js` turns on SvelteKit's font preload, so every prerendered page has a
`<link rel="preload" as="font" crossorigin>` for each; `static/serviceWorker.js` keeps them for offline use (it finds
them in the cached pages and in the cached stylesheet; the cache is `spartan-go-v6`, and its name must go up whenever
the shell changes). The countdown measures its own digits, so `src/lib/state/fonts.svelte.js` makes it measure again when
a font arrives late. **Weights** are General's (400, 400, 600, 600, 700, 700) except `--fw-small: 500`: Quicksand at 400
has about 27% less ink than the system face it replaced (0.156 against 0.214 over the same line at 26 px in Chrome) and is
thin at 11 to 13 px in grey; at 500 it is 0.191, which is also what the design system's own weight map for these two fonts
says. `--fw-read` stays 400, which is that map's weight for paragraphs and the briefing and Ask text are set in it
(they carry about three quarters of the ink the system face gave at 15 px, and that is the face's own character at the weight
the design system picks for body copy; 13 px and under is where the thinness hurts, and that is what `--fw-small`
answers); a test pins read 400, small 500, tap 600. The last-minute countdown label steps to `--fw-title` for the same reason (500 to 600 is a 17% step in ink, 500 to
700 is 33%, and the 400 to 600 it replaced was 27%). **The countdown's weights** follow the same measurement: Nunito
runs one step lighter than the system face (stem at 150 px: Nunito 600 16 px, 700 19 px, 800 23 px; the system face 600 19
px, 700 22 px), so the solid and plate digits are `--fw-hero` (700, the stem the old 600 had) and the glass digits are
`--fw-clock-glass` (800, the stem the old 700 had; Nunito's ten digits are 0.600 em at every weight, so the width of the
numbers does not change with it). **The glass edge:** a variable font is built from overlapping contours, and
`-webkit-text-stroke` draws each contour's outline, so the old stroke over the fill showed little spikes where two
overlap (the 5, the 4, the m, the n). The edge is now a copy of the character behind the glyph (`.g::before` from
`data-ch`, stroked at twice `--clock-edge-w`, painted under the glyph's own opaque fill), so only the outer half shows,
in `--clock-glass-edge` (the design system's `--glass-border-clear`, and 0.30 instead of 0.18 in dark, where an
outside-only edge at 0.18 is the same grey as the fill and cannot be seen). **While a glyph rolls** (about 0.35 s) **and for
the outgoing ghost there is no rim at all**: a rolling glyph is a stacking context, so the copy behind it would paint over
its fill, and the plain stroke they used to fall back to showed every overlap as a seam (a triangle on the 5, a line inside
the 9, a rectangle on the e, at 60, 120, 200 and 300 ms of the roll). The copy is made transparent while the slot rolls
(`opacity: 0`, not `display: none`, so it can fade) and comes in over `--clock-rim-ms` (120 ms) when the slot settles; with
reduced motion the new glyph still cross-fades for 150 ms (an opacity animation makes it a stacking context too), so its slot
is marked `data-fading` and holds the rim back the same way, and the rim then appears at once. The rule for the copy is `.g:not(.ghost)::before`: a ghost has no text of its own, it is
drawn by its `::before`, and hiding that made every leaving digit vanish on the first frame. `scripts/clock-smoke.mjs`
freezes the roll at those four times at 2x (and the reduced-motion fade at 30, 90 and 120 ms) and takes each frame twice, as drawn
and with every rim removed: the same pixels, give or take the sub-pixel jitter of a moving outline (it counts what differs, and
what differs away from an edge, which is where a seam would be).
**Paint room:** the glass digits are `background-clip: text`, which paints only inside the border box, and a glyph's box
is its advance less the tightest tracking. Nunito's 4 passes it by 0.0193 em at 800 (2.9 px at 150 px; no other glyph the
clock sets does), so the crossbar's fill ended in a vertical cut while the edge went on round it. Each glass `.g` has
`padding-inline-end: var(--clock-glass-room)` (0.04 em, twice the overshoot) and the same amount of negative margin, so
the slots, the line, `--slot-x` and the photo registration are exactly what they were (measured with the padding on and
off at nine sizes and times, in the glass and plate looks). `scripts/clock-smoke.mjs` checks both. **Text at phone widths:**
Quicksand is wider than the face the labels were fitted to, so short labels that wrap use `text-wrap: balance` (the
Home eyebrow, the facts' second lines, Settings labels and footer, the calendar status chip, update-log titles, which
are two lines and then an ellipsis), the briefing paragraph uses `pretty`, the facts' second lines break only between
their parts (`keepParts` in `src/lib/wrap.js`), the glass week strip's columns are never narrower than their widest word
from 360 px up and break a word at a hyphen below it, the admin split figure's percent column is 5ch so "100%" fits, and
the licence in the Settings footer is a link to `/licenses/OFL.txt`, in ink (the blue link is 2.8:1 on a plate over a
dark photo). Neither face has an italic: `font-synthesis: none`,
none is used.
To swap a font file, replace it in `src/lib/assets/fonts/` and update its version in the spec.

**Wallpaper (opt-in):** Settings → Appearance → Wallpaper sets a photo as the ground, off by default, and
with none set the app is exactly the flat `#f5f5f7` / `#1c1c1e` ground with solid cards. The photo is the
`.wallpaper` layer (`src/lib/components/Wallpaper.svelte`, fixed, `z-index: -1`, cover and centred) under a
wash from `--wallpaper-wash`: a small light wash in light, and the design system's rule in dark, the photo
dimmed to 62% (38% black). `<html data-wallpaper>` is set while one is on. State, the 1600 px / JPEG .82
resize and the storage are `src/lib/state/wallpaper.svelte.js`: the value is read once at load, written only
when a photo is picked or removed, and only a raster `data:image/` string is ever shown (it goes into an
`<img>`, never into CSS or markup). **How glass reads over a photo:** glass does not adapt to what is behind
it, so a thin 12% tint cannot hold 4.5:1 on every photo. With a wallpaper on, (1) the bare copy that would sit
on the photo, the Home hero and the Settings title, captions and footer, sits on a big Regular glass plate (the
design system's glass cards over imagery; `.plate` in `app.css`, added only while a wallpaper is on); (2) the
floating chrome (top bar, sidebar, Ask pill, toast) and the plates take `--glass-plate-light` / `-dark`, 50%,
which is Adaptive glass's rule (the smallest tint that reaches 4.5:1 against the worst cell) solved once for
the worst possible photo, so it never has to measure the image; (3) copy on glass is `--text-primary`
(secondary and accent text are remapped to it inside these surfaces, as in dialogs), and (4) content cards
stay solid and are never put on a plate. Dialogs keep their own 70% tint over the scrim, and the Ask field
is a solid capsule inside its solid card. Every place the app knowingly differs from the design system is listed, with its numbers, in `docs/design-deviations.md`. **The Home countdown** counts whole minutes, rounded up (`countdownParts` in `src/lib/schedule/time.js`: `12 min`, `1h 05m`,
`1d 16h`; the text changes once a minute and the element is untouched on the other 59 ticks), and counts SECONDS only in the
last minute (`bigCountdownParts` and `bigCountdownSpoken`, asked for through `clockModel(M, { seconds: true })`, which only
the Stage does: the "Next ... in 56 min" fact, Coming up and the briefing keep the minutes-only functions). The sequence, for
a clock that moves by whole seconds: `2 min` from 120 s down to 61 s (rounded up as ever), `1 min` at exactly 60 s (there is
no "60 sec"), then `59 sec` down to `1 sec` (rounded up, capped at 59, so 59.9 s is still `59 sec`), and the period changes
at the bell; 0, a negative number, NaN and Infinity are `0 min`, and a huge one stops at `999d 23h`. The label spells it out
("59 seconds until the bell", "1 second until the bell"); the timer stays ONE `role="timer"` element and is not a live
region, so a screen reader is not spoken to every second; the breathing tail (`urgent`) is on for the whole seconds phase, except on the flat glass look (see below).
The digit change plays once a second there (350 ms plus the 49 ms lag, so it is over long before the next, and `before()`
settles anything still in flight). The countdown is sized from the WIDER of the `min` and `sec` tails (`sizingTails` and
`widestEm` in `src/lib/clock-glyphs.js`: both are measured on hidden probes), and a one-digit count is sized, and its plate
capsule held, as a two-digit one for `min` and `sec` alike (`isShortCount`), so the numerals never change size or place at
`2 min` to `59 sec` or `10 sec` to `9 sec`. It is one element (`role="timer"`, `aria-label` spelled out as "12 minutes until
the bell", the painted glyphs hidden from assistive tech), shown in one of three looks on one of two grounds, chosen by
`src/lib/clock-style.js`: `data-clock-ground` is `photo` (a wallpaper is on) or `flat` (none), and `data-clock-style` is
`glass` (digits of 96 px or more: on a photo, the design system's glass digits, cut out of a 1.15x copy of the photo under a
light tint, only where the photo behind the clock passes the legibility test in `src/lib/legibility.js`; on the flat ground,
tinted glass: ink glass in the light theme and milky glass in the dark one, see below), `plate` (ink on a Regular glass capsule: a busy
or bright photo, a screen too narrow for 96 px, and on a photo also reduced transparency, more contrast and forced colors) or
`solid` (plain ink digits: reduced transparency, more contrast, forced colors or no `background-clip: text` with no
wallpaper, and the first frame of a flat ground, before its digits have been measured). **Glass digits with no wallpaper**:
the design system's Glass text page cuts the digits from a magnified copy of the ground under a light tint, and a light tint
over a flat `#f5f5f7` or `#1c1c1e` is invisible, so with no photo the glass is TINTED: a body darker than the ground in the
light theme (ink glass) and lighter than it in the dark theme (milky glass), lit from the upper left. It is built the way the
photo's digits are: an opaque glyph cut to its shape with `background-clip: text` from two flat layers, a SHEEN (a diagonal
white wash that fades out across the upper left of each digit, the glass's specular) over the BODY (a vertical gradient, thicker
at the foot), the lit RIM as a stroked copy of the character behind the glyph (only its outer 1.5 px shows, so the variable
font's overlapping contours leave no seams), and the Glass text page's soft shadow under the run. The tokens are
`--clock-flat-top`, `--clock-flat-bottom`, their `-tail` pair for `min` / `sec` (one step lighter), `--clock-flat-sheen`,
`--clock-flat-edge` and `--clock-flat-shadow`, in the light block and both dark blocks. Nothing here needs
`src/lib/glass-ground.js` (it does not run on this ground). Contrast, from the tokens (`src/lib/clock-flat.spec.js` reads them
out of `app.css`) and from the pixels as drawn (`scripts/clock-smoke.mjs`): every body colour holds 4.5:1 or more against the
ground at rest, and 3:1 (the floor for large text) where the sheen is brightest. The tail does not breathe on this look: the
breathing fades it to 72%, which would take its weakest point under that floor, so there it holds still and the last minute is
told by the seconds ticking and the label's weight (the smoke test freezes every breathing animation at its midpoint and
measures the tail there). The size on this ground is the size the solid digits had
(`--font-size-clock`, 64 px to 136 px by width, and to 150 px from a 1680 px window: the one numeral cap, which is
`GLASS_MAX_PX`), lifted to the design system's 96 px minimum for glass digits and never past what the column fits
(`--clock-glass-min`, equal to `GLASS_MIN_PX`): 96 px on a phone or a tablet, 136 px on a desktop (150 from 1680 px), not
the full-column 115 px a photo gets at 390 wide. On a desktop a photo's digits have the same cap, so a wallpaper does not
change the size of the countdown. On this ground the label under the clock is
plain text, not a chip. On a phone the layout is the one column it always was; in a hero column 640 px wide or more (a
container query on the Home stage, so a sidebar's 252 px is already taken out) the head and the countdown sit side by
side, with the day bar and the week under them (with a wallpaper: the glass head card and the bare countdown side by side,
the glass foot card under them, and the digits never inside a glass card). Over a photo the label IS a Regular glass chip and
follows glass/chips (padding 7px 14px, `--font-size-xs` on a phone and `--font-size-md` on a desktop, `--fw-tap`, no shadow of its own; the padding and the missing
shadow are the shared `.glass.plate-chip` rule, so the Settings section captions, which are the same kind of chip, have them
too, and keep their own eyebrow type); at the tap weight the last
minute can no longer be told by weight, so the chip takes a 1.5 px ring (an `outline`, so it survives reduced transparency
and forced colors). The test reads a 64-cell grid and a 256 px copy of the photo, once per photo and in memory only (the blob: URL
of the photo, and the analysis, are freed when the wallpaper is removed), over the part of the photo behind the
digits at every scroll offset where the clock can be seen, and the worst reading decides; its numbers and the
calibration over 192 real renders are in that file's comment. Glass digits are a **documented exception to the design
system's "large text needs 3:1"**: a fill of the ground plus an 18 to 26% white tint cannot reach it (about 2.4:1 at
best, 1.6 to 2.5:1 measured from the pixels as drawn), so they are chosen only where the outline demonstrably reads and
the plate (6.75:1 or better) is the fallback everywhere else. This needs the owner's sign-off, or the alternative (glass
opt-in, or a stronger edge than the reference's recipe). Checked on near-white, near-black,
checker/stripe, wide-band and busy test photos in both themes at 1280 and 390 px, on Home, Settings and
Calendar, by sampling the real pixels behind every text box: no text sits bare on a photo except the glass
countdown digits (which are the photo, tinted), and all other text on glass holds at least 5:1, except the small label chip
under the clock, which measures 4.46:1 at its worst (a near-black photo in the light theme; 4.5:1 is the target).
**Tokens are never read back as text.** The production build respells them (`rgba(...)` becomes `#rrggbbaa`, `780ms`
becomes `.78s`), so script resolves a colour or a length through the browser (`src/lib/tokens.js`) and parses a time in
either unit; `scripts/clock-smoke.mjs` is the check that runs a real Chrome against the BUILT app
(`npm run build && npx vite preview --port 4173`, then `node scripts/clock-smoke.mjs http://localhost:4173`); it also walks the
last minute second by second and measures the flat-ground digits' contrast from a screenshot, light and dark.
**The countdown's change animation** (`src/lib/clock-roll.js`, the numbers in `src/lib/clock-motion.js`, whether it plays
in `src/lib/clock-gate.js`): it stays inside the design system's motion rule, `--ease-spring`, no overshoot, no highlight, one
glyph in 0.35 s (`--clock-roll-ms`). When the text changes only the glyphs that changed move (the old one drops and
melts, the new one arrives; glass digits get an SVG melt filter, ink digits a small stretch). Several glyphs at once, or
a new frame (a new size or look: "1h 00m" to "59 min" on a phone), dissolve as a group instead, so two readable numbers are
never on screen together, and the zone's height and the label are FLIPped so the card below does not jump. Glass digits are
animated in Chromium only (they are painted with `background-clip: text`, which WebKit has mis-painted on an animated
element, untested here): in Safari and Firefox they simply change. A page that has just loaded, a hidden tab and a tab
just woken never animate, and reduced motion is a 150 ms cross-fade. It is all Web Animations, so to scrub it, pause and
seek in DevTools: `document.getAnimations().forEach((a) => { a.pause(); a.currentTime = 200; })` (0 to about 400 ms).
The lens (`src/lib/glass-lens.js`, ported from the design system's Lens page) bends the page at the rim
of the floating capsules only (the top bar, the Ask button; height 16, amount 34 from the
`--glass-lens-*` tokens): Chromium only, off under reduced transparency or more contrast, and every other
browser keeps the plain blur, because Safari and Firefox drop the whole `backdrop-filter` if it holds `url()`.

**What's new card:** the first time a phone opens the app after a medium or large update, a glass dialog
(`src/lib/components/WhatsNew.svelte`, same recipe as `EventModal` and `LogModal`) introduces it in plain
words. To add one for a release, give its `CHANGELOG` entry in `src/lib/changelog.js` a `size` (`'large'`,
`'medium'` or `'small'`; a small one never shows a card) and, for medium and large, a `headline` and 2 to 4
`highlights` (`icon` from `icons.js`, a 3 to 6 word `title`, ONE short `text` sentence a 12 year old
understands); `whatsnew.spec.js` fails if one is missing. Which update a phone is shown is
`decideWhatsNew` in `src/lib/whatsnew.js` (pure, tested): a brand-new phone gets nothing and is recorded as
up to date, a phone with data but no record gets the current update (when that is a small one it gets no card and is
recorded as up to date, so a phone last opened before 2.2 never sees 2.2's card: a known edge), a phone that skipped versions gets only
the newest medium or large one, and the same version is never shown twice. The decision is made in
`+layout.svelte` before anything else writes to storage (a share-link import or the first calendar sync
would make a new phone look like a returning one), the card waits about a second after the app is up, and it
never opens over another dialog, over a text field with the cursor in it, in a background tab or on `/admin`
(it keeps checking once a second until none of that is true). It re-reads `spartan.seen` right before it
opens, so a second open tab never shows a version the first tab already dismissed.
Dismissing it any way (Got it, See everything, Escape, the scrim, the close button) records the version in
`spartan.seen`; See everything then opens the update log.

## Privacy and stats

The maker can count how many phones use the app, which grade group they are in and which settings they chose,
with **no accounts and no per-student records**. Everything about it is written for the school's IT team and
parents in [`docs/privacy.md`](docs/privacy.md): what is collected field by field, what never is, where it is
stored, how long, who can see it, and the honest limits. A test (`src/lib/privacy.spec.js`) fails if that page
and the words on the Settings screen stop matching, so change them together.

**It ships OFF.** The server collects nothing, and phones send nothing, until both of these are set as Cloudflare Pages
secrets (see "First deploy on Cloudflare Pages") and the site is deployed again:

- `STATS_ENABLED` — `1` turns counting on. Anything else, or not set, is off.
- `STATS_KEY` — the dashboard key, compared in constant time, **at least 16 characters**. Make it long and random
  (`openssl rand -hex 24`). With none set, or a shorter one (the server log says so, once), the summary cannot be
  read by anyone.

Turn it off by changing `STATS_ENABLED` and deploying; the stored counters stay and can still be read with the
key. For a local dev server, set both in the environment or in `.dev.vars`, for example
`STATS_ENABLED=1 STATS_KEY=dev-dashboard-key npx vite dev` (a key must be at least 16 characters: `dev-dashboard-key` has 17).
Outside the Worker (`vite dev`, `vite preview`, the tests) the counters are plain JSON files in `.stats-dev/` (git-ignored;
`STATS_DEV_DIR` picks another folder); in the Worker (`npm run cf:dev`, and deployed) they are rows in D1. **With counting on
but no `STATS_DB` database bound to the project, `/api/stats/config`, `/ping` and `/summary` answer a plain 503 and the log
says so in one line** (nothing is counted anywhere else); with counting off nothing touches the database at all.

How it works, in short:

- A phone (`src/lib/state/stats.svelte.js`), about 5 seconds after the app opens, only if its owner has
  **Share anonymous usage counts** on (Settings → Privacy, default on) and it has not already counted today:
  tests that it can save anything (a throwaway `spartan.stats.probe` value, removed at once; a phone that cannot
  asks and sends nothing), asks `GET /api/stats/config`, and only if the answer is `{"enabled": true}` sends one
  `POST /api/stats/ping` with a fixed list of fields. No id, no cookie, no referrer. Failures are silent.
- **A new phone is told first.** The first time the server says it is collecting, a phone that has never been
  counted shows a one-time toast ("Anonymous usage counts are on. You can turn them off in Settings, under
  Privacy.") and sends its first count on a later day. If a dialog is open, the note waits for it to close.
- **It looks again.** Coming back to the app looks again (at most every 30 minutes, so an app left open across
  midnight counts the new day; once today's count has gone there is no request at all), and a count that fails is
  tried again after about 3 to 6 minutes, up to three more times.
- Ask answers are tallied on the phone only while the server has said it is collecting (`on` in `spartan.stats`),
  and forgotten if it later says it is not, so nothing piles up while counting is off.
- Turning counting off (Settings) turns **Share my class names** off too (`setShareStats` in
  `settings.svelte.js`); turning it back on does not turn names on again. A saved `shareStats: false` with
  `shareClasses: true` reads as both off.
- The server checks the ping against a strict list (`src/lib/server/stats.js`: unknown keys, values outside
  their list, or a body over 2 KB are refused with a 400 or 413 that echoes nothing), **adds it into daily
  counters, and drops it**. Stored (all counters, one D1 row each): `daily/YYYY-MM-DD/N` and `totals/N` (8 parts each,
  `N` 0 to 7: a ping adds itself to one at random so pings that land together rarely write the same row, and readers add
  the parts up; `statsService.js`), `classes` and `teachers`. Daily parts are deleted after 400 days, lazily. The
  address, user agent, headers and body are never stored or logged.
- A second switch, **Share my class names** (off by default), adds the student's class and teacher names to
  that daily ping, each counted once per phone, never rooms. `normaliseName` in `src/lib/stats-shared.js` is an
  **allowlist**: a class is kept only if every word is a school word, a modifier such as "ap", a connector or a
  level (at least one subject word, at most 6 words; "spanish 3" yes, "emma johnson" and "emma.johnson" no), a
  teacher only as a title and one to three plain words or one plain word that is not a common first name. The
  vocabulary is data in that file. Names are only totals; the summary returns a name only when at least **5**
  students share it, and otherwise only _whether_ any were left out, never how many. A full map (2,000 names)
  drops the name with the fewest students to make room, and the summary says `full`.
- `GET /api/stats/summary` needs the dashboard key in an `x-stats-key` header (never the URL). A missing,
  wrong, too-short or unset key gets the same plain 401 **at once** (no delay: it cannot slow parallel guesses
  and holds a function open; the long random key is the protection). It returns **complete days only** (up to
  yesterday, Los Angeles time): the installs total up to then, a pings-per-day series for 30 days, the last 7
  days of every field's spread, version adoption, Ask totals and the top classes and teachers (k = 5). Today's
  counters are never returned, so two reads around one ping cannot show that ping, and a day with fewer than 5
  pings has only its total in the daily series (its settings and Ask counts are left out of everything else).
  All `/api/stats` answers carry `no-store` and `X-Robots-Tag: noindex`, and no CORS headers.
- **The limit that cannot be fixed without accounts:** anyone who knows the address can send made-up counts, so the
  5-student rule counts counts, not people, and a small day or name can be forced into view by someone who also has
  the key. `docs/privacy.md` ("Honest limits") says so in plain words. Per-IP throttles were rejected: they would
  mean holding IP addresses, and a whole school shares one address.
- **D1 in the Worker.** `statsStore.js` keeps every counter as a row of one table, `stats_kv(key, value, version)`
  (`migrations/0001_stats.sql`), in the database bound as `STATS_DB`. `update` is a read-modify-write with no lock: it
  reads the row and its `version`, runs the change, and writes back only if the version is still the one it read
  (`UPDATE ... WHERE key = ? AND version = ?`, or `INSERT ... ON CONFLICT DO NOTHING` for a new row), then looks at
  `meta.changes`: 1 means it won, 0 means another ping wrote first, so it reads again and redoes the change on top of
  theirs (8 tries, jittered waits, then an error rather than a lost count: the log line for that says `StatsStoreBusy`, which means a crowd on one counter, not a broken database). Every count the server acknowledged is in the
  totals: in a test against a local D1, bursts of 200 pings (100 at a time) were all counted exactly, and in a burst of 300
  at once the totals matched the answers that said 204 to the count, while the phones that got a 500 try again later. The Free plan allows 50 D1 queries a request and a `db.batch()` counts as one, so the dashboard reads all 258 rows
  in one batch (`getMany`), a ping runs 2 to 8 queries, and old days are deleted a few at a time (at most 16 a ping). The
  same five calls (`get`, `set`, `list`, `delete`, `update`), plus `getMany`, are also behind `.stats-dev/` files for
  `vite dev`, `vite preview` and the tests; a test runs the same checks on both. The code knows it is in the Worker from
  `navigator.userAgent` (`Cloudflare-Workers`), which Node does not say.

### The owner's dashboard (`/admin`)

Open `/admin` on the live site, type the `STATS_KEY`, and the page shows what `GET /api/stats/summary`
returns, for complete days only (never "today so far"): devices that have opened the app, daily users (the
latest school day, the 7-day average, the best day and a 30-day chart), the grade split, every setting people chose, app version adoption, how Ask questions ended, the
classes and teachers at least 5 students share, and an **Impact** card with three to five headline sentences
(and a "Copy summary" button) made from those numbers. The copied text says "devices", not "students", and ends with the
line that these are devices with counts switched on and one student on two devices counts twice. It has empty, loading, error and "counting is off"
states. Nothing is invented: the page draws only what the server returned, and drops a class name with fewer
than 5 students again even if one arrived.

- **Private.** Not linked from anywhere in the app, `noindex` in the page and (in `_headers`) in the host's
  headers for the `/admin` page (a path under it, such as `/admin/x`, is not a file, so the Worker answers it with a
  plain 404 page that holds no data), not in the service worker's page list, and the worker skips it, so a visit
  is never copied into the offline cache (`src/lib/adminShell.spec.js` fails if any of that is undone). It
  has none of the app's chrome and makes none of the app's calls (no calendar sync, no briefing).
- **The key** is a password field. After the server accepts it, it is kept in `sessionStorage`
  (`spartan.adminKey`, this tab only; not one of the students' keys) and sent only as the `x-stats-key` header.
  Never in a URL, a cookie or `localStorage`. **Sign out** removes it. A refused key is never stored.
- **Charts** are inline SVG with the dataviz skill's validated colour-blind-safe palette (`--viz-*` tokens in
  `src/app.css`, light and dark), a table for every chart ("View as table"), arrow-key reading, and no chart library.

**Trying it without real data.** `npm run stats:seed` writes 30 days of FAKE counts for about 30 made-up devices
into the dev file store (`.stats-dev/`, git-ignored). It never touches Cloudflare or real data: it imports only the file
store, refuses to run inside a Cloudflare build, and only writes plain files in a local folder, marks the folder it wrote, replaces only a folder it marked itself, and refuses to write
into a folder that holds other counts unless you pass `--force`. The numbers are the same every run, and the class
and teacher names are planned so the 5-student rule is easy to see: `spanish 2` has 6 students and is shown,
`ap psychology` has 4 and never appears.

```bash
npm run stats:seed
STATS_ENABLED=1 STATS_KEY=dev-dashboard-key npx vite dev
npm run stats:seed -- --clear
```

What each line should print or do:

- `npm run stats:seed`: Write the fake counts (or: -- --dir /some/folder, -- --today 2026-11-14)
- `STATS_ENABLED=1 STATS_KEY=dev-dashboard-key npx vite dev`: Then open /admin and type dev-dashboard-key
- `npm run stats:seed -- --clear`: Remove them again (the dashboard shows its empty state)

Use the same `STATS_DEV_DIR` for the seed (`--dir`) and the dev server if you do not want `.stats-dev/`.

## AI keys

Ask answers from the app's own offline engine first (see "Ask, offline" below). Only
when the engine is not sure does the server call an online model, and the daily
briefing uses it too. That model is GLM, on its free tier. Gemini was removed on
2026-11-14: `GOOGLE_API_KEY` and `GEMINI_API_KEY` are ignored. Set this as a Cloudflare Pages secret
(Settings → Variables and Secrets, or `wrangler pages secret put`; see "First deploy on Cloudflare Pages"), or in a local
`.dev.vars` or `.env`:

- `ZHIPU_API_KEY` (GLM)

With no key at all, `/api/ask` and `/api/summary` answer 503: the briefing is then
written on the phone, and Ask says it could not reach the assistant. No paid model
is ever called unless `LLM_ALLOW_PAID=1` is set. Keys stay on the server; none of
them reach the browser bundle.

## Ask, offline

Ask tries three things in order:

1. **The local engine** (`src/lib/schedule/answers.js`, specified in
   `docs/local-engine-spec.md`) answers bell, class, calendar and event questions
   from the schedule itself, with no network. It must never state a wrong time,
   date or event: when it is unsure it returns `null` and the question moves on.
   `answers.spec.js` holds a corpus with a hard gate of zero wrong answers.
2. **The server** (`/api/ask`), when online.
3. **Chrome's on-device AI** (`LanguageModel`), when offline or the server fails.
   It is opt-in: Settings → Offline downloads the model (a few GB) from a click.
   `askOnDevice` never starts a download itself.

The school calendar is saved in `localStorage` under `spartan.live` after every
good sync and restored on load, so day types and events work with no signal.

## Deploy on Cloudflare Pages

The app is a **Cloudflare Pages Direct Upload** project: you build on your computer and upload the build with `wrangler`
(Cloudflare's command-line tool, already in `devDependencies`). Nothing in this repo deploys by itself: the commands below
are for you to run, in your own terminal.

Things to know first:

- **The project name is the web address and cannot be renamed.** The project is `https://<name>.pages.dev`. The name is set
  in one place, `name` in `wrangler.jsonc` (it says `spartan-go`, the name the owner chose). If the name is taken,
  Cloudflare adds random letters. To change a name later you delete the project and create a new one (and a deleted name
  may stay unavailable for a while). Decide the name **before** step 2, or use a custom domain (below).
- **Direct Upload and Git integration are a permanent choice.** A Direct Upload project can never be switched to "build from
  GitHub" later. If you want a deploy on every push, keep Direct Upload and run `npm run cf:deploy` from a GitHub Action
  that has your Cloudflare token as an encrypted secret, or create a different, Git-connected project in the dashboard.
- **Pages is kept on adapter 8.x on purpose.** Cloudflare now says "start new projects with Workers", and
  `@sveltejs/adapter-cloudflare` 9.0.0 (2026-11-18) builds for Workers only and refuses Pages. Pages still works and has no
  retirement date, but the SvelteKit team says it will eventually be removed (sveltejs/kit pull 17479). If that day comes,
  moving to Workers is mostly configuration (`wrangler.jsonc` and one adapter upgrade); do not run `npm update` on
  `@sveltejs/adapter-cloudflare` before then (it is pinned without a `^`). The pin is `8.0.4`, which was published on
  2026-11-24, the day it was chosen, so before the first deploy run `npm view @sveltejs/adapter-cloudflare dist-tags` and
  look at `adapter-cloudflare-8`: a later 8.x is fine to take (change the pin, run `npm install`, then `npm run check`,
  `npm run lint`, `npm test` and `npm run build`), 9.x is not. `npm ls wrangler` shows two copies (this project's, and one
  inside the adapter's Vite plugin, which pins its own); that is expected and harmless.
- **A new web address is a new site to a phone.** `localStorage`, the installed app and the service worker belong to the old
  address, so nothing carries over by itself. See "Moving to a new address (the bridge)" before switching students over.

### First deploy on Cloudflare Pages

Do these once, in order. You need a free Cloudflare account and a terminal in this folder (`npm ci` done).

1. **Pick the name** and put it in `wrangler.jsonc` (`"name"`). It becomes `<name>.pages.dev`. Then, in the terminal you
   will use for the rest of these steps, save the name once. The commands below say `$NAME` because a `<name>` pasted into a
   terminal does not work (zsh stops with "no such file or directory", bash quietly uses nothing). Type your own name here if
   you chose another, and run this line again in every new terminal window:

   ```bash
   NAME=spartan-go
   ```

2. **Log in** (opens your browser): `npx wrangler login`. Check with `npx wrangler whoami`: it prints the account you are
   about to use. If you have more than one Cloudflare account, wrangler may ask which one a command is for: choose your own.
3. **Create the Pages project** (production branch `main`, Direct Upload):

   ```bash
   npx wrangler pages project create "$NAME" --production-branch main
   ```

   Run this one yourself, in a normal terminal. Wrangler 4.168 notices when an AI coding agent is running it and, for a
   project that does not exist yet, may create a Workers project instead of a Pages one. (It does not do that for a project
   that already exists, and not for a deploy of this build, which holds a `_worker.js`.)

   **Read the address wrangler prints** (it says where the project is available). It must be the address in
   `bridge/config.json` (`newOrigin`; check with `grep newOrigin bridge/config.json`). The bridge sends students, with their
   class names after the `#`, to that address and nothing else checks that the address is yours. If the name was taken and
   Cloudflare added letters, change that one line of `bridge/config.json` to the address wrangler printed before you build
   the bridge.

4. **Create the database** for the usage counters, and put its id in the config:

   ```bash
   npx wrangler d1 create spartan-go-stats
   ```

   It prints a `database_id`. Open `wrangler.jsonc` and replace `REPLACE-WITH-THE-ID-FROM-D1-CREATE` with it. (Leave the
   binding name `STATS_DB`, the database name and the rest as they are; if wrangler offers to add the binding to your
   config for you, say no, it is already there.) `npm run cf:deploy` refuses to run while the placeholder is still there.
   Then save the change (`git add wrangler.jsonc`, then `git commit -m "Add the D1 database id"`): the id is not a secret, and without it a fresh copy of
   the repo cannot deploy.

5. **Make the table** in the real database (`--remote` is the real one, not the local copy):

   ```bash
   npx wrangler d1 migrations apply spartan-go-stats --remote
   ```

   Wrangler lists the migration and asks you to confirm: answer yes.

6. **Set the secrets.** You type each value yourself when wrangler asks (nobody else should ever see them, and they never go in a
   file or a chat). Wrangler takes the project from `wrangler.jsonc`; if it asks which project anyway, add
   `--project-name "$NAME"` to the command:

   ```bash
   npx wrangler pages secret put ZHIPU_API_KEY      # the free GLM key (without it Ask and the briefing answer 503, and the app uses its own answers)
   # Only when you want usage counting (docs/privacy.md). Leave these out and counting stays OFF:
   npx wrangler pages secret put STATS_ENABLED      # the value 1
   npx wrangler pages secret put STATS_KEY          # at least 16 characters, long and random: openssl rand -hex 24
   ```

   Check that a secret is there: `npx wrangler pages secret list --project-name "$NAME"` lists the names, never the values.
   **Turn counting on only after move day is done.** While it is on, your own test phones are counted too, and the only way to
   clear the numbers again is to delete the rows (`npx wrangler d1 execute STATS_DB --remote --command "DELETE FROM stats_kv"`).

   The same thing in the dashboard: Workers & Pages → the project → Settings → Variables and Secrets → Add, and choose the
   Secret (encrypted) type.
   Secrets are separate for Production and Preview, and a new value only reaches the next deployment. Do not add a `vars`
   block to `wrangler.jsonc`: that file is public, and it would also turn counting on for everyone who reads the repo.

7. **Deploy:**

   ```bash
   npm run cf:deploy
   ```

   That checks `wrangler.jsonc`, runs `npm run build`, and runs `wrangler pages deploy --branch main`, which uploads
   `.svelte-kit/cloudflare/` and applies the settings in `wrangler.jsonc` (the D1 binding, the compatibility date and flags)
   to the production deployment. It prints the address. Only the production branch (`main`) should ever be deployed: a
   preview deployment would share the same D1 binding (it has no `STATS_ENABLED`, so it counts nothing, but do not use them).

8. **Do not click anything that says Web Analytics.** In the project, Metrics → Web Analytics → "Enable" would make
   Cloudflare put a script in every page on the next deploy. It is off by default, and `docs/privacy.md` says it stays off.
9. **Check it** (below). Keep the old site up, exactly as it is, until the checks pass.
10. **Move the students over.** When the new site is live and the checks pass, the move-day checklist in `docs/moving-hosts.md`
    continues from here: it replaces the old Netlify site with the signpost (the bridge) and checks that.

### After every deploy: the checklist

Run these (the `-A` just gives curl a name of its own). `NAME` is the line from step 1 above: set it again if this is a new
terminal window.

```bash
NAME=spartan-go
S=https://$NAME.pages.dev
for p in / /calendar /settings /admin; do curl -s -o /dev/null -w "$p %{http_code}\n" -A spartan-check $S$p; done
curl -s -o /dev/null -w "/nope %{http_code}\n" -A spartan-check $S/nope
curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" -A spartan-check $S/calendar.html
curl -sI -A spartan-check $S/serviceWorker.js | grep -i cache-control
curl -sI -A spartan-check $S/admin | grep -i -E "cache-control|x-robots-tag"
curl -sI -A spartan-check $S/ | grep -i -E "access-control-allow-origin|x-content-type-options|referrer-policy"
curl -s -A spartan-check $S/ | grep -c -i -E "cloudflareinsights|data-cf-beacon"
curl -s -A spartan-check $S/api/stats/config; echo
curl -s -D- -o /dev/null -A spartan-check "$S/api/calendar?id=3" | grep -i -E "^HTTP|cache-control|x-calendar"
curl -s -D- -o /dev/null -A spartan-check "$S/api/calendar?id=3" | grep -i -E "^HTTP|x-calendar"
curl -s -X POST -H 'content-type: application/json' -A spartan-check -d '{"question":"When is lunch?","facts":"Lunch is at 12:00."}' $S/api/ask
```

What each line should print or do:

- `for p in / /calendar /settings /admin; do curl -s -o /dev/nul...`: Four 200s, no .html in any address
- `curl -s -o /dev/null -w "/nope %{http_code}\n" -A spartan-che...`: 404
- `curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" -A s...`: 308 to .../calendar (an old file-style address)
- `curl -sI -A spartan-check $S/serviceWorker.js | grep -i cache...`: No-cache
- `curl -sI -A spartan-check $S/admin | grep -i -E "cache-contro...`: No-store, noindex, nofollow
- `curl -sI -A spartan-check $S/ | grep -i -E "access-control-al...`: What Pages adds to static files: seen so far only in the local emulator, so write down what you see
- `curl -s -A spartan-check $S/ | grep -c -i -E "cloudflareinsig...`: 0: no analytics script (run it again on a custom domain, below)
- `curl -s -A spartan-check $S/api/stats/config`: {"enabled":false} until you turn counting on
- `curl -s -D- -o /dev/null -A spartan-check "$S/api/calendar?id...`: 200; x-calendar-cache is "miss" only on the very first request there, otherwise "hit" or "stale"
- `curl -s -D- -o /dev/null -A spartan-check "$S/api/calendar?id...`: 200, and this one must say x-calendar-cache: hit
- `curl -s -X POST -H 'content-type: application/json' -A sparta...`: An answer (with a key set)

Also check, by hand:

- **The calendar returns real events** from the Cloudflare side (open `$S/api/calendar?id=3` and look for `events`). The school's
  website sits behind Cloudflare too, and in principle could turn away another Cloudflare Worker. If it does, the answer is a
  502 and the app keeps showing its saved copy; keep the old site live until this works.
- **CPU errors are the one risk that is not solved, so watch for them for a day before you tell students.** The Free plan gives
  a Worker about 10 ms of CPU a request, and a request that runs out is stopped and shows nothing (error 1102, "Worker exceeded
  resource limits"). `/api/calendar` is the heaviest route. Turning the school's 300 KB feed into days took about 2 to 5 ms of
  CPU once warm, and **about 5 to 11 ms on a cold or renewing read** (a Worker that has just started, or an old answer being
  renewed), measured in `workerd` on a quiet computer. `workerd` does not enforce the limit, so that is only a measurement,
  and it sits right at the 10 ms line. Cloudflare's documents also do not say whether work done after the response
  (`waitUntil`, which is how an old answer is renewed) counts against the same request's CPU. **None of this is proven on
  Cloudflare itself, and nothing in this repo can prove it.** What the code does about it: the answer is kept in the data
  centre's cache for 30 minutes; after that it is still handed out at once (`x-calendar-cache: stale`) while a fresh one is
  read after the response is sent; and only a data centre that holds no answer at all (its first request, or none for 3 days)
  reads the feed while a student waits, in which case a failure leaves the app showing its saved copy. The feed also gets only
  8 seconds to answer: Cloudflare puts no time limit of its own on that request, so a feed that never answers is treated as
  down (a 502, and the next request tries again).

  **What to watch after the first deploy:** leave `npx wrangler pages deployment tail --project-name "$NAME" --status error`
  running in a terminal while you and a few friends use the app for a day, and look at the project's metrics in the dashboard.
  An error 1102 on `/api/calendar` or `/api/stats/summary` is the sign (`/admin` itself is a plain file and never runs the
  Worker; the dashboard's Worker work is the summary). A single error right after a deploy is not. **If it keeps
  happening, the escalation is, in this order:** Workers Paid ($5 a month for the account, 30 seconds of CPU a request), or a
  scheduled job that reads the feed and publishes the calendar as a plain file, so no Worker runs for a student at all (not
  built yet).

  **Students who come through the bridge meet this first.** The bridge does not carry the saved calendar (`spartan.live`), so
  a moved student's first load at the new address is a cold read with no saved copy to fall back on: if that read fails they
  see no events until one works (everyone else keeps their saved copy). So do not publish the bridge until the tail has shown
  no 1102 for a day and the two calendar lines in the checklist have printed 200 from a second network too (a phone on mobile
  data, not your own Wi-Fi). Run them once more just before you publish: that fills the cache of the data centre nearest you,
  which is probably the one your students reach.

- **Web Analytics stays off.** In the dashboard, open Web Analytics: no site for this project is listed.
- **Counting (only if you turned it on):** `/api/stats/config` says `{"enabled":true}`, and after an hour of use `/admin` with
  your `STATS_KEY` shows days (it shows finished days only, so today appears tomorrow).

### What Cloudflare adds to responses

- **Static files** (the pages, scripts, fonts, `/serviceWorker.js`, and the `/admin` page itself) **probably** get
  `Access-Control-Allow-Origin: *`, `X-Content-Type-Options: nosniff` and a referrer policy from Pages, on top of `_headers`.
  That is what the local emulator (`wrangler pages dev`) showed; it has not been seen on the live site yet, which is why the
  checklist above has a `curl -sI` line for it: if it prints something else, trust the live site. They are public files, so
  either way it is harmless. The "no CORS headers" promise (here and in `docs/privacy.md`) is about the `/api/stats` answers, which the
  Worker makes and sets its own headers on.
- **`_headers` reaches static files only.** A 404 the Worker makes (for example `/admin/x`) has no `no-store` or `noindex`; it
  carries no page and no data, so that costs nothing. Every `/api` answer sets its own `Cache-Control` in code.

### Every later deploy

`npm run cf:deploy`. It runs the same three steps: check, build, upload. To go back, open the project's Deployments tab and
roll back to an earlier one. Changing a secret or the config needs a new deploy to take effect.

### Free plan limits (what to watch)

Checked against Cloudflare's documentation on 2026-11-24; limits change, so look again before relying on one.

| Limit (Free plan)             | Value                                  | This app                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Static files (pages, JS, CSS) | Free and unlimited                     | Every page and file, as `_routes.json` keeps them out of the Worker                                                                                                                                                                                                                                                                                                                                                   |
| Worker requests (`/api/*`)    | 100,000 a day, shared with the account | Ask, briefing, calendar and counters. Roughly 1,500 students use a few a day each                                                                                                                                                                                                                                                                                                                                     |
| CPU time per request          | 10 ms                                  | calendar a read 2 to 5 ms warm and 5 to 11 ms cold or renewing, measured in `workerd` only (the one open risk: see above), done after the response when an old answer exists, a cache hit about 1 ms or less; dashboard 2 to 4 ms warm and, on the first request in a fresh Worker, close to 10 ms (only the owner's `/admin` is affected, and a reload tries again); a ping, Ask and the briefing about 1 ms or less |
| Subrequests per request       | 50                                     | Ask and briefing at most 9 (the AI), calendar at most 12 with the cache calls                                                                                                                                                                                                                                                                                                                                         |
| D1 queries per request        | 50 (a `batch` counts as one)           | a ping 2 to 8 (25 on the rare day-start clean-up), the dashboard 1                                                                                                                                                                                                                                                                                                                                                    |
| D1 rows written / read a day  | 100,000 / 5,000,000                    | a ping writes 1 to 4 rows                                                                                                                                                                                                                                                                                                                                                                                             |
| Worker size                   | 64 MiB uncompressed                    | about 0.3 MB (82 KB gzipped)                                                                                                                                                                                                                                                                                                                                                                                          |
| Files in an upload            | 20,000, each 25 MiB at most            | 48 files                                                                                                                                                                                                                                                                                                                                                                                                              |

If you ever outgrow these: Workers Paid is $5 a month for the account, and raises the CPU limit to 30 seconds a request.

### Custom domain (optional, recommended before telling students)

A domain you own makes the address survive any later move (Pages to Workers, or another host). In the project: Custom domains →
Set up a custom domain. Everything above works the same on it, and the calendar cache and `_headers` apply to it too, with one
exception that matters for privacy:

- **Web Analytics can be on by itself on a custom domain.** On the `<name>.pages.dev` address it is opt-in (step 8). A domain that
  goes through a Cloudflare zone is different: Cloudflare's documentation says its Web Analytics setup is on by default for a
  site that Cloudflare proxies (and for sites that had Browser Insights), and then it adds its script to the pages. The repo
  puts no script in any page, so this would come from the zone's setting. After attaching a domain, run the beacon check above
  against it (`S=https://your.domain`, expect 0), and in the dashboard open that domain's Web Analytics (or Browser Insights)
  and make sure it is off for the hostname. Repeat after any change to the zone. `docs/privacy.md` says "no analytics", and
  that is only true while those checks pass.

## Moving to a new address (the bridge)

The app used to be served by Netlify (the **old address**, `spartan-go.netlify.app`, with `@sveltejs/adapter-netlify`, usage
counters in Netlify Blobs and a `netlify.toml`). All three are gone from this repo; the history still has them (`git log`
before the move). The app now lives on Cloudflare Pages (the **new address**: "Deploy on Cloudflare Pages", above).

A browser ties a student's saved settings to one web address, so a new address starts empty, even on the same phone.
`bridge/` is the answer: a tiny static site that **replaces the app on the old Netlify address** on move day. It sends students
to the new one and carries their settings along, after a `#` (which a browser never sends to any website, so no server ever
sees it).

- `npm run bridge:build` makes it (`bridge-dist/`, not in git; the new address is the one line in `bridge/config.json`).
  It deploys nothing: you do that yourself, to the old Netlify site.
- `takeMoved` in `src/lib/state/settings.svelte.js` receives the code before the first render.
- An old address that was one of the app's pages (`/`, `/calendar`, `/settings`, `/admin`) goes to the same page; every other
  one goes to `/`; the query always goes along. That rule comes from measuring what the Pages runtime does with each path
  (the table is in `docs/moving-hosts.md`).
- `npm run bridge:e2e` tests the whole move in a real Chrome, and `npm run bridge:e2e:pages` does it with the new address on
  the Pages runtime itself (`wrangler pages dev` with a local database and made-up settings; no Cloudflare account is used).

What students see, what comes along and what does not, **the one move-day checklist** (it starts at "First deploy on Cloudflare
Pages", above) and how to undo it: `docs/moving-hosts.md`.

### What the move changes

- **A phone treats the new address as a different site.** Settings, class names, the wallpaper, the installed app and its
  offline copy all live under the old address. The bridge brings the settings, class names, rooms and teachers over, once, when
  a student opens the old address while the bridge is up. The wallpaper does not come (a web address cannot hold a photo), and
  neither does the installed app: a student adds the new address to the home screen again. A student who never opens the old
  address again sets things up again (or uses the Share card's link, which carries the same things after a `#`).
- **Keep the old site exactly as it is until the new one is live and checked.** Nothing in this repo changes the old site;
  that is done in Netlify, by you. After that the signpost is the "we moved" note, and it stays up as long as you can keep it.
- **A moved student starts with no saved calendar.** The saved school calendar is not carried (the new address downloads its
  own), so the first load is the one the CPU note in the deploy checklist is about: see "Students who come through the bridge
  meet this first".
- **The usage counters start from zero.** The old totals stay in the old site's Netlify Blobs store, are not copied, and every
  phone counts as new on the new address (so "first-time installs" counts everyone again). That is the main reason to switch
  everyone at once, and to choose the final name and a custom domain first. If you ever turned counting on at the old
  address, open its `/admin` and write the numbers down first: once the bridge replaces the old app nothing can read them.
- **File-style addresses.** `/index.html`, `/calendar.html`, `/settings.html` and `/admin.html` opened the page on the old Netlify site. On
  Cloudflare they answer a 308 redirect to `/`, `/calendar`, `/settings` and `/admin` (Pages does that for any page file that
  does not run through the Worker; `vite.config.js` lists them, and a test checks the list has every page). Nothing in the app
  or the install manifest uses them. Through the bridge they go to `/`, like any address that is not one of the four pages.
- **The old site's secrets are not copied.** You set the AI key (and the two counting settings, if you use them) again in
  Cloudflare (step 6). The old ones can be deleted from Netlify once you are happy and sure you will not put the old app back.
  Deleting the Google key there does **not** cancel it at Google: revoke the Google key the old app used at Google as well
  (`docs/moving-hosts.md`, "After it is stable").
- **The way back is prepared before the move.** Tag the last commit that builds for Netlify (`git tag netlify-last 57d859c`)
  and write down which deploy is live on the old Netlify site; the guide's "Undoing it" uses both. The merged repo cannot
  build the old app by itself: its `netlify.toml` and Netlify adapter are gone.

## Things that must not change

Students already have data saved and the app installed, so these stay fixed:

- localStorage keys `spartan.settings`, `spartan.names`, `spartan.meta`,
  `spartan.live`, `spartan.wallpaper`, `spartan.seen`, `spartan.stats` and
  `spartan.brief.<MM/DD/YYYY>.<grade>.<early|late>`
- `spartan.settings` gained two fields in 2.2, `shareStats` (default `true`) and `shareClasses` (default
  `false`). They are the student's own privacy choices: they never go in a share link, and an imported link
  cannot change them. Saved settings from before 2.2 simply get the defaults
- `spartan.stats` is JSON: `{ last, first, on, told, asks, classesSent, sent }`: the date (YYYY-MM-DD) of the
  last usage count, whether the first one went, whether the server was collecting the last time it was asked,
  the date the one-time note was shown, the Ask tallies waiting to go, and which class and teacher names this
  phone has already counted. It must never hold an identifier, a question or any text a student typed.
  `spartan.stats.probe` is a throwaway value that is written and removed at once, never left behind
- `spartan.seen` is one plain string (not JSON): the last version whose "What's new" card this phone has
  been through, such as `2.2`. It only ever moves forward. A phone with none of `spartan.settings`,
  `spartan.names`, `spartan.meta`, `spartan.live` and `spartan.wallpaper` is brand new and is never shown a
  card for the version it starts on
- `spartan.wallpaper` is one data URL string (not JSON): a JPEG, at most 1600 px on the long side, quality
  0.82. Version 1.4 took the feature out but never deleted the key, so students who set a wallpaper before
  still have it, and it shows again by itself. Never rename or reshape it
- the service worker URL `/serviceWorker.js`, and its cache name going up (`spartan-go-v6` now) whenever what it
  keeps changes
- the hosting settings: `@sveltejs/adapter-cloudflare` stays on **8.x** and pinned (9.x cannot build for Pages); the Pages
  project name (`name` in `wrangler.jsonc`) is the web address and cannot be renamed; `_headers` stays in the project root (the
  adapter refuses one in `static/`) and `_routes.json` is never written by hand (the adapter makes it); the D1 binding is
  named `STATS_DB` (the code looks for exactly that); Cloudflare Web Analytics stays off (`docs/privacy.md` says so)
- no `vars` and no key in `wrangler.jsonc` (it is committed): every setting is a Pages secret, so counting ships off
- the AI chain stays free-only: GLM is the only online provider, `LLM_ALLOW_PAID` stays off, Gemini stays removed
- the two fonts are served from the app itself: no Google Fonts or other host, because `docs/privacy.md` says nothing
  leaves for one. Ticking numbers stay in `--font-numeric` (Nunito), never Quicksand
- the share-link format: new links keep the code after a `#` (`#import=`), which a browser never sends to the
  website; links made before 2.2 keep it after a `?` (`?import=`) and still import (old links with `+` in them
  too). Never go back to putting it in the query string: the website host would receive and log every
  student's class names, rooms and teachers

`docs/port-acceptance-checklist.md` lists every behavior the app must keep.
To check the engine against the pre-SvelteKit version:
`LEGACY_HTML=/path/to/old/index.html npx vitest run parity`.

---

Not an official school app. Icons: Solar Icon Set, CC BY 4.0. Fonts: Quicksand and Nunito, SIL Open Font License 1.1.

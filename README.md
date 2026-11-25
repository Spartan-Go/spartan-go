# Spartan Go

A bell-schedule app for La Cañada High School, inspired by LCHS Go. It syncs
the school's live calendar so minimum days, assemblies and days off update
themselves, and it has a daily AI briefing and an Ask box.

Live: https://spartan-go.netlify.app

## Stack

- **SvelteKit 3 / Svelte 5** (runes), JavaScript with JSDoc types checked by `svelte-check`
- **Netlify** via `@sveltejs/adapter-netlify`: the pages are prerendered, and
  `src/routes/api/*` run as one Netlify Function. **Netlify Blobs** (`@netlify/blobs`) holds the
  optional usage counters (see "Privacy and stats")
- **Vitest** for the schedule engine, **ESLint + Prettier** for style
- **Quicksand and Nunito**, the design system's two variable fonts, bundled with the app (see "Fonts")

## Run it

```bash
npm install
node dev-with-keys.js      # http://localhost:4180, with AI keys loaded
npm run dev                # http://localhost:5173, without AI (local answers only)
```

| Script          | What it does                               |
| --------------- | ------------------------------------------ |
| `npm run check` | Type-checks every `.js` and `.svelte` file |
| `npm test`      | Runs the engine tests                      |
| `npm run lint`  | Prettier + ESLint                          |
| `npm run build` | Production build into `build/`             |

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
                    (stats.js: the rules, pure and tested; statsStore.js: Netlify Blobs on Netlify, files
                    under .stats-dev/ everywhere else; statsService.js: what is written; statsHttp.js)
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
check the built CSS (`build/_app/immutable/assets/*.css`), not just the dev server: the counts of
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
(`font-display: swap`), Vite hashes the files into `_app/immutable/assets/`, which the Netlify adapter serves
`public, immutable, max-age=31536000` (nothing to add in `netlify.toml`, and a replaced file cannot be served stale
because its name changes); `src/hooks.server.js` turns on SvelteKit's font preload, so every prerendered page has a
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

**It ships OFF.** The server collects nothing, and phones send nothing, until both of these are set in Netlify
(Site configuration → Environment variables) and the site is deployed:

- `STATS_ENABLED` — `1` turns counting on. Anything else, or not set, is off.
- `STATS_KEY` — the dashboard key, compared in constant time, **at least 16 characters**. Make it long and random
  (`openssl rand -hex 24`). With none set, or a shorter one (the server log says so, once), the summary cannot be
  read by anyone.

Turn it off by changing `STATS_ENABLED` and deploying; the stored counters stay and can still be read with the
key. For a local dev server, set both in the environment, for example
`STATS_ENABLED=1 STATS_KEY=dev-dashboard-key npx vite dev`. Off Netlify the counters are plain JSON files in `.stats-dev/`
(git-ignored; `STATS_DEV_DIR` picks another folder).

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
  counters, and drops it**. Stored (all counters): `daily/YYYY-MM-DD/N` and `totals/N` (8 parts each, `N` 0 to 7:
  a ping adds itself to one at random so pings that land together rarely write the same file, and readers add the
  parts up; `statsService.js`), `classes` and `teachers`. Daily parts are deleted after 400 days, lazily. The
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
- **Netlify Blobs on Netlify.** `statsStore.js` opens the store named `stats` with strong consistency (the
  adapter's functions use the Request and Context style, so the runtime configures Blobs by itself and no
  `connectLambda` call is needed), and does read-modify-write with conditional writes (10 tries, with jittered
  waits) so two pings landing together cannot lose a count. Everywhere else it uses `.stats-dev/` files behind the
  same five calls (`get`, `set`, `list`, `delete`, `update`). Netlify is told apart from the rest by the adapter's
  `platform.context`.

### The owner's dashboard (`/admin`)

Open `/admin` on the live site, type the `STATS_KEY`, and the page shows what `GET /api/stats/summary`
returns, for complete days only (never "today so far"): devices that have opened the app, daily users (the
latest school day, the 7-day average, the best day and a 30-day chart), the grade split, every setting people chose, app version adoption, how Ask questions ended, the
classes and teachers at least 5 students share, and an **Impact** card with three to five headline sentences
(and a "Copy summary" button) made from those numbers. The copied text says "devices", not "students", and ends with the
line that these are devices with counts switched on and one student on two devices counts twice. It has empty, loading, error and "counting is off"
states. Nothing is invented: the page draws only what the server returned, and drops a class name with fewer
than 5 students again even if one arrived.

- **Private.** Not linked from anywhere in the app, `noindex` in the page and (in `netlify.toml`) in the host's
  headers for `/admin` and `/admin/*`, not in the service worker's page list, and the worker skips it, so a visit
  is never copied into the offline cache (`src/lib/adminShell.spec.js` fails if any of that is undone). It
  has none of the app's chrome and makes none of the app's calls (no calendar sync, no briefing).
- **The key** is a password field. After the server accepts it, it is kept in `sessionStorage`
  (`spartan.adminKey`, this tab only; not one of the students' keys) and sent only as the `x-stats-key` header.
  Never in a URL, a cookie or `localStorage`. **Sign out** removes it. A refused key is never stored.
- **Charts** are inline SVG with the dataviz skill's validated colour-blind-safe palette (`--viz-*` tokens in
  `src/app.css`, light and dark), a table for every chart ("View as table"), arrow-key reading, and no chart library.

**Trying it without real data.** `npm run stats:seed` writes 30 days of FAKE counts for about 30 made-up devices
into the dev file store (`.stats-dev/`, git-ignored). It never touches Netlify or real data: it only writes plain
files in a local folder, marks the folder it wrote, replaces only a folder it marked itself, and refuses to write
into a folder that holds other counts unless you pass `--force`. The numbers are the same every run, and the class
and teacher names are planned so the 5-student rule is easy to see: `spanish 2` has 6 students and is shown,
`ap psychology` has 4 and never appears.

```bash
npm run stats:seed                      # write the fake counts (or: -- --dir /some/folder, -- --today 2026-11-14)
STATS_ENABLED=1 STATS_KEY=dev-dashboard-key npx vite dev     # then open /admin and type dev-dashboard-key
npm run stats:seed -- --clear           # remove them again (the dashboard shows its empty state)
```

Use the same `STATS_DEV_DIR` for the seed (`--dir`) and the dev server if you do not want `.stats-dev/`.

## AI keys

Ask answers from the app's own offline engine first (see "Ask, offline" below). Only
when the engine is not sure does the server call an online model, and the daily
briefing uses it too. That model is GLM, on its free tier. Gemini was removed on
2026-11-14: `GOOGLE_API_KEY` and `GEMINI_API_KEY` are ignored. Set this in Netlify
under Site configuration → Environment variables, or in a local `.env`:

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

## Moving to a new address (the bridge)

A browser ties a student's saved settings to one web address, so a new address starts empty. When the app moves, `bridge/`
is a tiny static site for the OLD address: it sends students to the new one and carries their settings along, after a `#`
(which a browser never sends to any website). `npm run bridge:build` makes it (`bridge-dist/`, not in git; the new
address is the one line in `bridge/config.json`), `takeMoved` in `src/lib/state/settings.svelte.js` receives it before
the first render, and `scripts/bridge-e2e.mjs` tests the whole move in a real Chrome. What students see, what comes
along and what does not, the deploy steps in order and how to undo it: `docs/moving-hosts.md`.

## Deploy

Netlify builds the site itself (`netlify.toml` runs `npm run build`). Dragging a
folder onto Netlify Drop no longer works, because the source has to be built
first. Either connect the Netlify site to this repo on GitHub, or deploy from
this folder:

```bash
npx --yes netlify-cli deploy --build --prod
```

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

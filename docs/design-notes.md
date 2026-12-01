# Design notes: layout, glass, sizes, fonts, wallpaper

> For: design and front-end work. Moved here from the README without changing what it says (only paths, links and "above/below" pointers were updated).

## Desktop layout

**Desktop layout:** the content box is one token, `--page-max` (1240px, 1400px from a 1680px window, 1560px from
2200px), shared by the capsule, `<main>` and every grid; with the sidebar the cap is on the box after the sidebar's
offset, centred in the free area. A page is a size container (`@container page`), so every layout switch (Home's two
columns at 800px, the Calendar's at 840px, Settings' two and three columns at 700px and 1360px) follows the width the page
is given, not the window's; the Home hero is ONE column at every width, as on Nov 16 (the eyebrow, the state, the day's
name, the schedule line, the countdown on its own row, its caption, the day bar and the week; a long name is clamped to
three lines from a 651px window). The type roles
(`--type-body`, `--type-secondary`, `--type-fine`) are the desktop column on a fine pointer from 861px and step one rung up
from 1680px. `src/lib/guards/layout.spec.js` pins the stylesheets and `scripts/layout-smoke.mjs` measures the result.

## Glass

**Glass:** glass is only the functional layer: the top bar, sidebar, Ask button, dialogs and
toasts. Cards, rows and fields are solid, the Home Ask field (a text-field capsule inside its card) included. Every glass surface is `.glass` in `src/app.css` (blur on
`::before`, highlight on `::after`) and `data-material` picks Clear (blur 3: the top bar, the Ask button), the default Regular (blur 8: sidebar, dialogs, toasts) or Opaque (blur 22). Buttons are
grey glass pills; pressing one runs `src/lib/ui/glass-interact.js`, vendored from the design system's
hand-off (do not edit its logic, re-copy it). The production minifier must keep both
`-webkit-backdrop-filter` (written first) and `backdrop-filter` in every rule, so after a CSS change
check the built CSS (`.svelte-kit/cloudflare/_app/immutable/assets/*.css`), not just the dev server: the counts of
`-webkit-backdrop-filter` and `backdrop-filter` must match, with the prefixed form first in each rule.

## Sizes are tokens

**Sizes are tokens:** a touch target is `--target-touch` (44px), a pointer target `--target-pointer` (28px), a button, an icon
button and a nav link with a pointer `--control-h` (36px, compact buttons included: `docs/design-deviations.md`), an event dot
`--dot-size`, and the system's control padding `--pad-control` (10px) and `--field-pad-x` (14px). `src/lib/guards/sizes.spec.js` reads every
stylesheet and fails if a literal `44px` or `28px` comes back, or a listed declaration takes a raw size again.
Under reduced transparency or more contrast every glass surface becomes the 97% `--modal-bg`.

## Fonts

**Fonts:** the design system's two variable faces, kept on the site and never fetched from another one.
Quicksand (wght 300 to 700) sets the text through `--font-body`; Nunito (wght 200 to 1000) sets titles through
`--font-display` and every number that ticks or lines up in a column through `--font-numeric` (the display face
under a role name, not a third family). The reason is in the files: Quicksand's ten digits are ten different widths
(0.363 to 0.614 em) and neither font has a `tnum` feature, so a ticking number in Quicksand jitters, while Nunito's
ten digits are exactly 0.600 em wide at every weight (`src/lib/guards/fonts.spec.js` reads that from the font bytes). So every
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
px, 700 22 px), so the digits are `--fw-hero` (700, the stem the old 600 had) in both looks. The hidden probe the
digits are measured on is drawn at `--fw-clock-probe` (800): it was the glass digits' weight and is kept so the size the digits
are fitted to stays exactly what it was (Nunito's ten digits are 0.600 em at every weight, so the width of the numbers does not
change with it). **There are no glass digits any more** (they were cut out of a magnified copy of a calm photo, with an
outside-only edge, a paint room for the 4's crossbar and a rim that was held back while a glyph rolled): on the owner's own test
photos they read at 1.8:1 (dark) and 2.1:1 (light), the grey, broken look the owner had hated on the flat ground, so a
wallpaper gets the plate, and the code that made them (`glass-ground.js`, `legibility.js`, the photo decoding) and their
tokens (`--clock-glass-*`, `--clock-rim-ms`) are gone. No rule strokes a digit or clips a background to it (pinned by
`src/lib/guards/fonts.spec.js` and `src/lib/clock/clock-ink.spec.js`), which also means no rolling digit can show the variable font's
overlapping contours as seams. **Text at phone widths:**
Quicksand is wider than the face the labels were fitted to, so short labels that wrap use `text-wrap: balance` (the
Home eyebrow, the facts' second lines, Settings labels and footer, the calendar status chip, update-log titles, which
are two lines and then an ellipsis), the briefing paragraph uses `pretty`, the facts' second lines break only between
their parts (`keepParts` in `src/lib/ui/wrap.js`), the glass week strip's columns are never narrower than their widest word
from 360 px up and break a word at a hyphen below it, the admin split figure's percent column is 5ch so "100%" fits, and
the licence in the Settings footer is a link to `/licenses/OFL.txt`, in ink (the blue link is 2.8:1 on a plate over a
dark photo). Neither face has an italic: `font-synthesis: none`,
none is used.
To swap a font file, replace it in `src/lib/assets/fonts/` and update its version in the spec.

## Wallpaper (opt-in)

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
is a solid capsule inside its solid card. Every place the app knowingly differs from the design system is listed, with its numbers, in `docs/design-deviations.md`.

## The lens

The lens (`src/lib/ui/glass-lens.js`, ported from the design system's Lens page) bends the page at the rim
of the floating capsules only (the top bar, the Ask button; height 16, amount 34 from the
`--glass-lens-*` tokens): Chromium only, off under reduced transparency or more contrast, and every other
browser keeps the plain blur, because Safari and Firefox drop the whole `backdrop-filter` if it holds `url()`.

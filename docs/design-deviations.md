# Named deviations from the design system (the maker's design system v19, General layer)

Where Spartan Go knowingly does not follow the system, with the numbers, so each one is a decision and not a drift.
Everything else in the chrome and the foundations follows the system; `src/lib/guards/chrome.spec.js` pins it (every v19 token
the app defines, in both themes; the focus ring; the icon box; the toast; the skip link; the callout).

## D2. Phone navigation is the top capsule at every width (owner decision)

- System: `components/bars` hides the links at 760px and under and adds a menu button that opens a Popover menu;
  `glass/tabbar` (a 64px glass tab bar of two to five tabs) is the phone's primary navigation.
- App: the capsule keeps the brand and three links (Home, Calendar, Settings) from 1440px down to 320px. Measured: the
  capsule is 358 x 56 at 390px and 288 x 56 at 320px, with no horizontal scroll. There is no bottom tab bar, no menu
  button and no drawer.
- What does follow the system: the links are at least 36px high with a pointer and 44px on touch (`components/bars`
  Accessibility), the sidebar rows are 44px on touch, and a skip link comes before the bar.
- Where: the comment above `.site-header` in `src/app.css` ("NAMED DEVIATION D2").

## D3. The wallpaper feature and its legibility tints (owner feature)

- System: `foundations/elevation` "No orbs, meshes or wallpapers behind chrome"; `glass/materials` "Raise the tint to
  make text readable: change the material, or use a solid surface"; `glass/adaptive` allows a tint of 12 to 90% from a
  measured 5 x 5 sample of the ground, with a 1 s ease.
- App, only while a wallpaper is on (off by default): the capsule, sidebar, Ask pill, toast and the Home plates take a
  fixed 50% tint (`--glass-plate-light`, `--glass-plate-dark`) instead of the 12% / 14% Clear tint, and a light dialog
  over a photo takes 80% (`--glass-dialog-photo-light`) instead of 70%.
- Numbers: the 50% tint is solved once for the worst possible photo. Light: a black pixel under the 14% wash is
  #222223, and 50% white over it is #919191, which holds 6.2:1 for `--text-primary` (the 12% Clear tint would hold
  1.9:1). Dark: a white pixel at 62% is #9e9e9e, and 50% of #1c1c20 over it is #5d5d5f, which holds 6.6:1 for white (the
  14% tint would hold 3.4:1). The 80% dialog tint exists because the blue link measured 4.39:1 at 70% over a near-black
  photo. Measured over calm, bright and busy photos in both themes, every plate label is 4.5:1 or better at the 5th
  percentile.

## D4. RETIRED: the Home countdown on the flat ground was tinted glass with gradients

- It was an owner request: with no wallpaper the digits were tinted glass (two real gradients cut to the glyph, a lit rim
  and a soft shadow). It recorded a deviation from `glass/text` and from the ban on gradient text. With no photo behind
  them the glass read as grey, broken glass, and the owner asked for the Nov 16 hero back (commit c9c1260).
- Now: with no wallpaper the countdown is plain two-tone ink, the system's own text colours: the first unit in
  `--text-primary`, the unit after it in `--text-secondary`, both the same size, the hero weight, tabular. No gradient, no
  rim, no shadow, no glass. There is no deviation on the flat ground any more; the `--clock-flat-*` tokens and the flat glass
  rules are gone. Over a wallpaper the countdown is the same plain ink on a Regular glass capsule (the plate), for EVERY photo.
  Before, a calm photo got glass digits cut from a magnified copy of itself (`glass/text`, the documented 3:1 exception in
  the README): measured from the pixels on the test photos they read at 1.8:1 (dark) and 2.1:1 (light), pale and washed out,
  the same grey, broken look the owner hated on the flat ground. They are gone with their rim, their paint room, the photo
  decoding and the legibility test that chose them (`glass-ground.js`, `legibility.js`, `wallpaper-photo.js`). The plate holds
  6.2:1 or better for ink in the worst case the tint was solved for (D3) and is read back from screenshot pixels by the clock
  smoke on calm dark, calm light, bright and busy photos in both themes.
- Contrast, from the tokens (`src/lib/clock/clock-ink.spec.js`) and as drawn (`scripts/clock-smoke.mjs`): the first unit 17.0:1 in
  light and 17.0:1 in dark; the lighter grey 4.66:1 in light and 6.61:1 in dark at rest, and 3.32:1 and 4.89:1 at the lowest
  point of the last minute's breathing (the floor for large text is 3:1).
- The shipped 2.3 release note (`src/lib/updates/changelog.js`) still says the digits are "tinted glass on the plain page" and that the
  Home title and the countdown sit side by side. It is a record of what shipped on 2026-11-20 and is left as written. The 2.4
  entry (November 30, 2026) says what changed and that it replaces that look: plain two-tone numbers (black and grey in the light theme, white and grey in the dark one), the title, countdown and day bar in
  one column at the top of Home, a frosted capsule under the countdown over a wallpaper, and a long class name that no longer pushes the page sideways. `src/lib/updates/release-2-4.spec.js` pins
  that the 2.3 entry is untouched. `docs/archive/stage-spec.md` is the first design record of the
  Stage for the single-file app; its section 0 says what the SvelteKit app does now.

## D3b. A dialog's links over a wallpaper are the primary ink

- System: links are `--link`, the accent.
- App, only while a wallpaper is on: inside a dialog the link and accent text are `--text-primary` (underlined, as every
  link is in running text), because the dark dialog's blue link measured 3.3:1 over a bright photo and the tint cannot be
  raised further without making the dialog opaque (the same finding as D3's plates).

## Smaller ones

| Where | System | App | Why |
| --- | --- | --- | --- |
| Compact buttons are one height | `components.md`: compact is `6px 12px` at `--font-size-sm`; the `glass/button` page draws a 48px capsule and a 40px compact, which are the Glass Lab's capsules | `.btn--compact`, glass or solid (`.btn-primary.btn--compact`), is `--control-h` (36px: the icon button's size, and the 36px `.input--compact` of `components.md`) high with a fine pointer and `--target-touch` (44px) with a coarse one; its padding and type stay `6px 12px` at 13px. The default `.btn` keeps the README's `10px 20px`: 40.5px with its hairline, 39.5px for the borderless solid `.btn-primary` (a dialog's Done), and 44px on touch | the compact buttons were 30.9px (Choose photo, Update calendar, the Ask chips), 28.9px for the solid Copy share link (no hairline) and 36px for Today, side by side; the system gives one pointer height (36) and one touch height (44), so a row of compact buttons now shares it. Measured at 1440x900 on Home, the Calendar, Settings and the Privacy dialog: every compact button is 36px, every one on touch 44px |
| Reduced transparency | `glass` overview sample keeps a 1px edge on `.glass::after` | specular off, capsule shadow kept | `foundations/elevation`, `foundations/accessibility`, the README and components.md all say highlight off |
| `--fw-small` | 400 (General) | 500 | Quicksand at 400 is about 27% lighter than the system face it replaced; the system's own weight map for Quicksand has 500 |
| Toast length | about 3 s, up to 9 s | 3 s at least, scaled by length, 9 s at most | the web app's call, accepted 2026-11-07; hover or focus still pauses it and it stays 2.5 s more |
| Toast position | bottom of the screen | 84px up (24 + the 48px Ask pill + 12) | it must not sit on the Ask pill |
| Toast while a modal dialog is open | n/a | a toast sent while a dialog is open (the on-device AI's "ready", a calendar refresh) is held until the dialog closes, only the latest is kept, and it then shows for its full time; it was shown above the dialog, over its Done button, and the live region behind a modal is inert, so it was never announced. A toast already on screen when a dialog opens goes at once (a watcher on the dialogs' `open` attribute, running only while a toast is showing), because it is above the dialog in the top layer and would cover Done | the platform makes everything outside a modal inert; the one-time privacy notice was already held back the same way (`src/lib/ui/toast.svelte.js`, `dialogOpen`) |
| Current nav link | the capsule's links change colour only | the current link is a neutral selected-fill pill | the capsule is `.site-header--media` (all links are full ink), so the pill is the only cue that is not colour |
| `aria-current` | `"true"` | `"page"` | the more specific valid token |
| Sidebar | 200px, a solid drawer at 900px and under | 220px glass from 901px, 200px at 900px and under (the system's number), glass from 861px | the drawer is a phone idiom; the app has no menu button (D2), so the sidebar stays docked and glass from 861px |
| Side-nav band | `.nav-band` 280px over 252px of body padding (components/sidebar) | `.nav-band` 252px (`--side-content`), the width the page's padding is | the page begins at 252, so a 280px band lay 28px over the first letters of every page and blurred them (measured at 1280 and under); a 252px band's masks are all clear at its edge |
| Content box | 1240px capsule, one `--page-max` | 1240px to 1679px, 1400px from 1680px, 1560px from 2200px; in side-nav mode the cap is on the box after the sidebar's offset, centred in the free area | layout-and-spacing: a dashboard or app screen is 100% wide with 24 to 40px of padding, a hero or showcase a 1400px cap; the capsule and the page share the one token, so their edges stay one line |
| Home hero's label under the numerals over a photo | glass chip `font-size-xs` (12px) | `font-size-md` (15px) on a desktop (fine pointer, 861px and up); 12px stays on a phone and a tablet | owner decision: the label names a 136 to 150px numeral and 12px was a ratio of 12 to 1; the chip's padding and edge are the system's |
| Home hero's title on a desktop | Hero display `6xl` (68px) on the landing page | Page display `5xl` (56px), one rung smaller (44px) for a name over 20 characters, three lines at most | the hero is the page's own headline, not a landing page's, and a name the student chose must never set its height; the phone keeps `6xl` |
| Leading of small text on a desktop | fine print 1.5, uppercase and smallest labels 1.3 | the same on a desktop with a fine pointer; a phone and a tablet keep the body's 1.65 they inherited | the phone's layout is not changed in this pass; the roles are `--leading-fine` and `--leading-caps` |
| Desktop type column from 1680px | desktop body 15, secondary 13, fine print 12 | from 1680px with a fine pointer one rung up: 17 / 16 / 15 / 13 (the system's own phone, tablet and site column), through the same role tokens | owner decision: at 2560 the 15px column reads small; nothing is invented, the rungs are the system's |
| Fine-pointer fields | input `10px 14px`, 44px high with 17px text for touch | 40px high with the Body role (15, or 17 from 1680px) on a desktop with a fine pointer; 44px and 17px stay on a phone, a tablet and any coarse pointer | layout-and-spacing: "Pointer-only UIs can use 28 to 40px controls"; the 17px is the iOS zoom guard, which a mouse does not need |
| Component recipes on a desktop | the type-role table has a Desktop column (secondary 13, fine print 12) | a control or a component the system gives its own size in `components/*` keeps that size on every platform: segmented `font-size-xs` (12), callout text `font-size-md` (15), the message label `font-size-xs`, and the buttons, chips, nav links, toast, badge and the compact button, whose sizes are recipes and not roles. Text that is only a role (a form label, a hint, the week strip's notes, the class form's labels, a description) takes the role token and steps with the column | the roles are for running and secondary text; a control's size is part of its recipe, and the system lists those sizes per component. Listed so each is a decision: `.seg button`, `.msg-model`, `.callout`, `.modal-row`, the dialogs' copy, `.btn`, `.btn--compact`, `.chip`, `.navbtn`, `.navlink`, `.toast`, `.badge`, `.brand`, `.skip`, `kbd`, and the Calendar's `.dnum` and `.clabel`. Measured from 1440 to 1680 (every text node of Home, the Calendar and Settings), the nodes that do not step are these, the uppercase labels (13, the same on every platform) and the headings |
| Countdown size by look | one size on every ground | with no wallpaper the countdown is the token, `--font-size-clock` (Nov 16's `clamp(64px, 11vw, 136px)`, 150px from 1680) or what the column holds, whichever is less; one size for a width, whatever the text, because both `min` and `sec` are measured (64px at 390 wide, 136 at 1440 and 1280 with the sidebar, 150 from 1680). Over a photo the digits are on the plate, which is smaller by its padding (the same cap as the ink on a desktop, so a wallpaper does not change the size of the countdown; the capsule's padding comes out of the column) | the hero is one column at every width, so the numerals no longer share a cell with the head; a phone's ink numerals are Nov 16's 64px, the size the owner chose. The plate is a capsule round the digits and its padding comes out of the same column |
| Home hero is one column on a desktop | `landing-pages`: a hero beside its showcase is allowed, and the earlier build set the head and the countdown side by side from a 640px column | one column at every width: the head, then the countdown on its own row, its caption, the day bar and the week; with a wallpaper, the head card, the countdown on its plate and the foot card | owner decision, 2026-11-29: they chose Nov 16's stacked hero over the side-by-side one. A cost, measured: with a wallpaper at 1280x720 the foot card (day bar and week) ends under the fold (the week begins above it), where the side-by-side hero had it all above; with no wallpaper the week still ends above the fold and the facts begin above it |
| Settings columns | the card grid is `repeat(auto-fit, minmax(260px, 1fr))` | CSS columns (2 from a page 700px wide, 3 from 1360px), a column under 420px takes the phone's row (the control under its label) | the document order is the reading order and the tab order, and a card is whole in one column, so a grid of rows (which would read across) is not used. 700px is the least a column of two can be, and the eight accent swatches are two sets of four that take what the label leaves: all eight in one row when they fit beside it, 4 + 4 when they do not (measured at every size from 1024 to 2560 in both navs: never 6 + 2, 7 + 1 or 5 + 3). With the optional Offline card (Chrome's on-device AI) the two columns end up to 222px apart before the classes card: five cards that cannot be split or reordered have no better division |
| Icon glyph | top-left in its 1em box (flex default) | centred in the box | the system says "about 12% padding", which is 6% a side |
| Dialog exit | `foundations/motion`: "Closed overlays use visibility, not display" | a native `<dialog>` closes at once (it arrives with `modal-in`, 0.22s) | the exit needs `transition-behavior: allow-discrete` and `@starting-style` (Safari 17.4, Firefox 129): not applied, an owner call. The `.modal` rules belong to the overlays stream |
| Toast hidden state | `foundations/motion`: "Closed overlays use visibility, not display" | the capsule leaves with a 0.15s fade and then takes `hidden` (display none) | the system's own `glass/toast` code does exactly this (`el.hidden = false` / `hidden`) |

## Token aliases kept for older code

`--tint-neutral` (is `--glass-btn-base`) is the one alias left: the button rules still read it. `--film` and `--film-filter`
(older names of `--glass-btn-film` and `--glass-btn-filter`) had no reader and are removed; the system names are the
only names now. Also removed because nothing read them: `--glass-edge`, `--on-accent`, `--text`, `--text-2`, `--text-3`.
`--font-rounded` is kept although no rule reads it: the system's own `tokens.css` declares it (the system stack), so the
app declares it too and `src/lib/guards/fonts.spec.js` pins it. After merging branches, `chrome.spec.js` fails if any `var(--x)`
in the app has no definition, or if a token named above comes back.

## Tokens the system defines that the app leaves out on purpose

The brand layer (`brand-*`, `code-*`, `bubble-user`, `art-opacity-*`) and components the app does not have (tab bar,
magnifier, blur strip, slider track, magnifier inner shadow). `blur-strip-*` is "Reference only: the design system's own products do
not use it": the app's `.nav-band` and `.edge-blur` are the scroll edge the Elevation page describes.

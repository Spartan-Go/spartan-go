# Named deviations from the design system (the maker's design system v19, General layer)

Where Spartan Go knowingly does not follow the system, with the numbers, so each one is a decision and not a drift.
Everything else in the chrome and the foundations follows the system; `src/lib/chrome.spec.js` pins it (every v19 token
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

## Smaller ones

| Where | System | App | Why |
| --- | --- | --- | --- |
| Reduced transparency | `glass` overview sample keeps a 1px edge on `.glass::after` | specular off, capsule shadow kept | `foundations/elevation`, `foundations/accessibility`, the README and components.md all say highlight off |
| `--fw-small` | 400 (General) | 500 | Quicksand at 400 is about 27% lighter than the system face it replaced; the system's own weight map for Quicksand has 500 |
| Toast length | about 3 s, up to 9 s | 3 s at least, scaled by length, 9 s at most | the web app's call, accepted 2026-11-07; hover or focus still pauses it and it stays 2.5 s more |
| Toast position | bottom of the screen | 84px up (24 + the 48px Ask pill + 12) | it must not sit on the Ask pill |
| Toast behind a modal dialog | n/a | it is shown above the dialog (a popover in the top layer), but while the dialog is open the page is inert, so hovering the toast does not pause its timer | the platform makes everything outside a modal inert |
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
| Icon glyph | top-left in its 1em box (flex default) | centred in the box | the system says "about 12% padding", which is 6% a side |
| Dialog exit | `foundations/motion`: "Closed overlays use visibility, not display" | a native `<dialog>` closes at once (it arrives with `modal-in`, 0.22s) | the exit needs `transition-behavior: allow-discrete` and `@starting-style` (Safari 17.4, Firefox 129): not applied, an owner call. The `.modal` rules belong to the overlays stream |
| Toast hidden state | `foundations/motion`: "Closed overlays use visibility, not display" | the capsule leaves with a 0.15s fade and then takes `hidden` (display none) | the system's own `glass/toast` code does exactly this (`el.hidden = false` / `hidden`) |

## Token aliases kept for older code

`--tint-neutral` (is `--glass-btn-base`), `--film` (`--glass-btn-film`), `--film-filter` (`--glass-btn-filter`). The
system names are primary. Removed because nothing read them: `--glass-edge`, `--on-accent`, `--text`, `--text-2`,
`--text-3`. After merging branches, `chrome.spec.js` fails if any `var(--x)` in the app has no definition.

## Tokens the system defines that the app leaves out on purpose

The brand layer (`brand-*`, `code-*`, `bubble-user`, `art-opacity-*`) and components the app does not have (tab bar,
magnifier, blur strip, slider track, magnifier inner shadow). `blur-strip-*` is "Reference only: the design system's own products do
not use it": the app's `.nav-band` and `.edge-blur` are the scroll edge the Elevation page describes.

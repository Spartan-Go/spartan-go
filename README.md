# Spartan Go

A bell-schedule app for La Cañada High School, inspired by LCHS Go. It syncs
the school's live calendar so minimum days, assemblies and days off update
themselves, and it has a daily AI briefing and an Ask box.

Live: https://spartan-go.netlify.app

## Stack

- **SvelteKit 3 / Svelte 5** (runes), JavaScript with JSDoc types checked by `svelte-check`
- **Netlify** via `@sveltejs/adapter-netlify`: the pages are prerendered, and
  `src/routes/api/*` run as one Netlify Function
- **Vitest** for the schedule engine, **ESLint + Prettier** for style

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
                    (wallpaper.svelte.js)
src/lib/ai/         the Ask prompt, answer validator and cleaner, shared by the
                    server and the on-device model
src/lib/components/ Stage, day rail, week strip, AI panel, modals, Toast, Wallpaper
                    (the fixed photo layer behind the app)
src/lib/            glass-interact.js (press glass, vendored)
                    (the Settings switch drag), toast.svelte.js (the toast state)
src/lib/server/     server-only: iCal parsing, the free AI provider chain
src/routes/         Home, /calendar, /settings, and /api/{calendar,summary,ask}
static/             icons, manifest, and the service worker (offline support)
```

**Changing bell times:** edit `SCHEDULE` in `src/lib/schedule/data.js`, then run
`npm test`.

**Glass:** glass is only the functional layer: the top bar, sidebar, Ask button, composer, dialogs and
toasts. Cards, rows and fields are solid. Every glass surface is `.glass` in `src/app.css` (blur on
`::before`, highlight on `::after`) and `data-material` picks Clear (blur 3: the top bar, the Ask button,
the composer), the default Regular (blur 8: sidebar, dialogs, toasts) or Opaque (blur 22). Buttons are
grey glass pills; pressing one runs `src/lib/glass-interact.js`, vendored from the design system's
hand-off (do not edit its logic, re-copy it). The production minifier must keep both
`-webkit-backdrop-filter` (written first) and `backdrop-filter` in every rule, so after a CSS change
check the built CSS (`build/_app/immutable/assets/*.css`), not just the dev server: the counts of
`-webkit-backdrop-filter` and `backdrop-filter` must match, with the prefixed form first in each rule.
Under reduced transparency or more contrast every glass surface becomes the 97% `--modal-bg`.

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
stay solid and are never put on a plate. Dialogs keep their own 70% tint over the scrim, and the Ask composer
sits on a solid card. The countdown is one element (`role="timer"`, its text in `aria-label`) so it can be
restyled, glass digits included, without changing how it is read. Checked on near-white, near-black,
checker/stripe, wide-band and busy test photos in both themes at 1280 and 390 px, on Home, Settings and
Calendar, by sampling the real pixels behind every text box: no text sits bare on a photo, and all text on
glass holds at least 5:1 (large text needs 3:1).
The lens (`src/lib/glass-lens.js`, ported from the design system's Lens page) bends the page at the rim
of the floating capsules only (the top bar, the Ask button, the composer; height 16, amount 34 from the
`--glass-lens-*` tokens): Chromium only, off under reduced transparency or more contrast, and every other
browser keeps the plain blur, because Safari and Firefox drop the whole `backdrop-filter` if it holds `url()`.

## AI keys

The briefing and Ask use free tiers only (GLM first, then Gemini). Set these in
Netlify under Site configuration → Environment variables, or in a local `.env`:

- `ZHIPU_API_KEY` (GLM)
- `GOOGLE_API_KEY` (Gemini)

No paid model is ever called unless `LLM_ALLOW_PAID=1` is set. Keys stay on the
server; none of them reach the browser bundle.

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
  `spartan.live`, `spartan.wallpaper` and `spartan.brief.<MM/DD/YYYY>.<grade>.<early|late>`
- `spartan.wallpaper` is one data URL string (not JSON): a JPEG, at most 1600 px on the long side, quality
  0.82. Version 1.4 took the feature out but never deleted the key, so students who set a wallpaper before
  still have it, and it shows again by itself. Never rename or reshape it
- the service worker URL `/serviceWorker.js`
- the `?import=` share-link format (old links with `+` in them still import)

`docs/port-acceptance-checklist.md` lists every behavior the app must keep.
To check the engine against the pre-SvelteKit version:
`LEGACY_HTML=/path/to/old/index.html npx vitest run parity`.

---

Not an official school app. Icons: Solar Icon Set, CC BY 4.0.

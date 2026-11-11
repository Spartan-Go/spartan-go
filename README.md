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
                    clock, briefing, the Chrome on-device AI
src/lib/ai/         the Ask prompt, answer validator and cleaner, shared by the
                    server and the on-device model
src/lib/components/ Stage, day rail, week strip, AI panel, modals, Toast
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
  `spartan.live`, and `spartan.brief.<MM/DD/YYYY>.<grade>.<early|late>`
- the service worker URL `/serviceWorker.js`
- the `?import=` share-link format (old links with `+` in them still import)

`docs/port-acceptance-checklist.md` lists every behavior the app must keep.
To check the engine against the pre-SvelteKit version:
`LEGACY_HTML=/path/to/old/index.html npx vitest run parity`.

---

Not an official school app. Icons: Solar Icon Set, CC BY 4.0.

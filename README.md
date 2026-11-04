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
                    engine, Home/Calendar/briefing/Ask models. Tested.
src/lib/state/      shared $state: settings, live calendar, clock, briefing
src/lib/components/ Stage, day rail, week strip, AI panel, modals
src/lib/server/     server-only: iCal parsing, the free AI provider chain
src/routes/         Home, /calendar, /settings, and /api/{calendar,summary,ask}
static/             icons, manifest, and the service worker (offline support)
```

**Changing bell times:** edit `SCHEDULE` in `src/lib/schedule/data.js`, then run
`npm test`.

## AI keys

The briefing and Ask use free tiers only (GLM first, then Gemini). Set these in
Netlify under Site configuration → Environment variables, or in a local `.env`:

- `ZHIPU_API_KEY` (GLM)
- `GOOGLE_API_KEY` (Gemini)

No paid model is ever called unless `LLM_ALLOW_PAID=1` is set. Keys stay on the
server; none of them reach the browser bundle.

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

- localStorage keys `spartan.settings`, `spartan.names`, `spartan.meta`, and
  `spartan.brief.<MM/DD/YYYY>.<grade>.<early|late>`
- the service worker URL `/serviceWorker.js`
- the `?import=` share-link format (old links with `+` in them still import)

`docs/port-acceptance-checklist.md` lists every behavior the app must keep.
To check the engine against the pre-SvelteKit version:
`LEGACY_HTML=/path/to/old/index.html npx vitest run parity`.

---

Not an official school app. Icons: Solar Icon Set, CC BY 4.0.

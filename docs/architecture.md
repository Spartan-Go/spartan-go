# Architecture: the stack and where things live

> For: people building on it.

## Stack

- **SvelteKit 3 / Svelte 5** (runes), JavaScript with JSDoc types checked by `svelte-check`
- **Cloudflare Pages** via `@sveltejs/adapter-cloudflare`, pinned to the **8.x** line (9.x builds for Workers only):
  the pages are prerendered and served as static files, and `src/routes/api/*` run in the Pages Worker
  (`_worker.js`, on Cloudflare's `workerd` runtime). **Cloudflare D1** (a SQLite database) holds the optional usage
  counters (see [Usage counts](usage-counts.md)). Settings are in `wrangler.jsonc` and `_headers`
- **The old Netlify address** is a second build target of the same code: `DEPLOY_TARGET=netlify` loads
  `@sveltejs/adapter-netlify` (pinned) instead, and the counters live in Netlify Blobs. Everything that depends on the host sits
  in `src/lib/server/host/`; the app imports it as `#host` (an entry of `package.json` "imports"; `vite.config.js` points it at
  the Netlify file for a Netlify build). How to deploy it: [deploying-netlify.md](deploying-netlify.md)
- **Vitest** for the schedule engine, **ESLint + Prettier** for style
- **Quicksand and Nunito**, the design system's two variable fonts, bundled with the app (see [Fonts](design-notes.md#fonts))

## Where things live

(`src/lib/README.md` is the one-page version of the `src/lib` part, and `scripts/README.md` lists every script.)

```
src/lib/schedule/   pure logic, no UI: bell tables (data.js), the day-type
                    engine, Home/Calendar/briefing models, and the offline
                    answer engine (answers.js). Tested. daylabel.js: a day in
                    words for a screen reader
src/lib/state/      shared $state: settings, live calendar (saved for offline),
                    clock, briefing, the Chrome on-device AI, the wallpaper
                    (wallpaper.svelte.js), the "What's new" card's saved
                    version (whatsnew.svelte.js), the anonymous usage counts (stats.svelte.js),
                    yourName.js (cleans the first name for the Home greeting) and yourName.svelte.js (where it is
                    saved, on the phone only, as `spartan.name`; read by Settings and Home and nothing else)
src/lib/ai/         the Ask prompt, answer validator and cleaner, shared by the
                    server and the on-device model; model-label.js: the model named under an
                    Ask reply
src/lib/components/ Stage, day rail, week strip, AI panel, modals, Toast, Wallpaper
                    (the fixed photo layer behind the app), WhatsNew (the
                    first-open card after a medium or large update), Switch (the Settings Switch;
                    its state is ui/switch.svelte.js)
src/lib/clock/      the Home countdown: clock-style.js (which look it takes and how big),
                    clock-glyphs.js (the countdown as keyed cells), clock-roll.js (the change
                    animation), clock-motion.js (its numbers), clock-gate.js (whether it plays)
src/lib/ui/         small helpers the screens share: toast.svelte.js (the toast state), icons.js,
                    tokens.js (design tokens read back safely), hero.js (the Home title's length
                    tiers), callout.js (the bold lead clause of a Callout), radio-group.js (arrow keys
                    for segmented controls and swatches), focus-reveal.js (keyboard focus scrolls a
                    sideways row, the Ask chips, to show the whole chip), switch.svelte.js,
                    wrap.js (keepParts: line breaks for "a · b" lines), glass-interact.js and
                    glass-interact.css (press glass, vendored: do not edit its logic, re-copy it),
                    glass-lens.js (the lens at the rim of the floating capsules)
src/lib/updates/    changelog.js (the update log and the card's text), whatsnew.js (which update
                    gets a card: pure, tested)
src/lib/stats/      the optional usage counts: stats-shared.js (the ping schema and the name
                    cleaning, shared by the phone and the server), privacy.js (the plain-words text
                    the Settings card, its dialog and docs/privacy.md all use), adminView.js (the
                    owner's dashboard as pure functions: reads the summary, makes every figure and
                    the Impact sentences; tested; its SVG chart and bar lists are in
                    components/admin/, no chart library)
src/lib/server/     server-only: iCal parsing (the server identifies itself as a normal browser when it reads the
                    district's calendar feed, because the district's website only answers browsers),
                    the free AI provider chain, and the usage counters
                    (stats.js: the rules, pure and tested; statsStore.js: the store interface and D1 on Cloudflare,
                    statsBlobsStore.js: Netlify Blobs on the old address, statsFileStore.js: files under .stats-dev/
                    everywhere else; statsService.js: what is written;
                    statsHttp.js; runtime.js: "am I in the Worker?"; d1Fake.js: a D1 stand-in for tests, real SQLite).
                    host/ is the part that depends on where it runs, imported as #host: cloudflare.js (the default)
                    and netlify.js (with memoryCache.js, the calendar's cache there), the same names in both
src/lib/guards/     tests that read the code, the CSS and the docs and fail when a promise is broken:
                    chrome.spec.js (the design system's tokens and chrome; ds-tokens-v19.json is its
                    fixture), fonts.spec.js, layout.spec.js, sizes.spec.js, forms-ui.spec.js,
                    adminShell.spec.js (what keeps /admin private), cfConfig.spec.js (the Cloudflare
                    settings), netlifyConfig.spec.js (the Netlify build's settings) and
                    deployingNetlify.spec.js (its runbook), serviceWorker.spec.js, nameStaysOnPhone.spec.js (the first
                    name typed for the Home greeting never leaves the phone) and homeGreeting.spec.js (the greeting
                    itself); and the three that guard the repo's public
                    face: publicDocs.spec.js (links, the README's shape, the folder maps, the credits),
                    publicSafety.spec.js (no home paths, e-mail addresses or keys in any file) and
                    docs.js (the file lists they share)
src/lib/bridge/     tests for the signpost site in bridge/ (the plan to move to one address)
src/routes/         Home, /calendar, /settings, /api/{calendar,summary,ask}, /api/stats/{config,ping,summary},
                    and /admin (the owner's dashboard, not linked from the app)
scripts/            seed-stats.mjs (fake usage counts for trying the dashboard: `npm run stats:seed`),
                    clock-smoke.mjs and layout-smoke.mjs (real-Chrome checks of the countdown and of the desktop layout,
                    against the production build: `CDP_PORT=9631 node scripts/layout-smoke.mjs http://127.0.0.1:4311`),
                    and the Netlify build's: deploy-target.mjs (which host a build is for), netlify-build.mjs and
                    netlify-check.mjs (build it and check it before a deploy), css-check.mjs (the glass blur is in the
                    built CSS) and gates.mjs (every check, for both hosts: `npm run gates`)
dev-with-keys.js    (at the root) starts the dev server with AI keys from a file of your own, so the AI features work on localhost
src/lib/assets/fonts/ the two font files; static/licenses/OFL.txt is their licence
wrangler.jsonc      the Cloudflare Pages settings: project name, compatibility date and flags, the D1 binding STATS_DB
_headers            response headers for the static files (the service worker, /admin); the adapter adds its own for /_app/
netlify.toml        the build settings and the same headers for the old Netlify site (used only by a Netlify build)
migrations/         the D1 table for the usage counters (0001_stats.sql), applied with wrangler
docs/               guides by audience, starting at docs/README.md: design-deviations.md (every place the app
                    knowingly differs from the design system, with the numbers), privacy.md (for the school's IT
                    team), and docs/archive/ (local-engine-spec.md: the Ask engine; google-integrations.md;
                    port-acceptance-checklist.md; stage-spec.md and design-audit.md are HISTORICAL: the v2.1 design
                    notes and the v19 migration audit use token names that no longer exist)
static/             icons, manifest, and the service worker (offline support)
bridge/             the signpost site for the OLD address (on hold: docs/bridge.md), built by `npm run bridge:build`
```

# Deploying to the old Netlify site

For the owner. The app is ONE codebase that builds for two hosts: **Cloudflare Pages** (the default, `npm run build`) and the **old
Netlify site** (`spartan-go.netlify.app`). On 2026-11-29 the owner decided that both stay up and both keep getting updates for the
next few months, so the signpost that would have replaced the old app (the bridge, `docs/moving-hosts.md`) is on hold.

Until this guide existed the repo could not build for the old site, so that site was frozen at version 2.3 (deployed 2026-11-20).

Nothing in this repo deploys anything by itself. You type every command below, in order. The last one (`--prod`) is the only one that
changes what students see, and you type it only after the draft looks right.

## How the two hosts differ (and what is the same)

- **One word picks the host.** `DEPLOY_TARGET` is `cloudflare` unless it says `netlify` (`vite.config.js`). The scripts set it for
  you: `npm run build` is the Cloudflare build, `npm run netlify:build` is the Netlify one, and `netlify.toml` tells Netlify's own
  build machines to run the Netlify one.
- **Do not `export DEPLOY_TARGET` in a terminal.** A terminal that keeps `DEPLOY_TARGET=netlify` would make a Cloudflare build write
  the wrong files. `npm run cf:check` (the first step of `npm run cf:deploy`) refuses to go on while it is set and says
  `unset DEPLOY_TARGET`.
- **The same on both:** the app and every page; the variable names (`ZHIPU_API_KEY`, `STATS_ENABLED`, `STATS_KEY`); every `/api`
  answer (the calendar, Ask, the briefing, the counters) and its headers; the privacy rules (counting ships OFF, needs
  `STATS_ENABLED` exactly `1` and a `STATS_KEY` of 16 or more characters, and keeps counters only, never a record of a phone).
- **Different:** only the few things that depend on the host. They sit in two small files, `src/lib/server/host/cloudflare.js` and
  `netlify.js` (`#host` is whichever one `DEPLOY_TARGET` picked). Only those files may import `cloudflare:workers`, use `caches` or
  import `@netlify/blobs`, so a build of one host contains no code of the other (a test and `npm run gates` both check).

| What                         | Cloudflare (default)                          | The old Netlify site                                                                                                                       |
| ---------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Build                        | `npm run build`, `npm run cf:deploy`          | `npm run netlify:build`, then the commands below                                                                                           |
| Server code                  | A Cloudflare Worker                           | One Netlify function (the pages are plain files in `build/`), `@sveltejs/adapter-netlify` 7.0.1                                            |
| The calendar answer is kept  | In Cloudflare's cache, for every phone nearby | In the memory of the running function (each copy of the function has its own), and Netlify's CDN may keep it too                           |
| An old calendar answer       | Renewed after the response, always            | Renewed after the response if Netlify allows it; if not, while the student waits, and an old answer is still handed out if the feed fails |
| Usage counters               | Cloudflare D1                                 | Netlify Blobs (nothing to create: every Netlify site has them), a separate count from Cloudflare's                                         |
| Settings (keys, counting)    | Pages secrets                                 | Environment variables in Netlify (step 2)                                                                                                  |
| `/calendar.html` and friends | Redirect to `/calendar`                       | Serve the page (as the old site always did)                                                                                                |

**What the old site needs that Cloudflare does not:**

- a Netlify login on this computer (step 4 opens your browser once; the repo never holds a token);
- the environment variables in step 2, and `netlify.toml`;
- care with credits: Netlify's plan may count every deploy, a draft too (look at your plan), so batch changes and deploy twice at
  most (one draft, one real).

## Before the first deploy

Netlify's screens now say **project** where older ones said **site**. This guide says Project configuration; older screens call it
Site configuration.

1. **Once: check the site is not linked to Git, and write down the way back.** Open the site in Netlify, then:
   - **Not linked.** Project configuration, Build & deploy, Continuous deployment should say there is no linked repository (the old
     site is deployed from this computer with the Netlify tool). **If a repository is linked, stop and ask**: with `netlify.toml`
     in the repo, a push to its production branch would build and publish the old site with no draft.
   - **The way back.** Open **Deploys** and note which deploy is marked **Published**: it is what students have now. Open the menu
     of an older deploy and check that it offers **Publish deploy**. That button is the one-click way back (see "The way back",
     below).
   - **The site's name.** The commands below say `spartan-go`, the first part of the old address, and the Netlify tool accepts a
     site name. If a command ever says it cannot find that project, use the site's id instead: Project configuration, General,
     Project details, "Project ID" (older screens: Site configuration, Site information; also `siteId` in `.netlify/state.json` if
     this folder was ever linked). Never put an id in a file of this repo.
2. **Once: set the settings in Netlify.** Project configuration, then Environment variables, then Add a variable. Give each one the
   scope **Functions** (the app reads them while it runs, not while it builds). Use the same names as on Cloudflare:

   | Name                               | Needed?                                                                                     | Value                                                                        |
   | ---------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
   | `ZHIPU_API_KEY`                    | For Ask and the daily briefing. Without it both answer 503 and the app uses its own answers | Your GLM key. Mark it secret. Never paste it into a file or a chat           |
   | `STATS_ENABLED` and `STATS_KEY`    | Only to turn counting on. **Leave both out for now.**                                       | `1`, and a long random key of 16 or more characters (`openssl rand -hex 24`) |
   | `GOOGLE_API_KEY`, `GEMINI_API_KEY` | Never. The app ignores them. Delete them if they are still there                            | (deleting cannot be undone, and you do not need the value; revoke the old Google key at Google, which deleting here does not do) |

   **Look at the list that is already there first:**
   - If `STATS_ENABLED` is already `1` on this site (it was added for version 2.2), counting will be on after the next deploy and
     the draft check below will say `{"enabled":true}`. Decide before you go on, and remove it if you do not want counting yet.
   - If `LLM_ALLOW_PAID` is there, it must not be `1`, `true` or `yes`: the app only uses the free AI chain.
   - Nothing else is needed: `DEPLOY_TARGET` is set by `netlify.toml` and by `npm run netlify:build`. A new value reaches the next
     deploy, not the one already live.

## Build, draft, check, publish

3. **Build it, in this folder, from the commit you mean to ship:**

   ```bash
   cd spartan-go
   git status --short
   npm ci
   npm run netlify:build
   ```

   What each line should print or do:

   - `git status --short`: Nothing. If it lists files, you are about to ship something that is not committed
   - `npm ci`: Installs exactly what `package-lock.json` says
   - `npm run netlify:build`: Builds, then ends with "The Netlify build looks ready (nothing was uploaded)". It first deletes
     `.netlify/functions`, the Netlify tool's saved zip of an earlier deploy, which the old site once went live with by mistake

   This is a rehearsal: the Netlify tool builds again by itself in step 4 (see there). If this build ends well, that one will too.

4. **Make a draft** (a private copy at its own address; the real site does not change). Log in once (your browser opens), then:

   ```bash
   NETLIFY_SITE=spartan-go
   npx --yes netlify-cli@27.20.1 login
   npx --yes netlify-cli@27.20.1 deploy --dir build --site "$NETLIFY_SITE"
   ```

   - **It builds once more before it uploads.** `netlify-cli` 27 does that by default: it runs the same `npm run netlify:build` that
     `netlify.toml` names, which takes about a minute longer. That is expected. It is also why `git status --short` must still
     print nothing: what is in this folder when you deploy is what ships.
   - **Copy the draft's address.** Look for `Deployed draft to` (a non-interactive terminal prints `Draft URL` instead): a link
     like `https://SOMETHING--spartan-go.netlify.app`.
   - **A warning about `cache-control` is harmless.** It may print "the same header is set twice with different cases". Header
     names do not care about capitals, and the two spellings are on different addresses (the adapter writes its own rule for
     `/_app/immutable/` in lowercase, `_headers` and `netlify.toml` use capitals).
   - `netlify-cli@27.20.1` is the version from the week of the last real deploy.

5. **Check the draft.** Put its address after `D=` (no slash at the end), then run the lines:

   ```bash
   D=PASTE-THE-DRAFT-ADDRESS-HERE
   for p in / /calendar /settings /admin /calendar.html; do curl -s -o /dev/null -w "$p %{http_code}\n" -A spartan-check $D$p; done
   curl -s -o /dev/null -w "/nope %{http_code}\n" -A spartan-check $D/nope
   curl -sI -A spartan-check $D/serviceWorker.js | grep -i cache-control
   curl -sI -A spartan-check $D/admin | grep -i -E "cache-control|x-robots-tag"
   curl -s -A spartan-check $D/ | grep -c -i -E "/.netlify/scripts|cloudflareinsights|data-cf-beacon"
   curl -s -A spartan-check $D/api/stats/config; echo
   curl -s -D- -o /dev/null -A spartan-check "$D/api/calendar?id=3" | grep -i -E "^HTTP|cache-control|x-calendar"
   curl -s -D- -o /dev/null -A spartan-check "$D/api/calendar?id=3" | grep -i -E "^HTTP|x-calendar"
   curl -s -X POST -H 'content-type: application/json' -A spartan-check -d '{"question":"When is lunch?","facts":"Lunch is at 12:00."}' $D/api/ask
   ```

   What each line should print or do:

   - `for p in / /calendar /settings /admin /calendar.html; do curl...`: Five 200s (here `/calendar.html` serves the page; on Cloudflare it redirects)
   - `curl -s -o /dev/null -w "/nope %{http_code}\n" ...`: 404
   - `curl -sI ... $D/serviceWorker.js | grep -i cache-control`: `no-cache`
   - `curl -sI ... $D/admin | grep -i -E "cache-control|x-robots-tag"`: `no-store`, and `noindex, nofollow`
   - `curl -s -A spartan-check $D/ | grep -c ...`: `0`: no script from Netlify (its Web Vitals / analytics add-ons put one in the page) and none
     from Cloudflare. `docs/privacy.md` says "no third-party script", and that is true only while this prints 0. If it prints more,
     turn the add-on off in Netlify (Project configuration, Analytics) and deploy again
   - `curl -s -A spartan-check $D/api/stats/config; echo`: `{"enabled":false}` until you turn counting on. If you get an HTML page or a
     404, the function did not deploy: stop, do not go on. If it says `{"enabled":true}` and you did not mean to count, remove
     `STATS_ENABLED` in Netlify (step 2) and deploy a new draft
   - the first `api/calendar` line: `200`, `cache-control: public, max-age=1800`, and `x-calendar-cache: miss` on the first request
     a copy of the function gets
   - the second `api/calendar` line: `200`, and usually `x-calendar-cache: hit`. It can say `miss` again, because Netlify may
     answer from a second copy of the function (each keeps its own memory). That is not a fault; many `miss` in a row is
   - `curl -s -X POST ... $D/api/ask`: An answer (with `ZHIPU_API_KEY` set); otherwise `{"answer":null,...}` with a 503, and the
     app uses its own answers

   Also open the draft address in a browser, and try `/calendar`, `/settings` and `/admin` there too: the Home page counts down,
   Calendar shows events, Settings opens, and `/admin` asks for the key. The `curl` lines only see status codes; a browser is the
   check for the page addresses.

6. **Publish, only when you have said yes.** This is the line that changes the real site, so it is on its own. Run it only after
   the draft checks above all looked right and you have decided:

   ```bash
   NETLIFY_SITE=spartan-go
   npx --yes netlify-cli@27.20.1 deploy --prod --dir build --site "$NETLIFY_SITE"
   ```

   - **If it asks "Would you like to unlock deployments"**, answer **No** (the default) and stop. That would change a setting of the
     site, which this guide does not do. Ask first.
   - **Then run step 5 again** with `D=https://spartan-go.netlify.app` (the real address). The line to watch is `/api/stats/config`:
     it must answer `{"enabled":false}` (unless you turned counting on). That proves the new function is the one that is live and
     not an old copy.

## The way back

- **Fastest:** Netlify, the site, **Deploys**, open the deploy you wrote down in step 1, **Publish deploy**. That puts back
  exactly the files and function students had. (Netlify normally keeps earlier deploys. This was not tried here, which is why
  step 1 asks you to check the button is offered.)
- **From the code:** check out the commit you want, run `npm run netlify:build`, then steps 4 to 6 with that build.

## Turning counting on at the old address (optional)

Counting is OFF. To turn it on, set `STATS_ENABLED` to `1` and `STATS_KEY` (step 2), deploy again (steps 3 to 6), and check that
`/api/stats/config` now says `{"enabled":true}`. Then open `/admin` on the old address and type the key. Good to know:

- **The old address has its own counters** (Netlify Blobs), separate from Cloudflare's (D1). The two dashboards are never added
  together, and a student who opens both addresses is counted on both. `docs/privacy.md` says this too.
- **A draft counts into the same counters as the live site.** Drafts normally get the site's settings and its one Blobs store, so
  while counting is on, what you open in the step 5 browser check is counted.
- **If a ping answers 500 after you turn it on,** open the function's log in Netlify (Logs, then Functions).
  `stats: could not save a count (MissingBlobsEnvironmentError)` means Blobs did not hand the function its settings; counting
  then does nothing, and nothing is kept anywhere else.

## Two limits to know

- **Netlify stops a function after 10 seconds** (its default). Reading the school's feed gets 8 seconds and the AI step 6, so in
  the worst case (a slow feed and a slow AI together) Netlify cuts the request off before the app can answer; the phone then
  keeps showing its saved calendar, as it does for any failed read. Cloudflare has no such limit. Normally the feed answers in
  well under a second.
- **The calendar's saved copy is per function copy.** Netlify may run several copies of the function; each reads the feed for
  itself the first time, so the school's site is asked a few more times than on Cloudflare. Nothing breaks.

## What could not be checked here (and so is checked by the draft)

Everything below ran on this computer, never on Netlify: the Netlify build (`netlify build --offline`, no login), the function
that build packs (it holds the Blobs client and no Gemini or Cloudflare code), and the server routes against a fake Netlify
request and a fake Blobs client.

**Not seen on the real Netlify:**

- the deploy command itself, and the exact names on Netlify's screens (this guide's labels were not checked in a logged-in browser)
- `context.waitUntil` (the code looks for it on every request and works without it)
- Blobs with the site's own settings
- whether Netlify offers **Publish deploy** for the current deploy
- how Netlify's CDN treats the calendar's `Cache-Control`
- that `/calendar`, `/settings` and `/admin` open without `.html` in a browser
- what a draft deploy costs on your plan

The draft and the checks in step 5 are how you see most of those.

## Every server change is tested twice

Anything in `src/routes/api/` or `src/lib/server/` runs on both hosts, so it is tested for both. `npm run gates` runs everything for
both and takes **about 20 to 30 minutes** (longer if the computer is busy with other work), most of it the browser checks.
`npm run gates -- --no-smokes` skips those and takes a few minutes.

The browser checks time animations, so on a very busy computer one of them can fail by itself. If a single browser check is the
only red line, run it again on its own (`node scripts/clock-smoke.mjs http://localhost:4173` against `npx vite preview --port
4173`) before you worry.

A Cloudflare deploy does not update the old site, and the other way round: after a change you deploy to **both**, or the two
addresses drift apart.

| Script                  | What it does                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `npm run netlify:build` | Builds for the old Netlify site (`DEPLOY_TARGET=netlify`) into `build/` and `.netlify/`, then checks the result. Uploads nothing |
| `npm run netlify:check` | Reads `netlify.toml`, `build/` and `.netlify/` and says in plain words if anything is wrong before a Netlify deploy      |
| `npm run css:check`     | Counts `backdrop-filter` and `-webkit-backdrop-filter` in the built CSS of a folder (7 and 7)                            |
| `npm run gates`         | Every check, for BOTH hosts: svelte-check, prettier, eslint, all tests, both builds, both browser smokes. Deploys nothing |

## Rules that must not change

- One codebase, two hosts: `DEPLOY_TARGET` is `cloudflare` unless it says `netlify`, and `npm run build` stays the Cloudflare
  build; `@sveltejs/adapter-netlify` stays pinned at 7.0.1 (the version the old site was last deployed with).
- `netlify.toml` and `_headers` say the same thing about headers (a test keeps them equal).
- Only `src/lib/server/host/` may import `cloudflare:workers`, use `caches` or import `@netlify/blobs`.
- The variable names are the same on both hosts, and counting ships OFF on both.

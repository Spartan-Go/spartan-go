# Deploying to Cloudflare Pages

> For: the maker (running it). Moved here from the README without changing what it says (only paths, links and "above/below" pointers were updated).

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
  address, so nothing carries over by itself. See [Moving to a new address (the bridge)](bridge.md) before switching students over.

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
   **Turn counting on only after the checks (step 9) pass, and only when you mean to count students.** While it is on, your own test phones are counted too, and the only way to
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
10. **Move the students over: on hold.** The owner chose to keep both addresses up, so this step is not being done. When the
    new site is live and the checks pass, the move-day checklist in `docs/moving-hosts.md` would continue from here: it replaces
    the old Netlify site with the signpost (the bridge) and checks that. Students bring their settings over with the Share
    card's link instead (see the status at the top of [bridge.md](bridge.md)).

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

# Moving Spartan Go to a new address: the bridge

> **Status, 30 November 2026: ON HOLD.** The owner chose to keep **both addresses up** for now: the new address
> `https://spartan-go.pages.dev` and the old one `https://spartan-go.netlify.app`, and both will keep getting updates for the
> next few months. So the bridge below is a **plan for later**, not what is happening. The old address serves the full
> app, and nothing here is switched on. Settings move only when a student uses the Share card's link on their own
> (the 2.4 update log has the steps). One thing is not built yet: any way to type or paste a share
> link into the app (a student has to change the start of the link by hand). The old address can be updated from this same code
> ([deploying-netlify.md](deploying-netlify.md)). Use this guide only if the owner decides to move everyone to the new address.

For the owner. Written in plain English. It explains what the bridge is, what students see, what comes along and what
does not, why that is private, the exact steps to switch it on (in order), and how to undo it.

## Move day: the one checklist (on hold: see the status above)

Do these in this order. The old Netlify site is not touched until step 5. You type every command yourself: nothing here
runs by itself, and the repo never deploys anything.

1. **Put the app on the new address.** The deploy guide's [First deploy on Cloudflare Pages](deploying-cloudflare.md#first-deploy-on-cloudflare-pages),
   steps 1 to 9. The project name is `spartan-go`, so the address is `https://spartan-go.pages.dev`. That name is already in
   `wrangler.jsonc` and the address is already in `bridge/config.json`. One thing is left for you to fill in: the D1 database id
   in `wrangler.jsonc` is the placeholder `REPLACE-WITH-THE-ID-FROM-D1-CREATE` until you run `wrangler d1 create`, and
   `npm run cf:deploy` refuses to run while it is still there. Also check that the address wrangler prints is the one in
   `bridge/config.json`.
2. **Check the new site.** The deploy guide's [After every deploy: the checklist](deploying-cloudflare.md#after-every-deploy-the-checklist),
   then the school-network check in step 2 below. Do not go on until all of it is right.
3. **Keep the old Netlify site exactly as it is, for a while.** Students keep using it, and nothing is deployed to it. Give the new
   site a day of real use first, by you and two or three friends (the deploy guide says what to watch: error 1102 in the deployment
   tail). Get the way back ready now: tag the old app in git and write down which deploy is live on Netlify (step 3 below).
4. **Build the bridge.** `npm run bridge:build`.
5. **Draft deploy from a clean folder** to the old Netlify site, and check the draft. Nothing changes for students yet.
6. **Publish** the same folder to the old Netlify site (`--prod`). This replaces the old app there with the bridge. Only
   after a day with no error 1102, and with the calendar checks passing from a second network too (step 6 below).
7. **Check the real old address**: the `curl` lines, then a phone that has used the app.
8. **If anything is wrong, undo it** ("Undoing it" below puts the old app back, from what you prepared in step 3).

Steps 2 to 7 are written out in full in "The steps, in detail" below, with the same numbers.

## The problem

A student's saved settings (their class names, rooms, teachers, theme, accent and so on) live in the browser, and a
browser ties them to one web address. `https://spartan-go.netlify.app` and `https://spartan-go.pages.dev` are two
different addresses, so the new one starts completely empty, even on the same phone.

## What the bridge is

A tiny static website, about 19 KB in 8 files, that replaces the old app on the old address after the move. It is
**not** the app. It has one job: send the student to the new address and carry their settings along, so they lose
almost nothing.

```
old address                                          new address
spartan-go.netlify.app   --  the bridge reads  -->  spartan-go.pages.dev/calendar#moved=...
                              3 saved items          the app applies them before it draws anything
```

- It answers for **every** path on the old address, so any old bookmark or share link reaches it. It sends the student to the
  same page on the new address when the old path was one of the app's own pages (`/`, `/calendar`, `/settings`, `/admin`,
  with or without one slash at the end), and to the home page (`/`) for anything else: a file name such as `/index.html`,
  a path that was never a page, or the old site's `/api/...`. The query (the part after `?`) always goes along. Why: see
  "What the new address does with each path".
- It reads exactly three saved items from the browser: the settings, the class names, and the rooms and teachers. It
  puts them in the new address after a `#`, in the same format a share link uses.
- It writes nothing to the old address's saved data, deletes none of it and sets no cookie. It asks only for its own
  files (the page, its icon, its manifest and its small worker file). The one thing it clears is the old app's offline copy (the worker described
  below), never what a student saved. If anything goes wrong, the student's data is still where it was.
- The new address is written in **one** place, `bridge/config.json`. It must be an `https` address.

## What students see

**In a browser tab** (the common case). They open the old address, and a fraction of a second later they are on the new
one, on the same page, with their settings and a short message: "Your settings came over from the old address." The
old page leaves no entry in their Back history. If a tab is still on the old page after a moment (a very slow
connection), a button appears: "Open the new Spartan Go". With JavaScript turned off, the same button is there and the
browser is also sent on by a plain refresh, but nothing can be carried, and that refresh lands on the new address's home
page: the path the student came to is lost, because nothing can read it without JavaScript.

**On an installed icon** (the Home Screen or desktop app). An installed app has no address bar, so it does not jump
away. It shows one calm screen instead:

> **Spartan Go has a new home.** Same app, new address. Your settings come with you. Open it in your browser, then add it
> to your Home Screen again so you get the new icon.

("Settings" here means the settings, the class names, and the rooms and teachers. The wallpaper does not come, and a student
who had chosen to share class names is asked again: see the next section.)

The screen has a button **Open the new Spartan Go**, a button **Copy link**, and one line each for iPhone (Share, then Add to Home
Screen) and Android (menu, then Install app). The old worker that kept the old app for offline use is removed by the
bridge, and any open window is reloaded into this screen. The old icon keeps showing this screen until the student
deletes it; the new icon comes from adding the new address again.

## What comes along, and what does not

| Saved item                                                                                       | Carried?   | Why                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------ | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Settings (grade, theme, navigation, accent, lunch, Period 0, 24-hour, the reminder lead time, the two privacy choices) | Yes        | This is what a student set up. A privacy choice comes only when it is **off** (see below).                                                                                  |
| Class names (`spartan.names`)                                                                    | Yes        | The point of the move.                                                                                                                                                      |
| Rooms and teachers (`spartan.meta`)                                                              | Yes        | Same.                                                                                                                                                                       |
| The first name for the Home greeting (`spartan.name`)                                            | **No**     | It never leaves the phone, and a share link or moved code cannot carry it. Students type it again in Settings.                                                              |
| Wallpaper                                                                                        | **No**     | A photo can be hundreds of KB. A web address cannot hold it. Students pick it again in Settings.                                                                            |
| The cached school calendar                                                                       | **No**     | The new address downloads its own within a second. Carrying it would also let someone forge a link that plants fake events. A moved student therefore has no saved calendar until that first download works (see step 6). |
| The briefing cache, the "What's new" record, the usage record                                    | **No**     | They rebuild themselves, or (the usage record) must start fresh because the server is new.                                                                                  |
| **The owner's dashboard key**                                                                    | **Never**  | It is a secret. It is never put in any web address, ever. The bridge does not read it. (The dashboard keeps it in one tab's session storage anyway, which a new address could not see.) |
| The browser's permission to send reminders                                                       | No         | A permission belongs to one address. So the Class reminders switch comes over **off** (see "Limits"), and turning it on asks the browser again.                              |

The bridge uses an explicit list of three names. Anything not on the list is never read, so a saved item that is added to
the app in future cannot be carried by accident.

A very long class list is shortened so the address stays short: if the finished code is over about 6,000 characters,
the rooms and teachers are dropped first, then the class names. The settings go next, unless they alone are over the cap:
then nothing is carried at all, and the student is still sent on, to a new address that starts with its defaults. (A normal
class list is a few hundred characters, and a full set of settings is a few hundred more, so this does not happen in normal use.)

### The two privacy choices

A student who switched "Share anonymous usage counts" **off** stays off at the new address, instead of silently going back
to the default (on). The same goes for "Share my class names". Only an **off** is honoured: an **on**, or anything else,
is ignored. So a forged link can never switch sharing on, and a student who had chosen to share class names is asked
again (it is a fresh choice at a new address, with a new server). Share links that friends send each other are unchanged:
they never carry or change these two choices.

### The rules the new address follows

When the app opens with `#moved=...`:

1. A normal share link in the same address (`#import=` or the older `?import=`) wins, and the moved code is ignored. (A
   share link with nothing after the `=` is not a share link.)
2. If the student has **already set things up** at the new address, meaning that browser has their own settings, class
   names, or rooms and teachers saved there, the moved code is ignored. A student who already started using the new address
   is never overwritten. A calendar copy, the "What's new" record, the briefing and a wallpaper do **not** count: the app
   saves the first three by itself a second or two after any plain visit, and a wallpaper is never moved. So a student who
   only opened the new address first (the announcement link, say) and then opens the old one is still moved.
3. A damaged code, or one longer than the bridge ever makes (6,000 characters), changes nothing and shows nothing. Only the
   settings the app really has are kept; any other name in the code is dropped.
4. Once the code has been read, it is taken out of the address bar and out of the page's own Back and Forward entry, on
   every path the app answers for (including old ones such as `/index.html`), so the class names do not stay on screen. The
   browser's own history list (the one in its menu, and the account's synced history if sync is on) may still keep the long
   link, like any link you open: treat it as you would a share link. And if the new address cannot be reached, the browser's
   error page (or the host's own error page) shows the long address too.
5. Only when it was applied does the student see "Your settings came over from the old address."
6. The Class reminders switch comes over **off** unless the new address already has the browser's permission to send
   reminders. A permission belongs to one address, so a switch that came over "on" would look on and never fire.

## What the new address does with each path

Cloudflare Pages does not behave like the old host for an address that is not one of the app's pages, and that is why the bridge
sends only the app's own pages to the same page. This was **measured** on 25 November 2026 with `wrangler pages dev`, which runs
this build in `workerd`, the same runtime Cloudflare runs (it is not the live address, so the deploy guide's checklist repeats the
most important lines against the real one). Each address was opened in Chrome with a `#moved=` code on the end:

| Old path                                   | What Pages answers                                      | The app starts? | The code is applied? | Address bar and history clean? |
| ------------------------------------------ | ------------------------------------------------------- | --------------- | -------------------- | ------------------------------ |
| `/`, `/calendar`, `/settings`, `/admin`    | 200, the page                                           | yes             | yes                  | yes                            |
| `/calendar/`, `/settings/` (a slash)       | 308 to `/calendar`, `/settings` (the `#` code survives) | yes             | yes                  | yes                            |
| `/index.html`, `/calendar.html`            | 308 to `/` and `/calendar`                              | yes             | yes                  | yes                            |
| `/a/b`, `/x%20y/`, `/%E2%9C%93`            | **404**, but the app's own shell is sent with it        | yes             | yes                  | yes                            |
| `/api/calendar` (any `/api/...`)           | 200, the server's JSON, not a page                      | **no**          | **no**               | **no**: `#moved=` stays        |
| `//evil.example`, `/\evil.example`         | 404 with the app's shell                                | yes             | yes                  | **no**: `#moved=` stays        |

So a student who followed an old `/api/...` bookmark would land on raw JSON and never get their settings, and a path that
starts with two slashes would leave the long code in the address bar and in the history entry (the app cannot tidy an
address like that). Both would be real failures, so the bridge does not forward the old path blindly. The rule, in
`bridge/carry.js` (`targetPath`), is: one of the app's four pages goes to the same page (one trailing slash is fine);
**everything else goes to `/`**; the query always goes along. The two shapes that failed (`/api/...` and two slashes) can no
longer be reached through the bridge, and every other shape ends on a running app with the code applied and a clean address
bar and history. `npm run bridge:e2e:pages` checks all of this against the Pages runtime, shape by shape (scenario 12).

## Why this is private

- The carried data is in the part of the address after the `#`. A browser never sends that part to any website, so neither
  Netlify nor Cloudflare ever sees it, and it is not in either host's logs. (Only the path and the query, such as
  `/calendar`, are sent, as they are for any page.)
- The bridge keeps nothing: no cookie, nothing written to the old address's saved data, no analytics, no font or script from
  anywhere else. Its only requests are for its own files on the old address (the page, its icon, its manifest and its small
  worker file). It sends nothing anywhere: what it reads goes only into the address of the new site, after the `#`. A strict
  content-security rule on the page blocks any other request it could make.
- The page sends no referrer, and the new address is the only place the student is sent.
- The code is read by the app only from after the `#`, never from the query string (a query string is sent to the website).
- The long link is taken out of the address bar and the page's own history entry once it has been read, but the browser's
  own history list may keep it (rule 4 above). It is the student's own data going to their own browser. Anyone who is given
  the finished link could read it, so a student should not post the "Copy link" link in public, the same as a share link.

## The steps, in detail

The numbers are the checklist's. Step 1 is the deploy guide's, so it is not repeated here.

**2. Check the new site.** First check that the address is yours, because the bridge will send students' class names (after
the `#`) to it: the address `wrangler` printed when it created the project must be exactly the one in `bridge/config.json`,
and the page there must be this app:

```bash
grep newOrigin bridge/config.json
curl -s https://spartan-go.pages.dev/ | grep -c 'Spartan Go'
```

What each line should print or do:

- `grep newOrigin bridge/config.json`: The address the bridge sends students to
- `curl -s https://spartan-go.pages.dev/ | grep -c 'Spartan Go'`: More than 0: it is this app, not a page somebody else made

If wrangler printed a different address (Cloudflare adds letters when a name is taken), change that one line of
`bridge/config.json` to it before step 4. Then open the address on a phone and a computer. Check Home, Calendar, Settings and
`/admin`; make a share link in Settings and open it in a private tab. Then run the deploy guide's "After every deploy: the checklist".
Do not go on until this is right: after step 6 the old site no longer has the app on it.

- **Open it from the school's own network on a student device too** (the school Wi-Fi, a student's phone or a school
  Chromebook), not only from your own connection. A school web filter may block `*.pages.dev`, which is a free-hosting
  domain. If it does, students would land on their browser's error page after step 6 and the old app would already be gone
  (see "Limits"). If it is blocked, do not go on: ask the school to allow it, or move to a custom domain (change the one line
  in `bridge/config.json`, then do step 4 again). If something does go wrong later, "Undoing it" below is the way back.
- **On the phone you will use for step 7, only look.** Opening Home, Calendar and Settings at the new address is fine (the
  app only saves its own calendar copy). But if you change a setting or a class name there, or open a share link in a normal
  tab, the new address has your own data, and step 7 is right to leave it alone. If that already happened, clear the site
  data for `spartan-go.pages.dev` in that browser's settings first, or check step 7 on another phone that has used the old app.

If the new address is not `https://spartan-go.pages.dev` (a custom domain later), change the one line in
`bridge/config.json` first.

**3. Keep the old site exactly as it is, and get the way back ready.** Do not deploy to it and do not change it. Students keep
using it, and the new site gets a real day of use: you on your own phone and two or three friends you name, with the deploy guide's
tail running (it says what to watch). The bridge is the "we moved" note, so there is no other note to write. While the new
site has its day, prepare the way back, because after step 6 the old app is no longer on the old address and "Undoing it"
needs these:

- **Tag the old app in git**, before you merge the move into `main` (it also works after the merge):

  ```bash
  git tag netlify-last 57d859c
  git tag --list netlify-last        # must print: netlify-last
  ```

  `57d859c` is the newest commit of the old app (version 2.3), the one built for Netlify before the move. The merged repo builds a
  newer version for Netlify with `DEPLOY_TARGET=netlify` (see [deploying-netlify.md](deploying-netlify.md)), and its plain
  `npm run build` is the Cloudflare one: neither makes the old app. (When this was written the live Netlify site was built from
  commit `075e021`; `57d859c` adds two small fixes on top of it, both checked and neither deployed.)

  **That commit is only on the owner's own computer.** It is not in the public GitHub history, so `git tag` works only in the
  folder that still has the old branches. A fresh clone says `unknown revision`: then the **Publish deploy** way back (below) is the
  one to use. **Keep the tag on this computer and do not `git push` it:** it points at the old history, and pushing it would
  publish the old commits it stands on, which are deliberately not in the public history.
- **Write down which deploy is live on Netlify**: open the site, then Deploys, and note the one marked as published (its date
  and time). Open the menu of an older deploy and check that it offers **Publish deploy**: that is the one-click way back.
- **If you ever turned counting on at the old address**, open its `/admin` now and write the numbers down. After step 6 that
  page is gone, and the numbers in Netlify cannot be read by anything else.

**4. Build the bridge.** From the repo folder:

```bash
npm run bridge:build
```

It prints where it will send students, the size of each file, and says that nothing was deployed. It refuses an address that
is not `https`. The result is in `bridge-dist/` (not saved in git; it is rebuilt every time).

**5. Draft deploy to the old Netlify site, from a clean folder.** Do **not** deploy from the repo folder. The repo folder holds the
old app's build output (a `.netlify` folder with the app's server function, which is set up to answer every path), and the
Netlify tool may pick it up when it is run from there. If it were uploaded next to the bridge, the old app could keep
answering paths such as `/calendar` and `/api/calendar`, and the bridge would never be shown for them. A copy of
`bridge-dist` in an empty folder outside the repo has none of that.

Log in to Netlify once (it opens your browser): `npx --yes netlify-cli login`. The site id is on Netlify under Project
configuration, then General, Project details ("Project ID"; older screens: Site configuration, Site details, "Site ID"). It is also in `.netlify/state.json` in the repo folder (`siteId`). Replace
`PASTE-THE-SITE-ID-HERE` below with it (no brackets, no quotes; if you forget, Netlify says it cannot find that site and
nothing is deployed):

```bash
NETLIFY_SITE=PASTE-THE-SITE-ID-HERE
rm -rf /tmp/spartan-bridge && cp -R bridge-dist /tmp/spartan-bridge
cd /tmp/spartan-bridge
npx --yes netlify-cli deploy --dir . --site "$NETLIFY_SITE"
```

Without `--prod` this makes a **draft**: a private test copy at its own address, which the tool prints. It changes nothing
for students. Run the `curl` checks of step 7 against that draft address first.

**6. Publish the same folder.** Before you press Enter, all of these must be true:

- The new site has had a day of real use and the deployment tail showed **no error 1102** (the deploy guide says why this matters).
- The deploy guide's two calendar lines printed 200 from a **second network** too: a phone on mobile data, not your own Wi-Fi. Run
  them again just before publishing. A moved student has no saved calendar (it is not carried), so their first load is the
  cold read, and the old app (and Undo) will not be there to catch a failure.
- You tested the new address from the school's network (step 2), and you did the preparing in step 3 (the tag, the live deploy
  written down).

Use the same terminal window as step 5, so `NETLIFY_SITE` is still set (otherwise set it again, as in step 5):

```bash
npx --yes netlify-cli deploy --prod --dir . --site "$NETLIFY_SITE"
```

**Publishing replaces the old Netlify site's content with the bridge.** Read this twice before you press Enter:

- The old app and its Netlify functions (`/api/calendar`, `/api/summary`, `/api/ask`, `/api/stats/*`) **go away**. The
  `/admin` dashboard on the old address stops working: use `/admin` on the new address.
- It is a one-way change for that Netlify site **until you deploy again**. The bridge does not keep the previous app's files.
  Netlify normally keeps its earlier deploys and its Deploys page can publish one again (not tried here); the sure way back
  is "Undoing it".
- The usage counters already stored in Netlify Blobs are not deleted by a deploy, but nothing writes to them any more.
  The settings in Netlify's "Environment variables" stay and do nothing.
- If the tool asks which site, choose the old one (`spartan-go`).

These commands were written from how the Netlify tool is documented to work. They were **not run** while this was built (the
build is not allowed to deploy), so the draft step and the checks below are there to catch a surprise before students see it.

**How long to keep it.** Keep the bridge up for at least the rest of the school year, and longer if you can: it costs
nothing (a static page). A student only keeps their settings if they open the old address while the bridge is up. Students who
come back after it is taken down start empty at the new address.

**7. Check it.** First the checks that need no phone, on the draft address from step 5 and again on
`https://spartan-go.netlify.app` after publishing. Every line must print `1`; a `0` means the old app (or an error) answered
instead of the bridge:

```bash
SITE=https://spartan-go.netlify.app
for p in / /calendar /settings /admin /api/calendar /api/summary; do
  printf '%-14s' "$p"; curl -s "$SITE$p" | grep -c 'Taking you'
done
curl -sI "$SITE/api/calendar" | grep -i '^content-type'
```

What each line should print or do:

- `SITE=https://spartan-go.netlify.app`: Or the draft address
- `curl -sI "$SITE/api/calendar" | grep -i '^content-type'`: Must say text/html, not application/json

Then the lines that installed icons depend on. The icon cleans itself up only if `/serviceWorker.js` on the old address is
the bridge's small worker, and not the page that every other address gets (the `_redirects` rule). The old app's own worker
also says `skipWaiting`, so these lines look for what only the bridge's has:

```bash
curl -sI "$SITE/serviceWorker.js" | grep -i -E '^content-type|^cache-control'
curl -s  "$SITE/serviceWorker.js" | grep -c 'registration.unregister'
curl -s  "$SITE/serviceWorker.js" | grep -c "addEventListener('fetch'"
curl -sI "$SITE/manifest.json"    | grep -i '^content-type'
curl -s  "$SITE/manifest.json"    | grep -c 'new address'
```

What each line should print or do:

- `curl -sI "$SITE/serviceWorker.js" | grep -i -E '^content-type...`: Javascript, and no-cache
- `curl -s  "$SITE/serviceWorker.js" | grep -c 'registration.unr...`: 1 (the old app's worker has none: 0)
- `curl -s  "$SITE/serviceWorker.js" | grep -c "addEventListener...`: 0 (the old app's worker answers requests: 1)
- `curl -sI "$SITE/manifest.json"    | grep -i '^content-type'`: Json
- `curl -s  "$SITE/manifest.json"    | grep -c 'new address'`: 1 (the bridge's manifest, not the old app's)

Then from a phone. Open the old address, `https://spartan-go.netlify.app`, in a phone browser that has used the app before
(see the note about looking only, in step 2):

- it should land on `https://spartan-go.pages.dev` with the student's theme, class names and a message that says the
  settings came over;
- `https://spartan-go.netlify.app/calendar` should land on the new `/calendar`, and an old file-style or made-up address
  such as `https://spartan-go.netlify.app/index.html` or `/anything/else` should land on the new home page `/`
  (the rule in "What the new address does with each path");
- an old share link (one that has `#import=` or `?import=`) should still apply as a share;
- if the app is installed on that phone, opening the icon should show "Spartan Go has a new home". Tap **Open the new Spartan
  Go**, and then add the new address to the Home Screen again;
- **on a real iPhone, check the new icon too**: after the settings came over in Safari, add the new address to the Home Screen,
  open that icon and write down whether the class names and settings are there. Apple's browser engine may give a Home Screen
  icon its own saved data apart from Safari's, so the new icon could start empty (see "Limits"). Not tested here. If the settings
  are not there, say so in your announcement ("set the new icon up once") and change the sentence "Your settings come with you"
  on the installed screen for iPhones (`bridge/index.html`, pinned in `src/lib/bridge/build.spec.js`);
- on a real Android phone with the app installed, check the icon the same way (an installed app there shares the browser's
  saved data, so the settings should be there).

## Undoing it (step 8)

Two ways, the first is the quickest. Both put the old app back on the old Netlify site and replace the bridge. Nothing students
saved is lost either way: it is in their browser, and the bridge never wrote or deleted any of it. Students who were already
moved keep their copy at the new address.

**The one click: publish the deploy that was live before step 6.** In Netlify, open the site, then Deploys. Find the deploy you
wrote down in step 3 (the one that was live before the bridge), open it and choose **Publish deploy**. That puts back exactly
the files and server functions students had. Netlify normally keeps its earlier deploys, but this was not tried here, which is
why step 3 asks you to check now that **Publish deploy** is offered.

**Or build it again from the tag** (only on the computer that has the tag: see step 3). The merged repo builds a newer app for
Netlify (`npm run netlify:build`), not the one students had, so do not run the old command from it. The old app is in git
under the tag `netlify-last` (step 3). Build it from there, in a separate folder, so your current folder is not touched and no
old build leftovers can be uploaded:

```bash
git worktree add ../spartan-go-old netlify-last
cd ../spartan-go-old
npm ci
NETLIFY_SITE=PASTE-THE-SITE-ID-HERE
npx --yes netlify-cli deploy --build --prod --site "$NETLIFY_SITE"
```

What each line should print or do:

- `git worktree add ../spartan-go-old netlify-last`: Run in the repo folder; this makes a folder next to it
- `NETLIFY_SITE=PASTE-THE-SITE-ID-HERE`: The site id from step 5

That builds the app that is in the tag (not the merged branch) and publishes it over the bridge. It is the command the old
README gave, with the site named. The build part was tried on 2026-11-26: commit `57d859c` in a fresh folder installs with
`npm ci` and builds the Netlify app (a `build` folder and the server function). The Netlify deploy itself was not run.
If you already deleted the old secrets in Netlify ("After it is stable"), the old app comes back without its AI key: Ask would
use only its own answers until you put the key back, which is why that clean-up waits.

Then check it: the `curl` lines of step 7, but now each `grep -c 'Taking you'` must print **0** (the bridge is gone) and the
address opens the app. When you are done with the extra folder: `cd` back to the repo and `git worktree remove ../spartan-go-old`.

## After it is stable

A week or more after move day, when you are sure you will not put the old app back (it needs its secrets if you do):

1. **Delete the old secrets in Netlify** (Project configuration, then Environment variables; older screens: Site configuration): `GOOGLE_API_KEY`, `GEMINI_API_KEY`
   and the other keys the old app used. The new site has its own, set in Cloudflare.
2. **Delete any leftover Google or Gemini keys at Google.** Deleting a key in Netlify only removes Netlify's copy; the key itself
   keeps working for anyone who has it until you delete it where you made it (Google AI Studio's API keys page, or Google Cloud's
   APIs and Services, then Credentials). Nothing uses a Google key any more (the app dropped Gemini on 2026-11-14), so deleting
   one breaks nothing.
3. Keep the bridge up as long as you can ("How long to keep it").

## Limits you should know about

- **An installed icon cannot be tested without a real phone.** The screen is tested in a browser that behaves like an
  installed app (320 and 390 pixels wide, light and dark), and the worker that removes the old app was tested in a real
  browser, but how each phone's Home Screen app opens the "Open the new Spartan Go" link is up to the phone. On some phones it
  opens inside the app's own small browser. That browser may keep its saved data apart from the phone's main browser, so
  the screen says to tap **Copy link** and paste it into the browser instead.
- **An iPhone Home Screen icon may start empty (not tested).** Apple's browser engine may give an icon on the Home Screen its own
  saved data, apart from Safari's. The settings come over in Safari when the student opens the new address, but the new icon
  may begin with nothing saved, so an iPhone student may have to set the icon up once. Installed apps on Android and on a
  computer use the browser's own saved data and should keep them. No iPhone was available here, so step 7 asks you to try one,
  and says what to change if the icon is empty.
- **If the new address is down or blocked, a student sees their browser's own error page (or the host's own error page).** The bridge leaves the old address
  by replacing itself, so there is no card and no link on that error page, and the old app is no longer on the old address.
  Reloading tries again and works as soon as the new address does. A school web filter that blocks `*.pages.dev` would do
  this to every student on the school network, which is why step 2 asks you to try the new address from the school's own
  network before you publish, and why "Undoing it" is written down. (The error page shows the long address, class
  names included, like the history list: see rule 4.)
- **Only what the student's browser still has can be carried.** If a phone's browser already cleared the old address's saved
  data, there is nothing to bring. A browser that is not installed to the Home Screen can also delete a site's saved data on
  its own after a long time without a visit: Safari's published rule is about seven days of not opening the site. This is
  from Apple's policy, not something measured here. A student who opens the old address only after weeks may find nothing to
  carry, and starts empty at the new address.
- **A query string is tidied away by the app.** The bridge keeps the query (`/calendar?x=1`), as the request to the new address
  shows, and the path when it is one of the app's pages. The app has always removed a query from the address bar after it
  loads (it does it for every address), so the student ends on `/calendar`.
- **The path of a bookmark that was not one of the app's pages is lost.** `/index.html` and `/calendar.html` go to the home
  page `/`, not to `/calendar` (the new address would send `/calendar.html` to `/calendar` by itself, but the bridge does not
  depend on that). This costs the student one tap.
- **Reminders** (class notifications): the switch comes over **off**, because a browser's permission to send notifications
  belongs to one address and the new address has none yet. A student who used reminders turns the switch on once in Settings
  (that asks the browser again). Nothing says so on the way (the "settings came over" message does not mention it), so say it
  in your announcement. A share
  link that carries the switch still behaves as it always has (it is not changed by the bridge).
- **A friend's share link opened first** at the old address is forwarded as a share and so brings the friend's settings; the
  student's own settings are not carried that time. This is what a share link has always done.

## For developers

| File                                    | What it is                                                                                                             |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `bridge/config.json`                    | The new address. The only place it is written.                                                                         |
| `bridge/carry.js`                       | The pure rules: the three-key list, what to skip, the size cap, the share-code passthrough, `targetPath` (which page a visit goes to) and the address it builds. |
| `bridge/page.js`, `bridge/index.html`   | The page: a tab leaves at once; an installed app gets the screen.                                                      |
| `bridge/serviceWorker.js`               | The kill switch at `/serviceWorker.js` (the path the old app registered its worker at).                                |
| `bridge/manifest.json`, `_headers`, `_redirects`, `robots.txt` | The installed icon keeps its name and icons; the page is served for every path.                          |
| `scripts/build-bridge.mjs`              | Builds `bridge-dist/`. `npm run bridge:build`. It deploys nothing.                                                      |
| `scripts/bridge-e2e.mjs`                | Real-browser test: `npm run build`, then `npm run bridge:e2e` (the new address is `vite preview`, quick) or `npm run bridge:e2e:pages` (the new address is the build in `wrangler pages dev`, the Pages runtime; local D1, fake settings, no Cloudflare account). It starts and stops its own servers and Chrome. |
| `src/lib/state/settings.svelte.js`, `storage.js` | The receiver: `movedCodeFromUrl`, `importMoved`, `takeMoved`, `hasCodeInUrl`, and `OWN_DATA_KEYS` (what stops a move). Used by `src/routes/+layout.svelte` before the first render. |
| `src/lib/bridge/*.spec.js`, `src/lib/state/settingsMoved.spec.js` | The tests.                                                                                          |

`bridge/carry.js` builds its code exactly like `buildShareLink` does; a test compares the two character for character, so
they cannot drift apart.

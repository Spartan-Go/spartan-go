# Moving Spartan Go to a new address: the bridge

For the owner. Written in plain English. It explains what the bridge is, what students see, what comes along and what
does not, why that is private, the exact steps to switch it on (in order), and how to undo it.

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

- It answers for **every** path, so old bookmarks (`/calendar`, `/settings`, `/admin`) and old share links all land on it
  and are sent to the same path on the new address.
- It reads exactly three saved items from the browser: the settings, the class names, and the rooms and teachers. It
  puts them in the new address after a `#`, in the same format a share link uses.
- It writes nothing to the old address's saved data, deletes none of it and sets no cookie. It asks only for its own
  files (the page, its icon and its manifest). The one thing it clears is the old app's offline copy (the worker described
  below), never what a student saved. If anything goes wrong, the student's data is still where it was.
- The new address is written in **one** place, `bridge/config.json`. It must be an `https` address.

## What students see

**In a browser tab** (the common case). They open the old address, and a fraction of a second later they are on the new
one, on the same page, with their settings and a short message: "Your settings came over from the old address." The
old page leaves no entry in their Back history. If a tab is still on the old page after a moment (a very slow
connection), a button appears: "Open the new Spartan Go". With JavaScript turned off, the same button is there and the
browser is also sent on by a plain refresh, but nothing can be carried.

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
| Wallpaper                                                                                        | **No**     | A photo can be hundreds of KB. A web address cannot hold it. Students pick it again in Settings.                                                                            |
| The cached school calendar                                                                       | **No**     | The new address downloads its own within a second. Carrying it would also let someone forge a link that plants fake events.                                                 |
| The briefing cache, the "What's new" record, the usage record                                    | **No**     | They rebuild themselves, or (the usage record) must start fresh because the server is new.                                                                                  |
| **The owner's dashboard key**                                                                    | **Never**  | It is a secret. It is never put in any web address, ever. The bridge does not read it. (The dashboard keeps it in one tab's session storage anyway, which a new address could not see.) |
| The browser's permission to send reminders                                                       | No         | A permission belongs to one address. So the Class reminders switch comes over **off** (see "Limits"), and turning it on asks the browser again.                              |

The bridge uses an explicit list of three names. Anything not on the list is never read, so a saved item that is added to
the app in future cannot be carried by accident.

A very long class list is shortened so the address stays short: if the finished code is over about 6,000 characters,
the rooms and teachers are dropped first, then the class names. The settings always go. (A normal class list is a few
hundred characters.)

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
   error page shows the long address too.
5. Only when it was applied does the student see "Your settings came over from the old address."
6. The Class reminders switch comes over **off** unless the new address already has the browser's permission to send
   reminders. A permission belongs to one address, so a switch that came over "on" would look on and never fire.

## Why this is private

- The carried data is in the part of the address after the `#`. A browser never sends that part to any website, so neither
  Netlify nor Cloudflare ever sees it, and it is not in either host's logs. (Only the path and the query, such as
  `/calendar`, are sent, as they are for any page.)
- The bridge keeps nothing: no cookie, nothing written to the old address's saved data, no analytics, no font or script from
  anywhere else. Its only requests are for its own files on the old address (the page, its icon and its manifest). A strict
  content-security rule on the page blocks any other request it could make.
- The page sends no referrer, and the new address is the only place the student is sent.
- The code is read by the app only from after the `#`, never from the query string (a query string is sent to the website).
- The long link is taken out of the address bar and the page's own history entry once it has been read, but the browser's
  own history list may keep it (rule 4 above). It is the student's own data going to their own browser. Anyone who is given
  the finished link could read it, so a student should not post the "Copy link" link in public, the same as a share link.

## The steps, in order

**1. The new site is live and checked.** Open `https://spartan-go.pages.dev` on a phone and a computer. Check Home,
Calendar, Settings and `/admin`; make a share link in Settings and open it in a private tab. Do not go on until this is
right: after step 3 the old site no longer has the app on it.

- **Open it from the school's own network on a student device too** (the school Wi-Fi, a student's phone or a school
  Chromebook), not only from your own connection. A school web filter may block `*.pages.dev`, which is a free-hosting
  domain. If it does, students would land on their browser's error page after step 3 and the old app would already be gone
  (see "Limits"). If it is blocked, do not go on: ask the school to allow it, or move to a custom domain (change the one line
  in `bridge/config.json`, then start again at step 2). If something does go wrong later, "Undoing it" below is the way back.
- **On the phone you will use for step 4, only look.** Opening Home, Calendar and Settings at the new address is fine (the
  app only saves its own calendar copy). But if you change a setting or a class name there, or open a share link in a normal
  tab, the new address has your own data, and step 4 is right to leave it alone. If that already happened, clear the site
  data for `spartan-go.pages.dev` in that browser's settings first, or check step 4 on another phone that has used the old app.

If the new address is not `https://spartan-go.pages.dev` (a custom domain later), change the one line in
`bridge/config.json` first.

**2. Build the bridge.** From the repo folder:

```bash
npm run bridge:build
```

It prints where it will send students, the size of each file, and says that nothing was deployed. It refuses an address that
is not `https`. The result is in `bridge-dist/` (not saved in git; it is rebuilt every time).

**3. Put it on the old Netlify site, from a clean folder.** Do **not** deploy from the repo folder. The repo folder holds the
old app's build output (a `.netlify` folder with the app's server function, which is set up to answer every path), and the
Netlify tool may pick it up when it is run from there. If it were uploaded next to the bridge, the old app could keep
answering paths such as `/calendar` and `/api/calendar`, and the bridge would never be shown for them. A copy of
`bridge-dist` in an empty folder outside the repo has none of that:

```bash
rm -rf /tmp/spartan-bridge && cp -R bridge-dist /tmp/spartan-bridge
cd /tmp/spartan-bridge
npx --yes netlify-cli deploy --dir . --site <the old site's id>
```

The site id is on Netlify under Site configuration, then Site details ("Site ID"). It is also in `.netlify/state.json` in
the repo folder (`siteId`). Without `--prod` this makes a **draft**: a private test copy at its own address, which the tool
prints. It changes nothing for students. Run the checks in step 4 against that draft address first, then publish the same
folder:

```bash
npx --yes netlify-cli deploy --prod --dir . --site <the old site's id>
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

**4. Check it.** First the checks that need no phone, on the draft address from step 3 and again on
`https://spartan-go.netlify.app` after publishing. Every line must print `1`; a `0` means the old app (or an error) answered
instead of the bridge:

```bash
SITE=https://spartan-go.netlify.app        # or the draft address
for p in / /calendar /settings /admin /api/calendar /api/summary; do
  printf '%-14s' "$p"; curl -s "$SITE$p" | grep -c 'Taking you'
done
curl -sI "$SITE/api/calendar" | grep -i '^content-type'      # must say text/html, not application/json
```

Then from a phone. Open the old address, `https://spartan-go.netlify.app`, in a phone browser that has used the app before
(see the note about looking only, in step 1):

- it should land on `https://spartan-go.pages.dev` with the student's theme, class names and a message that says the
  settings came over;
- `https://spartan-go.netlify.app/calendar` should land on the new `/calendar`;
- an old share link (one that has `#import=` or `?import=`) should still apply as a share;
- if the app is installed on that phone, opening the icon should show "Spartan Go has a new home". Tap **Open the new Spartan
  Go**, and then add the new address to the Home Screen again.

## Undoing it

Put the old app back on the old Netlify site with the safe command from the README ("Deploy"), from the repo folder on the
branch you want to restore:

```bash
npx --yes netlify-cli deploy --build --prod
```

That builds the app and replaces the bridge. Nothing students saved is lost either way: it is in their browser, and the
bridge never wrote or deleted any of it. Students who were already moved keep their copy at the new address.

## Limits you should know about

- **An installed icon cannot be tested without a real phone.** The screen is tested in a browser that behaves like an
  installed app (320 and 390 pixels wide, light and dark), and the worker that removes the old app was tested in a real
  browser, but how each phone's Home Screen app opens the "Open the new Spartan Go" link is up to the phone. On some phones it
  opens inside the app's own small browser. That browser may keep its saved data apart from the phone's main browser, so
  the screen says to tap **Copy link** and paste it into the browser instead.
- **If the new address is down or blocked, a student sees their browser's own error page.** The bridge leaves the old address
  by replacing itself, so there is no card and no link on that error page, and the old app is no longer on the old address.
  Reloading tries again and works as soon as the new address does. A school web filter that blocks `*.pages.dev` would do
  this to every student on the school network, which is why step 1 asks you to try the new address from the school's own
  network before you publish, and why "Undoing it" is written down. (The error page shows the long address, class
  names included, like the history list: see rule 4.)
- **Only what the student's browser still has can be carried.** If a phone's browser already cleared the old address's saved
  data, there is nothing to bring. A browser that is not installed to the Home Screen can also delete a site's saved data on
  its own after a long time without a visit: Safari's published rule is about seven days of not opening the site. This is
  from Apple's policy, not something measured here. A student who opens the old address only after weeks may find nothing to
  carry, and starts empty at the new address.
- **A query string is tidied away by the app.** The bridge keeps the path and the query (`/calendar?x=1`), as the request to the
  new address shows. The app has always removed a query from the address bar after it loads (it does it for every address),
  so the student ends on `/calendar`.
- **Reminders** (class notifications): the switch comes over **off**, because a browser's permission to send notifications
  belongs to one address and the new address has none yet. A student who used reminders turns the switch on once in Settings
  (that asks the browser again). Nothing says so on the way: the "settings came over" message does not mention it. A share
  link that carries the switch still behaves as it always has (it is not changed by the bridge).
- **A friend's share link opened first** at the old address is forwarded as a share and so brings the friend's settings; the
  student's own settings are not carried that time. This is what a share link has always done.

## For developers

| File                                    | What it is                                                                                                             |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `bridge/config.json`                    | The new address. The only place it is written.                                                                         |
| `bridge/carry.js`                       | The pure rules: the three-key list, what to skip, the size cap, the share-code passthrough and the address it builds. |
| `bridge/page.js`, `bridge/index.html`   | The page: a tab leaves at once; an installed app gets the screen.                                                      |
| `bridge/serviceWorker.js`               | The kill switch at `/serviceWorker.js` (the path the old app registered its worker at).                                |
| `bridge/manifest.json`, `_headers`, `_redirects`, `robots.txt` | The installed icon keeps its name and icons; the page is served for every path.                          |
| `scripts/build-bridge.mjs`              | Builds `bridge-dist/`. `npm run bridge:build`. It deploys nothing.                                                      |
| `scripts/bridge-e2e.mjs`                | Real-browser test: `npm run build`, then `node scripts/bridge-e2e.mjs` (it starts and stops its own servers and Chrome). |
| `src/lib/state/settings.svelte.js`, `storage.js` | The receiver: `movedCodeFromUrl`, `importMoved`, `takeMoved`, `hasCodeInUrl`, and `OWN_DATA_KEYS` (what stops a move). Used by `src/routes/+layout.svelte` before the first render. |
| `src/lib/bridge/*.spec.js`, `src/lib/state/settingsMoved.spec.js` | The tests.                                                                                          |

`bridge/carry.js` builds its code exactly like `buildShareLink` does; a test compares the two character for character, so
they cannot drift apart.

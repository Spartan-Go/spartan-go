# The bridge: moving to one address (on hold)

> For: the maker (running it). On hold.

Live at **two addresses, and both stay up**: the new address, `https://spartan-go.pages.dev` (Cloudflare Pages: this repo, see
[Deploy on Cloudflare Pages](deploying-cloudflare.md); the project name is `name` in `wrangler.jsonc`), and the old address,
`https://spartan-go.netlify.app` (Netlify). The owner decided that both stay up and both keep getting
updates for the next few months, and the 2.4 release note tells students so. A phone keeps its saved data apart for each
address, so nothing moves by itself: a student uses Settings, Copy share link at the old address and opens that link at the new
one (the 2.4 update log has the steps; what comes over and what stays behind is listed there and in `docs/privacy.md`).

The bridge (see "Moving to a new address (the bridge)") is **on hold**, a plan for later. The same code also builds for the old address (`DEPLOY_TARGET=netlify`), so an update can be put on both: how, step by step, is in [`deploying-netlify.md`](deploying-netlify.md).

## Moving to a new address (the bridge)

**Status: on hold.** The owner chose to keep both addresses up for now (the old one and the new one, both getting updates for the
next few months), so the bridge below is a plan for later and nothing in this section is in use. `docs/moving-hosts.md` says the
same in its first lines. The text below describes what the bridge would do if the owner switches it on.

The app used to be served only by Netlify (the **old address**, `spartan-go.netlify.app`, with `@sveltejs/adapter-netlify`, usage
counters in Netlify Blobs and a `netlify.toml`). The move to Cloudflare Pages (the **new address**:
[Deploy on Cloudflare Pages](deploying-cloudflare.md)) took all three out of the repo for a while; they are back as a second build
target, `DEPLOY_TARGET=netlify` ([deploying-netlify.md](deploying-netlify.md)).

A browser ties a student's saved settings to one web address, so a new address starts empty, even on the same phone.
`bridge/` is the answer: a tiny static site that **replaces the app on the old Netlify address** on move day. It sends students
to the new one and carries their settings along, after a `#` (which a browser never sends to any website, so no server ever
sees it).

- `npm run bridge:build` makes it (`bridge-dist/`, not in git; the new address is the one line in `bridge/config.json`).
  It deploys nothing: you do that yourself, to the old Netlify site.
- `takeMoved` in `src/lib/state/settings.svelte.js` receives the code before the first render.
- An old address that was one of the app's pages (`/`, `/calendar`, `/settings`, `/admin`) goes to the same page; every other
  one goes to `/`; the query always goes along. That rule comes from measuring what the Pages runtime does with each path
  (the table is in `docs/moving-hosts.md`).
- `npm run bridge:e2e` tests the whole move in a real Chrome, and `npm run bridge:e2e:pages` does it with the new address on
  the Pages runtime itself (`wrangler pages dev` with a local database and made-up settings; no Cloudflare account is used).

What students see, what comes along and what does not, **the one move-day checklist** (it starts at [First deploy on Cloudflare
Pages](deploying-cloudflare.md#first-deploy-on-cloudflare-pages)) and how to undo it: `docs/moving-hosts.md`.

### What the move changes

- **A phone treats the new address as a different site.** Settings, class names, the wallpaper, the installed app and its
  offline copy all live under the old address. The bridge brings the settings, class names, rooms and teachers over, once, when
  a student opens the old address while the bridge is up. The wallpaper does not come (a web address cannot hold a photo), and
  neither does the installed app: a student adds the new address to the home screen again. A student who never opens the old
  address again sets things up again (or uses the Share card's link, which carries the same things after a `#`).
- **Keep the old site exactly as it is until the new one is live and checked.** Nothing in this repo changes the old site;
  that is done in Netlify, by you. After that the signpost is the "we moved" note, and it stays up as long as you can keep it.
- **A moved student starts with no saved calendar.** The saved school calendar is not carried (the new address downloads its
  own), so the first load is the one the CPU note in the deploy checklist is about: see "Students who come through the bridge
  meet this first" in [After every deploy: the checklist](deploying-cloudflare.md#after-every-deploy-the-checklist).
- **The usage counters start from zero.** The old totals stay in the old site's Netlify Blobs store, are not copied, and every
  phone counts as new on the new address (so "first-time installs" counts everyone again). That is the main reason to switch
  everyone at once, and to choose the final name and a custom domain first. If you ever turned counting on at the old
  address, open its `/admin` and write the numbers down first: once the bridge replaces the old app nothing can read them.
- **File-style addresses.** `/index.html`, `/calendar.html`, `/settings.html` and `/admin.html` opened the page on the old Netlify site. On
  Cloudflare they answer a 308 redirect to `/`, `/calendar`, `/settings` and `/admin` (Pages does that for any page file that
  does not run through the Worker; `vite.config.js` lists them, and a test checks the list has every page). Nothing in the app
  or the install manifest uses them. Through the bridge they go to `/`, like any address that is not one of the four pages.
- **The old site's secrets are not copied.** You set the AI key (and the two counting settings, if you use them) again in
  Cloudflare (step 6 of [First deploy on Cloudflare Pages](deploying-cloudflare.md#first-deploy-on-cloudflare-pages)). The old ones can be deleted from Netlify once you are happy and sure you will not put the old app back.
  Deleting a Google key there does **not** cancel it at Google: delete any leftover Google or Gemini key at Google as well
  (`docs/moving-hosts.md`, "After it is stable").
- **The way back is prepared before the move.** Tag the last commit of the old app (`git tag netlify-last 57d859c`, on the owner's
  own computer: that commit is not in the public history, so never push the tag) and write down which deploy is live on the old
  Netlify site; the guide's "Undoing it" uses both. The merged repo builds a newer version of the app for Netlify
  (`DEPLOY_TARGET=netlify`), not the old one: the tag is how you get the old one back.

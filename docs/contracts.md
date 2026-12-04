# Things that must not change

> For: everyone who changes code.

## Things that must not change

Students already have data saved and the app installed, so these stay fixed:

- localStorage keys `spartan.settings`, `spartan.names`, `spartan.meta`,
  `spartan.live`, `spartan.wallpaper`, `spartan.seen`, `spartan.stats`, `spartan.name` and
  `spartan.brief.<MM/DD/YYYY>.<grade>.<early|late>`
- `spartan.settings` gained two fields in 2.2, `shareStats` (default `true`) and `shareClasses` (default
  `false`). They are the student's own privacy choices: they never go in a share link, and an imported link
  cannot change them. Saved settings from before 2.2 simply get the defaults
- `spartan.name` is one plain string (not JSON): the first name a student can type for the Home greeting ("Good morning,
  Maya"). It was added after the first 2.4 release (the greeting), so a phone that never typed one has no such key.
  It is at most 20 characters and is cleaned on the way in and again on the way out (`src/lib/state/yourName.js`)
- The name is a key of its own, and not a field of `spartan.settings`, on purpose: a share link, a moved code and every
  older build copy the settings whole, so a name inside them would leave the phone. Nothing that sends reads it, and
  `src/lib/guards/nameStaysOnPhone.spec.js` fails if it ever reaches a request, a link or a count. Rolling the site back
  to an older build is safe for the same reason: that build never reads `spartan.name`
- `spartan.stats` is JSON: `{ last, first, on, told, asks, classesSent, sent }`: the date (YYYY-MM-DD) of the
  last usage count, whether the first one went, whether the server was collecting the last time it was asked,
  the date the one-time note was shown, the Ask tallies waiting to go, and which class and teacher names this
  phone has already counted. It must never hold an identifier, a question or any text a student typed.
  `spartan.stats.probe` is a throwaway value that is written and removed at once, never left behind
- `spartan.seen` is one plain string (not JSON): the last version whose "What's new" card this phone has
  been through, such as `2.2`. It only ever moves forward. A phone with none of `spartan.settings`,
  `spartan.names`, `spartan.meta`, `spartan.live` and `spartan.wallpaper` is brand new and is never shown a
  card for the version it starts on
- `spartan.wallpaper` is one data URL string (not JSON): a JPEG, at most 1600 px on the long side, quality
  0.82. Version 1.4 took the feature out but never deleted the key, so students who set a wallpaper before
  still have it, and it shows again by itself. Never rename or reshape it
- the service worker URL `/serviceWorker.js`, and its cache name going up (`spartan-go-v6` now) whenever what it
  keeps changes
- the hosting settings: `@sveltejs/adapter-cloudflare` stays on **8.x** and pinned (9.x cannot build for Pages); the Pages
  project name (`name` in `wrangler.jsonc`) is the web address and cannot be renamed; `_headers` stays in the project root (the
  adapter refuses one in `static/`) and `_routes.json` is never written by hand (the adapter makes it); the D1 binding is
  named `STATS_DB` (the code looks for exactly that); Cloudflare Web Analytics stays off (`docs/privacy.md` says so)
- the old Netlify address is built from the same code as Cloudflare: `DEPLOY_TARGET` is `cloudflare` unless it says `netlify`
  and `npm run build` stays the Cloudflare build; `@sveltejs/adapter-netlify` stays pinned at 7.0.1; `netlify.toml` and `_headers`
  say the same about headers; only `src/lib/server/host/` touches a host's own services. The full list is in
  [deploying-netlify.md](deploying-netlify.md#rules-that-must-not-change)
- no `vars` and no key in `wrangler.jsonc` (it is committed): every setting is a Pages secret, so counting ships off
- the AI chain stays free-only: GLM is the only online provider, `LLM_ALLOW_PAID` stays off, Gemini stays removed
- the two fonts are served from the app itself: no Google Fonts or other host, because `docs/privacy.md` says nothing
  leaves for one. Ticking numbers stay in `--font-numeric` (Nunito), never Quicksand
- the share-link format: new links keep the code after a `#` (`#import=`), which a browser never sends to the
  website; links made before 2.2 keep it after a `?` (`?import=`) and still import (old links with `+` in them
  too). Never go back to putting it in the query string: the website host would receive and log every
  student's class names, rooms and teachers

`docs/archive/port-acceptance-checklist.md` lists every behavior the app must keep.
To check the engine against the pre-SvelteKit version:
`LEGACY_HTML=/path/to/old/index.html npx vitest run parity`.
The old app is the file `index.html` at the git tag `v1.4`. In a clone that has the project's full history and its tags, `git show v1.4:index.html > old.html` makes the copy, and then `LEGACY_HTML=old.html npx vitest run src/lib/schedule/parity.spec.js` runs the one test that `npm test` skips. A clone made without that history has no `v1.4` tag: the test then simply stays skipped.

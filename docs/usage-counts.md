# Usage counts: how the optional counting works

> For: people building on it, and the maker. Moved here from the README without changing what it says (only paths, links and "above/below" pointers were updated).

## Privacy and stats

The maker can count how many phones use the app, which grade group they are in and which settings they chose,
with **no accounts and no per-student records**. Everything about it is written for the school's IT team and
parents in [`docs/privacy.md`](privacy.md): what is collected field by field, what never is, where it is
stored, how long, who can see it, and the honest limits. A test (`src/lib/stats/privacy.spec.js`) fails if that page
and the words on the Settings screen stop matching, so change them together.

**It ships OFF.** The server collects nothing, and phones send nothing, until both of these are set as Cloudflare Pages
secrets (see [First deploy on Cloudflare Pages](deploying-cloudflare.md#first-deploy-on-cloudflare-pages)) and the site is deployed again:

- `STATS_ENABLED` — `1` turns counting on. Anything else, or not set, is off.
- `STATS_KEY` — the dashboard key, compared in constant time, **at least 16 characters**. Make it long and random
  (`openssl rand -hex 24`). With none set, or a shorter one (the server log says so, once), the summary cannot be
  read by anyone.

Turn it off by changing `STATS_ENABLED` and deploying; the stored counters stay and can still be read with the
key. For a local dev server, set both in the environment or in `.dev.vars`, for example
`STATS_ENABLED=1 STATS_KEY=dev-dashboard-key npx vite dev` (a key must be at least 16 characters: `dev-dashboard-key` has 17). That key is made up, for your own computer and fake data only: the key of a real deployment is long and random (`openssl rand -hex 24`), never a word anyone can guess.
Outside the Worker (`vite dev`, `vite preview`, the tests) the counters are plain JSON files in `.stats-dev/` (git-ignored;
`STATS_DEV_DIR` picks another folder); in the Worker (`npm run cf:dev`, and deployed) they are rows in D1. **With counting on
but no `STATS_DB` database bound to the project, `/api/stats/config`, `/ping` and `/summary` answer a plain 503 and the log
says so in one line** (nothing is counted anywhere else); with counting off nothing touches the database at all.

How it works, in short:

- A phone (`src/lib/state/stats.svelte.js`), about 5 seconds after the app opens, only if its owner has
  **Share anonymous usage counts** on (Settings → Privacy, default on) and it has not already counted today:
  tests that it can save anything (a throwaway `spartan.stats.probe` value, removed at once; a phone that cannot
  asks and sends nothing), asks `GET /api/stats/config`, and only if the answer is `{"enabled": true}` sends one
  `POST /api/stats/ping` with a fixed list of fields. No id, no cookie, no referrer. Failures are silent.
- **A new phone is told first.** The first time the server says it is collecting, a phone that has never been
  counted shows a one-time toast ("Anonymous usage counts are on. You can turn them off in Settings, under
  Privacy.") and sends its first count on a later day. If a dialog is open, the note waits for it to close.
- **It looks again.** Coming back to the app looks again (at most every 30 minutes, so an app left open across
  midnight counts the new day; once today's count has gone there is no request at all), and a count that fails is
  tried again after about 3 to 6 minutes, up to three more times.
- Ask answers are tallied on the phone only while the server has said it is collecting (`on` in `spartan.stats`),
  and forgotten if it later says it is not, so nothing piles up while counting is off.
- Turning counting off (Settings) turns **Share my class names** off too (`setShareStats` in
  `settings.svelte.js`); turning it back on does not turn names on again. A saved `shareStats: false` with
  `shareClasses: true` reads as both off.
- The server checks the ping against a strict list (`src/lib/server/stats.js`: unknown keys, values outside
  their list, or a body over 2 KB are refused with a 400 or 413 that echoes nothing), **adds it into daily
  counters, and drops it**. Stored (all counters, one D1 row each): `daily/YYYY-MM-DD/N` and `totals/N` (8 parts each,
  `N` 0 to 7: a ping adds itself to one at random so pings that land together rarely write the same row, and readers add
  the parts up; `statsService.js`), `classes` and `teachers`. Daily parts are deleted after 400 days, lazily. The
  address, user agent, headers and body are never stored or logged.
- A second switch, **Share my class names** (off by default), adds the student's class and teacher names to
  that daily ping, each counted once per phone, never rooms. `normaliseName` in `src/lib/stats/stats-shared.js` is an
  **allowlist**: a class is kept only if every word is a school word, a modifier such as "ap", a connector or a
  level (at least one subject word, at most 6 words; "spanish 3" yes, "emma johnson" and "emma.johnson" no), a
  teacher only as a title and one to three plain words or one plain word that is not a common first name. The
  vocabulary is data in that file. Names are only totals; the summary returns a name only when at least **5**
  students share it, and otherwise only _whether_ any were left out, never how many. A full map (2,000 names)
  drops the name with the fewest students to make room, and the summary says `full`.
- `GET /api/stats/summary` needs the dashboard key in an `x-stats-key` header (never the URL). A missing,
  wrong, too-short or unset key gets the same plain 401 **at once** (no delay: it cannot slow parallel guesses
  and holds a function open; the long random key is the protection). It returns **complete days only** (up to
  yesterday, Los Angeles time): the installs total up to then, a pings-per-day series for 30 days, the last 7
  days of every field's spread, version adoption, Ask totals and the top classes and teachers (k = 5). Today's
  counters are never returned, so two reads around one ping cannot show that ping, and a day with fewer than 5
  pings has only its total in the daily series (its settings and Ask counts are left out of everything else).
  All `/api/stats` answers carry `no-store` and `X-Robots-Tag: noindex`, and no CORS headers.
- **The limit that cannot be fixed without accounts:** anyone who knows the address can send made-up counts, so the
  5-student rule counts counts, not people, and a small day or name can be forced into view by someone who also has
  the key. `docs/privacy.md` ("Honest limits") says so in plain words. Per-IP throttles were rejected: they would
  mean holding IP addresses, and a whole school shares one address.
- **D1 in the Worker.** `statsStore.js` keeps every counter as a row of one table, `stats_kv(key, value, version)`
  (`migrations/0001_stats.sql`), in the database bound as `STATS_DB`. `update` is a read-modify-write with no lock: it
  reads the row and its `version`, runs the change, and writes back only if the version is still the one it read
  (`UPDATE ... WHERE key = ? AND version = ?`, or `INSERT ... ON CONFLICT DO NOTHING` for a new row), then looks at
  `meta.changes`: 1 means it won, 0 means another ping wrote first, so it reads again and redoes the change on top of
  theirs (8 tries, jittered waits, then an error rather than a lost count: the log line for that says `StatsStoreBusy`, which means a crowd on one counter, not a broken database). Every count the server acknowledged is in the
  totals: in a test against a local D1, bursts of 200 pings (100 at a time) were all counted exactly, and in a burst of 300
  at once the totals matched the answers that said 204 to the count, while the phones that got a 500 try again later. The Free plan allows 50 D1 queries a request and a `db.batch()` counts as one, so the dashboard reads all 258 rows
  in one batch (`getMany`), a ping runs 2 to 8 queries, and old days are deleted a few at a time (at most 16 a ping). The
  same five calls (`get`, `set`, `list`, `delete`, `update`), plus `getMany`, are also behind `.stats-dev/` files for
  `vite dev`, `vite preview` and the tests; a test runs the same checks on both. The code knows it is in the Worker from
  `navigator.userAgent` (`Cloudflare-Workers`), which Node does not say.

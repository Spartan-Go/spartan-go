# The owner's dashboard (/admin)

> For: the maker. Moved here from the README without changing what it says (only paths, links and "above/below" pointers were updated).

### The owner's dashboard (`/admin`)

Open `/admin` on the live site, type the `STATS_KEY`, and the page shows what `GET /api/stats/summary`
returns, for complete days only (never "today so far"): devices that have opened the app, daily users (the
latest school day, the 7-day average, the best day and a 30-day chart), the grade split, every setting people chose, app version adoption, how Ask questions ended, the
classes and teachers at least 5 students share, and an **Impact** card with three to five headline sentences
(and a "Copy summary" button) made from those numbers. The copied text says "devices", not "students", and ends with the
line that these are devices with counts switched on and one student on two devices counts twice. It has empty, loading, error and "counting is off"
states. Nothing is invented: the page draws only what the server returned, and drops a class name with fewer
than 5 students again even if one arrived.

- **Private.** Not linked from anywhere in the app, `noindex` in the page and (in `_headers`) in the host's
  headers for the `/admin` page (a path under it, such as `/admin/x`, is not a file, so the Worker answers it with a
  plain 404 page that holds no data), not in the service worker's page list, and the worker skips it, so a visit
  is never copied into the offline cache (`src/lib/guards/adminShell.spec.js` fails if any of that is undone). It
  has none of the app's chrome and makes none of the app's calls (no calendar sync, no briefing).
- **The key** is a password field. After the server accepts it, it is kept in `sessionStorage`
  (`spartan.adminKey`, this tab only; not one of the students' keys) and sent only as the `x-stats-key` header.
  Never in a URL, a cookie or `localStorage`. **Sign out** removes it. A refused key is never stored.
- **Charts** are inline SVG with the dataviz skill's validated colour-blind-safe palette (`--viz-*` tokens in
  `src/app.css`, light and dark), a table for every chart ("View as table"), arrow-key reading, and no chart library.

**Trying it without real data.** `npm run stats:seed` writes 30 days of FAKE counts for about 30 made-up devices
into the dev file store (`.stats-dev/`, git-ignored). It never touches Cloudflare or real data: it imports only the file
store, refuses to run inside a Cloudflare build, and only writes plain files in a local folder, marks the folder it wrote, replaces only a folder it marked itself, and refuses to write
into a folder that holds other counts unless you pass `--force`. The numbers are the same every run, and the class
and teacher names are planned so the 5-student rule is easy to see: `spanish 2` has 6 students and is shown,
`ap psychology` has 4 and never appears.

```bash
npm run stats:seed
STATS_ENABLED=1 STATS_KEY=dev-dashboard-key npx vite dev
npm run stats:seed -- --clear
```

What each line should print or do:

- `npm run stats:seed`: Write the fake counts (or: -- --dir /some/folder, -- --today 2026-11-14)
- `STATS_ENABLED=1 STATS_KEY=dev-dashboard-key npx vite dev`: Then open /admin and type dev-dashboard-key
- `npm run stats:seed -- --clear`: Remove them again (the dashboard shows its empty state)

Use the same `STATS_DEV_DIR` for the seed (`--dir`) and the dev server if you do not want `.stats-dev/`.

`dev-dashboard-key` is a made-up key for your own computer and fake data only. The `STATS_KEY` of a real deployment must be long and random (`openssl rand -hex 24`), never a word anyone can guess.

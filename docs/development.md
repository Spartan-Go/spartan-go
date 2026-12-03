# Development: run it, scripts, tests

> For: people building on it.

## Run it

```bash
npm ci
npm run dev
```

What each line should print or do:

- `npm ci`: installs exactly what `package-lock.json` lists (Node 22.17 or newer; the tests use node:sqlite, built into Node 22.13 and later)
- `npm run dev`: http://localhost:5173, without AI (local answers only)

**With the online AI (optional).** `npm run dev` needs no key. Without one, the terminal prints `503 POST /api/summary` on every page load: that only means "no AI key", and Ask and the briefing use the app's own answers. To try the online AI as well, give the dev server a key in a git-ignored file. Either copy `.dev.vars.example` to `.dev.vars`, put `ZHIPU_API_KEY=your-key` in it and run `npm run dev` as above, or keep the same line in a file of your own and start the server with the line below (it reads the file named by `AI_KEYS_FILE`, or a `.env` in the project root).

```bash
AI_KEYS_FILE=/path/to/your/keys-file node dev-with-keys.js
```

- `node dev-with-keys.js`: http://localhost:4180, with AI keys loaded

**A fresh checkout.** Use `npm ci`, not `npm install`: it never rewrites `package-lock.json`,
so do not commit that file unless you changed a dependency on purpose. Node.js 22.17 or newer is enough (the maker uses 24; an
odd-numbered Node such as 23 is not supported by some of the tools):
`@sveltejs/kit` needs 22.17, and `.npmrc` sets `engine-strict`, so an older Node stops the install with `EBADENGINE Unsupported engine`.
At the end of `npm ci`, npm says "moderate severity vulnerabilities" and suggests `npm audit fix`: those notes are about development tools, and
`npm audit fix` would rewrite `package-lock.json`, so leave it alone.

`npm test` prints a warning that SQLite is an experimental
feature: that is normal too.
`npm test` always reports **1 skipped**: that is `src/lib/schedule/parity.spec.js`, which needs a copy of the old single-file app (the end
of [contracts.md](contracts.md) says how to make one and run it). Some tests are CPU-heavy, so on a busy computer one can time out while nothing is wrong:
run it again.

| Script                     | What it does                                                                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`            | Type-checks every `.js` and `.svelte` file                                                                                                |
| `npm test`                 | Runs the engine tests                                                                                                                     |
| `npm run lint`             | Prettier + ESLint                                                                                                                         |
| `npm run build`            | Production build into `.svelte-kit/cloudflare/` (the folder that is uploaded)                                                             |
| `npm run cf:db:local`      | Makes the usage-counter table in the **local** D1 database (`.wrangler/state`, git-ignored). Never talks to Cloudflare                    |
| `npm run cf:dev`           | Builds, then serves the build in `workerd`, Cloudflare's own runtime, at http://localhost:8788, with a local D1 and your `.dev.vars`      |
| `npm run cf:check`         | Stops with a plain sentence if `wrangler.jsonc` is not ready to deploy (the database id is still the placeholder). Reads only             |
| `npm run cf:deploy`        | Checks `wrangler.jsonc`, builds, and uploads to Cloudflare Pages as the live (production) version. **You run this**, after "First deploy" |
| `npm run netlify:build`    | Builds for the OLD Netlify address (`DEPLOY_TARGET=netlify`) into `build/` and `.netlify/`, then checks the result. Uploads nothing        |
| `npm run netlify:check`    | Reads `netlify.toml`, `build/` and `.netlify/` and says in plain words if a Netlify build is not ready. Reads only                        |
| `npm run css:check`        | Counts `backdrop-filter` in the built CSS of a folder: `npm run css:check -- .svelte-kit/cloudflare` (7 prefixed, 7 plain)                 |
| `npm run gates`            | Every check for BOTH hosts: type-check, lint, all tests, both builds, both browser checks (15 to 20 minutes). Deploys nothing              |
| `npm run bridge:build`     | Builds the signpost site for the OLD address into `bridge-dist/` (not in git). Deploys nothing (see [bridge.md](bridge.md))            |
| `npm run bridge:e2e`       | Tests the move in a real Chrome: the old address (the signpost) and the new one (`vite preview`). Run `npm run build` first               |
| `npm run bridge:e2e:pages` | The same test with the new address on the Pages runtime itself (`wrangler pages dev`, local D1). No Cloudflare account is used            |

**Settings on this computer.** Copy `.dev.vars.example` to `.dev.vars` (git-ignored) and put made-up or your own values in it:
`npm run cf:dev` and `npm run dev` both read it (the Cloudflare adapter copies it into the server's environment; a variable
that is already set in your shell wins). `node dev-with-keys.js` loads your keys from the file named by `AI_KEYS_FILE` (or from a `.env` in the project root) instead. `npm run preview` (`vite preview`) does **not** read `.dev.vars`: give it variables on the command line.

`npm run build` is always the Cloudflare build. Only the Netlify scripts set `DEPLOY_TARGET=netlify`: do not `export` it in your terminal
(`npm run cf:check` stops a deploy that sees it). The step-by-step for the old address is [deploying-netlify.md](deploying-netlify.md).

`npm run cf:dev` is the closest to the real thing: the Worker really runs in `workerd`, the counters really go to a (local)
D1, and `/api/calendar` uses the real cache. `npm run dev` and `npm run preview` keep the counters in files under
`.stats-dev/` and use no cache, so they behave as they did before the move. The tests need no Cloudflare at all.

## Changing bell times

**Changing bell times:** edit `SCHEDULE` in `src/lib/schedule/data.js`, then run
`npm test`.

The tests pin today's bell times on purpose, so a real change makes some of them fail: expect `src/lib/schedule/answers.spec.js` (the answers the Ask box gives, such as "when is lunch?") and `src/lib/schedule/engine.spec.js` to name the old time. Update the expected times there in the same change, and check each one against the school's published bell schedule.

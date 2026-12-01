# Development: run it, scripts, tests

> For: people building on it. Moved here from the README without changing what it says (only paths, links and "above/below" pointers were updated).

## Run it

```bash
npm install
node dev-with-keys.js
npm run dev
```

What each line should print or do:

- `npm install`: Node 24 (the tests use node:sqlite, built into Node 22.13 and later)
- `node dev-with-keys.js`: Http://localhost:4180, with AI keys loaded
- `npm run dev`: Http://localhost:5173, without AI (local answers only)

**A fresh checkout.** Use `npm ci` instead of `npm install`: it installs exactly what `package-lock.json` lists and never rewrites it,
so do not commit that file unless you changed a dependency on purpose. Node.js 22.17 or newer is enough (the maker uses 24):
`@sveltejs/kit` needs 22.17, and `.npmrc` sets `engine-strict`, so an older Node stops the install with `EBADENGINE Unsupported engine`.
`npm test` always reports **1 skipped**: that is `src/lib/schedule/parity.spec.js`, which needs a copy of the old single-file app (the end
of [contracts.md](contracts.md) says how to run it). Some tests are CPU-heavy, so on a busy computer one can time out while nothing is wrong:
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
| `npm run bridge:build`     | Builds the signpost site for the OLD address into `bridge-dist/` (not in git). Deploys nothing (see [bridge.md](bridge.md))            |
| `npm run bridge:e2e`       | Tests the move in a real Chrome: the old address (the signpost) and the new one (`vite preview`). Run `npm run build` first               |
| `npm run bridge:e2e:pages` | The same test with the new address on the Pages runtime itself (`wrangler pages dev`, local D1). No Cloudflare account is used            |

**Settings on this computer.** Copy `.dev.vars.example` to `.dev.vars` (git-ignored) and put made-up or your own values in it:
`npm run cf:dev` and `npm run dev` both read it (the Cloudflare adapter copies it into the server's environment; a variable
that is already set in your shell wins). `node dev-with-keys.js` loads your keys from the file named by `AI_KEYS_FILE` (or from a `.env` in the project root) instead. `npm run preview` (`vite preview`) does **not** read `.dev.vars`: give it variables on the command line.
`npm run cf:dev` is the closest to the real thing: the Worker really runs in `workerd`, the counters really go to a (local)
D1, and `/api/calendar` uses the real cache. `npm run dev` and `npm run preview` keep the counters in files under
`.stats-dev/` and use no cache, so they behave as they did before the move. The tests need no Cloudflare at all.

## Changing bell times

**Changing bell times:** edit `SCHEDULE` in `src/lib/schedule/data.js`, then run
`npm test`.

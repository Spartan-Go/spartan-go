# Scripts

Small tools for developing and checking Spartan Go. The `npm run` names are in [package.json](../package.json); each file's header comment explains it in full.

| File                | Run it with                                           | What it does                                                                                                                         |
| ------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `seed-stats.mjs`    | `npm run stats:seed`                                  | Writes 30 days of fake usage counts into a local folder so you can try the `/admin` dashboard. Never touches Cloudflare.             |
| `cf-check.mjs`      | `npm run cf:check`                                    | Stops a deploy with a plain sentence if `wrangler.jsonc` is not ready (the database id is still the placeholder). Only reads a file. |
| `deploy-target.mjs` | (imported, not run)                                   | Which host a build is for: Cloudflare unless `DEPLOY_TARGET=netlify`; any other word stops the build.                                |
| `netlify-build.mjs` | `npm run netlify:build`                               | Builds for the old Netlify site and checks the result. Uploads nothing: [docs/deploying-netlify.md](../docs/deploying-netlify.md).   |
| `netlify-check.mjs` | `npm run netlify:check`                               | Says in plain words if the Netlify build in `build/` and `.netlify/` is not ready to deploy. Only reads files.                       |
| `css-check.mjs`     | `npm run css:check -- .svelte-kit/cloudflare`         | Counts `backdrop-filter` in the built CSS of a folder (7 prefixed, 7 plain): the glass blur must not vanish.                         |
| `gates.mjs`         | `npm run gates`                                       | Every check for both hosts: lint, tests, both builds, both browser checks. 15 to 20 minutes. Deploys nothing.                        |
| `build-bridge.mjs`  | `npm run bridge:build`                                | Builds the signpost site for the old address into `bridge-dist/`. Deploys nothing. On hold: see [docs/bridge.md](../docs/bridge.md). |
| `bridge-e2e.mjs`    | `npm run bridge:e2e`                                  | Tests the whole move in a real Chrome. Run `npm run build` first.                                                                    |
| `clock-smoke.mjs`   | `node scripts/clock-smoke.mjs http://127.0.0.1:4173`  | Real-Chrome check of the Home countdown against the production build (start it as shown below).                                      |
| `layout-smoke.mjs`  | `node scripts/layout-smoke.mjs http://127.0.0.1:4173` | Real-Chrome check of the desktop layout against the production build (start it as shown below).                                      |

The two smoke tests, the bridge test and `npm run gates` need Google Chrome installed (`npm run gates -- --no-smokes` does not). Everything else needs only Node. `cf-check.mjs` also stops a Cloudflare deploy in a terminal that still has `DEPLOY_TARGET=netlify` left over from a build for the old address. `gates.mjs` uses ports 4311 and 9631 and the next few: set `GATES_PORT` and `GATES_CDP` if they are taken.

**Running a smoke test.** Both check the production build, so build it and serve it first, in one terminal, then run one test at a time in another:

```bash
npm run build && npx vite preview --port 4173 --strictPort --host 127.0.0.1
node scripts/clock-smoke.mjs http://127.0.0.1:4173
node scripts/layout-smoke.mjs http://127.0.0.1:4173
```

Each test starts its own headless Chrome and stops it again. Chrome is found on macOS and Linux by itself; on Windows (or if it is not found) set `CHROME=/path/to/chrome`; if port 9333 is taken, set `CDP_PORT=9334` (any free port). On a busy computer a "no roll animation" style check can fail only because of the load: run the test again on its own before you look for a bug.

**`dev-with-keys.js`** is not in this folder: it sits at the top of the repo. `node dev-with-keys.js` starts the dev server on http://localhost:4180 with AI keys loaded from a file of your own (`AI_KEYS_FILE`, or a `.env` in the project root). It is optional: `npm run dev` works without keys.

# Scripts

Small tools for developing and checking Spartan Go. The `npm run` names are in [package.json](../package.json); each file's header comment explains it in full.

| File                | Run it with                                           | What it does                                                                                                                         |
| ------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `seed-stats.mjs`    | `npm run stats:seed`                                  | Writes 30 days of fake usage counts into a local folder so you can try the `/admin` dashboard. Never touches Cloudflare.             |
| `cf-check.mjs`      | `npm run cf:check`                                    | Stops a deploy with a plain sentence if `wrangler.jsonc` is not ready (the database id is still the placeholder). Only reads a file. |
| `deploy-target.mjs` | (imported, not run)                                   | Which host a build is for: Cloudflare unless `DEPLOY_TARGET=netlify`; any other word stops the build.                                |
| `build-bridge.mjs`  | `npm run bridge:build`                                | Builds the signpost site for the old address into `bridge-dist/`. Deploys nothing. On hold: see [docs/bridge.md](../docs/bridge.md). |
| `bridge-e2e.mjs`    | `npm run bridge:e2e`                                  | Tests the whole move in a real Chrome. Run `npm run build` first.                                                                    |
| `clock-smoke.mjs`   | `node scripts/clock-smoke.mjs http://127.0.0.1:4173`  | Real-Chrome check of the Home countdown against the production build (start it as shown below).                                      |
| `layout-smoke.mjs`  | `node scripts/layout-smoke.mjs http://127.0.0.1:4173` | Real-Chrome check of the desktop layout against the production build (start it as shown below).                                      |

The two smoke tests and the bridge test need Google Chrome installed. Everything else needs only Node.

**Running a smoke test.** Both check the production build, so build it and serve it first, in one terminal, then run one test at a time in another:

```bash
npm run build && npx vite preview --port 4173 --strictPort --host 127.0.0.1
node scripts/clock-smoke.mjs http://127.0.0.1:4173
node scripts/layout-smoke.mjs http://127.0.0.1:4173
```

Each test starts its own headless Chrome and stops it again. Chrome is found on macOS and Linux by itself; on Windows (or if it is not found) set `CHROME=/path/to/chrome`; if port 9333 is taken, set `CDP_PORT=9334` (any free port). On a busy computer a "no roll animation" style check can fail only because of the load: run the test again on its own before you look for a bug.

**`dev-with-keys.js`** is not in this folder: it sits at the top of the repo. `node dev-with-keys.js` starts the dev server on http://localhost:4180 with AI keys loaded from a file of your own (`AI_KEYS_FILE`, or a `.env` in the project root). It is optional: `npm run dev` works without keys.

# Scripts

Small tools for developing and checking Spartan Go. The `npm run` names are in [package.json](../package.json); each file's header comment explains it in full.

| File               | Run it with                                           | What it does                                                                                                                         |
| ------------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `seed-stats.mjs`   | `npm run stats:seed`                                  | Writes 30 days of fake usage counts into a local folder so you can try the `/admin` dashboard. Never touches Cloudflare.             |
| `cf-check.mjs`     | `npm run cf:check`                                    | Stops a deploy with a plain sentence if `wrangler.jsonc` is not ready (the database id is still the placeholder). Only reads a file. |
| `build-bridge.mjs` | `npm run bridge:build`                                | Builds the signpost site for the old address into `bridge-dist/`. Deploys nothing. On hold: see [docs/bridge.md](../docs/bridge.md). |
| `bridge-e2e.mjs`   | `npm run bridge:e2e`                                  | Tests the whole move in a real Chrome. Run `npm run build` first.                                                                    |
| `clock-smoke.mjs`  | `node scripts/clock-smoke.mjs http://localhost:4173`  | Real-Chrome check of the Home countdown against the production build (`npm run build && npx vite preview --port 4173`).              |
| `layout-smoke.mjs` | `node scripts/layout-smoke.mjs http://127.0.0.1:4311` | Real-Chrome check of the desktop layout against the production build.                                                                |

The two smoke tests and the bridge test need Google Chrome installed. Everything else needs only Node.

**`dev-with-keys.js`** is not in this folder: it sits at the top of the repo. `node dev-with-keys.js` starts the dev server on http://localhost:4180 with AI keys loaded from a file of your own (`AI_KEYS_FILE`, or a `.env` in the project root). It is optional: `npm run dev` works without keys.

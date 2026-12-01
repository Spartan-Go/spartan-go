# Ask and the AI keys

> For: people building on it, and the maker. Moved here from the README without changing what it says (only paths, links and "above/below" pointers were updated).

## AI keys

Ask answers from the app's own offline engine first (see "Ask, offline" below). Only
when the engine is not sure does the server call an online model, and the daily
briefing uses it too. That model is GLM, on its free tier. Gemini was removed on
2026-11-14: `GOOGLE_API_KEY` and `GEMINI_API_KEY` are ignored. Set this as a Cloudflare Pages secret
(Settings → Variables and Secrets, or `wrangler pages secret put`; see [First deploy on Cloudflare Pages](deploying-cloudflare.md#first-deploy-on-cloudflare-pages)), or in a local
`.dev.vars` or `.env`:

- `ZHIPU_API_KEY` (GLM)

With no key at all, `/api/ask` and `/api/summary` answer 503: the briefing is then
written on the phone, and Ask says it could not reach the assistant. No paid model
is ever called unless `LLM_ALLOW_PAID=1` is set. Keys stay on the server; none of
them reach the browser bundle.

## Ask, offline

Ask tries three things in order:

1. **The local engine** (`src/lib/schedule/answers.js`, specified in
   `docs/archive/local-engine-spec.md`) answers bell, class, calendar and event questions
   from the schedule itself, with no network. It must never state a wrong time,
   date or event: when it is unsure it returns `null` and the question moves on.
   `answers.spec.js` holds a corpus with a hard gate of zero wrong answers.
2. **The server** (`/api/ask`), when online.
3. **Chrome's on-device AI** (`LanguageModel`), when offline or the server fails.
   It is opt-in: Settings → Offline downloads the model (a few GB) from a click.
   `askOnDevice` never starts a download itself.

The school calendar is saved in `localStorage` under `spartan.live` after every
good sync and restored on load, so day types and events work with no signal.

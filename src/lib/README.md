# src/lib

The app's own code, grouped by job. Tests sit next to the code they test (`*.spec.js`). The full map, with every file, is in [docs/architecture.md](../../docs/architecture.md).

| Folder        | What lives here                                                                                                   |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| `schedule/`   | Bell tables, the day-type engine, the Home and Calendar models and the offline answer engine. Pure logic, tested. |
| `state/`      | Shared app state: settings, the saved calendar, the clock, the briefing, the wallpaper.                           |
| `components/` | Svelte components: the Stage, the day rail, dialogs, the AI panel, the dashboard charts.                          |
| `clock/`      | The Home countdown: which look it takes, its digits, and the change animation.                                    |
| `ui/`         | Small helpers the screens share: icons, toasts, switches, design tokens, the glass effects.                       |
| `stats/`      | The optional usage counts: what a count may hold, the privacy words, the dashboard math.                          |
| `updates/`    | The update log and the rule for the "What's new" card. Add a release note in `changelog.js`.                      |
| `ai/`         | The Ask prompt and answer checks, shared by the server and the phone.                                             |
| `server/`     | Server-only code: calendar, AI, usage counters, `host/` (what differs per host). Never in the browser.            |
| `guards/`     | Tests that read the code, the CSS and the docs and fail when a promise to students is broken.                     |
| `bridge/`     | Tests for the signpost site in the top-level `bridge/` folder (a plan for later).                                 |
| `assets/`     | The two font files.                                                                                               |

`index.js` is the entry point for the `#lib` alias and stays here.

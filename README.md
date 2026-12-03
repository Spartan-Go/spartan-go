# Spartan Go

**A bell schedule that knows what day it is.** Spartan Go is a free web app made by a student for La Cañada High School: a live countdown to the next bell, the school calendar, and an Ask box that answers "when is lunch?" even with no internet. It is not an official school app.

**[Open the app](https://spartan-go.pages.dev)** · [Read the docs](docs/README.md) · [What it collects (and what it never does)](docs/privacy.md)

<p align="center">
  <img src="docs/images/home-phone-light.png" alt="The Home screen on a phone in the light theme: the countdown to the next bell, today's periods as a color bar and the week ahead" width="240">
  <img src="docs/images/home-phone-dark.png" alt="The same Home screen in the dark theme" width="240">
  <img src="docs/images/calendar-desktop.png" alt="The Calendar page on a laptop: a month grid with the school's events" width="480">
</p>

The code is here so iTeam members and other students can read it, run it and help. The screenshots use made-up class names and events.

## What it does

- **Counts down to the next bell**, in plain words and numbers: `42 min`, `1d 16h` over a weekend, then seconds in the last minute.
- **Follows the school's real calendar.** Minimum days, assemblies and days off update themselves. The bell times come from the school's published bell schedule.
- **Answers questions.** The Ask box works out bell, class and event answers from the schedule itself, with no internet, and never states a time it is not sure of. When it is not sure, the question goes to an online AI.
- **Gives a short daily briefing** of what today looks like.
- **Works offline** once opened, and installs to your Home Screen like an app.
- **Has no accounts.** Anonymous usage counts exist but ship switched off.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.17 or newer (the maker uses 24; Node 23 is not supported). An older Node stops the install with `EBADENGINE Unsupported engine`: install a newer one and run it again.

```bash
git clone https://github.com/Spartan-Go/spartan-go.git
cd spartan-go
npm ci
npm run dev
```

Open <http://localhost:5173>. No keys or accounts are needed: Ask uses its own engine and the briefing is written on your device. (The terminal prints `503` for `/api/summary` on each page load: that only means "no AI key", and it is fine.) To try the online AI as well, see [docs/development.md](docs/development.md). `npm ci` installs exactly what `package-lock.json` lists: please do not commit that file unless you changed a dependency.

| Command         | What it does                                    |
| --------------- | ----------------------------------------------- |
| `npm test`      | Runs the automated tests (about 2,000)          |
| `npm run check` | Type-checks every `.js` and `.svelte` file      |
| `npm run lint`  | Checks formatting (Prettier) and style (ESLint) |
| `npm run build` | Makes the production build                      |

`npm test` always reports **1 skipped**: that is normal (that test needs a copy of the old single-file app). On a busy computer a test can time out: run it again.

**Changing bell times:** edit `SCHEDULE` in `src/lib/schedule/data.js`, then run `npm test`. A few tests pin today's times on purpose, so they fail until you update the times they expect too: [docs/development.md](docs/development.md) says which.

## How the code is laid out

```
src/routes/       the pages (Home, Calendar, Settings, and the private /admin) and the /api/* server routes
src/lib/
  schedule/       bell tables, the day-type engine and the offline answer engine (pure logic, tested)
  state/          shared app state: settings, the saved calendar, the clock, the briefing
  components/     Svelte components: the Stage, the day rail, dialogs, the AI panel
  clock/          the Home countdown: its look, its digits and the change animation
  ui/             small shared helpers: icons, toasts, switches, design tokens, glass effects
  stats/          the optional usage counts: what a count holds, the privacy words, the dashboard math
  updates/        the update log and the "What's new" card
  ai/             the Ask prompt and answer checks, shared by the server and the phone
  server/         code that only runs on the server: calendar, AI, usage counters
  guards/         tests that read the code and CSS and fail when a promise to students is broken
  bridge/         tests for the signpost site in bridge/ (on hold)
  assets/         the two font files
docs/             guides, by audience (start at docs/README.md)
scripts/          helper scripts, including the browser checks
static/           icons, manifest and the service worker (offline support)
bridge/           the signpost site for the old address (on hold)
migrations/       the database table for the optional usage counts
dev-with-keys.js  optional: starts the dev server with AI keys from a file of your own
netlify.toml      build settings for the old Netlify address (read only by a Netlify build)
```

Each folder in `src/lib` has a one-line job, and tests sit next to the code they test (`*.spec.js`). The long version, with every file, is in [docs/architecture.md](docs/architecture.md).

## Where it runs

Spartan Go lives at **two addresses, and both stay up**: the new address, <https://spartan-go.pages.dev> (Cloudflare Pages: this repo), and the old address, <https://spartan-go.netlify.app> (Netlify). The same code also builds for the old address (`DEPLOY_TARGET=netlify`), so an update can be put on both: how, step by step, is in [`docs/deploying-netlify.md`](docs/deploying-netlify.md).

A phone keeps its saved data apart for each address, so a student moves settings with Settings, Copy share link. A plan to move everyone to one address (the "bridge") is **on hold**: see [docs/bridge.md](docs/bridge.md).

## Privacy, in a minute

- Usage counting **ships off**. Nothing is collected until the maker turns it on.
- When it is on, a phone sends one small message a day of yes/no and short-list answers (such as "7/8 or 9-12" and "dark mode on"). No name, no account, no ID, nothing a student typed. The server adds it to running totals and throws it away.
- Students can switch counting off in Settings, Privacy. Class and teacher names are a second switch, off by default, and a name only shows on the maker's dashboard when at least 5 students share it.
- Ask (when its own engine cannot answer) and the daily briefing use a third-party AI service. They send the question or the day's schedule, including class names a student saved. [docs/privacy.md](docs/privacy.md) says this plainly, and is written for the school's IT team and parents.

## Documentation

| If you want to...                  | Read                                                                                     |
| ---------------------------------- | ---------------------------------------------------------------------------------------- |
| Use the app, or install it         | [docs/using-it.md](docs/using-it.md)                                                     |
| Understand the code, or change it  | [docs/architecture.md](docs/architecture.md), [docs/development.md](docs/development.md) |
| Check privacy (school IT, parents) | [docs/privacy.md](docs/privacy.md)                                                       |
| Run or deploy it                   | [docs/deploying-cloudflare.md](docs/deploying-cloudflare.md)                             |
| Find anything else                 | [docs/README.md](docs/README.md), the index of every guide                               |

## Contributing

iTeam members and other students are welcome to look around, open an issue, or send a pull request. [CONTRIBUTING.md](CONTRIBUTING.md) has the short version. Please read [docs/contracts.md](docs/contracts.md) first if your change touches saved settings, the service worker, privacy, or hosting.

## License

No license has been chosen yet. You may read and run the code; please ask before reusing it (open an issue and say what you would like to do). Parts made by other people keep their own licenses: see [NOTICE.md](NOTICE.md).

---

Not an official school app. Inspired by LCHS Go. Icons: Solar Icon Set, CC BY 4.0. Fonts: Quicksand and Nunito, SIL Open Font License 1.1.

# Contributing to Spartan Go

Thanks for looking. Spartan Go is a student project, and iTeam members and other students are welcome to help. You do not need to be an expert: a typo fix, a clearer sentence in the docs or a bug report is a real contribution.

## The short version

1. Get your own copy. On GitHub, press **Fork**, then `git clone` your fork. (If the maker added you to the project as a collaborator, you can clone the project itself and just make a branch.)
2. Run it: `npm ci`, then `npm run dev` ([README](README.md)). You need Node.js 22.17 or newer; an older one stops the install with an `EBADENGINE` error.
3. Make your change on a branch of your copy. Keep it small and about one thing.
4. Run the four checks and make sure they pass:

   ```bash
   npm run check
   npm run lint
   npm test
   npm run build
   ```

   `npm run format` fixes formatting for you.

5. Push the branch to your fork and open a pull request to the project. Say what changed and why. A screenshot helps for anything you can see.

## Good to know

- `npm ci` installs exactly what `package-lock.json` lists and never rewrites it. Do not commit `package-lock.json` unless you changed a dependency on purpose.
- `npm test` always reports **1 skipped**. That is normal: it is the one test that needs a copy of the old single-file app (see the end of [docs/contracts.md](docs/contracts.md)).
- Some tests are heavy. On a busy computer one can time out while nothing is wrong: run it again before you look for a bug.
- At the end of `npm ci`, npm talks about "moderate severity vulnerabilities" and suggests `npm audit fix`. Those are notes about development tools, and `npm audit fix` would rewrite `package-lock.json`: leave it alone. A warning that SQLite is "an experimental feature" when you run the tests is normal too.
- Do not use `npm install` for a normal checkout, and do not add a dependency without saying why in the pull request.
- On Windows the commands in the README work in PowerShell. Some commands in the guides start with a setting, like `STATS_ENABLED=1 npx vite dev`: those are written for macOS, Linux, Git Bash or WSL. Git keeps line endings as LF for this project (`.gitattributes`), so you do not need to change anything.

## Before you change these, read first

Students already have data saved on their phones and the app installed, and the app makes promises about privacy. A few things must not change without a plan:

- the saved-data keys (what the app remembers on a phone)
- the share-link format
- the service worker (the file that makes the app work offline)
- the hosting settings
- what the usage counts hold

The list, with the reasons, is in [docs/contracts.md](docs/contracts.md). Many of them are protected by tests in `src/lib/guards/`: if one of those tests fails, it is telling you something real, so read it before changing the test.

## Where things are

[docs/architecture.md](docs/architecture.md) shows where every folder and file lives, and [src/lib/README.md](src/lib/README.md) is the short map. In short: bell times are in `src/lib/schedule/data.js`, the pages are in `src/routes/`, and tests sit next to the code they test.

## Privacy rules for contributors

- Never commit a key, a token or a real student's data. Real keys are Cloudflare secrets; on your computer they go in `.dev.vars`, which git ignores.
- Use made-up names in tests and screenshots.
- Do not add anything that sends a student's data to another website, including fonts and analytics. The app serves its own fonts on purpose.
- Do not put your own computer's folder paths, e-mail addresses or private project names in files you commit. A test (`src/lib/guards/publicSafety.spec.js`) fails if you do. It reads every file in the project folder that git does not ignore, so it also fails for a loose notes file you have not committed: keep notes outside the folder, or add the file to `.gitignore`.
- The README is meant to stay short (the test `publicDocs.spec.js` stops it growing past a screen). Put longer explanations in `docs/` and link to them.

## Be kind

Be patient and respectful in issues and reviews, the way you would want people to be with you.

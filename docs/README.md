# Spartan Go documentation

Most guides start by saying who they are for. Pick the row that sounds like you.

| You are...                               | Start with                                                                |
| ---------------------------------------- | ------------------------------------------------------------------------- |
| A student or teacher who wants to use it | [using-it.md](using-it.md)                                                |
| An iTeam member who wants to change it   | [architecture.md](architecture.md), then [development.md](development.md) |
| Worried about privacy (parents, IT)      | [privacy.md](privacy.md)                                                  |
| The maker, deploying or running it       | [deploying-cloudflare.md](deploying-cloudflare.md)                        |
| Wanting to help                          | [CONTRIBUTING.md](../CONTRIBUTING.md)                                     |

## Using it

| Guide                      | What is in it                                                                                 |
| -------------------------- | --------------------------------------------------------------------------------------------- |
| [using-it.md](using-it.md) | Add it to your Home Screen, what each Settings card does, the share link, what Ask can answer |

## Building on it

| Guide                                | What is in it                                                                                     |
| ------------------------------------ | ------------------------------------------------------------------------------------------------- |
| [architecture.md](architecture.md)   | The stack, and where every folder and file lives                                                  |
| [development.md](development.md)     | Run it, the main `npm run` scripts, settings on your computer, changing bell times                |
| [ask-and-ai.md](ask-and-ai.md)       | How Ask answers (its own engine first), the AI key, what works with no key                        |
| [release-notes.md](release-notes.md) | How to add an update note and the "What's new" card                                               |
| [usage-counts.md](usage-counts.md)   | How the optional anonymous counting works, in the code                                            |
| [contracts.md](contracts.md)         | Things that must not change: saved data on students' phones, the service worker, hosting, privacy |

## Design

| Guide                                        | What is in it                                                                           |
| -------------------------------------------- | --------------------------------------------------------------------------------------- |
| [design-notes.md](design-notes.md)           | Desktop layout, glass, sizes as tokens, fonts, the wallpaper, the lens                  |
| [home-countdown.md](home-countdown.md)       | The Home countdown: the numbers, the two looks, and the change animation                |
| [design-deviations.md](design-deviations.md) | Every place the app knowingly differs from the maker's design system, with the numbers |

## Privacy and school IT

| Guide                    | What is in it                                                                                                                                            |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [privacy.md](privacy.md) | What the app collects field by field, what it never does, who can see it, and the honest limits. Written for the school's IT team, parents and students. |

## Running it (the maker)

| Guide                                              | What is in it                                                                         | Status  |
| -------------------------------------------------- | ------------------------------------------------------------------------------------- | ------- |
| [deploying-cloudflare.md](deploying-cloudflare.md) | First deploy, the checklist after every deploy, free-plan limits, a custom domain     | Current |
| [deploying-netlify.md](deploying-netlify.md)       | The old address: build, draft, check, publish, and the way back                       | Current |
| [owner-dashboard.md](owner-dashboard.md)           | The private `/admin` dashboard for the usage counts, and how to try it with fake data | Current |
| [bridge.md](bridge.md)                             | The plan to move everyone to one address (the "bridge"), in short                     | On hold |
| [moving-hosts.md](moving-hosts.md)                 | The move-day checklist, step by step, and how to undo it                              | On hold |

## Historical

These were written while the app was being designed and ported. They are kept because they record why things are the way they are, but they describe earlier versions, so check the code before relying on one.

| File                                                                         | What it was                                                                                                                              |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| [archive/local-engine-spec.md](archive/local-engine-spec.md)                 | The full spec of the offline Ask engine (the code's own headers still point at it; its header says the online-model part is out of date) |
| [archive/port-acceptance-checklist.md](archive/port-acceptance-checklist.md) | The checklist the SvelteKit port had to pass, behavior by behavior                                                                       |
| [archive/stage-spec.md](archive/stage-spec.md)                               | The first design record of the Home hero (the "Stage") and its states                                                                    |
| [archive/design-audit.md](archive/design-audit.md)                           | An early design review of the single-file app                                                                                            |
| [archive/google-integrations.md](archive/google-integrations.md)             | August 2026 research on Google Calendar, Classroom and Aeries                                                                            |

## Also in this folder, and at the top of the repo

| File                                               | What it is                                                                              |
| -------------------------------------------------- | --------------------------------------------------------------------------------------- |
| [images/README.md](images/README.md)               | How the README's screenshots were made (made-up data only) and the rules for adding one |
| [licenses/Apache-2.0.txt](licenses/Apache-2.0.txt) | The text of the Apache License 2.0, kept because one credit in NOTICE.md needs it       |
| [../CONTRIBUTING.md](../CONTRIBUTING.md)           | How to help: the four checks, what must not change, privacy rules                       |
| [../SECURITY.md](../SECURITY.md)                   | How to report a security problem privately                                              |
| [../NOTICE.md](../NOTICE.md)                       | Third-party credits: the fonts, the icons and the motion numbers                        |

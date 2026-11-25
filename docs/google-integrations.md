# Google + Aeries integration research — August 2026

> Update, 2026-11-14: the owner decided the app does not use Gemini. The Gemini File API notes below (Notes Q&A, the cautions, the "use it instead of NotebookLM" line) are not planned. The Calendar, Classroom, Picker and Aeries findings are unaffected.

Every claim here traces to an official doc. Where Google's own pages disagree, both are noted.

## The one-line summary

Classroom and Calendar are **cheaper than expected** (no CASA security assessment, no
restricted-scope review) but **harder than expected** — every under-18 Google Workspace for
Education account blocks third-party apps until a district admin allowlists the OAuth client ID.
Verification and allowlisting are independent: being fully Google-verified still leaves LCHS
students blocked.

## Build now — no school IT involved

| What | How | Why it's free of red tape |
|---|---|---|
| Public LCHS calendar | Calendar API + API key, referrer-locked to the app's own domain (its `*.pages.dev` address, or a custom domain) | No OAuth, no consent screen, no verification |
| Notes Q&A ("the NotebookLM thing") — dropped 2026-11-14, no Gemini | Gemini **File API** called from a server function | API key only. 20 GB/project, 2 GB/file, files kept 48 h, free in all regions |
| "Pick my syllabus" file picker | Google Picker + `drive.file` | `drive.file` is **non-sensitive** — no demo video, no scope justification, no CASA |

Gemini File API docs: https://ai.google.dev/gemini-api/docs/files
Never put the key in the page: https://ai.google.dev/gemini-api/docs/api-key
Drive scope table: https://developers.google.com/workspace/drive/api/guides/api-specific-auth

Two cautions. Free-tier Gemini content **is** used to improve Google's products (disclose it, or
pay). Context caching is paid-tier only. And Google no longer publishes free-tier rate numbers —
read your own key's limits at https://aistudio.google.com/rate-limit rather than designing around
a remembered figure.

## Build behind a flag — needs LCUSD IT

**Google Calendar (student's own events)** — `calendar.events.readonly`. Sensitive, **not**
restricted, so no CASA. Sensitive review is free but wants a real domain in Search Console, a
hosted privacy policy, and an unlisted demo video. Google's own pages say 3–5 business days on one
page and 10 on another; plan for two weeks.

**Google Classroom (courses, coursework, due dates)** — `classroom.courses.readonly` +
`classroom.coursework.me.readonly`. Also sensitive, **not restricted** — no CASA, no six-week
review. There is an official browser-only JS quickstart.

Both are blocked the same way. Under-18 Education users are "blocked from using unconfigured
third-party apps"; students see *"Access blocked: Your institution's administrator needs to
review…"* rather than a consent screen.
https://knowledge.workspace.google.com/admin/getting-started/editions/manage-access-to-unconfigured-third-party-apps-for-users-designated-as-under-18

Admin path: **Security → Access and data control → API controls → Configured apps → Configure new
app**, search the OAuth Client ID, pick the OU, choose *Specific Google data* limited to those
scopes. Takes up to 24 h to apply.

## CORRECTION — the "Internal app" path does not work

An earlier draft of this report said the highest-leverage move was asking LCUSD IT to create the
Cloud project inside the district tenant and mark the app **Internal**, which would delete the
Google verification requirement. Adversarial verification killed that:

- Google Cloud Platform is on the list of services under-18 Education users cannot use *"regardless
  of the setting"*, so a student cannot own or operate the project.
  https://knowledge.workspace.google.com/admin/getting-started/editions/control-access-to-google-services-by-age
- Whether an org-owned Internal app dodges the under-18 block at all is **uncertain** — Google's own
  docs contradict each other (the definition of the setting says "any app", the option labels say
  "third-party"). Untested gap, not a documented path.

Internal status removes *verification*. It does not remove the *under-18 block*. Those are separate
systems and the block is the one that stops you.

## What actually works instead

**Go through a teacher, not district IT.** A teacher can file a proxy request on students' behalf,
which is a far easier ask than a cold email to the district.
https://support.google.com/edu/classroom/answer/15163043

**The block is a property of the APP, not the student.** Once an admin configures your client ID for
an org unit, that student *and every other under-18 student in that org unit* connects on their own
with no further admin involvement. It is one approval, not one per person.

**Under-18 is the default** for anyone in a K-12 district not deliberately marked otherwise, it
applies to the free Education Fundamentals tier, and the one relaxation Google offers covers only
name / email / profile picture — every Classroom scope exceeds that. Students who are 18+ can connect
by default. The failure mode is `Error 400: access_not_configured` at the token step; your app never
reaches the Classroom API.

**Build and demo against a personal Gmail** with your own test Classroom classes. Zero approvals, a
fully working environment. Design the Classroom connection as an optional upgrade on top of manual
class entry, never the front door — the front door is a district approval you do not control. Use
incremental authorization so sign-in works before you ask for a Classroom scope.

When you do ask, hand over one exact **OAuth client ID string** (not the app name — admins see every
client ID on a brand and will allowlist the wrong one), the exact scope list, a request for
**Specific Google data** rather than Trusted, and one pilot org unit. Expect a parental-consent
confirmation step on the admin's side; that is a policy decision, not a click, and it is where the
time goes.

## Don't build

- **NotebookLM** — no public API. The only programmatic surface is Gemini Notebook Enterprise on
  Vertex, pre-GA, requiring billing and paid licenses. Use the Gemini File API instead.
- **Aeries** — district-issued 32-character certificate, server-to-server only, grants
  *district-wide* access rather than one student's records. No student OAuth flow exists, which is
  exactly why no district will issue one to a student project.
- **Anything needing `drive.readonly` or `drive`** — restricted, triggers CASA.

## Draft email to LCUSD IT

> **Subject: Request to allowlist a student-built LCHS bell schedule web app (OAuth Client ID)**
>
> Hi — I'm an LCHS student and I built a free web app that shows the LCHS bell schedule, period
> countdowns, and minimum-day changes, and I'd like to add an optional feature that shows a student
> their own Google Calendar events and Google Classroom due dates alongside the schedule. Because
> Google Workspace for Education blocks users designated as under 18 from unconfigured third-party
> apps, students can't grant consent themselves, so the app needs to be configured in the Admin
> console before it will work for anyone. The app requests only three read-only scopes and never
> writes or deletes anything: `calendar.events.readonly`, `classroom.courses.readonly`, and
> `classroom.coursework.me.readonly` — none of which are on Google's restricted-scopes list, so no
> third-party security assessment is involved. To allow it you'd go to **Security → Access and data
> control → API controls → Configure new app**, search my OAuth Client ID `[PASTE CLIENT ID]`, and
> set it to "Specific Google data" limited to those three scopes rather than "Trusted".
> Alternatively — and I'd honestly prefer this — if the district created the Google Cloud project
> inside our own Workspace tenant and I built it as an Internal app, no Google verification would be
> required at all and the district would own the credentials outright. I'm happy to walk you through
> the code, hand over the project, or demo it in person at whatever time works, and I completely
> understand if the answer is no.

## Stated uncertainties

- Gemini free-tier RPM/RPD — no longer published; check AI Studio.
- Whether Classroom scopes label as "Sensitive" vs "Non-sensitive" in the Cloud console. Confirmed
  *not restricted*; verify the exact label by adding them and reading it.
- Whether a `*.pages.dev` subdomain can satisfy Search Console verification. Budget for a real
  domain.
- Aeries support pages are login-gated; quotes come from indexed excerpts, not a direct fetch.

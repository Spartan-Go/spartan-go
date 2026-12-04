# Spartan Go: privacy and usage counts

For the school's IT team, parents and students. Written in plain English, and checked against the code:
the sentences marked as "what the app shows" are the same ones the Settings screen shows, and a test fails if
this page and the screen stop matching. Last updated 4 December 2026 (Home can greet a first name that stays on the phone; the app has two addresses, and both stay up), app version 2.4.

Spartan Go is a student-made bell-schedule app for La Cañada High School. It is **not an official school app**.
It has no accounts and no sign-in. It does not use student records, and nothing in it comes from the school's
student information system. The schedule and events come from the school's public calendar feed.

The app now has **two addresses, and both stay up**. The new address, `https://spartan-go.pages.dev`, is the website, the server
code behind it and the usage counters, hosted by Cloudflare. The old address, `https://spartan-go.netlify.app`, is hosted by
Netlify, with its own server code and its own counters. The owner has said both will stay up, and both will keep getting updates,
for the next few months. See "4. The website host". The two addresses share nothing with each other: a phone keeps its saved
data apart for each address, and nothing is copied from one host to the other. The code in a share link stays in the browser
(section 3).

## The short version

- Usage counting **ships OFF**. Nothing is collected until the maker sets two settings on the server and deploys
  (see "Turning it on and off").
- When it is on, once a day a phone sends one small message of yes/no and short-list answers, such as "7/8 or
  9–12" and "dark mode on". No name, no account, no ID, nothing the student typed.
- The server does not keep that message. It adds it to running totals and throws it away.
- A new phone shows a short note first and sends its first count on a later day, so there is time to turn it off.
- Students can switch counting off in Settings → Privacy. A second switch, **off by default**, lets a student
  share class and teacher names, and a name only appears on the maker's dashboard when at least 5 students share it.
- Ask and the daily briefing use a third-party AI service. That is separate from the counts and is described
  honestly in "The AI features" below.

## 1. Anonymous usage counts

### What the app shows

Settings → Privacy has two switches. These are the words next to them:

> **Share anonymous usage counts**
> Once a day this phone tells the app's maker which grade group and settings it uses, and how many questions Ask answered. No name, no account, nothing you type, no class names.

> **Share my class names**
> Optional. Helps the maker see which classes and teachers the app is used in. A name only appears on the maker's dashboard when at least 5 students share it. Turning it off stops future sharing; names already counted stay in the totals.

The second switch is greyed out while the first is off, and turning the first one off turns the second one off too, so
turning counting back on later is a fresh choice about class names. If the server is not collecting, the card also says:
Not collecting right now.

### Exactly what one count holds

One count is sent once a day, about 5 seconds after the app opens and is on screen (a new phone's first count goes on a
later day: see "How a count is sent"). The third column is the name of the field in the message, for anyone checking
the network traffic.

| What it is               | In plain words (what the app shows)                                                                                                                | Field(s)             |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| App version              | Which version of the app this is, and whether this is the first time this phone has been counted.                                                  | `v`, `first`         |
| Grade group              | Whether you picked 7 / 8 or 9–12 in Grade level.                                                                                                   | `band`               |
| Lunch                    | Whether Lunch is set to Auto, Early or Late.                                                                                                       | `lunch`              |
| Period 0 and 24-hour time | Whether Show Period 0 and 24-hour time are on or off.                                                                                              | `p0`, `h24`          |
| Display                  | Top bar or sidebar, light, dark or auto, and which accent color you chose.                                                                         | `nav`, `theme`, `accent` |
| Wallpaper                | Only whether you have one set. Never the photo.                                                                                                    | `wallpaper`          |
| Class reminders          | Whether Class reminders are on.                                                                                                                    | `notify`             |
| On-device AI             | Only whether it is ready on this phone.                                                                                                            | `ondevice`           |
| Ask                      | How many of your questions were answered instantly, by AI, on this phone, or not answered. Only the counts, never what you typed.                  | `asks`               |

Only if the second switch is on, the same message also carries:

| What it is              | In plain words (what the app shows)                                                                                                    | Field(s)              |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| Class and teacher names | Only if you turn on Share my class names: your class and teacher names, each counted once, added into totals. A name that does not look like a class or a teacher is dropped. Never rooms.             | `classes`, `teachers` |

The server accepts **only** these fields. A message with any other field, a value that is not on the allowed
list, or a body bigger than 2 KB is refused with an error, and nothing from it is kept. Every value is a choice
from a short list, a yes/no, a version number such as 2.2, or a small whole number (the Ask counts stop at 999). The
one exception is the class and teacher names, which are short text (up to 12 of each, up to 40 characters each),
and only if the student turned on the second switch. They are cleaned and checked as described under "Names that are
dropped, never counted".

### What is never collected

These are the words the app shows under "Never shared":

- Your name, an account, an email or a phone number.
- Anything you type into Ask, or the answers you get.
- Your photos, including your wallpaper.
- Room numbers.
- Your IP address, your location or what kind of phone you have. The app does not save them.
- An ID, a cookie or anything else that follows this phone from one day to the next.

In code terms: the message has no ID field. The phone stores no ID. The request is sent with no cookies and no
referrer. The server never writes the message, the web address it came from, the browser's user-agent text or any
header to storage or to its logs. When saving a count fails, the only thing logged is the kind of error.

### How a count is sent

1. About 5 seconds after the app opens and is on screen, if the student has the first switch on, the phone checks
   whether today's count has already gone. The date is the Los Angeles date. If it has, nothing more happens: no
   request at all.
2. If it has not, the phone checks that it can save anything at all. It saves a throwaway test value
   (`spartan.stats.probe`), reads it back and removes it at once. If the browser blocks saving data (some private or
   locked-down modes), the phone cannot remember that today's count already went, so it sends nothing at all, not even
   the question in the next step, rather than count itself again on every open.
3. It asks the server `GET /api/stats/config`. If the answer is not exactly `{"enabled": true}`, it sends **nothing**.
4. A phone that has never been counted does not send anything yet. The first time the server says it is collecting,
   the phone shows a one-time note: "Anonymous usage counts are on. You can turn them off in Settings, under Privacy."
   (If a dialog is open, the note waits until it is closed.) A new phone shows that note first, and sends its first
   count on a later day, so there is time to turn it off. A student who turns the first switch off in between is never
   counted.
5. Otherwise it sends one `POST /api/stats/ping`. Only when the server accepts it does the phone write down that
   today's count went (in its own storage, key `spartan.stats`), and clear the Ask tallies it just sent.
6. If anything fails (no signal, the server is down or busy), the phone says nothing. While the app stays open it tries
   again a few minutes later (after about 3 to 6 minutes, up to three more times), and otherwise the next time the app
   opens.

If the app stays open, or is brought back from the background (for example across midnight), the phone looks again
when the student comes back to it, at most once every 30 minutes. Nearly all of those looks do nothing: once today's
count has gone there is no request at all, and while counting is off on the server a look is one `GET /api/stats/config`.

Opening Settings and scrolling to the Privacy card makes one extra `GET /api/stats/config` (nothing is sent), only to
show "Not collecting right now." It is not made when counting is off.

The Ask tallies are numbers that go up when a question ends one of five ways (answered instantly, by AI, on the
phone, offline, or not answered). The question itself is never read by the counting code. If the student has the
first switch off, nothing is tallied. Nothing is tallied either until the server has said it is collecting: while
counting is off on the server the phone keeps no tallies, and if the server later says it is not collecting, the phone
forgets the tallies it holds. So a count only ever holds questions asked since the server said it was collecting.

Class and teacher names, when the second switch is on, go only inside the daily message, never separately and never
while typing. Each is lowercased and cleaned, and the phone remembers which ones it has already counted so it sends only
new ones later. Room numbers are never read.

### Names that are dropped, never counted

Even with the second switch on, a name is dropped by the phone and again by the server unless it passes these rules.
They are an allowlist: when in doubt, a name is dropped, and a lost class name costs nothing.

- **Any name** is dropped if it has an @ sign, a web address (`http`, `www`, `.com` and similar) or 6 or more digits (so
  email addresses, links and phone numbers cannot get in), is longer than 40 characters, or has fewer than 2 letters.
- **Cleaning.** Letters are lowercased and symbols are turned into spaces (dots, hyphens, slashes, brackets and so on).
  Accents are kept. Apostrophes are removed, "&" is read as "and", dots between single letters are joined ("U.S." is
  "us"), and "Mr." and "Mr" count as the same.
- **A class** is kept only if every word in it is a school word (such as "spanish", "chemistry", "history", "band",
  "ap" or "period"), a short connector (such as "and" or "of") or a level (such as "2" or "1a"), with at least one
  subject word and at most 6 words. "Spanish 3" and "AP Computer Science Principles" are kept. "Emma Johnson",
  "emma.johnson", "emmajohnson" and "mia rodriguez period 3" are dropped, because a person's name is not a school word.
  The list of school words is in `src/lib/stats/stats-shared.js`; a real class that uses a word that is not on it is dropped.
- **A teacher** is kept only as a title and one to three plain words ("Mr. Smith", "Mrs. de la Cruz"), or as one plain
  word that is not a common first name ("Smith"). Two or more words with no title look like a student's full name and
  are dropped, and so are digits, "tbd" and "none".

This is a filter, not a promise. A teacher written as one plain word could be a classmate's last name, and the filter
cannot know. That is why the next rule exists.

### The 5-student rule

Counts are added together and only shown after a day is over. A class or teacher name shows only when at least 5 students share it.

The maker's dashboard only ever receives names that at least 5 students share. For the rest it receives only whether any
were left out, not how many, not the names and not their counts, so watching the page cannot count them one by one.

What the dashboard receives is **finished days only**: up to yesterday, on the Los Angeles clock. Today's counts are still
changing, and someone who read the page twice around one count could read that one phone's answers off the difference, so
today is left out until it is over. A day's settings, version and Ask counts are used only if at least 5 devices were
counted that day (its total still shows in the daily chart), so no day is made of one phone. The install total is also
up to the end of yesterday.

The 5 means 5 counts. The server cannot check that they came from 5 different students: see "Honest limits".

### What the server does with a count

It checks the message against the list above, adds it into running totals, and drops it. These are the only things
stored. On the main address they live in Cloudflare D1, Cloudflare's database service, in one table named `stats_kv` with a
row for each of these. On the old address (Netlify) they live in Netlify Blobs, Netlify's storage service, in one store named
`stats` with an entry for each of the same names, and nothing else; the two homes hold the same kind of counters and follow the
same rules, and each holds only the counts of the phones that used its own address:

| Stored under            | What it is                                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| `daily/YYYY-MM-DD/N`    | Part N (0 to 7) of one day (Los Angeles date). Counters: how many counts arrived, how many were first-time, and for each field a tally such as `band: {"78": 3, "912": 5}`. Plus the Ask totals. |
| `totals/N`              | Part N (0 to 7) of how many phones have been counted for the first time, and the first day.                |
| `classes`               | Class name → how many students shared it. Only from phones that turned the second switch on.                |
| `teachers`              | Teacher name → how many students shared it. Same rule.                                                      |

A day and the install total are each split into 8 parts. A count adds itself to one part chosen at random, and the
dashboard adds the parts up. This is only so counts that arrive at the same moment (the bell) do not get in each other's
way. No part says anything about a phone.

There is no list of messages, no list of phones and no per-day list of names. A single day part looks like this
(illustrative): `{"pings": 8, "installs": 1, "band": {"78": 3, "912": 5}, "theme": {"dark": 4, "system": 4}, "asks": {"instant": 12, "ai": 3, ...}, ...}`.

The `classes` and `teachers` totals can hold at most 2,000 different names. This keeps the store small. It does not stop
someone crowding out real names: when a total is full, the name with the fewest students is dropped to make room for a new
one, so a flood of made-up names only pushes out other names with few students while it lasts, and the dashboard says the
list is full.

### How long it is kept

Daily counts are deleted after 400 days. The cleanup runs by itself, when a count is first saved in a new day's part
(so at most 8 times a day). The `totals`, `classes` and `teachers` counters have no date in them, so they are kept until the maker deletes them.

### Who can see it

- **The maker**, through a private dashboard page at `/admin`. The page asks for a secret key (the `STATS_KEY` setting on
  the server) and then reads `GET /api/stats/summary`, with the key sent in the `x-stats-key` header and never in the web
  address. The key is compared in constant time, a wrong key gets a plain 401 at once, and the answer is the same whether a
  key is set or not. The key must be at least 16 characters: a shorter `STATS_KEY` is ignored and the dashboard stays
  closed (the server's own log says so, once, and the answer to a request never does). A long random key is what protects
  the dashboard. Wrong keys are not slowed down, because a delay is kept per server instance, cannot slow guesses sent
  at the same moment and would only hold the server open. The page keeps the key in that browser tab's session storage
  only (never in localStorage and never in a cookie), forgets it when the maker signs out or closes the tab, and shows only
  what the summary returns: totals and counts of finished days, and a class or teacher name only when at least 5 students
  share it.
  Nothing in the app links to it. The page and the summary are marked `noindex` (in the page and in the site's headers), the
  summary is also `no-store` with no CORS headers so other websites cannot read it, and the app's service worker does not
  save the page for offline use. Before the key is typed the page holds no data and no key. (Like every script on the site,
  the dashboard's code is public: it is the key that is secret.)
- **Anyone who administers the Cloudflare project and its D1 database** (or, on the old address, the Netlify site and its
  Blobs store) can read the stored counters directly, including names shared by fewer than 5 students. The 5-student rule is enforced by what the dashboard and the summary return, not by a lock
  on the store. See "Honest limits".
- Nobody else. There is no export, no sharing and no third-party analytics.

### How a student turns it off

Settings → Privacy → **Share anonymous usage counts** off. From then on this phone asks the server nothing and sends
nothing, and it forgets the Ask tallies it was holding. Turning it off also turns **Share my class names** off, so turning
counting back on later does not silently start sharing names again. **Share my class names** off on its own stops names
being sent in future. Names already counted stay in the totals, because the totals have no way to tell whose they were.

A student can see the full list any time with Settings → Privacy → **What is shared**.

Settings → Privacy settings stay on that phone. A share link a student sends a friend does not carry them, and a link
a student opens cannot change them.

### Turning it on and off (for the maker)

Counting ships **OFF**. In Cloudflare, Workers & Pages → the project → Settings → Variables and Secrets, add these as
**Secrets**:

| Variable        | Value                                                                              |
| --------------- | ---------------------------------------------------------------------------------- |
| `STATS_ENABLED` | `1` turns counting on. Anything else (or not set) means off.                       |
| `STATS_KEY`     | The dashboard key, at least 16 characters. Make it long and random (for example `openssl rand -hex 24`). Without it, or with a shorter one, the summary cannot be read. |

On the old Netlify address the same two names are set as environment variables of the site (Project configuration, Environment
variables, scope Functions; older screens: Site configuration), and Netlify, too, applies a new value to the next deploy. Setting them on one address does nothing
for the other: counting can be on at one address and off at the other.

Then deploy again: Cloudflare Pages applies new variables and secrets to the next deployment, not to the one already live. To turn counting off, set `STATS_ENABLED` to anything
other than `1` (or delete it) and deploy again. Phones then send nothing, and the Privacy card says "Not collecting
right now." The counters already stored stay, and can still be read with the key. To delete them and keep counting possible, empty the table and leave the database as it is: `npx wrangler d1 execute STATS_DB --remote --command "DELETE FROM stats_kv"` (the database, its id and its table stay, so nothing else needs doing). If you delete the whole D1 database instead, counting stays broken until you create a new one with `npx wrangler d1 create spartan-go-stats`, paste the new id into `wrangler.jsonc`, run `npx wrangler d1 migrations apply spartan-go-stats --remote` and deploy again.
If counting is on but the database is not connected to the project, the three stats addresses answer 503 and nothing is
stored or counted anywhere else. (On the old Netlify address, a counting setting that cannot reach Blobs makes a count fail with
a plain 500, and the server's log says only the kind of error; nothing is kept in any other place there either.)

To empty the counters of the old Netlify address, delete the store named `stats` on the site's Blobs page in Netlify (it holds only
these counters; this was not tried here, like the rest of Netlify's screens). Counting starts again from zero, and the next count
makes the store again. Turn counting off first, as above, or new counts arrive at once.

While off, the server answers every count with an empty 204 reply and does not read it or keep it.

## 2. The AI features (separate from the counts)

Ask and the daily briefing use a third-party AI service to write their answers. This has nothing to do with the usage
counts, and it works whether or not counting is on.

This is what the app shows:

> Ask and the daily briefing are separate. When Ask cannot answer from your schedule, the question you typed and your schedule go to an AI service to write the answer, including the class names, rooms and teachers you saved. The daily briefing sends the day's schedule and your class names. None of that is part of these counts, and none of it has your name or an account. Chrome's on-device AI, if you use it, stays on your phone.

In detail, checked against the code:

- Ask first tries to answer from the schedule on the phone itself, with no network. Only when that cannot answer does the
  question go to the server (`/api/ask`). The server sends the question and a fact sheet to the AI provider: today's date and
  time, the grade group and lunch, today's schedule (with the class name, room and teacher the student saved, if any), the next
  three weeks of day types and events, and the student's saved class names. The provider is GLM, a model from Zhipu AI (also called
  Z.ai), on its free tier. Google's Gemini was the second provider until 2026-11-14 and is not used any more: the server ignores any Google key.
  If the site's owner sets up a provider of their own, the app tries that one before GLM. Paid providers are contacted only if the
  owner switches them on. With no provider set up, nothing is sent, and Ask says it could not reach the assistant.
- The daily briefing sends the day's schedule (period names and times, including saved class names), calendar events and the week
  ahead, to the same provider.
- When the server reads the school's public calendar, it can also send a few event titles its own rules cannot place (for example
  "Homecoming Assembly") to the same provider, to sort them into day types. Those titles come from the school's calendar, not from
  a student, and nothing from the phone goes with them.
- There is no account and no ID in any of these, and the first name a student can type for the Home greeting is not in them either. The app's own server does not store the question or the answer.
- The AI providers have their own terms and their own handling of what they receive. The app cannot control that.
- If a student has set up Chrome's on-device AI, Ask can answer with it, and then nothing leaves the phone.

## 3. What stays on the phone

The app saves these in the browser on the student's own phone (localStorage), and does not send them anywhere except as
described above:

| Key                                   | What it holds                                                                                |
| ------------------------------------- | -------------------------------------------------------------------------------------------- |
| `spartan.settings`                    | The student's settings, including the two privacy switches.                                  |
| `spartan.names`, `spartan.meta`       | The class names, rooms and teachers the student typed.                                       |
| `spartan.name`                        | The first name for the Home greeting, if the student typed one.                              |
| `spartan.live`                        | The last copy of the school calendar, for offline use.                                       |
| `spartan.wallpaper`                   | The wallpaper photo, if the student chose one.                                               |
| `spartan.seen`                        | The last version whose "What's new" card the student has seen.                               |
| `spartan.stats`                       | The date of the last count, whether the first one went, whether the server was collecting the last time it was asked, the date the one-time note was shown, the Ask tallies waiting to go, and which class and teacher names this phone has already counted. No ID. |
| `spartan.stats.probe`                 | A throwaway test value, written and removed at once, to find out whether this phone can save anything. It is never left behind. |
| `spartan.brief.…`                     | Today's briefing text.                                                                       |

**The first name for the Home greeting.** A student can type a first name in Settings, and Home then says "Good morning, Maya". It is kept on the phone, in a saved item of its own (`spartan.name`), and nowhere else. It is never sent anywhere: not to the server, not to the AI service, not in a usage count and not in a share link. Emptying the field deletes it.

The **Share** card in Settings can make a link containing the student's settings, class names, rooms and teachers. That link
is made and kept on the phone. Everything in it is kept after a `#` in the address, and a browser never sends the part after a
`#` to a website, so when a friend opens a new link its contents are not sent to the app's server. Links made before version
2.2 kept it after a `?` instead, and a browser does send that: when a friend opens one of those, the whole link, including the
class names, rooms and teachers inside it, is sent to the website host like any web address, and that host's own records
(Cloudflare's, or Netlify's at the old address) can keep it. The app still opens those older links. If the student sends a link to a friend, that is the student's own choice, and
anyone who has the link can read what is in it.

### Two web addresses

A browser keeps saved data apart for each web address, so the new address starts empty, even on the same phone. Spartan Go now has
two addresses, the old one and the new one, and both stay up. Nothing moves between them by itself. A student who wants their
settings at the new address uses the Share card at the old address: the link it makes holds the settings, class names, rooms and
teachers after a `#`, and the student opens it at the new address (the app's update log lists the steps). That code stays in the
browser: a browser never sends the part after a `#` to a website, so neither host is ever sent it, and nothing is copied from one
host's server to the other. The new address removes the long code from the address bar and from the page's own Back and Forward
entry as soon as it has been read. Like any link a student opens, the browser's own history list may still keep the long link (and
the account's synced history, if the student has sync on), so a student should treat it as they would any share link.

A share link brings the settings (grade level, lunch, Period 0, 24-hour time, navigation, theme, accent color and the reminder
lead time), the class names, and the rooms and teachers. It does not bring the wallpaper, the saved calendar, the briefing, the
usage record or the "What's new" record, and it never carries the two privacy switches (the new address keeps its own) or the first name typed for the Home greeting. The Class
reminders permission belongs to one address, so a student turns reminders on again at the new address (a link can bring the
Class reminders switch over as on, and it then looks on with no permission behind it until the student turns it off and on
again). Opening a link at an address that already has the student's own settings, class names, rooms or teachers replaces them
with what the link holds.

#### A plan that is on hold: the signpost page

The owner also built a small signpost page (the "bridge", described in `docs/moving-hosts.md`). It is **not in use**: the owner
chose to keep both addresses up for now, so the old address still serves the full app and the bridge has not been put on it. If
the owner ever uses it, the old address would show the signpost page, which sends the student to the new address and brings their
settings, class names, rooms and teachers with them, so they do not have to type them again. It works like a share link that the
student makes for their own phone: the contents are kept after a `#` in the address, and a browser never sends that part to a
website, so neither the old host nor Cloudflare is ever sent it. The signpost page writes nothing to the old address's saved data,
sets no cookie, and asks only for its own files (the page, its icon, its manifest and its small worker file). It reads only the
three saved items above that hold the settings, the class names, and the rooms and teachers. It never reads or sends the
wallpaper, the saved calendar, the usage record or anything else, and it sends nothing anywhere: what it reads goes only into the
address of the new site, after the `#`. It also never copies anything from the old host's counters or logs. The two privacy
switches would come along only when they are **off**: a student who turned counting or class-name sharing off stays off, and
nothing in a moved or shared link can turn either on. The Class reminders switch would come over off, because a browser's
permission to send reminders belongs to one address. Like any page, opening the old address tells the old website host which
page was asked for (see "Honest limits"), never what is after the `#`.

### The app's own files: fonts

The app is set in two typefaces, Quicksand and Nunito (both under the SIL Open Font License, 1.1). They are files kept on
the same website as the app, in the same place as its code, and the page asks for them by that address. Showing them sends
nothing to Google Fonts or to any other website: no font, icon or script is fetched from a third party. The service worker
keeps a copy on the phone, with the rest of the app, so the app looks the same offline. A font file has nothing in it about
the student, and asking for one tells Cloudflare what any page request does (see "Honest limits"): nothing more.

## 4. The website host

The app is served from two addresses, each by a different host, from the same code:

- the **main address** is hosted by Cloudflare: Cloudflare Pages serves the pages and files, a small Cloudflare Worker runs the
  server code behind Ask, the daily briefing and the school calendar, and the usage counters are kept in Cloudflare D1;
- the **old address** (`spartan-go.netlify.app`) is hosted by Netlify: Netlify serves the pages and files, one Netlify function
  runs the same server code, and the usage counters are kept in Netlify Blobs.

- **What the host necessarily sees.** Like any web host, Cloudflare (and Netlify, at the old address) sees the IP address of
  every device that connects, the web address it asks for and the browser's user-agent text, because that is how a request
  reaches the app, and it keeps its own operating records under its own policy. The app does not read, copy or store any of
  these, and this page cannot speak for Cloudflare's or Netlify's records.
- **No analytics and no third-party script.** Cloudflare Web Analytics is a setting that, once switched on, makes
  Cloudflare add a small script to every page. It is **off** and the maker keeps it off. The app itself loads no analytics
  script, font, icon or other file from any third party, on either address. The deploy guides (`docs/deploying-cloudflare.md` and
  `docs/deploying-netlify.md`) list a check to run after every deploy: the pages
  must contain no Cloudflare analytics script. On the `pages.dev` address that setting is opt-in and stays off. If the maker
  later puts a custom domain on a Cloudflare zone, Cloudflare may switch it on by default for that domain, so the deploy guide
  has the maker check the domain's Web Analytics setting and run the same page check on it; this sentence is true only
  while that check passes. The maker uses no Netlify analytics add-on either.
- **What is cached.** The school calendar the server reads from the school's public feed is kept for 30 minutes, so the feed
  is not read again for every phone: on the main address in Cloudflare's cache, and on the old address in the memory of the
  running function (each running copy has its own, and a restart empties it), and Netlify's CDN may keep it too. A copy is kept for up to 3
  days, only so that an old one can be handed out at once while a fresh one is read; it is replaced as soon as the fresh one is
  made. It is the school's public calendar and holds nothing about a student.
- **What the counters are.** Exactly what section 1 describes, in one D1 table (main address) or one Blobs store (old address)
  with nothing else in it. The counters have no connection to the requests that made them. They ship off: nothing is counted
  until the maker sets the two settings in section 1 and deploys, and if counting is on but the database is missing or has no
  table (or Blobs cannot be reached), nothing is stored anywhere else (the server says so in its own log).
- **Two addresses, two sets of counters.** Each address counts only the phones that used it, in its own store, and has its own
  dashboard at `/admin`. They are not copied between hosts and are never added together, so a student who uses both is counted
  on both. They are switched on and off separately.
- **The old address.** The old address (`spartan-go.netlify.app`) is the previous host, Netlify, still serving the app with its own
  counters kept in Netlify. It stays up, and the owner has said
  it will keep getting updates for the next few months. The two addresses are separate: the old counters are not copied to
  Cloudflare, the new ones are not copied to Netlify, and a count made at one address is never added to the other's. If counting
  is on at both, a student who uses both is counted at both. Netlify, like Cloudflare, sees the address a device asks for and the
  device's IP address under its own policy. It is never sent what is after the `#`.

## 5. Honest limits

- **Counts cannot be removed one by one.** There is no ID, so a count cannot be traced back to a phone, which also means an
  individual student's count (or a class name they shared) cannot be found and deleted. Opting out stops future counts; it does
  not remove past ones from the totals.
- **Counts are approximate.** Clearing a browser's data makes the phone look new again. One student on two browsers, or at the
  two web addresses, counts as two.
  A new phone is counted from the second day it opens the app, and a phone opened only once is never counted. On a very busy
  moment a count can be missed, even though counts that arrive together are spread over several parts and a count that fails is
  tried again. Treat the numbers as a good estimate, not an audit.
- **Made-up counts can defeat the small-number rules.** Anyone who knows the app's address can send made-up counts, because
  there are no accounts to check, so "at least 5 students" really means 5 counts, not proof of 5 people. Someone who also has the
  dashboard key could send 4 made-up counts of a guessed class or teacher name and see whether it then appears, which tells them
  that at least one real student shares it (never who). They could also send enough counts to make a name appear, or to make a
  quiet day's settings readable. This is why the dashboard key must stay private, and why the dashboard says so.
- **Anyone can crowd out names.** The limit of 2,000 names keeps the store small, but sending made-up names fills it, and then the
  names with the fewest students are replaced, real ones included, until the sending stops.
- **Cloudflare keeps its own records.** The website host, Cloudflare, processes every request to the app and keeps its own
  operating records under its own policy (these can include IP addresses and browser details). The app does not read or
  store them, and this page cannot speak for them. The AI providers in section 2 are the same.
- **The old host keeps its own records too.** While the old address answers, which the owner says will be for the next few months,
  its host, Netlify, sees each visit to it like any web host does, and this page cannot speak for its records. What it never sees is the code after the
  `#`. An address that is long because of that code can still stay in a browser's own history list and in an account's synced
  history (section 3).
- **Low-count names are stored.** The 5-student rule limits what the dashboard shows. The stored counters, visible to whoever
  administers the Cloudflare project (or the Netlify site, at the old address), include names that fewer than 5 students shared.
- **Old share links reach the website host.** A share link made before version 2.2 holds the class names, rooms and teachers after
  a `?`, and opening it sends them to the website host (see section 3). New links keep them after a `#`, which is never sent.
- **The name filter is best effort.** It keeps a class only if every word is a school word, and a teacher only as a title and a
  name or as one plain word. It cannot know whether one plain word is a teacher's last name or a classmate's, and it cannot know
  every possible way a student might type something personal. The 5-student rule limits what the dashboard shows, but see the
  limit above about made-up counts.
- **Not an official school app.** It is made by a student, is not run or approved by the school district, and uses no student
  records. This page describes what the app does. It is not legal advice and not a compliance certificate.

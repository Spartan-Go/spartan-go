# 0. WHAT THE HOME HERO IS NOW (2026-11-29, the SvelteKit app)

This file is the design record of the Stage and its state table as first specified, for the single-file `lchs-go` app (ids such as `#stageClock`, the `1:26:04` clock, `.is-hero`). The SvelteKit app (`src/lib/components/Stage.svelte`, `StageClock.svelte`, `src/lib/schedule/home.js`) keeps the decision (A), the states (B) and the facts, and differs in the points below. Sections B to F are left as they were written; where they and this section disagree, this section is what the app does.

**The countdown is words and numbers, never `h:mm:ss`.** One form per size of wait: `1d 19h` (a day or more), `12h 30m` (hours), `42 min` (under an hour, whole minutes, rounded up, so it never says 0 min before the bell), and `45 sec` in the last minute only (`clockParts` and `longCountdown` in `src/lib/schedule/time.js`). The spoken label ("1 day 17 hours until first bell on Monday, Nov 30") is the same words. After the last bell there is no countdown at all. The strings in the state table that read `1:26:04`, `38:12` and `10:15:47` are, rounded up to the minute, `1h 27m`, `39 min` and `10h 16m` in the app.

**The hero is ONE COLUMN at every width, as on Nov 16 (c9c1260).** The date line (`GOOD AFTERNOON · SATURDAY, NOVEMBER 28`, then the day type), the state, the day's name, the schedule line (one line where it fits, even lines where it does not), the countdown on its own row, its caption (`until first bell on Monday, Nov 30`) directly under it, the day bar, the week. A desktop is not a stretched phone in its type (the title is the Page display rung, the line under it a Lead), but its hero is not a second layout: the head and the countdown never sit side by side. With a wallpaper the same order is the glass head card, the countdown on its plate, and the glass foot card.

**With no wallpaper (the default) the countdown is plain two-tone ink.** The first unit (`1d`, `42`, `1h`) in `--text-primary`, the unit after it (`19h`, `min`, `05m`) in `--text-secondary`, both the same size, the hero weight (`--fw-hero`, Nunito, tabular). No gradient, glass, rim, shadow or capsule on the flat ground, at any size or setting, so reduced transparency, more contrast and forced colors change nothing (ink is what they ask for). The last minute turns the first unit to the accent colour and the tail breathes. The look used to be tinted glass (docs/design-deviations.md, D4, retired).

**The size is Nov 16's:** `--font-size-clock`, 64px on a phone, 11vw between, 136px on a desktop and 150px from 1680px, and never wider than the column holds. The same size for every text of a width (`2 min` to `59 sec` does not change it).

**With a wallpaper the countdown is the same ink on a Regular glass capsule (the plate), for every photo**, calm, bright or busy, in the glass head and foot cards. (A calm photo used to get glass digits cut from itself; they read at about 2:1 and are gone: docs/design-deviations.md, D4.)

---

# A. THE DECISION

The Stage stops treating a no‑school day as an empty version of a school day and starts rendering **the day that is actually being answered** — today when school is on, the next instructional day the instant it is not (weekend, holiday, break, or after dismissal) — at the same density, through the same `buildPeriods()` renderer. The mode word ("No School", "Winter Break", "2 days off") is stated **exactly once, in the eyebrow**; the huge headline never restates it, it answers the mode's one urgent question (*what am I in* / *when am I back*), and exactly one element on screen ever holds hero type size. Everything added under the headline — the day bar, a 5‑cell week strip, a priority‑ranked fact row, and the next day's period list and events — is `buildPeriods` / `scheduleTypeFor` / `eventsFor` / `nextDayOff` called with a different date, marked as forward‑looking by a persistent left rule, a weekday cap, and an outlined (never filled) rail so it can never be misread as now.

---

# B. STATE TABLE

Data assumed for all rows: `settings.grade="highSchool"`, `lunchSlot` default (late). `customNames` = P1 "AP Bio", P2 "Geometry", P3 "US History", P4 "Spanish 3", P5 "Ceramics", P6 "English 10". `customMeta` P1 `{room:"402"}`, P3 `{room:"208",teacher:"Mr. Reyes"}`. Bell times are the real ones in `SCHEDULE.gradeLevels.highSchool`. **Bold** = the element holding `--type-hero`.

### 1. Mid‑period school day — Wed Oct 14 2026, 10:47 AM, `BLOCK_ODD`
| slot | literal string |
|---|---|
| eyebrow | `WEDNESDAY, OCTOBER 14  ●  Block (odd)` |
| greet | `Good morning · 10:47 AM` |
| stage-state | `IN CLASS · RM 208 · MR. REYES` |
| stage-title | `US History` |
| stage-meta | `Period 3 · ends 12:13 PM` |
| stage-clock | **`1:26:04`** |
| clock-label | `UNTIL THE BELL` |
| day bar | today, filled, `nowmark` at 10:47; ends `8:30 AM` / `3:13 PM`; no cap; no `.stage-fwd` rule |
| week strip | `M 12 / T 13 / W 14 / T 15 / F 16`, today bracketed, W bar thicker; anomaly tags: none (all days match `SCHEDULE.defaults`); dot under `F 16` |
| card heading | `TODAY` · right‑aligned `Block (odd)` |
| card contents | `P1 AP Bio 8:30 – 10:14` (done) · `Break 10:14 – 10:24` (done) · **`P3 US History 10:29 – 12:13` + live progress bar** · `Advisory 12:19 – 12:54` · `Lunch 12:54 – 1:24` · `P5 Ceramics 1:29 – 3:13` — then `ON TODAY` → `Picture Retakes` |
| facts | `NEXT — Advisory · 12:19 PM · in 1h 32m` ┃ `OUT AT — 3:13 PM · in 4h 26m · P5 is last` ┃ `TOMORROW — Block (even) · AP Bio, US History, Ceramics don't meet` |

### 2. Before first bell — Mon Aug 24 2026, 7:52 AM, `REGULAR`
| slot | literal string |
|---|---|
| eyebrow | `MONDAY, AUGUST 24  ●  Regular` |
| greet | `Good morning · 7:52 AM` |
| stage-state | `BEFORE FIRST BELL · RM 402` |
| stage-title | `AP Bio` |
| stage-meta | `Period 1 · first bell 8:30 AM` |
| stage-clock | **`38:12`** |
| clock-label | `UNTIL FIRST BELL` |
| day bar | today, all `future`, no `nowmark`; ends `8:30 AM` / `3:15 PM` |
| week strip | this week, `M 24` bracketed |
| card heading | `TODAY` · `Regular` |
| card contents | `P1 AP Bio 8:30 – 9:26` · `P2 Geometry 9:32 – 10:29` · `Break 10:29 – 10:39` · `P3 US History 10:44 – 11:40` · `P4 Spanish 3 11:46 – 12:42` · `Lunch 12:42 – 1:12` · `P5 Ceramics 1:17 – 2:13` · `P6 English 10 2:19 – 3:15` — then `ON TODAY` → `AP Exam Sales Start ($130)` |
| facts | `OUT AT — 3:15 PM · 6 periods` ┃ `NEXT DAY OFF — Mon, Sep 7 · Labor Day · in 10 school days` ┃ `THIS WEEK — Fri Sep 4 is a Minimum Day` |

### 3. After dismissal — Mon Aug 24 2026, 3:41 PM (dismissed 3:15)
| slot | literal string |
|---|---|
| eyebrow | `MONDAY, AUGUST 24  ●  Regular` |
| greet | `Good afternoon · 3:41 PM` |
| stage-state | `TOMORROW · REGULAR` |
| stage-title | **`Back tomorrow`** |
| stage-meta | `Dismissed 3:15 PM · first bell 8:30 AM · out 3:15 PM · 6 periods` |
| stage-clock | `8:30 AM` |
| clock-label | `FIRST BELL · TUESDAY` |
| day bar | **preview** of Tue Aug 25 — outlined, no `nowmark`, cap `TUE`, inside `.stage-fwd`; ends `8:30 AM` / `3:15 PM` |
| week strip | this week, `M 24` bracketed, `T 25` carries the return marker |
| card heading | `TUESDAY, AUG 25` · `Regular` |
| card contents | Tuesday's 8 rows, no progress bar, no now row — then `ON TUESDAY` (omitted if the feed has nothing) and `LATER THIS WEEK` → `Thu — Back to School Night` |
| facts | `OUT AT — 3:15 PM · on Tuesday` ┃ `NEXT DAY OFF — Mon, Sep 7 · Labor Day · in 10 school days` ┃ *(TOMORROW suppressed: Tue is `REGULAR`, same as today)* |

### 4. Weekend — Sat Aug 22 2026, 2:41 PM, `NONE`
| slot | literal string |
|---|---|
| eyebrow | `SATURDAY, AUGUST 22  ●  2 days off` |
| greet | `Good afternoon · 2:41 PM` |
| stage-state | `MONDAY · REGULAR` |
| stage-title | **`Back Monday`** |
| stage-meta | `first bell 8:30 AM · out 3:15 PM · 6 periods` |
| stage-clock | `8:30 AM` |
| clock-label | `FIRST BELL · MONDAY` |
| day bar | preview of Mon Aug 24 — outlined, cap `MON`, no `nowmark` |
| week strip | **next** week (`M 24 … F 28`), no today bracket, return marker under `M 24` |
| card heading | `MONDAY, AUG 24` · `Regular` |
| card contents | Monday's 8 rows — then `ON MONDAY` → `AP Exam Sales Start ($130)`; `LATER THIS WEEK` → `Thu — Back to School Night` |
| facts | `OUT AT — 3:15 PM · on Monday` ┃ `NEXT DAY OFF — Mon, Sep 7 · Labor Day · in 10 school days` ┃ `THIS WEEK — 5 school days` |
| **Sun Aug 23, 10:14 PM** (inside 16h) | eyebrow `SUNDAY, AUGUST 23 ● Last day off`; state `TOMORROW · REGULAR`; title `Back tomorrow` (title rank); clock **`10:15:47`**; label `UNTIL FIRST BELL` — hero swaps to the clock |

### 5. Single holiday — Mon Sep 7 2026, 11:20 AM, `NONE` override, feed says "Labor Day — No School"
| slot | literal string |
|---|---|
| eyebrow | `MONDAY, SEPTEMBER 7  ●  Labor Day` |
| greet | `Good morning · 11:20 AM` |
| stage-state | `TOMORROW · REGULAR` |
| stage-title | **`Back tomorrow`** |
| stage-meta | `first bell 8:30 AM · out 3:15 PM · 6 periods` |
| stage-clock | `8:30 AM` |
| clock-label | `FIRST BELL · TUESDAY` |
| day bar | preview of Tue Sep 8 — outlined, cap `TUE` |
| week strip | this week; `M 7` shown `off` with tag `No School`; return marker under `T 8` |
| card heading | `TUESDAY, SEP 8` · `Regular` |
| card contents | Tuesday's 8 rows — then `ON TUESDAY` / `LATER THIS WEEK` only if the feed has entries |
| facts | `OUT AT — 3:15 PM · on Tuesday` ┃ `NEXT DAY OFF — Mon, Oct 19 · in 30 school days` ┃ `THIS WEEK — Wed is Block (odd)` |

### 6. Multi‑week break (summer) — Sun Jul 12 2026, 1:05 PM, `SUMMER_BREAK` (Jun 5 – Aug 12; return Thu Aug 13, `REGULAR`)
| slot | literal string |
|---|---|
| eyebrow | `SUNDAY, JULY 12  ●  Summer Break` |
| greet | `Good afternoon · 1:05 PM` |
| stage-state | `DAY 38 OF 69 OFF` |
| stage-title | **`Back August 13`** |
| stage-meta | `Regular · first bell 8:30 AM · out 3:15 PM · 6 periods` |
| stage-clock | `32` |
| clock-label | `DAYS OFF LEFT` |
| day bar | **hidden** (return > 7 days) — `.stage-fwd` holds the week strip only |
| week strip | the **return week** `T 11 / W 12 / T 13 / F 14` → Aug 10–14, return marker under `T 13`, tag `Regular` on Thu (deviates from `defaults[4]=BLOCK_EVEN`) |
| card heading | `THURSDAY, AUG 13` · `Regular` |
| card contents | Aug 13's 8 rows — then `FIRST WEEK BACK` events, omitted if none |
| facts | `FIRST DAY — Thu, Aug 13 · in 32 days` ┃ `OUT AT — 3:15 PM · on Aug 13` ┃ *(third cell absent; two cells stretch)* |
| **degenerate case** (`nextSchoolDay()` returns null) | eyebrow `SUNDAY, JULY 12 ● Summer Break`; state hidden; title `Summer Break` (mode promoted only here, since it was never said forward); clock, label, bar, week strip, facts card all **not rendered**; meta `Next year's calendar isn't loaded yet.`; card renders one line: `The next school year's calendar hasn't been published.` |

---

# C. NEW ELEMENTS

| element | id / class | data source | fallback when absent |
|---|---|---|---|
| Column spine | `#stageRule` `.stage-rule` | `segColor(M.cur)` → else `SCHEDTYPE_COLORS[shown.type]` | `var(--text-3)` at `opacity:.45`. Never hidden — it is the bare column's edge. |
| Forward wrapper | `#stageFwd` `.stage-fwd` | present only when `M.preview===true`; `color` = `SCHEDTYPE_COLORS[M.shown.type]` | Element not rendered on a live school day (its 2px left rule is the "this is not today" marker). |
| Rail day cap | `#railCap` `.rail-cap` | 3‑letter weekday of `M.shown` (`MON`, `TUE`) | Not rendered when the rail is today's. |
| Week strip | `#stageWeek` `.stage-week` | 5 cells Mon–Fri from `weekWindow(M)`; bar colour `SCHEDTYPE_COLORS[scheduleTypeFor()]`; dot if `eventsFor(dateKey).length`; tag only if `type !== SCHEDULE.defaults[weekday]`; `.today` bracket; `.back` return marker | Whole strip hidden if every day in the window is `isNoSchool` **and** it is not the return week. Tag row collapses when no day deviates. |
| Fact row | `#stageFacts` `.stage-facts.glass` | `stageFacts(M)` priority queue (see E) | Renders 3, 2, or 1 cell (cells stretch). **Zero qualifying facts → the card is not rendered at all.** |
| Fact cell | `.stage-facts .cell` > `.k` `.v` `.w` | per candidate | A cell never renders without a `.v`. |
| Card day sections | `.rail-sec` + `.rail-sec-h` | `eventsFor(dateKey(shown))` under `ON TODAY` / `ON MONDAY`; `upcomingEvents(8)` filtered to the rest of `shown`'s week under `LATER THIS WEEK` / `FIRST WEEK BACK` | Header and section omitted entirely. **No "No events" line.** |
| Rotation clause | inside the `TOMORROW` fact cell | `missingClasses(nextInfo)` joined with the schedule label | With no `customNames` saved → `Block (even) · periods 2, 4, 6 only`. Cell suppressed entirely when nothing changes. |
| Greeting + wall clock | existing `#stageGreet` | time-of-day word + `fmtTime(nowMin)` | Never absent; demoted from `clamp(22,34)` to `--type-lede`. |

Also add `FINALS:"Finals"` to `SCHEDULE_LABELS` (line 881) — it is missing, so `SCHEDULE_LABELS[type]||type` currently prints the raw token `FINALS` in the eyebrow on Dec 16–18.

**Removed** (their content moved above the fold; nothing is lost): the mosaic `This week` card (`renderWeekBars` is relocated and becomes the Stage strip) and the mosaic `Next up` card (`renderNextUp` → the `NEXT` fact cell). `#comingCard` widens from `m8` to `m12`. `#greetCounts` / `renderCountdowns()` are replaced by `#stageFacts` / `renderFacts()`.

---

# D. CSS CHANGES

```css
/* --- add to :root, after the space tokens (one hero, monotonic scale) --- */
--type-label:12px;
--type-body:15px;
--type-lede:clamp(17px,1.6vw,21px);
--type-title:clamp(30px,4.2vw,52px);
--type-hero:clamp(52px,9.5vw,124px);
```

```css
/* --- THE BOX. min-height was a promise made before the content existed.
       It is now earned by content, and only re-asserted when school is on. --- */
.stage{
  min-height:0;
  padding-block:var(--space-6) var(--space-10);
  display:grid;
  grid-template-columns:minmax(0,1.35fr) minmax(320px,.65fr);
  gap:var(--space-8);
  align-items:start;
}
@media(min-width:1081px) and (min-height:900px){
  .stage[data-mode="SCHOOL"]{min-height:calc(100svh - 264px)}
}
@media(max-width:1080px){.stage{grid-template-columns:1fr;gap:var(--space-6);padding-block:var(--space-4) var(--space-8)}}

.stage-main{position:relative;display:flex;flex-direction:column;gap:var(--space-5);
  min-width:0;padding-left:var(--space-5)}
.stage-rule{position:absolute;left:0;top:3px;bottom:3px;width:3px;
  border-radius:var(--radius-pill);background:var(--text-3);opacity:.45}

/* --- ONE HERO. Both keystones default to title rank; JS adds .is-hero to
       exactly one of them, never both. --- */
.stage-title{font-size:var(--type-title);font-weight:600;letter-spacing:-.03em;line-height:1;margin:0}
.stage-clock{font-size:var(--type-title);font-weight:600;letter-spacing:-.03em;line-height:1;
  font-variant-numeric:tabular-nums;margin:0}
.stage-title.is-hero,.stage-clock.is-hero{font-size:var(--type-hero);letter-spacing:-.05em;line-height:.88}
.stage-greet{font-size:var(--type-lede);font-weight:600;letter-spacing:-.015em;color:var(--text-2);line-height:1.2}
.stage-state{font-size:var(--type-label);font-weight:700;letter-spacing:.09em;
  text-transform:uppercase;color:var(--accent)}
.stage-meta{font-size:var(--type-body);color:var(--text-2)}
.stage-clock-label{font-size:var(--type-label);font-weight:700;letter-spacing:.08em;
  text-transform:uppercase;color:var(--text-3);margin-top:var(--space-2)}

/* --- FORWARD BLOCK: everything about a day that is not today lives here,
       behind a full-height coloured rule. This is the anti-misread device. --- */
.stage-fwd{position:relative;display:flex;flex-direction:column;gap:var(--space-4);
  padding-left:var(--space-4)}
.stage-fwd::before{content:"";position:absolute;left:0;top:0;bottom:0;width:2px;
  border-radius:var(--radius-pill);background:currentColor;opacity:.5}
.stage-railwrap{display:flex;align-items:center;gap:var(--space-3)}
.stage-railwrap .stage-rail{flex:1 1 auto}
.rail-cap{flex:0 0 auto;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;
  color:var(--text-3);padding:2px 8px;border-radius:var(--radius-pill);
  border:.5px solid var(--border-strong);background:var(--fill-soft)}
/* preview segments are outlined, never filled — colour comes from an inline
   inset box-shadow written by paintRail() */
.stage-rail.preview{background:transparent}
.stage-rail.preview i{opacity:1}

/* --- WEEK STRIP: bare on the page background, hairline above it.
       Never inside .day-rail — a coloured grid behind glass is mud. --- */
.stage-week{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:var(--space-2);
  padding-top:var(--space-4);border-top:.5px solid var(--border)}
.wk-cell{display:flex;flex-direction:column;gap:6px;min-width:0;padding:0;border:0;
  background:none;font:inherit;color:inherit;text-align:left;cursor:pointer}
.wk-cell .d{font-size:var(--type-label);font-weight:700;letter-spacing:.06em;
  text-transform:uppercase;color:var(--text-3);white-space:nowrap}
.wk-cell .bar{height:3px;border-radius:var(--radius-pill);background:var(--ring-track)}
.wk-cell .t{font-size:11px;font-weight:600;color:var(--text-2);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-height:14px}
.wk-cell .dot{display:inline-block;width:4px;height:4px;border-radius:50%;
  background:var(--text-3);margin-left:5px;vertical-align:middle}
.wk-cell.today .d{color:var(--text)}
.wk-cell.today .bar{height:5px}
.wk-cell.back .d{color:var(--accent)}
.wk-cell.off{opacity:.5}

/* --- FACT ROW: ONE glass card, N plain cells, 1px hairlines. Never N cards,
       never a nested glass pill. --- */
.stage-facts{display:grid;grid-template-columns:repeat(var(--facts-n,3),minmax(0,1fr));
  border-radius:var(--radius-lg)}
.stage-facts .cell{padding:var(--space-4) var(--space-5);border-left:1px solid var(--border);min-width:0}
.stage-facts .cell:first-child{border-left:0}
.stage-facts .k{font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;
  color:var(--text-3);margin-bottom:6px}
.stage-facts .v{font-size:var(--type-body);font-weight:700;color:var(--text);line-height:1.25}
.stage-facts .w{font-size:12px;color:var(--text-2);margin-top:3px;line-height:1.35}
@media(max-width:760px){
  .stage-facts{grid-template-columns:1fr}
  .stage-facts .cell{border-left:0;border-top:1px solid var(--border)}
  .stage-facts .cell:first-child{border-top:0}
}

/* --- CARD: untied from the removed min-height; gains event sections --- */
.day-rail{max-height:min(calc(100svh - 168px),720px)}
.rail-sec{margin-top:var(--space-4);padding-top:var(--space-3);border-top:.5px solid var(--border)}
.rail-sec-h{font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;
  color:var(--text-3);margin-bottom:var(--space-2)}
.rail-sec .rail-ev{white-space:normal}

/* --- PHONE ORDER: the facts are the answer, the lists are the detail --- */
@media(max-width:1080px){
  .stage-eyebrow{order:1}.stage-greet{order:2}.stage-answer{order:3}
  .stage-clockwrap{order:4}.stage-facts{order:5}.stage-fwd{order:6}
  .day-rail{order:9}
}
```

Delete: the old `.stage-counts` / `.stage-count` rules and the old fixed `font-size` on `.stage-title` / `.stage-clock` / `.stage-greet`. Keep `.stage-clock.urgent`, `.stage-rail .nowmark`, `.stage-ends`, `.rail-row*`, `.rail-prog` exactly as they are.

---

# E. JS CHANGES

### E.1 New helpers

```js
const LIVE_WINDOW = 16*60;              // minutes; below this the clock goes live

function dayInfo(y,m,d){                // one shape for today and for any future day
  const {type,periods}=buildPeriods(y,m,d);
  const real=periods.filter(p=>!p.passing&&p.end>p.start);
  return {y,m,d,type,periods,real,
    label:SCHEDULE_LABELS[type]||type,
    dayStart:real.length?real[0].start:0,
    dayEnd:real.length?real[real.length-1].end:0,
    events:eventsFor(dateKey(y,m,d))};
}
// nextSchoolDay(): keep the signature, build its return with dayInfo() and add `days`.

function offDayCount(y,m,d){            // consecutive non-instructional days incl. today
  let n=0,dt=new Date(Date.UTC(y,m-1,d));
  for(let i=0;i<400;i++){
    const I=dayInfo(dt.getUTCFullYear(),dt.getUTCMonth()+1,dt.getUTCDate());
    if(I.real.length) break; n++; dt.setUTCDate(dt.getUTCDate()+1);
  } return n;
}

function breakSpan(type,y,m,d){         // {total,dayN,left} for a named break, else null
  const r=SCHEDULE.dateRanges.breaks[type]; if(!r) return null;
  const p=s=>{const a=s.split("/");return Date.UTC(+a[2],+a[0]-1,+a[1]);};
  const a=p(r[0]),b=p(r[1]),t=Date.UTC(y,m-1,d);
  const day=864e5;
  return {total:Math.round((b-a)/day)+1, dayN:Math.round((t-a)/day)+1,
          left:Math.round((b-t)/day)+1};
}

function modeWord(M){                   // the ONE place the mode is named
  if(M.mode==="SCHOOL") return M.today.label;
  if(M.mode==="BREAK")  return SCHEDULE_LABELS[M.today.type]||"Break";
  const ev=M.today.events[0];           // "Labor Day — No School" → "Labor Day"
  if(ev){const h=holidayLabel(ev.t); if(h!=="Next holiday") return h;}
  const n=offDayCount(M.p.y,M.p.m,M.p.d);
  return n<=1 ? "Last day off" : (n+" days off");
}

function classKeys(){ return Object.keys(customNames).filter(k=>/^PERIOD_/.test(k)&&customNames[k]); }
function missingClasses(info){          // named classes that do not meet on `info`
  const meets=new Set(info.real.map(p=>p.key));
  return classKeys().filter(k=>!meets.has(k)).map(k=>customNames[k]);
}
function rotationNote(info){            // "Block (even) · AP Bio, US History, Ceramics don't meet"
  const miss=missingClasses(info);
  if(!classKeys().length){
    const ps=info.real.filter(p=>/^PERIOD_/.test(p.key)).map(p=>p.key.split("_")[1]).join(", ");
    return info.label+" · periods "+ps+" only";
  }
  return miss.length ? info.label+" · "+miss.join(", ")+" "+(miss.length===1?"doesn't":"don't")+" meet"
                     : info.label;
}

function longClockParts(mins){          // H:MM:SS for the sub-16h countdown
  const t=Math.max(0,Math.round(mins*60)), pad=n=>String(n).padStart(2,"0");
  return {main:Math.floor(t/3600)+":"+pad(Math.floor(t%3600/60)), sec:pad(t%60)};
}

function weekWindow(M){                 // Monday of the week the strip shows
  const base = M.preview && M.next ? M.next : M.p;   // weekend/break → the return week
  const dt=new Date(Date.UTC(base.y,base.m-1,base.d));
  const wd=dt.getUTCDay(); dt.setUTCDate(dt.getUTCDate()+(wd===0?-6:1-wd));
  return {y:dt.getUTCFullYear(),m:dt.getUTCMonth()+1,d:dt.getUTCDate()};
}
```

### E.2 `stageModel()` — keep every existing key, add these

Returns `{p,type,periods,real,nowMin,dayStart,dayEnd,cur,state,title,target,label,next,away,` **`mode,today,shown,preview,eyebrowMode,greet,meta,heroSlot,clockKind,clockText,brk,facts`** `}`.

```
today   = dayInfo(p.y,p.m,p.d)
mode    = today.real.length ? "SCHOOL"
        : SCHEDULE.dateRanges.breaks.hasOwnProperty(type) ? "BREAK"
        : next ? "OFF" : "OVER"
preview = (mode!=="SCHOOL") || (nowMin >= dayEnd)        // after dismissal previews too
shown   = preview ? next : today                          // the day every forward element renders
away    = preview && next
          ? (Date.UTC(next.y,next.m-1,next.d)+next.dayStart*6e4
             - (Date.UTC(p.y,p.m-1,p.d)+nowMin*6e4))/6e4
          : null
brk     = mode==="BREAK" ? breakSpan(type,p.y,p.m,p.d) : null
```

**state / title / meta / clock**, in order — the mode word never appears in `state` or `title`:

| condition | state | title | meta | clockKind / clockText | label | heroSlot |
|---|---|---|---|---|---|---|
| `!preview && nowMin<dayStart` | `"BEFORE FIRST BELL"` + ` · RM x` + ` · TEACHER` from `customMeta[real[0].key]` (drop segments left→right when missing) | `nameOf(real[0])` | `PERIOD_LABELS[real[0].key] + " · first bell " + fmtTime(dayStart)` | `TICK`, target `dayStart` | `UNTIL FIRST BELL` | `clock` |
| `!preview && cur && !cur.passing` | `"IN CLASS"` + room + teacher | `nameOf(cur)` | `PERIOD_LABELS[cur.key] + " · ends " + fmtTime(cur.end)` | `TICK`, target `cur.end` | `UNTIL THE BELL` | `clock` |
| `!preview && cur && cur.passing` | `"PASSING"` + `roomLine(prev)+" → "+roomLine(nx)` when both exist | `nameOf(nx)` | `PERIOD_LABELS[nx.key] + " · starts " + fmtTime(nx.start)` | `TICK`, target `cur.end` | `UNTIL THE BELL` | `clock` |
| `preview && brk && brk.total>7` | `"DAY "+brk.dayN+" OF "+brk.total+" OFF"` | `"Back "+monthDay(next)` | `next.label + " · first bell … · out … · N periods"` | `DAYS`, `String(next.days)` | `DAYS OFF LEFT` | `title` |
| `preview && away<=LIVE_WINDOW` | `relDayUpper(next)+" · "+next.label.toUpperCase()` | `next.days===1?"Back tomorrow":"Back "+weekday(next)` | same meta line | `LIVE`, `longClockParts(away)` | `UNTIL FIRST BELL` | **`clock`** |
| `preview && next.days<=7` | same | same | same | `TIME`, `fmtTime(next.dayStart)` | `FIRST BELL · `+weekday | `title` |
| `preview && next.days>7` | `""` (hidden) | `"Back "+monthDay(next)` | same | `DAYS`, `String(next.days)` | `DAYS UNTIL SCHOOL` | `title` |
| `mode==="OVER"` | `""` | `SCHEDULE_LABELS[type]` (only place the mode is promoted) | `"Next year's calendar isn't loaded yet."` | `NONE` | `""` | `title` |

Rule enforced in code, not by convention: **`state` is set to `""` whenever `state.toUpperCase() === title.toUpperCase()` or `state` contains `modeWord`.**

### E.3 `stageFacts(M)` — priority queue, families, max 3

```js
function stageFacts(M){
  const S=M.shown, c=[], add=(o)=>{if(o&&o.v)c.push(o)};
  const on = M.preview ? " · on "+relativeDayName(S.y,S.m,S.d,M.next.days) : "";
  // family: only the lowest pri per family survives; then take 3 by pri.
  if(!M.preview){const nx=M.periods.find(x=>x.start>M.nowMin);
    if(nx) add({fam:"next",pri:1,k:"NEXT",v:nameOf(nx),
      w:fmtTime(nx.start)+" · in "+clockParts(nx.start-M.nowMin).main+" min"});}
  add({fam:"out",pri:2,k:"OUT AT",v:fmtTime(S.dayEnd),
      w:(M.preview?on.slice(3):"in "+longCountdown(S.dayEnd-M.nowMin).main)
        +" · "+S.real.filter(p=>/^PERIOD_/.test(p.key)).length+" periods"});
  const after=nextSchoolDay(S.y,S.m,S.d);
  if(after && (after.type!==S.type || after.dayStart!==S.dayStart || Math.abs(after.dayEnd-S.dayEnd)>=10))
    add({fam:"change",pri:3,k:M.preview?"THEN":"TOMORROW",
         v:relativeDayName(after.y,after.m,after.d,1),w:rotationNote(after)});
  const off=nextDayOff();
  if(off && off.days<=45) add({fam:"count",pri:4,k:"NEXT DAY OFF",v:holidayLabel(off.name),
    w:"in "+off.days+(off.days===1?" day":" days")});
  const last=lastDayOfSchool();
  if(last) add({fam:"count",pri:5,k:"LAST DAY",
    v:new Date(Date.UTC(last.y,last.m-1,last.d)).toLocaleDateString("en-US",{month:"short",day:"numeric",timeZone:"UTC"}),
    w:"in "+schoolDaysUntil(last.y,last.m,last.d)+" school days"});
  const odd=weekAnomaly(M);             // first deviating day in weekWindow, else null
  if(odd) add({fam:"week",pri:6,k:"THIS WEEK",v:odd.text,w:odd.sub||""});
  const ev=upcomingEvents(1)[0];
  if(ev && !sameDay(ev,S)) add({fam:"event",pri:7,k:"COMING UP",v:ev.ev.t,
    w:evDateLabel(ev.y,ev.m,ev.d)});
  const seen=new Set();
  return c.sort((a,b)=>a.pri-b.pri).filter(x=>!seen.has(x.fam)&&seen.add(x.fam)).slice(0,3);
}
```
`NEXT DAY OFF` and `LAST DAY` share family `count`, so the two-countdowns-padding-a-row failure is structurally impossible.

### E.4 `renderNow()`

1. Extend the memo key: `key = cur.key|state|title|type|real.length|next.days@next.type|heroSlot|clockKind|shown.y-m-d`. Fast path still calls `paintClock`, `paintRail`, and patches `.rail-row.now .rail-prog>i`.
2. `G("stage").dataset.mode = M.mode` (add `id="stage"` to the `.stage` div).
3. Eyebrow: long date + swatch `SCHEDTYPE_COLORS[M.type]` + **`modeWord(M)`** (replaces `SCHEDULE_LABELS[M.type]`).
4. Greet: `word + " · " + fmtTime(M.nowMin)`.
5. `stageState.textContent=M.state; stageState.hidden=!M.state;` same pattern for `stageMeta`, `stageClockLabel`.
6. Hero toggle: `stageClock.classList.toggle("is-hero",M.heroSlot==="clock"); stageTitle.classList.toggle("is-hero",M.heroSlot==="title");` — never both.
7. `stageRule.style.background = segColor(M.cur||M.shown.real[0]) || SCHEDTYPE_COLORS[M.shown.type]`.
8. `stageFwd.hidden = !M.preview; stageFwd.style.color = SCHEDTYPE_COLORS[M.shown.type]||"var(--text-3)"; railCap.textContent = M.preview ? weekdayShort(M.shown).toUpperCase() : ""; railCap.hidden = !M.preview;`
9. `paintClock(M)`: add `LIVE` → `longClockParts(M.away)` rendered `main` + `<span class="sec">:SS</span>`; `TIME` and `DAYS` → `el.textContent=M.clockText`, no `.urgent`; `NONE` → `el.textContent=""` and `el.hidden=true`.
10. `paintRail(M)`: source is `M.shown`; **hide the rail entirely when `M.preview && M.next.days>7`**; when `M.preview`, add class `preview`, emit each segment as `background:transparent;box-shadow:inset 0 0 0 2px <segColor>` and **never** emit `.nowmark`.
11. `renderDayRail(M)`: heading = `"TODAY"` when `!M.preview`, else `longDateLine(shown).toUpperCase()`; right-aligned `rail-sub` = `M.shown.label`; rows from `M.shown.real` (progress bar and `.now` only when `!M.preview`); then append `renderRailSections(M)` → `ON <DAY>` from `M.shown.events` and `LATER THIS WEEK` / `FIRST WEEK BACK` from `upcomingEvents(8)` filtered to dates after `shown` within `shown`'s Mon–Fri. Sections with zero entries emit nothing.
12. `renderWeekStrip(M)`: replaces `renderWeekBars()`, mounts at `#stageWeek`, iterates the 5 weekdays from `weekWindow(M)`; per cell `d` = `letter + " " + date`, `bar` background `SCHEDTYPE_COLORS[t]`, `.dot` if `eventsFor().length`, `.t` = `SCHEDULE_LABELS[t]` **only if** `t!==SCHEDULE.defaults[wd]`, `.today` if it is today, `.back` if it is `M.next`'s date, `.off` if `isNoSchool(t)`; keeps `data-goday` so the existing tap-to-calendar handler still works. Hide the strip if every cell is `off` and none is `.back`.
13. `renderFacts(M)`: `const f=stageFacts(M); el.hidden=!f.length; el.style.setProperty("--facts-n",f.length);` cells as `.cell > .k/.v/.w`, all `escapeHTML`'d.
14. Delete the `renderCountdowns()` and `renderNextUp()` calls and their functions; delete `renderWeekBars()`.

---

# F. WHAT NOT TO DO

- **No mirror line.** "2:41 PM Monday → Period 6, 12 min in" is a hypothetical dressed as a status; it is the single likeliest cause of a Saturday screen that reads as a school day for one second. Cut, not deferred.
- **No two hero elements.** If `.is-hero` ever lands on both `.stage-clock` and `.stage-title`, the redesign has reproduced the exact bug it was built to fix. Assert one, in code.
- **Never fill the preview rail, and never draw a `nowmark` on it.** Outline + `MON` cap + coloured left rule + weekday card heading are four independent signals that the block is not today; do not drop one because the others exist.
- **The mode word appears once.** Not in `.stage-state`, not in `.stage-title` (the one exception is `mode==="OVER"`, where it has never been said forward). If `state === title`, hide `state`.
- **No fixed four-tile row.** Three cells maximum, families enforced, card hidden at zero. Two countdowns side by side ("next day off in 20", "170 days to go") is filler arriving through a grid.
- **No break progress meter.** `brk.dayN / brk.total` is true and stays as plain text in `.stage-state`; drawn as a filled meter it frames time off as a task being completed. Same reason: no "day n of 182" year bar.
- **No stale-class-names warning.** `customNames` carries no school-year stamp, so the app cannot honestly claim the names are old. Do not infer it from the date.
- **No placeholder empty states.** No "Enjoy the day off.", no "No events today", no `—`, no `--:--`, no zero-height empty containers. When a fact is missing the element does not render and the gap collapses.
- **No glass inside glass.** The week strip is bare on `--bg` in the left column — never inside `.day-rail`. The fact row is **one** `.glass` card with plain cells and 1px hairlines, never three cards, and never a nested glass pill for the schedule-type chip.
- **Do not re-add `min-height` unconditionally.** It only returns at `min-width:1081px and min-height:900px` and only for `[data-mode="SCHOOL"]`. Reserved-and-unused vertical space is the original bug.
- **Do not keep the mosaic duplicates.** Shipping the Stage strip while the "This week" card still sits below the fold, or the `NEXT` cell while "Next up" still sits below it, is the same fact rendered twice on one page.
- **Nothing the app cannot compute.** No weather, quotes, streaks, "days survived", assignment counts, GPA, mascots, or emoji. Markers (`◇`, the return arrow) are inline SVG, 2px stroke, `currentColor`. Solid `--bg` only, theme via `data-theme`.
- **Do not invent next year.** If `nextSchoolDay()` returns null, the Stage gets *short* — title, one honest sentence, nothing else. Padding that screen is the failure this whole spec exists to avoid.
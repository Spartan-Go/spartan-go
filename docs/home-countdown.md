# The Home countdown

> For: design and front-end work.

## The Home countdown

**The Home countdown** counts whole minutes, rounded up (`countdownParts` in `src/lib/schedule/time.js`: `12 min`, `1h 05m`,
`1d 16h`; the text changes once a minute and the element is untouched on the other 59 ticks), and counts SECONDS only in the
last minute (`bigCountdownParts` and `bigCountdownSpoken`, asked for through `clockModel(M, { seconds: true })`, which only
the Stage does: the "Next ... in 56 min" fact, Coming up and the briefing keep the minutes-only functions).

The sequence, for
a clock that moves by whole seconds: `2 min` from 120 s down to 61 s (rounded up as ever), `1 min` at exactly 60 s (there is
no "60 sec"), then `59 sec` down to `1 sec` (rounded up, capped at 59, so 59.9 s is still `59 sec`), and the period changes
at the bell; 0, a negative number, NaN and Infinity are `0 min`, and a huge one stops at `999d 23h`. The label spells it out
("59 seconds until the bell", "1 second until the bell"); the timer stays ONE `role="timer"` element and is not a live
region, so a screen reader is not spoken to every second; the breathing tail (`urgent`) is on for the whole seconds phase.

The digit change plays once a second there (350 ms plus the 49 ms lag, so it is over long before the next, and `before()`
settles anything still in flight). The countdown is sized from the WIDER of the `min` and `sec` tails (`sizingTails` and
`widestEm` in `src/lib/clock/clock-glyphs.js`: both are measured on hidden probes), and a one-digit count is sized, and its plate
capsule held, as a two-digit one for `min` and `sec` alike (`isShortCount`), so the numerals never change size or place at
`2 min` to `59 sec` or `10 sec` to `9 sec`.

It is one element (`role="timer"`, `aria-label` spelled out as "12 minutes until
the bell", the painted glyphs hidden from assistive tech), shown in one of two looks on one of two grounds, chosen by
`src/lib/clock/clock-style.js` from one fact (is a wallpaper on?): `data-clock-ground` is `photo` or `flat`, and `data-clock-style` is
`solid` (PLAIN INK, the flat ground's look: see below) or `plate` (the same ink on a Regular glass capsule, over ANY wallpaper,
calm or busy, whatever the size and the setting: the photo is never decoded or measured).

**The flat ground**: the
countdown is plain two-tone ink, as it was on Nov 16 (c9c1260): the first unit (`1d`, `27`, `1h`) in `--text-primary` and the
unit after it (`19h`, `min`, `05m`) in `--text-secondary`, both the same size, in the hero weight (`--fw-hero`, Nunito, tabular
figures), with no glass, gradient, rim or shadow, whatever the size, the text or the setting (reduced transparency, more
contrast and forced colors ask for ink and get ink).

It used to be tinted glass, which read as grey, broken glass
(`docs/design-deviations.md`, D4, retired). The size is the token (`--font-size-clock`: 64 px on a phone, 11vw between, 136 px
on a desktop and 150 px from a 1680 px window: the one numeral cap, which is `CLOCK_MAX_PX`) and never more than the column
holds; the hidden probes measure the wider of `min` and `sec`, so `2 min` to `59 sec` does not change it. The last minute turns
the first unit to the accent colour and the tail breathes (it holds 3:1, the floor for large text, at its faintest: pinned
from the tokens by `src/lib/clock/clock-ink.spec.js` and measured as drawn by `scripts/clock-smoke.mjs`).

The label under the clock is
plain text, not a chip, one `--space-2` under the numerals' line box. The hero is one column at every width: the head (the
eyebrow, the state, the day's name, the schedule line, on ONE line where it fits and in even lines where it does not), then the
numerals on their own row, the caption, the day bar and the week; with a wallpaper the same order is the glass head card, the
countdown on its plate, and the glass foot card.

A student who typed a first name in Settings gets one more line at the top of the head: "Good morning, Maya" (the school
clock's morning, afternoon or evening), quiet, on one line of its own that never wraps (a name too wide for the card ends
in an ellipsis), and the caption under it then keeps only the date and the day type, so the greeting is said once. With no
name nothing is added and nothing moves: the hero is exactly what it was.

The plate's digits are sized to the column less the capsule's padding (up to
the same cap on a desktop, so a wallpaper does not change the size of the countdown). Over a photo the label IS a Regular glass chip and
follows glass/chips (padding 7px 14px, `--font-size-xs` on a phone and `--font-size-md` on a desktop, `--fw-tap`, no shadow of its own; the padding and the missing
shadow are the shared `.glass.plate-chip` rule, so the Settings section captions, which are the same kind of chip, have them
too, and keep their own eyebrow type); at the tap weight the last
minute can no longer be told by weight, so the chip takes a 1.5 px ring (an `outline`, so it survives reduced transparency
and forced colors).

The plate's tint is `--glass-plate-light` / `-dark` (50%, solved once for the worst possible photo, see
above), so the ink on it holds 6.2:1 (light) and 6.6:1 (dark) at the very worst and 6.75:1 or better on the test photos, and
`scripts/clock-smoke.mjs` reads it back from the pixels of a screenshot on calm dark, calm light, bright and busy photos in both
themes at 1440 and 390 px (the digits 6:1, the unit after them and the label chip 4.5:1; measured 6.9 to 17.6).

Checked on near-white, near-black,
checker/stripe, wide-band and busy test photos in both themes at 1280 and 390 px, on Home, Settings and
Calendar, by sampling the real pixels behind every text box: no text sits bare on a photo, and all text on glass holds at least
5:1, except the small label chip under the clock, which measures 4.46:1 at its worst (a near-black photo in the light theme; 4.5:1
is the target).

## Tokens are never read back as text

**Tokens are never read back as text.** The production build respells them (`rgba(...)` becomes `#rrggbbaa`, `780ms`
becomes `.78s`), so script resolves a colour or a length through the browser (`src/lib/ui/tokens.js`) and parses a time in
either unit; `scripts/clock-smoke.mjs` is the check that runs a real Chrome against the BUILT app
(`npm run build && npx vite preview --port 4173`, then `node scripts/clock-smoke.mjs http://localhost:4173`); it also walks the
last minute second by second and measures the digits' contrast from a screenshot, on the flat ground and on the plate, light and dark.

## The countdown's change animation

**The countdown's change animation** (`src/lib/clock/clock-roll.js`, the numbers in `src/lib/clock/clock-motion.js`, whether it plays
in `src/lib/clock/clock-gate.js`): it stays inside the design system's motion rule, `--ease-spring`, no overshoot, no highlight, one
glyph in 0.35 s (`--clock-roll-ms`). When the text changes only the glyphs that changed move (the old one drops and
melts, the new one arrives; the ink digits get a small stretch). Several glyphs at once, or
a new frame (a new size or look: "1h 00m" to "59 min" on a phone), dissolve as a group instead, so two readable numbers are
never on screen together, and the zone's height and the label are FLIPped so the card below does not jump.

(The roll code still
holds a melt filter and a Chromium-only path for glass digits; no look is glass now, so they cannot be reached. They are left as they
were so the roll the ink digits use stays exactly what was verified, and can go in a change of their own.) A page that has just loaded, a hidden tab and a tab
just woken never animate, and reduced motion is a 150 ms cross-fade. It is all Web Animations, so to scrub it, pause and
seek in DevTools: `document.getAnimations().forEach((a) => { a.pause(); a.currentTime = 200; })` (0 to about 400 ms).

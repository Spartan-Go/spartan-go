# Release notes and the What's new card

> For: people building on it.

## What's new card

**What's new card:** the first time a phone opens the app after a medium or large update, a glass dialog
(`src/lib/components/WhatsNew.svelte`, same recipe as `EventModal` and `LogModal`) introduces it in plain
words. To add one for a release, give its `CHANGELOG` entry in `src/lib/updates/changelog.js` a `size` (`'large'`,
`'medium'` or `'small'`; a small one never shows a card) and, for medium and large, a `headline` and 2 to 4
`highlights` (`icon` from `icons.js`, a 3 to 6 word `title`, ONE short `text` sentence a 12 year old
understands); `whatsnew.spec.js` fails if one is missing.

Which update a phone is shown is
`decideWhatsNew` in `src/lib/updates/whatsnew.js` (pure, tested): a brand-new phone gets nothing and is recorded as
up to date, a phone with data but no record gets the current update (when that is a small one it gets no card and is
recorded as up to date, so a phone last opened before 2.2 never sees 2.2's card: a known edge), a phone that skipped versions gets only
the newest medium or large one, and the same version is never shown twice.

**A small addition needs no release note.** A new optional setting that changes nothing for a student who does not use it
(the first name for the Home greeting is one) ships without a new version or a changelog entry. The reason:

- A phone is shown only ONE card, the newest medium or large update it has not seen, so a newer card would hide the 2.4
  "new address" card from every phone that last saw 2.3 or earlier.
- Even a small new version makes a phone with data but no saved version (last opened before 2.2) skip the 2.4 card.

`release-2-4.spec.js` tests both against the real changelog. Once the 2.4 card has done its job, this rule can go and the
next release gets a normal entry.

The decision is made in
`+layout.svelte` before anything else writes to storage (a share-link import or the first calendar sync
would make a new phone look like a returning one), the card waits about a second after the app is up, and it
never opens over another dialog, over a text field with the cursor in it, in a background tab or on `/admin`
(it keeps checking once a second until none of that is true). It re-reads `spartan.seen` right before it
opens, so a second open tab never shows a version the first tab already dismissed.
Dismissing it any way (Got it, See everything, Escape, the scrim, the close button) records the version in
`spartan.seen`; See everything then opens the update log.

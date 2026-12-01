/**
 * The "What's new" card's state and its one storage key, spartan.seen (the last version this phone has been
 * through, as a plain string). The rules are pure and live in #lib/updates/whatsnew.js; this file only reads and
 * writes through the guarded helpers in storage.js, so private mode or blocked site data never throws and
 * simply means no card.
 */
import { KEYS, DATA_KEYS, loadText, saveText, hasAnyStored } from './storage.js';
import { APP_VERSION, CHANGELOG } from '#lib/updates/changelog.js';
import { decideWhatsNew, compareVersions } from '#lib/updates/whatsnew.js';

export const whatsNew = $state({
	/** @type {import('#lib/updates/whatsnew.js').ChangelogEntry | null} the update waiting to be shown */
	entry: null,
	/** the card is on screen right now */
	open: false
});

/**
 * Decide, once, at startup. It has to run BEFORE anything else in this load writes to storage: a share
 * link import saves settings, and the first calendar sync saves spartan.live, and either would make a
 * brand-new phone look like one that has used the app before. A new phone (or a small update) is recorded
 * as seen here; a phone that is due a card keeps its old record until the card is dismissed.
 * @param {string} [current] @param {readonly import('#lib/updates/whatsnew.js').ChangelogEntry[]} [changelog]
 */
export function planWhatsNew(current = APP_VERSION, changelog = CHANGELOG) {
	const d = decideWhatsNew({
		seen: loadText(KEYS.seen),
		hasData: hasAnyStored(DATA_KEYS),
		current,
		changelog
	});
	if (d.record) saveText(KEYS.seen, d.record);
	whatsNew.entry = d.entry;
	whatsNew.open = false;
	return d;
}

/**
 * Whether the waiting card is still due, checked against storage right before it opens. Another tab of
 * the app may have dismissed it in the meantime, and the same version is never shown twice. When it is
 * no longer due the card is dropped.
 * @param {string} [current]
 */
export function isWhatsNewDue(current = APP_VERSION) {
	if (!whatsNew.entry) return false;
	const seen = loadText(KEYS.seen);
	if (seen !== null && compareVersions(seen, current) >= 0) {
		whatsNew.entry = null;
		return false;
	}
	return true;
}

/**
 * The card was dismissed (Got it, See everything, Escape, the scrim or the close button): never show this
 * version again. The record only moves forward.
 * @param {string} [current]
 */
export function markWhatsNewSeen(current = APP_VERSION) {
	const seen = loadText(KEYS.seen);
	if (seen === null || compareVersions(current, seen) > 0) saveText(KEYS.seen, current);
	whatsNew.entry = null;
	whatsNew.open = false;
}

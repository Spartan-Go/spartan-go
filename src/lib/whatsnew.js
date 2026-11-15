/**
 * The "What's new" card: which update, if any, a phone should be shown. Pure logic, no storage and no UI,
 * so every rule is tested in whatsnew.spec.js. The glue that reads and writes localStorage is
 * state/whatsnew.svelte.js, and the card itself is components/WhatsNew.svelte.
 *
 * The rules:
 *  - a brand-new phone (nothing saved from the app at all) is shown nothing, and the current version is
 *    recorded as seen, so its first update card is the next medium or large one;
 *  - a phone that has used the app but has no recorded version upgraded from before this feature: it is
 *    shown the current update if that one is medium or large;
 *  - a phone that skipped versions is shown only the newest medium or large update newer than the last
 *    one it saw, never a stack of cards;
 *  - a small update never shows a card, but it is recorded as seen;
 *  - the same version is never shown twice, and the record only ever moves forward;
 *  - versions are compared number by number, so 2.10 is newer than 2.9.
 */

/** @typedef {'large' | 'medium' | 'small'} UpdateSize */
/** @typedef {{ icon: string, title: string, text: string }} Highlight */
/**
 * One changelog entry. `items` is the detailed update log; `headline` and `highlights` are the short,
 * plain-language version for the card and are only needed on a medium or large update.
 * @typedef {{ v: string, date: string, title: string, size?: UpdateSize, headline?: string,
 *   highlights?: Highlight[], items: string[] }} ChangelogEntry
 */

/**
 * "2.10" -> [2, 10]. Anything that is not dot-separated whole numbers is not a version.
 * @param {unknown} v @returns {number[] | null}
 */
export function parseVersion(v) {
	if (typeof v !== 'string' || !/^\d+(\.\d+)*$/.test(v.trim())) return null;
	return v
		.trim()
		.split('.')
		.map((n) => Number(n));
}

/**
 * Numeric comparison, segment by segment: 2.10 > 2.9, and 2.2 equals 2.2.0.
 * An unreadable version sorts before every real one.
 * @param {unknown} a @param {unknown} b @returns {-1 | 0 | 1}
 */
export function compareVersions(a, b) {
	const x = parseVersion(a);
	const y = parseVersion(b);
	if (!x || !y) return x ? 1 : y ? -1 : 0;
	for (let i = 0; i < Math.max(x.length, y.length); i++) {
		const d = (x[i] ?? 0) - (y[i] ?? 0);
		if (d) return d < 0 ? -1 : 1;
	}
	return 0;
}

/**
 * Whether an entry gets a card: a medium or large update that actually has something to say. The spec
 * checks every medium and large entry in the real changelog, so a forgotten headline fails the tests
 * rather than quietly showing nothing.
 * @param {ChangelogEntry | undefined} e @returns {boolean}
 */
export function hasCard(e) {
	return (
		!!e &&
		(e.size === 'large' || e.size === 'medium') &&
		typeof e.headline === 'string' &&
		e.headline !== '' &&
		Array.isArray(e.highlights) &&
		e.highlights.length > 0
	);
}

/**
 * @typedef {object} WhatsNewInput
 * @property {string | null} seen the last seen version, or null when none is recorded
 * @property {boolean} hasData whether this phone has any saved data from the app (settings, names, meta,
 *   the calendar, a wallpaper), read BEFORE this load writes anything
 * @property {string} current the running app version (APP_VERSION)
 * @property {readonly ChangelogEntry[]} changelog newest first, as in changelog.js
 */

/**
 * @param {WhatsNewInput} input
 * @returns {{ entry: ChangelogEntry | null, record: string | null }} the update to show (or null), and the
 *   version to save as seen right now (or null when nothing is saved yet). When an entry is returned, the
 *   caller saves `current` only once the card is dismissed.
 */
export function decideWhatsNew({ seen, hasData, current, changelog }) {
	const known = parseVersion(seen) ? seen : null;

	// A brand-new phone: nothing to catch up on. Record the current version and show nothing.
	if (!known && !hasData) return { entry: null, record: current };

	// Already at (or past) this version: never again, and never move the record backwards.
	if (known && compareVersions(known, current) >= 0) return { entry: null, record: null };

	// Newest medium or large update that is newer than what this phone saw, and not newer than the app.
	// With no recorded version nothing was seen, but the rule is the current entry only.
	const candidates = changelog.filter((e) => compareVersions(e.v, current) <= 0 && hasCard(e));
	const newest = candidates.reduce(
		/** @param {ChangelogEntry | null} best @param {ChangelogEntry} e */
		(best, e) => (!best || compareVersions(e.v, best.v) > 0 ? e : best),
		null
	);
	const entry = known
		? newest && compareVersions(newest.v, known) > 0
			? newest
			: null
		: newest && compareVersions(newest.v, current) === 0
			? newest
			: null;

	// A small update (or a gap with nothing medium or large in it) is recorded as seen straight away.
	return entry ? { entry, record: null } : { entry: null, record: current };
}

/**
 * "A font arrived": a counter that goes up each time the browser finishes loading a font face (and once when it
 * has none left to load), so anything that measured text before the swap can measure it again.
 *
 * Why it exists: @font-face uses `font-display: swap`, so the first frame of a cold load can be drawn in the
 * fallback face and then redrawn in Quicksand or Nunito. The Home countdown measures its own digits in script
 * (how wide they are in em, where the photo inside them sits, how wide the capsule must stay), and a swap changes
 * every one of those numbers without the page being resized or the text changing, which nothing else would notice.
 * An effect that reads `fontsEpoch()` runs again after the swap. (src/lib/glass-ground.js listens to the same
 * event for the slot offsets.)
 *
 * The preload links (src/hooks.server.js) mean the files are normally already here before the first text is drawn,
 * so on most loads this changes nothing: it is the safety net for a slow connection.
 */

let epoch = $state(0);

/** How many times the fonts have settled so far. Read it inside an effect to re-run it after a swap. */
export const fontsEpoch = () => epoch;

if (typeof document !== 'undefined' && document.fonts) {
	const settled = () => void epoch++;
	document.fonts.addEventListener('loadingdone', settled);
	// Fonts that finished before this module ran fire nothing: `ready` covers them (and costs one cheap re-measure).
	document.fonts.ready.then(settled, () => {});
}

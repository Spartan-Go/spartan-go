import { KEYS, loadText, saveText, removeText } from './storage.js';
import { cleanName } from './yourName.js';

/**
 * The first name a student may type in Settings, so Home can say "Good morning, Maya". It is kept in a saved item of its own
 * (`spartan.name`, one plain string) and NOT in the settings: the settings are what a share link and a moved code copy, so a
 * name that lived there would leave the phone the day anything copied them whole. Here nothing but the Settings field and
 * Home read it, docs/privacy.md and docs/contracts.md say where it may not go, and src/lib/guards/nameStaysOnPhone.spec.js
 * fails if it reaches a request, a link or a count.
 *
 * What is saved is text from a file that an older or newer build, or a hand edit, may have written, so it is cleaned on the
 * way in (see yourName.js): clean text, at most 20 characters, or '' for "no greeting". Loading never rewrites storage.
 */
export const yourName = $state({ value: cleanName(loadText(KEYS.name)) });

/**
 * Sets the name from what was typed. It is cleaned, shown at once and saved on this phone only; a name with nothing left
 * after cleaning (nothing, spaces, a number, hidden characters) takes the saved item away, so a phone that clears it is back
 * to exactly what it saved before it ever had one.
 * @param {unknown} raw
 */
export function setYourName(raw) {
	const n = cleanName(raw);
	yourName.value = n;
	if (n) saveText(KEYS.name, n);
	else removeText(KEYS.name);
}

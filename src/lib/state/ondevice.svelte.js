/**
 * Chrome's built-in model (the Prompt API, global `LanguageModel`), so Ask can
 * still use AI with no internet. Shape confirmed in Chrome 156:
 *   LanguageModel.availability(options) -> 'unavailable' | 'downloadable' | 'downloading' | 'available'
 *   LanguageModel.create({ ...options, initialPrompts, monitor, signal }) -> session
 *   session.prompt(text, { signal }), session.destroy()
 * There is no LanguageModel.params() for web pages, so sampling stays at Chrome's default.
 * create() DOWNLOADS the model (several GB) when it isn't there yet, so only
 * downloadOnDevice() may call it before the model is 'available'.
 */
import {
	SYSTEM,
	buildPrompt,
	validAnswer,
	cleanAnswer,
	MAX_QUESTION,
	MAX_FACTS
} from '#lib/ai/prompt.js';

/** @typedef {'unsupported'|'unavailable'|'downloadable'|'downloading'|'available'} Availability */

export const ondevice = $state({
	/** @type {Availability} */ availability: 'unsupported',
	/** download progress, 0..1 */ progress: 0
});

// English in and out, the same options for every call: availability() is only
// a promise about create() calls that ask for the same thing.
const OPTIONS = {
	expectedInputs: [{ type: 'text', languages: ['en'] }],
	expectedOutputs: [{ type: 'text', languages: ['en'] }]
};
const ASK_TIMEOUT_MS = 20000;
/** @type {readonly string[]} */
const STATES = ['unavailable', 'downloadable', 'downloading', 'available'];

/** Not in lib.dom yet, and absent outside Chrome. @returns {any} */
const api = () => /** @type {any} */ (globalThis).LanguageModel;

/** True while a download this page started is still running. */
let downloading = false;

/** @returns {Promise<Availability>} */
export async function checkOnDevice() {
	const LM = api();
	if (typeof LM?.availability !== 'function') return (ondevice.availability = 'unsupported');
	try {
		const a = await LM.availability(OPTIONS);
		/** @type {Availability} */
		const next = STATES.includes(a) ? a : 'unavailable';
		// A poll mid-download must not flip the button back to "Download".
		if (!(downloading && next === 'downloadable')) ondevice.availability = next;
	} catch {
		ondevice.availability = 'unavailable';
	}
	return ondevice.availability;
}

/**
 * Starts the one-time model download. Call it straight from a click handler:
 * Chrome only lets create() download with a fresh user gesture.
 * @returns {Promise<Availability>}
 */
export async function downloadOnDevice() {
	const LM = api();
	if (typeof LM?.create !== 'function' || downloading) return ondevice.availability;
	downloading = true;
	ondevice.availability = 'downloading';
	ondevice.progress = 0;
	let ok = false;
	try {
		// No await before create(): that could spend the user activation.
		const session = await LM.create({
			...OPTIONS,
			/** @param {EventTarget} m */
			monitor(m) {
				m.addEventListener('downloadprogress', (e) => {
					const { loaded = 0, total = 1 } = /** @type {ProgressEvent} */ (e);
					// Chrome reports 0..1; older builds sent bytes with a real total.
					ondevice.progress = Math.min(1, Math.max(0, total > 1 ? loaded / total : loaded));
				});
			}
		});
		session?.destroy?.();
		ok = true;
	} catch {
		/* no gesture, no disk space, or cancelled: the re-check below shows what is true now */
	}
	downloading = false;
	if (!ok) return checkOnDevice();
	ondevice.progress = 1;
	return (ondevice.availability = 'available');
}

/**
 * Answer from the on-device model, or null. Never downloads: it re-checks
 * availability itself first, because the model can be evicted, and an Enter
 * press counts as the gesture that would let create() start a download.
 * @param {string} question @param {string} facts @returns {Promise<string|null>}
 */
export async function askOnDevice(question, facts) {
	if ((await checkOnDevice()) !== 'available') return null;
	const LM = api();
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), ASK_TIMEOUT_MS);
	// Settles the races below even if the model ignores the abort signal.
	const timedOut = new Promise((_, reject) =>
		ctrl.signal.addEventListener('abort', () => reject(new Error('timeout')), { once: true })
	);
	/** @type {any} */ let session = null;
	let done = false;
	try {
		const creating = Promise.resolve(
			LM.create({
				...OPTIONS,
				initialPrompts: [{ role: 'system', content: SYSTEM }],
				signal: ctrl.signal
			})
		);
		// A session that arrives after the timeout still has to be destroyed.
		creating.then(
			(s) => {
				session = s;
				if (done) s?.destroy?.();
			},
			() => {}
		);
		const s = await Promise.race([creating, timedOut]);
		const prompt = buildPrompt(
			String(question).slice(0, MAX_QUESTION).trim(),
			String(facts).slice(0, MAX_FACTS)
		);
		const text = await Promise.race([s.prompt(prompt, { signal: ctrl.signal }), timedOut]);
		return typeof text === 'string' && validAnswer(text) ? cleanAnswer(text) : null;
	} catch {
		return null;
	} finally {
		done = true;
		clearTimeout(timer);
		session?.destroy?.();
	}
}

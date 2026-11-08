/**
 * localStorage access. The keys are a CONTRACT with every student's browser:
 * renaming one silently wipes their class names. They match the pre-SvelteKit app.
 */
export const KEYS = {
	settings: 'spartan.settings',
	names: 'spartan.names',
	meta: 'spartan.meta',
	briefPrefix: 'spartan.brief.',
	// The last good calendar feed. Without it a cold start offline forgot every
	// minimum day, assembly and event until the next successful sync.
	live: 'spartan.live'
};

/**
 * @template {Record<string, any>} T
 * @param {string} key @param {T} fallback @returns {T}
 */
export function loadJSON(key, fallback) {
	try {
		const v = JSON.parse(localStorage.getItem(key) ?? 'null');
		return v && typeof v === 'object' ? { ...fallback, ...v } : { ...fallback };
	} catch {
		return { ...fallback };
	}
}

/** @param {string} key @param {unknown} value */
export function saveJSON(key, value) {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {
		/* private mode or storage full — the app still works, it just won't remember */
	}
}

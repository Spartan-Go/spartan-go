/**
 * Data from the school's live calendar feed. The bell schedule never depends
 * on it; it adds events, overrides (assemblies, minimum days) and notes.
 */
/** @typedef {{t:string,time?:string,loc?:string,url?:string}} CalEvent */

export const live = $state({
	/** @type {Record<string, (CalEvent|string)[]>} */ events: {},
	/** @type {Record<string, string>} */ overrides: {},
	/** @type {Record<string, string>} */ notes: {},
	ok: false,
	syncing: false,
	/** which grade band the data above belongs to */
	/** @type {string|null} */ grade: null
});

/** @param {'highSchool'|'middleSchool'} grade @returns {Promise<boolean>} */
export async function syncCalendar(grade) {
	// A different grade band's data is wrong for this student, so drop it first.
	if (live.grade !== grade) {
		live.events = {};
		live.overrides = {};
		live.notes = {};
		live.ok = false;
	}
	live.syncing = true;
	try {
		const id = grade === 'middleSchool' ? '2' : '3';
		const res = await fetch('/api/calendar?id=' + id, { cache: 'no-store' });
		if (!res.ok) throw new Error('calendar ' + res.status);
		const data = await res.json();
		live.events = data.events || {};
		live.overrides = data.overrides || {};
		live.notes = data.notes || {};
		live.grade = grade;
		live.ok = true;
	} catch {
		// Keep the last good data. This used to wipe it, so a failed Update on bad
		// wifi made assemblies and minimum days disappear (BUG-CAL-05).
		live.ok = false;
	} finally {
		live.syncing = false;
	}
	return live.ok;
}

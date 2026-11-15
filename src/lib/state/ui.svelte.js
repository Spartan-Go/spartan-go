/**
 * Transient UI state shared across pages: which overlay is open, which
 * calendar day is selected, and a request to focus the Ask field. Not persisted.
 */
/** @typedef {{t:string,time?:string,loc?:string,url?:string,y:number,m:number,d:number}} OpenEvent */

export const ui = $state({
	/** @type {OpenEvent|null} */ event: null,
	logOpen: false,
	/** the "What is shared" dialog (Settings → Privacy) */
	privacyOpen: false,
	/** @type {{y:number,m:number,d:number}|null} */ calSelected: null,
	calOffset: 0,
	/** one-shot: the Home page scrolls to, flashes and focuses the Ask field, then clears it */
	askPending: false
});

/** @param {OpenEvent} ev */
export function openEvent(ev) {
	ui.event = ev;
}
export function closeOverlays() {
	ui.event = null;
	ui.logOpen = false;
	ui.privacyOpen = false;
}

/**
 * The toast's behaviour (src/lib/ui/toast.svelte.js), against stubbed globals and fake timers:
 *
 *   - its time comes from the --toast-duration and --toast-resume tokens read WITH their unit (the production build
 *     respells 3s as 3000ms or .003s... and a reader that only multiplied the number by 1000 then kept every toast
 *     on screen for fifty minutes), 3 s at least and 9 s at most;
 *   - a message sent while a modal dialog is open waits for it to close (it would sit over the dialog's own buttons and
 *     be inert, so never announced), only the latest is kept, and it is shown for its full time from the moment it shows;
 *   - a message already on screen when a dialog opens goes at once (it would cover Done), watched through the dialogs'
 *     open attribute and only while a message is showing;
 *   - presentToast puts the capsule in the top layer (above an open modal dialog) and takes it out, tolerates a
 *     browser without the Popover API, and puts a replacing message back on top.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/** @type {Record<string, string>} */
let tokens = {};

/** A fresh module (its timers and flags are module state) with the globals it reads stubbed. */
async function boot() {
	vi.resetModules();
	vi.useFakeTimers();
	vi.stubGlobal('window', globalThis);
	vi.stubGlobal('document', { documentElement: {} });
	vi.stubGlobal('getComputedStyle', () => ({
		getPropertyValue: (/** @type {string} */ n) => tokens[n] ?? ''
	}));
	return import('./toast.svelte.js');
}

beforeEach(() => {
	tokens = { '--toast-duration': '3s', '--toast-resume': '2.5s' };
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('how long a toast stays', () => {
	it('is 3 s for a short message: still there just before, leaving at 3 s, gone 150 ms later', async () => {
		const t = await boot();
		t.showToast('Saved', { icon: 'check' });
		expect(t.toast.open).toBe(true);
		vi.advanceTimersByTime(2999);
		expect(t.toast.leaving).toBe(false);
		vi.advanceTimersByTime(1);
		expect(t.toast.leaving).toBe(true);
		expect(t.toast.open).toBe(true); // the fade and drop play before it is hidden
		vi.advanceTimersByTime(150);
		expect(t.toast.open).toBe(false);
	});

	it('reads the token with its unit: the minifier spells 3s as 3000ms, and it is still 3 s', async () => {
		for (const spelled of ['3s', '3000ms', '3.0s', '.003e3s']) {
			tokens = { '--toast-duration': spelled, '--toast-resume': '2500ms' };
			const t = await boot();
			t.showToast('Saved');
			vi.advanceTimersByTime(2999);
			expect(t.toast.leaving, spelled).toBe(false);
			vi.advanceTimersByTime(1);
			expect(t.toast.leaving, spelled).toBe(true);
			vi.useRealTimers();
		}
	});

	it('takes the system default when the token cannot be read (no document styles, an odd value)', async () => {
		tokens = {};
		const t = await boot();
		t.showToast('Saved');
		vi.advanceTimersByTime(2999);
		expect(t.toast.leaving).toBe(false);
		vi.advanceTimersByTime(1);
		expect(t.toast.leaving).toBe(true);
	});

	it('scales with the length of a long message and stops at 9 s', async () => {
		const t = await boot();
		const long = 'x'.repeat(200);
		t.showToast(long);
		vi.advanceTimersByTime(8999);
		expect(t.toast.leaving).toBe(false);
		vi.advanceTimersByTime(1);
		expect(t.toast.leaving).toBe(true);
	});

	it('waits while the pointer is over it, then stays 2.5 s more, read from its token with its unit', async () => {
		tokens = { '--toast-duration': '3000ms', '--toast-resume': '2500ms' };
		const t = await boot();
		t.showToast('Saved');
		t.pauseToast('hover');
		vi.advanceTimersByTime(20000);
		expect(t.toast.leaving).toBe(false);
		t.resumeToast('hover');
		vi.advanceTimersByTime(2499);
		expect(t.toast.leaving).toBe(false);
		vi.advanceTimersByTime(1);
		expect(t.toast.leaving).toBe(true);
	});

	it('shows a replacing message in place of the first, counting each one, and an error is announced like any other', async () => {
		const t = await boot();
		t.showToast('First');
		const a = t.toast.seq;
		t.showToast("Couldn't copy.", { icon: 'warn', alert: true });
		expect(t.toast.text).toBe("Couldn't copy.");
		expect(t.toast.icon).toBe('warn');
		expect(t.toast.alert).toBe(true);
		expect(t.toast.seq).toBe(a + 1);
		expect(t.toast.open).toBe(true);
	});
});

describe('a message sent while a dialog is open', () => {
	/** A document whose dialog is open or not, as `document.querySelector('dialog[open]')` sees it. */
	function dialog() {
		const state = { open: true, asked: /** @type {string[]} */ ([]) };
		vi.stubGlobal('document', {
			documentElement: {},
			querySelector: (/** @type {string} */ q) => {
				state.asked.push(q);
				return q === 'dialog[open]' && state.open ? {} : null;
			}
		});
		return state;
	}

	it('is held back, not shown over the dialog, and is shown when the dialog closes', async () => {
		const t = await boot();
		const d = dialog();
		const seq = t.toast.seq;
		t.showToast('On-device AI is ready. Ask now works offline.', { icon: 'check' });
		expect(t.toast.open).toBe(false);
		expect(t.toast.seq).toBe(seq);
		vi.advanceTimersByTime(5000); // still open: still waiting, however long
		expect(t.toast.open).toBe(false);
		d.open = false;
		vi.advanceTimersByTime(t.DIALOG_WAIT_MS);
		expect(t.toast.open).toBe(true);
		expect(t.toast.text).toBe('On-device AI is ready. Ask now works offline.');
		expect(t.toast.icon).toBe('check');
		expect(t.toast.seq).toBe(seq + 1);
		expect(d.asked.every((q) => q === 'dialog[open]')).toBe(true);
	});

	it('keeps its error look and takes its full 3 s from the moment it is shown, not from when it was sent', async () => {
		const t = await boot();
		const d = dialog();
		t.showToast('Try again.', { icon: 'warn', alert: true });
		vi.advanceTimersByTime(20000);
		d.open = false;
		vi.advanceTimersByTime(t.DIALOG_WAIT_MS);
		expect(t.toast.alert).toBe(true);
		expect(t.toast.icon).toBe('warn');
		vi.advanceTimersByTime(2999);
		expect(t.toast.leaving).toBe(false);
		vi.advanceTimersByTime(1);
		expect(t.toast.leaving).toBe(true);
	});

	it('keeps only the latest message while it waits: a second replaces the first, as on screen', async () => {
		const t = await boot();
		const d = dialog();
		const seq = t.toast.seq;
		t.showToast('First', { icon: 'check' });
		t.showToast('Second', { icon: 'warn', alert: true });
		d.open = false;
		vi.advanceTimersByTime(1000);
		expect(t.toast.text).toBe('Second');
		expect(t.toast.icon).toBe('warn');
		expect(t.toast.seq).toBe(seq + 1); // the first was never shown
	});

	it('shows at once when no dialog is open, and a message sent after it closed drops one still waiting', async () => {
		const t = await boot();
		const d = dialog();
		t.showToast('Waiting');
		d.open = false; // closed, but the next look has not come yet
		t.showToast('Now');
		expect(t.toast.open).toBe(true);
		expect(t.toast.text).toBe('Now');
		const seq = t.toast.seq;
		vi.advanceTimersByTime(2000);
		expect(t.toast.text).toBe('Now');
		expect(t.toast.seq).toBe(seq); // the waiting one did not come back after it
	});

	it('looks again only while a message waits: no timer is left running when it is shown', async () => {
		const t = await boot();
		const d = dialog();
		expect(vi.getTimerCount()).toBe(0);
		t.showToast('Waiting');
		expect(vi.getTimerCount()).toBe(1);
		d.open = false;
		vi.advanceTimersByTime(t.DIALOG_WAIT_MS);
		expect(t.toast.open).toBe(true);
		// what is left is the toast's own leave timer, not the wait
		expect(vi.getTimerCount()).toBe(1);
		vi.advanceTimersByTime(4000);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('is shown at once where the page has no document to ask (a toast before the page is up)', async () => {
		const t = await boot();
		expect(t.dialogOpen()).toBe(false); // the booted document has no querySelector
		t.showToast('Saved');
		expect(t.toast.open).toBe(true);
	});
});

describe('a message already on screen when a dialog opens', () => {
	/** Every observer the module made, with what it was asked to watch. @type {FakeObserver[]} */
	let made = [];
	class FakeObserver {
		/** @param {() => void} cb */
		constructor(cb) {
			this.cb = cb;
			this.watching = false;
			/** @type {any} */ this.target = null;
			/** @type {any} */ this.options = null;
			made.push(this);
		}
		/** @param {any} target @param {any} options */
		observe(target, options) {
			this.watching = true;
			this.target = target;
			this.options = options;
		}
		disconnect() {
			this.watching = false;
		}
	}

	/** A document with a dialog that is open or not, and a stubbed MutationObserver; `change()` is a mutation of `open`. */
	function page() {
		made = [];
		vi.stubGlobal('MutationObserver', FakeObserver);
		const doc = {
			documentElement: {},
			open: false,
			querySelector: (/** @type {string} */ q) => (q === 'dialog[open]' && doc.open ? {} : null)
		};
		vi.stubGlobal('document', doc);
		return {
			doc,
			/** A dialog opens (or some other `open` attribute changes): the observer is told. */
			change() {
				for (const o of made) if (o.watching) o.cb();
			}
		};
	}

	it('goes at once when a modal dialog opens: it would cover Done, and the page behind the dialog is inert', async () => {
		const t = await boot();
		const pg = page();
		t.showToast('Share link copied', { icon: 'copy' });
		expect(t.toast.open).toBe(true);
		vi.advanceTimersByTime(1000);
		pg.doc.open = true;
		pg.change();
		expect(t.toast.open).toBe(false);
		expect(t.toast.leaving).toBe(false); // no fade: a fade would still cover Done for 150 ms
		expect(vi.getTimerCount()).toBe(0); // and its own timers are gone, so it cannot come back
		vi.advanceTimersByTime(20000);
		expect(t.toast.open).toBe(false);
	});

	it('watches the open attribute of any element below the document, and only while a message is on screen', async () => {
		const t = await boot();
		const pg = page();
		expect(made.length).toBe(0); // nothing at rest
		t.showToast('Saved');
		expect(made.length).toBe(1);
		expect(made[0].watching).toBe(true);
		expect(made[0].target).toBe(pg.doc);
		expect(made[0].options).toEqual({ attributes: true, attributeFilter: ['open'], subtree: true });
		vi.advanceTimersByTime(3000 + 150); // it leaves on its own
		expect(t.toast.open).toBe(false);
		expect(made[0].watching).toBe(false);
		// and the next message watches again
		t.showToast('Again');
		expect(made.filter((o) => o.watching).length).toBe(1);
	});

	it('stays when the attribute that changed is not a modal dialog (a <details>, a dialog that closed)', async () => {
		const t = await boot();
		const pg = page();
		t.showToast('Saved');
		pg.change(); // an `open` attribute changed, but no dialog[open] exists
		expect(t.toast.open).toBe(true);
		expect(t.toast.leaving).toBe(false);
		vi.advanceTimersByTime(2999);
		expect(t.toast.leaving).toBe(false);
	});

	it('lets go of the pointer it was held by, so the next message times out as it should', async () => {
		const t = await boot();
		const pg = page();
		t.showToast('Saved');
		t.pauseToast('hover'); // the pointer is over it
		pg.doc.open = true;
		pg.change(); // a key opens a dialog; no pointerleave will ever come
		expect(t.toast.open).toBe(false);
		pg.doc.open = false;
		t.showToast('Next');
		vi.advanceTimersByTime(2999);
		expect(t.toast.leaving).toBe(false);
		vi.advanceTimersByTime(1);
		expect(t.toast.leaving).toBe(true); // it was not left waiting for a pointer that is gone
	});

	it('does not touch a message that is waiting for the dialog, which still shows when it closes', async () => {
		const t = await boot();
		const pg = page();
		pg.doc.open = true;
		t.showToast('Waiting');
		pg.change();
		expect(t.toast.open).toBe(false);
		pg.doc.open = false;
		vi.advanceTimersByTime(t.DIALOG_WAIT_MS);
		expect(t.toast.open).toBe(true);
		expect(t.toast.text).toBe('Waiting');
		expect(made.filter((o) => o.watching).length).toBe(1);
	});

	it('is shown for its time where there is no MutationObserver, and nothing throws', async () => {
		const t = await boot();
		vi.stubGlobal('MutationObserver', undefined);
		t.showToast('Saved');
		expect(t.toast.open).toBe(true);
		vi.advanceTimersByTime(3000);
		expect(t.toast.leaving).toBe(true);
	});
});

describe('presentToast: the top layer', () => {
	/** A capsule that records what it is asked, and is in the top layer or not. */
	const capsule = () => {
		const el = {
			showing: false,
			calls: /** @type {string[]} */ ([]),
			hidePopover() {
				this.calls.push('hide');
				this.showing = false;
			},
			showPopover() {
				this.calls.push('show');
				this.showing = true;
			}
		};
		return el;
	};

	it('shows it as a popover when a message is open', async () => {
		const t = await boot();
		const el = capsule();
		t.presentToast(el, true);
		expect(el.showing).toBe(true);
		expect(el.calls.at(-1)).toBe('show');
	});

	it('lifts it off the stack first, so asking again puts it back on top of a dialog opened since', async () => {
		const t = await boot();
		const el = capsule();
		t.presentToast(el, true);
		t.presentToast(el, true);
		expect(el.calls).toEqual(['hide', 'show', 'hide', 'show']);
		expect(el.showing).toBe(true);
	});

	it('takes it out of the top layer when it is closed', async () => {
		const t = await boot();
		const el = capsule();
		t.presentToast(el, true);
		t.presentToast(el, false);
		expect(el.showing).toBe(false);
		expect(el.calls.at(-1)).toBe('hide');
	});

	it('does nothing, and does not throw, where there is no Popover API or no element yet', async () => {
		const t = await boot();
		expect(() => t.presentToast(undefined, true)).not.toThrow();
		expect(() => t.presentToast(null, false)).not.toThrow();
		expect(() => t.presentToast({}, true)).not.toThrow();
	});

	it('survives a browser that refuses (not connected yet): the capsule stays on screen at its z-index', async () => {
		const t = await boot();
		const el = {
			hidePopover() {
				throw new DOMException('not connected', 'InvalidStateError');
			},
			showPopover() {
				throw new DOMException('not connected', 'InvalidStateError');
			}
		};
		expect(() => t.presentToast(el, true)).not.toThrow();
	});
});

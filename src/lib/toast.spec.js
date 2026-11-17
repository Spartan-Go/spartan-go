/**
 * The toast's behaviour (src/lib/toast.svelte.js), against stubbed globals and fake timers:
 *
 *   - its time comes from the --toast-duration and --toast-resume tokens read WITH their unit (the production build
 *     respells 3s as 3000ms or .003s... and a reader that only multiplied the number by 1000 then kept every toast
 *     on screen for fifty minutes), 3 s at least and 9 s at most;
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

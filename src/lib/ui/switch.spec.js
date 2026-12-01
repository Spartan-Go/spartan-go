/**
 * The state of a Switch (src/lib/ui/switch.svelte.js). The Settings switches show the value the person asked for at
 * once, then follow what the setting says: a change the setting refuses (Class reminders while notifications are
 * blocked leaves the setting off) springs back. Components cannot be clicked in this test environment, so the
 * behaviour lives in a module that can.
 */
import { describe, it, expect } from 'vitest';
import { createSwitch } from './switch.svelte.js';

/**
 * A setting the switch is bound to, and the onchange that may or may not apply the change.
 * @param {boolean} initial
 * @param {(value: boolean) => boolean} [accept]
 */
function setting(initial, accept = () => true) {
	const s = { value: initial, calls: /** @type {boolean[]} */ ([]) };
	const sw = createSwitch({
		checked: () => s.value,
		onchange: async (v) => {
			s.calls.push(v);
			await Promise.resolve(); // a permission prompt takes time
			if (accept(v)) s.value = v;
		}
	});
	return { s, sw };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('createSwitch', () => {
	it('shows the setting, and flips to the asked-for value at once on a press', async () => {
		const { s, sw } = setting(false);
		expect(sw.on).toBe(false);
		const pressed = sw.press();
		expect(sw.on).toBe(true); // the knob has already moved
		expect(sw.busy).toBe(true);
		await pressed;
		expect(s.calls).toEqual([true]);
		expect(sw.on).toBe(true);
		expect(sw.busy).toBe(false);
	});
	it('turns off from on', async () => {
		const { s, sw } = setting(true);
		await sw.press();
		expect(s.calls).toEqual([false]);
		expect(sw.on).toBe(false);
	});
	it('springs back when the change is refused (Class reminders with notifications blocked)', async () => {
		const { s, sw } = setting(false, () => false);
		const pressed = sw.press();
		expect(sw.on).toBe(true);
		await pressed;
		expect(s.value).toBe(false); // the setting never changed
		expect(sw.on).toBe(false); // so the switch is back where it was
		expect(sw.busy).toBe(false);
	});
	it('springs back too when onchange throws, and can be pressed again', async () => {
		let n = 0;
		const sw = createSwitch({
			checked: () => false,
			onchange: async () => {
				if (++n === 1) throw new Error('boom');
			}
		});
		await expect(sw.press()).rejects.toThrow('boom');
		expect(sw.on).toBe(false);
		expect(sw.busy).toBe(false);
		await sw.press();
		expect(n).toBe(2);
	});
	it('ignores a press while an earlier one is still settling (the permission prompt is open)', async () => {
		const { s, sw } = setting(false);
		const first = sw.press();
		await sw.press(); // no-op
		await tick();
		await first;
		expect(s.calls).toEqual([true]);
	});
	it('does nothing when disabled', async () => {
		let disabled = true;
		/** @type {boolean[]} */
		const calls = [];
		const sw = createSwitch({
			checked: () => false,
			onchange: (v) => void calls.push(v),
			disabled: () => disabled
		});
		await sw.press();
		expect(calls).toEqual([]);
		expect(sw.on).toBe(false);
		disabled = false;
		await sw.press();
		expect(calls).toEqual([true]);
	});
});

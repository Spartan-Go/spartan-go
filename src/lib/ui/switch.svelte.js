/**
 * The state of a Switch (components/switch), kept out of the component so it can be tested.
 *
 * A press shows the value the person asked for at once (the knob moves on its spring) and then lets the setting
 * have the last word: `onchange` may refuse (Class reminders when notifications are blocked leaves the setting
 * off), and when it settles the switch follows what the setting says, so a refused change springs back. A press
 * while an earlier one is still settling (the browser's permission prompt is open) does nothing.
 *
 * @param {{ checked: () => boolean, onchange: (value: boolean) => unknown, disabled?: () => boolean }} o
 */
export function createSwitch({ checked, onchange, disabled = () => false }) {
	/** @type {boolean | null} */
	let pending = $state(null);
	return {
		/** What the switch shows: the asked-for value while a change settles, else the setting's own. */
		get on() {
			return pending ?? checked();
		},
		/** Whether a change is still settling. */
		get busy() {
			return pending !== null;
		},
		async press() {
			if (disabled() || pending !== null) return;
			pending = !checked();
			try {
				await onchange(pending);
			} finally {
				pending = null;
			}
		}
	};
}

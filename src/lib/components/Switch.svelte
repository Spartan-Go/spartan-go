<script>
	import { createSwitch } from '#lib/ui/switch.svelte.js';

	/**
	 * The design system's Switch (components/switch): a 52 by 32 pill, <button role="switch" aria-checked>. Space
	 * and Enter toggle it (a button does both). `onchange` gets the value asked for and may refuse it by leaving
	 * the setting as it was; the switch then springs back. The row around it is a <label>, so the whole row is the
	 * touch target.
	 * @type {{ checked: boolean, onchange: (value: boolean) => unknown, labelledby: string, describedby?: string, disabled?: boolean }}
	 */
	let { checked, onchange, labelledby, describedby, disabled = false } = $props();

	const sw = createSwitch({
		checked: () => checked,
		onchange: (v) => onchange(v),
		disabled: () => disabled
	});
</script>

<button
	type="button"
	class="switch"
	role="switch"
	aria-checked={sw.on}
	aria-labelledby={labelledby}
	aria-describedby={describedby}
	{disabled}
	onclick={() => sw.press()}
></button>

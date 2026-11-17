<script>
	import { glyphCells } from '#lib/clock-glyphs.js';
	import { createRoller } from '#lib/clock-roll.js';

	/** @type {{ main: string, tail: string, still?: boolean }} */
	let { main, tail, still = false } = $props();

	// Value in (two strings), glyph cells out. Each cell is its own keyed slot: the same element for the
	// same place, so a minute change touches only the slots whose character changed. The run is hidden from
	// assistive tech: the timer around it carries the name.
	const cells = $derived(glyphCells(main, tail));

	// The change animation (src/lib/clock-roll.js). The text is already final when it plays: it only decorates.
	// It reads the layout just before the DOM changes and plays just after, and a `still` clock (held back while
	// its photo is measured, or the hidden measuring copy) never animates.
	/** @type {HTMLElement | undefined} */
	let run = $state();
	/** @type {ReturnType<typeof createRoller> | null} */
	let roller = null;
	$effect(() => {
		if (!run) return;
		const r = (roller = createRoller(run));
		return () => {
			r.destroy();
			roller = null;
		};
	});
	$effect.pre(() => {
		void cells;
		if (!still) roller?.before();
	});
	$effect(() => {
		roller?.after(cells, still);
	});
</script>

<span class="run" data-run aria-hidden="true" bind:this={run}>
	{#each cells as c (c.key)}<span class="glyph" data-slot data-key={c.key} data-part={c.part}
			><span class="g" data-ch={c.ch}>{c.ch}</span></span
		>{/each}
</span>

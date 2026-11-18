<script>
	import Stage from '#lib/components/Stage.svelte';
	import DayRail from '#lib/components/DayRail.svelte';
	import ComingUp from '#lib/components/ComingUp.svelte';
	import AIPanel from '#lib/components/AIPanel.svelte';
	import { nowParts, todayKey, ymdFromKey } from '#lib/state/clock.svelte.js';
	import { stageModel } from '#lib/schedule/home.js';

	// Re-derives every tick: the countdown, the progress bars, the now-marker.
	const M = $derived(stageModel(nowParts()));
	// A string key, so day-level work (the week, Coming up) re-runs once a day, not every second.
	const dayKey = $derived(todayKey()); // a string: unchanged within a day
	const today = $derived(ymdFromKey(dayKey));
</script>

<svelte:head><title>Spartan Go</title></svelte:head>

<!-- THE STAGE. The left column is deliberately not a card: bare type on the
     page ground, so the schedule card beside it has nothing competing with it.
     The briefing sits under the stage in the same column, so when the day rail
     and Coming up are the taller side the page has no hole under the facts;
     the side column spans both rows. The layout follows the width the PAGE has
     (a container query on .page, src/app.css), not the window: a sidebar takes
     252px of it. Under 800px it is one column, in order. The stage is itself a
     size container, which is what the hero's own composition reads (Stage.svelte). -->
<div class="stage">
	<div class="area-main"><Stage {M} {today} /></div>
	<div class="stage-side">
		<DayRail {M} />
		<ComingUp {today} />
	</div>
	<div class="area-ai"><AIPanel {M} {today} /></div>
</div>

<style>
	/* One column, in reading order. From about 650px the day rail and Coming up
	   sit side by side, so the rail card is not a 700px strip with its rows in the
	   left 200px; below that they stack. */
	.stage {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		grid-template-areas:
			'main'
			'side'
			'ai';
		gap: var(--space-8);
		align-items: start;
	}
	.area-main {
		grid-area: main;
		min-width: 0;
		/* The hero reads the width of ITS column, not the page's: container-name hero. */
		container-type: inline-size;
		container-name: hero;
	}
	.area-ai {
		grid-area: ai;
		min-width: 0;
	}
	.stage-side {
		grid-area: side;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
		gap: var(--space-5);
		align-items: start;
		min-width: 0;
	}
	/* Two columns once the page has room for the stage's 468px, the gap and the side column's 300px: 800px, a width the
	   page container reaches in a 861px window with the sidebar off and in a 1081px one with it on, and that a phone never
	   reaches. The cards in a two-column layout are one gap apart, the same step in both directions (--card-gap). */
	@container page (min-width: 800px) {
		.stage {
			grid-template-columns: minmax(0, 1.35fr) minmax(300px, 0.65fr);
			grid-template-rows: auto 1fr;
			grid-template-areas:
				'main side'
				'ai side';
			gap: var(--card-gap);
		}
		.stage-side {
			display: flex;
			flex-direction: column;
			align-items: stretch;
			gap: var(--card-gap);
		}
	}
</style>

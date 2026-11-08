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
     the side column spans both rows. Below 1080px it is one column, in order. -->
<div class="stage">
	<div class="area-main"><Stage {M} {today} /></div>
	<div class="stage-side">
		<DayRail {M} />
		<ComingUp {today} />
	</div>
	<div class="area-ai"><AIPanel {M} {today} /></div>
</div>

<style>
	.stage {
		display: grid;
		grid-template-columns: minmax(0, 1.35fr) minmax(300px, 0.65fr);
		grid-template-rows: auto 1fr;
		grid-template-areas:
			'main side'
			'ai side';
		gap: var(--space-8);
		align-items: start;
	}
	.area-main {
		grid-area: main;
		min-width: 0;
	}
	.area-ai {
		grid-area: ai;
		min-width: 0;
	}
	.stage-side {
		grid-area: side;
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
		min-width: 0;
	}
	/* One column, in reading order. From about 650px the day rail and Coming up
	   sit side by side, so the rail card is not a 700px strip with its rows in the
	   left 200px; below that they stack. */
	@media (max-width: 1080px) {
		.stage {
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: none;
			grid-template-areas:
				'main'
				'side'
				'ai';
		}
		.stage-side {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
			align-items: start;
		}
	}
</style>

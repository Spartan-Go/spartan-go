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
     page ground, so the schedule card beside it has nothing competing with it. -->
<div class="stage">
	<Stage {M} {today} />
	<div class="stage-side">
		<DayRail {M} />
		<ComingUp {today} />
	</div>
</div>

<!-- THE MOSAIC, below the fold. -->
<div class="mosaic">
	<AIPanel {M} {today} />
</div>

<style>
	.stage {
		min-height: calc(100vh - 300px);
		min-height: calc(100svh - 300px);
		display: grid;
		grid-template-columns: minmax(0, 1.35fr) minmax(300px, 0.65fr);
		gap: var(--space-8);
		align-items: start;
	}
	@media (max-width: 1080px) {
		.stage {
			grid-template-columns: 1fr;
			min-height: 0;
			gap: var(--space-6);
		}
	}
	.stage-side {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		min-width: 0;
	}
	.mosaic {
		display: grid;
		grid-template-columns: repeat(12, 1fr);
		gap: var(--space-3);
		margin-top: var(--space-10);
	}
	.mosaic > :global(*) {
		grid-column: 1/-1;
	}
</style>

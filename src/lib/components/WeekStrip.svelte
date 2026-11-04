<script>
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { weekStrip } from '#lib/schedule/home.js';
	import { cellLabel, typeColor } from '#lib/schedule/engine.js';
	import { ui } from '#lib/state/ui.svelte.js';

	/** @type {{ today: {y:number,m:number,d:number} }} */
	let { today } = $props();
	const w = $derived(weekStrip(today));

	/** Open the calendar ON that day's month, with it selected (fixes BUG-CAL-04). @param {{y:number,m:number,d:number}} day */
	function open(day) {
		ui.calSelected = { y: day.y, m: day.m, d: day.d };
		ui.calOffset = (day.y - today.y) * 12 + (day.m - today.m);
		goto(resolve('/calendar'));
	}
</script>

<div class="stage-week">
	<div class="stage-week-head">
		<span class="eyebrow">This week</span><span class="rail-sub">{w.hint}</span>
	</div>
	<div class="wk-strip">
		{#each w.days as x (x.d)}
			<button class="wk-cell" class:today={x.today} class:off={x.off} onclick={() => open(x)}>
				<span class="d"
					>{x.letter}<b>{x.d}</b>{#if x.evs}<span class="dot"></span>{/if}</span
				>
				<span class="bar" style:background={x.off ? null : typeColor(x.t)}></span>
				<span class="t">{x.odd || x.off ? cellLabel(x.t) : ''}</span>
			</button>
		{/each}
	</div>
</div>

<style>
	/* A hairline of colour per day, and a word ONLY when that weekday is running
	   something other than its usual schedule. */
	.stage-week {
		padding-top: var(--space-4);
		border-top: 0.5px solid var(--border);
	}
	.stage-week-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
		margin-bottom: var(--space-3);
	}
	.wk-strip {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: var(--space-3);
	}
	/* Chrome UA-styles buttons with align-items:center, which collapses the bar. */
	.wk-cell {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: 7px;
		min-width: 0;
		padding: 0;
		border: 0;
		background: none;
		font: inherit;
		color: inherit;
		text-align: left;
		cursor: pointer;
	}
	.wk-cell .d {
		font-size: var(--font-size-xs);
		font-weight: var(--fw-caps);
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--text-3);
		white-space: nowrap;
	}
	.wk-cell .d b {
		color: var(--text-2);
		font-weight: var(--fw-title);
		margin-left: 4px;
	}
	.wk-cell .bar {
		height: 4px;
		border-radius: var(--radius-pill);
		background: var(--ring-track);
	}
	.wk-cell .t {
		font-size: var(--font-size-2xs);
		font-weight: var(--fw-tap);
		color: var(--text-2);
		min-height: 14px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.wk-cell .dot {
		display: inline-block;
		width: 4px;
		height: 4px;
		border-radius: 50%;
		background: var(--text-3);
		margin-left: 5px;
		vertical-align: middle;
	}
	.wk-cell.today .d,
	.wk-cell.today .d b {
		color: var(--accent);
	}
	.wk-cell.today .bar {
		height: 6px;
	}
	.wk-cell.off {
		opacity: 0.45;
	}
	.wk-cell:hover .t {
		color: var(--text);
	}
</style>

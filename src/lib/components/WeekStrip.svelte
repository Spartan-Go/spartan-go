<script>
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { weekStrip } from '#lib/schedule/home.js';
	import { cellLabel, typeColor } from '#lib/schedule/engine.js';
	import { dayLabel } from '#lib/schedule/daylabel.js';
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
			<!-- The visible "M16" and the bar say little to a screen reader: the name is the whole day, as the calendar's
			     cells are named, and today is marked aria-current (foundations/accessibility: no meaning rests on colour). -->
			<button
				class="wk-cell"
				class:today={x.today}
				class:off={x.off}
				aria-current={x.today ? 'date' : undefined}
				aria-label={dayLabel(x)}
				onclick={() => open(x)}
			>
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
		padding-top: var(--space-5);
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
		gap: var(--space-2);
		min-width: 0;
		padding: 0;
		border: 0;
		border-radius: var(--radius-xs);
		background: none;
		font-size: inherit;
		line-height: inherit;
		color: inherit;
		text-align: left;
		cursor: pointer;
		transition: transform 0.12s var(--ease);
	}
	/* The press (foundations/motion: transform: scale(0.97), 0.12s). The global reduced-motion block releases it. */
	.wk-cell:active {
		transform: scale(0.97);
	}
	.wk-cell .d {
		font-family: var(--font-numeric);
		font-size: var(--font-size-sm);
		font-weight: var(--fw-caps);
		line-height: var(
			--leading-normal
		); /* the uppercase label role: 1.3 (the button would hand it the body's 1.65) */
		letter-spacing: var(--tracking-wide);
		text-transform: uppercase;
		color: var(--text-secondary);
		white-space: nowrap;
	}
	.wk-cell .d b {
		color: var(--text-secondary);
		margin-left: var(--space-1);
	}
	.wk-cell .bar {
		height: 4px;
		border-radius: var(--radius-pill);
		background: var(--ring-track);
	}
	.wk-cell .t {
		font-family: var(--font-numeric);
		font-variant-numeric: tabular-nums;
		font-size: var(--type-fine);
		font-weight: var(--fw-tap);
		line-height: var(--leading-normal);
		color: var(--text-secondary);
		min-height: calc(var(--type-fine) * var(--leading-normal));
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	/* With a wallpaper the hero is a padded glass card, so the five columns are narrower: a label such
	   as "No school" wraps to a second line there instead of being cut to "No sch…". */
	:global(.glass) .wk-cell .t {
		white-space: normal;
		overflow: visible;
		text-overflow: clip;
	}
	/* ... but a single long word cannot wrap, and "Minimum" is wider in Quicksand than in the face the five equal columns were
	   drawn for (56px against a 52px column at 390, 49px at 375): it ran out of its bar into the card's padding. On the
	   glass card a column is now never narrower than its widest word, and the others share what is left, so the bars are equal
	   on every ordinary day and only the week with a long label has one longer bar. From 360px up the five widest words
	   always fit; below it the card has no room to give, and the word keeps the (small) overflow it always had. */
	@media (min-width: 360px) {
		:global(.glass) .wk-strip {
			grid-template-columns: repeat(5, minmax(min-content, 1fr));
		}
	}
	/* Narrower than that, the equal columns stay and a word wider than its column breaks at a hyphen (and, where the
	   browser has no dictionary, at the column's edge), so it stays inside its bar. */
	@media (max-width: 359px) {
		:global(.glass) .wk-cell .t {
			hyphens: auto;
			overflow-wrap: break-word;
		}
	}
	.wk-cell .dot {
		display: inline-block;
		width: 4px;
		height: 4px;
		border-radius: var(--radius-pill);
		background: var(--text-tertiary);
		margin-left: var(--space-1);
		vertical-align: middle;
	}
	.wk-cell.today .d,
	.wk-cell.today .d b {
		color: var(--accent-text);
	}
	.wk-cell.today .bar {
		height: 6px;
	}
	/* A day off is told by its grey bar and its label; its text keeps 4.5:1. */
	.wk-cell.off .bar {
		opacity: 0.45;
	}
	/* Hover moves the day's own label from secondary to primary ink (README Interaction), as the schedule word already
	   did: on a usual day that word is empty, so the letter and number are what answers the pointer. Today keeps its accent. */
	.wk-cell:hover .t,
	.wk-cell:not(.today):hover .d,
	.wk-cell:not(.today):hover .d b {
		color: var(--text-primary);
	}
	/* And the day itself answers a mouse the way every row does (the system's hover fill, as the navigation's rows and
	   the Calendar's cells and events): a plate behind the cell, drawn as a shadow that reaches a step past it, so the cell
	   takes no room and the five columns keep lining up with the day bar. On a usual weekday the cell has no word, so
	   without this the letter was the only thing that changed. Nothing on touch. */
	@media (hover: hover) {
		.wk-cell:hover {
			background: var(--nav-hover);
		}
		/* Not while it has the keyboard ring, which is a shadow as well and must stay. */
		.wk-cell:hover:not(:focus-visible) {
			box-shadow: 0 0 0 var(--space-1) var(--nav-hover);
		}
	}
</style>

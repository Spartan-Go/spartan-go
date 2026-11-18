<script>
	import {
		fmtTime,
		nameOf,
		roomLine,
		segColor,
		typeLabel,
		typeColor,
		longDateLine
	} from '#lib/schedule/engine.js';

	/** @type {{ M: import('#lib/schedule/home.js').StageModel }} */
	let { M } = $props();

	const live = $derived(M.real.length > 0);
	const src = $derived(
		live
			? { real: M.real, end: M.dayEnd }
			: M.next
				? { real: M.next.real, end: M.next.dayEnd }
				: null
	);
	const title = $derived(
		live ? 'Today' : M.next ? longDateLine(M.next.y, M.next.m, M.next.d) : 'Today'
	);
</script>

<div class="surface card day-rail">
	<div class="rail-head">
		<div class="eyebrow">{title}</div>
		{#if src}<div class="rail-sub">
				{src.real.length} periods &middot; out {fmtTime(src.end)}
			</div>{/if}
	</div>
	{#if !src}
		<div class="faint">No classes scheduled.</div>
	{:else}
		{#if !live && M.next}
			<div class="rail-note">
				<span class="swatch" style:background={typeColor(M.next.type)}></span>{typeLabel(
					M.next.type
				)} schedule
			</div>
		{/if}
		{#each src.real as x (x.key)}
			{@const isNow = live && M.nowMin >= x.start && M.nowMin < x.end}
			{@const done = live && M.nowMin >= x.end}
			{@const room = roomLine(x)}
			<div class="rail-row" class:now={isNow} class:done>
				<div class="t">{fmtTime(x.start)}</div>
				<div class="spine" style:background={segColor(x)}></div>
				<div>
					<div class="n">{nameOf(x)}</div>
					{#if room}<div class="r">{room}</div>{/if}
					{#if isNow}
						<div class="rail-prog">
							<i
								style:width="{Math.min(
									100,
									Math.max(0, ((M.nowMin - x.start) / (x.end - x.start)) * 100)
								)}%"
								style:background={segColor(x)}
							></i>
						</div>
					{/if}
				</div>
			</div>
		{/each}
	{/if}
</div>

<style>
	/* Panel: radius 20 (from .surface) with 24 padding. The card grows with its
	   rows and the page scrolls once; the title is never scrolled out of view. */
	.rail-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
		margin-bottom: var(--space-3);
	}
	.rail-row {
		display: grid;
		/* The name column is minmax(0, 1fr), not 1fr: a column's least width is its longest word's, and a period named
		   by the student as one long word pushed the row past the card (docW 1312 in a 1280px window). */
		grid-template-columns: 62px 3px minmax(0, 1fr);
		gap: var(--space-3);
		padding: var(--space-2) 0;
		align-items: stretch;
	}
	.rail-row .t {
		font-family: var(--font-numeric);
		font-size: var(--type-fine);
		font-weight: var(--fw-small);
		line-height: var(--leading-fine);
		color: var(--text-secondary);
		font-variant-numeric: tabular-nums;
		padding-top: 2px;
		white-space: nowrap;
	}
	.rail-row .spine {
		border-radius: var(--radius-pill);
	}
	.rail-row .n,
	.rail-row .r {
		overflow-wrap: anywhere;
	}
	.rail-row .n {
		font-size: var(--type-body);
		font-weight: var(--fw-tap);
		line-height: var(--leading-normal);
	}
	.rail-row .r {
		font-size: var(--type-fine);
		font-weight: var(--fw-small);
		color: var(--text-secondary);
	}
	/* Done periods step back in colour, not opacity, so their text keeps 4.5:1. */
	.rail-row.done .n {
		color: var(--text-secondary);
	}
	.rail-row.done .spine {
		opacity: 0.38;
	}
	/* The highlight reaches OUT into the card padding, so the time and spine
	   columns stay on the same x as every other row. */
	.rail-row.now {
		background: var(--fill);
		border-radius: var(--radius-xs);
		margin-inline: calc(-1 * var(--space-2));
		padding-inline: var(--space-2);
	}
	/* Grey on the highlight fill falls under 4.5:1 in both themes (4.44 light,
	   4.22 dark), so the time and room on the current row take full ink. */
	.rail-row.now .t,
	.rail-row.now .r {
		color: var(--text-primary);
	}
	/* Shown only when the card is previewing a future day, never for "today". */
	.rail-note {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-size: var(--type-fine);
		font-weight: var(--fw-tap);
		color: var(--text-secondary);
		padding: 0 0 var(--space-3);
		margin-bottom: var(--space-2);
		border-bottom: 0.5px solid var(--border);
	}
	/* Same <i> every tick, so the width eases instead of jumping. */
	.rail-prog {
		height: 6px;
		border-radius: var(--radius-pill);
		background: var(--ring-track);
		margin-top: var(--space-2);
		overflow: hidden;
	}
	.rail-prog > i {
		display: block;
		height: 100%;
		border-radius: var(--radius-pill);
		transition: width 1s linear;
	}
</style>

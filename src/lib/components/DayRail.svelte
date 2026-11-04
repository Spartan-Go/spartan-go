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
	const curKey = $derived(live && M.cur && !M.cur.passing ? M.cur.key : null);

	/** @type {HTMLDivElement | undefined} */
	let box = $state();

	// Keep the current period in view — by scrolling THIS card only. The old
	// scrollIntoView also scrolled the page, so on a phone it yanked you to the
	// rail every time a period changed (BUG-HOME-10). Runs on period change, not per tick.
	$effect(() => {
		if (!curKey || !box) return;
		const row = box.querySelector('.rail-row.now');
		if (row instanceof HTMLElement)
			box.scrollTop = row.offsetTop - box.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2;
	});
</script>

<div class="surface day-rail" bind:this={box}>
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
	.day-rail {
		border-radius: var(--radius-xl);
		padding: var(--space-5);
		box-shadow: none;
		max-height: calc(100svh - 430px);
		min-height: 220px;
		overflow-y: auto;
		overscroll-behavior: contain;
		scroll-behavior: smooth;
	}
	@media (max-width: 1080px) {
		.day-rail {
			max-height: none;
		}
	}
	.rail-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: var(--space-3);
	}
	.rail-row {
		display: grid;
		grid-template-columns: 52px 3px 1fr;
		gap: var(--space-3);
		padding: var(--space-2) 0;
		align-items: stretch;
	}
	.rail-row .t {
		font-size: var(--font-size-xs);
		color: var(--text-3);
		font-variant-numeric: tabular-nums;
		padding-top: 2px;
	}
	.rail-row .spine {
		border-radius: 2px;
	}
	.rail-row .n {
		font-size: var(--font-size-md);
		font-weight: var(--fw-tap);
		line-height: 1.3;
	}
	.rail-row .r {
		font-size: var(--font-size-xs);
		color: var(--text-3);
		margin-top: 1px;
	}
	.rail-row.done {
		opacity: 0.38;
	}
	.rail-row.now {
		background: var(--fill);
		border-radius: var(--radius-sm);
		padding: var(--space-2) var(--space-2);
	}
	/* Shown only when the card is previewing a future day, never for "today". */
	.rail-note {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: var(--font-size-sm);
		font-weight: var(--fw-tap);
		color: var(--text-2);
		padding: 0 0 var(--space-3);
		margin-bottom: var(--space-2);
		border-bottom: 0.5px solid var(--border);
	}
	/* Same <i> every tick now, so the width eases instead of jumping. */
	.rail-prog {
		height: 6px;
		border-radius: 6px;
		background: var(--ring-track);
		margin-top: 6px;
		overflow: hidden;
	}
	.rail-prog > i {
		display: block;
		height: 100%;
		border-radius: 4px;
		transition: width 1s linear;
	}
</style>

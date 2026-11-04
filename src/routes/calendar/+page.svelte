<script>
	import Icon from '#lib/components/Icon.svelte';
	import { todayKey, ymdFromKey } from '#lib/state/clock.svelte.js';
	import { monthAt, monthGrid, dayDetail } from '#lib/schedule/calendar.js';
	import { eventsInMonth, fmtTime, nameOf, segColor } from '#lib/schedule/engine.js';
	import { fmtDate } from '#lib/schedule/time.js';
	import { live, syncCalendar } from '#lib/state/live.svelte.js';
	import { settings } from '#lib/state/settings.svelte.js';
	import { ui, openEvent } from '#lib/state/ui.svelte.js';

	const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

	const dayKey = $derived(todayKey()); // a string: unchanged within a day
	const today = $derived(ymdFromKey(dayKey));
	const month = $derived(monthAt(today, ui.calOffset));
	// Reactive: a live sync or a settings change redraws the grid AND the detail
	// card together, which the old app didn't (BUG-CAL-02).
	const grid = $derived(monthGrid(today, month.year, month.month0));
	const events = $derived(eventsInMonth(month.year, month.month0));
	const selected = $derived(ui.calSelected ?? (ui.calOffset === 0 ? today : null));
	const detail = $derived(selected ? dayDetail(selected.y, selected.m, selected.d) : null);
	const isSel = (/** @type {number} */ d) =>
		!!selected && selected.y === month.year && selected.m === month.month0 + 1 && selected.d === d;

	/** @param {number} delta */
	function shift(delta) {
		ui.calOffset += delta;
		ui.calSelected = null;
	}
	function goToday() {
		ui.calOffset = 0;
		ui.calSelected = null;
	}

	let updateLabel = $state('Update');
	/** @type {ReturnType<typeof setTimeout> | undefined} */ let revert;
	async function refresh() {
		clearTimeout(revert);
		updateLabel = 'Updating…';
		const ok = await syncCalendar(settings.grade);
		updateLabel = ok ? 'Updated' : "Couldn't reach the school calendar";
		revert = setTimeout(() => (updateLabel = 'Update'), 2800);
	}
</script>

<svelte:head><title>Calendar · Spartan Go</title></svelte:head>

<div class="cal-wrap">
	<div class="surface card cal-main">
		<div class="cal-head">
			<button class="icon-btn" aria-label="Previous month" onclick={() => shift(-1)}
				><Icon name="left" /></button
			>
			<div class="m">{grid.title}</div>
			<button class="cal-today-btn" onclick={goToday}>Today</button>
			<button class="icon-btn" aria-label="Next month" onclick={() => shift(1)}
				><Icon name="right" /></button
			>
		</div>

		<div class="cal-stats">
			<span class="cal-stat"
				><b>{grid.stats.school}</b> {grid.stats.school === 1 ? 'school day' : 'school days'}</span
			>
			{#if grid.stats.irregular}<span class="cal-stat"
					><i style:background="var(--blk-6)"></i><b>{grid.stats.irregular}</b> off the usual schedule</span
				>{/if}
			{#if grid.stats.early}<span class="cal-stat"
					><i style:background="var(--blk-4)"></i><b>{grid.stats.early}</b> out early</span
				>{/if}
			{#if grid.stats.off}<span class="cal-stat"
					><i style:background="var(--blk-none)"></i><b>{grid.stats.off}</b> no school</span
				>{/if}
			{#if grid.stats.events}<span class="cal-stat"
					><i style:background="var(--warning)"></i><b>{grid.stats.events}</b>
					{grid.stats.events === 1 ? 'event' : 'events'}</span
				>{/if}
		</div>

		<div class="dow">
			{#each DOW as d (d)}<span>{d}</span>{/each}
		</div>
		<div class="grid">
			{#each { length: grid.lead }, i (i)}<div class="cell empty"></div>{/each}
			{#each grid.cells as c (c.key)}
				<!-- A real button, so every day is keyboard-reachable (part of BUG-CAL-16). -->
				<button
					class="cell"
					class:today={c.today}
					class:sel={isSel(c.d)}
					class:weekend={c.weekend}
					class:quiet={c.quiet}
					aria-label={fmtDate(month.year, month.month0 + 1, c.d, {
						weekday: 'long',
						month: 'long',
						day: 'numeric'
					})}
					onclick={() => (ui.calSelected = { y: month.year, m: month.month0 + 1, d: c.d })}
				>
					{#if c.spine}<span class="spine" style:background={c.spine}></span>{/if}
					<span class="dnum">{c.d}</span>
					{#if c.events}<span class="evcount">{c.events}</span>{/if}
					{#if c.label}<span class="clabel">{c.label}</span>{/if}
				</button>
			{/each}
		</div>

		{#if grid.legend.length}
			<div class="legend">
				{#each grid.legend as l (l.type)}<span class="chip"
						><i style:background={l.color}></i>{l.label}</span
					>{/each}
			</div>
		{/if}

		<div class="cal-foot">
			{#if live.ok}<span class="cal-status"
					><span class="led"></span>Live — synced from the school calendar</span
				>{/if}
			<button class="mini-btn" disabled={live.syncing} onclick={refresh}>{updateLabel}</button>
		</div>
	</div>

	<div class="cal-side">
		<div class="surface card cal-detail">
			{#if !detail}
				<div class="faint">Tap any day to see its schedule and events.</div>
			{:else}
				<div class="dd-head">
					<span class="dd-dow">{detail.dow}</span><span class="dd-day">{detail.day}</span>
				</div>
				<span class="sched-pill"
					><span class="swatch" style:background={detail.color}></span>{detail.pill}</span
				>
				{#if detail.real.length}
					{@const span = detail.end - detail.start || 1}
					<div class="dd-rail">
						{#each detail.bar as p, i (i)}<i
								style:flex-basis="{((p.end - p.start) / span) * 100}%"
								style:background={segColor(p)}
							></i>{/each}
					</div>
					<div class="dd-ends">
						<span>{fmtTime(detail.start)}</span><span>{fmtTime(detail.end)}</span>
					</div>
				{/if}
				{#if detail.events.length}
					<ul class="dd-events">
						{#each detail.events as ev, i (i)}
							<li>
								<button
									class="linklike"
									onclick={() => openEvent({ ...ev, y: detail.y, m: detail.m, d: detail.d })}
									>{ev.t}</button
								>
							</li>
						{/each}
					</ul>
				{/if}
				{#if detail.real.length}
					<div class="dd-mini">
						{#each detail.real as p (p.key)}
							<div class="row">
								<span class="sp" style:background={segColor(p)}></span><b>{nameOf(p)}</b><span
									>{fmtTime(p.start)} &ndash; {fmtTime(p.end)}</span
								>
							</div>
						{/each}
					</div>
				{/if}
			{/if}
		</div>

		<div class="surface card">
			<div class="list-head"><div class="eyebrow">Events in {grid.monthName}</div></div>
			{#if !events.length}
				<div class="faint" style:padding="6px 2px">No events listed this month.</div>
			{:else}
				{#each events as e, i (i)}
					<button class="ev-row" onclick={() => openEvent({ ...e.ev, y: e.y, m: e.m, d: e.d })}>
						<span class="ev-date"
							>{fmtDate(e.y, e.m, e.d, { weekday: 'short', day: 'numeric' })}</span
						>
						<span class="ev-name">{e.ev.t}</span>
					</button>
				{/each}
			{/if}
		</div>
	</div>
</div>

<style>
	.cal-wrap {
		display: grid;
		gap: var(--space-3);
		grid-template-columns: 1.75fr 1fr;
		align-items: start;
	}
	.cal-side {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		min-width: 0;
	}
	@media (max-width: 820px) {
		.cal-wrap {
			grid-template-columns: 1fr;
		}
	}
	.cal-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 16px;
	}
	.cal-head .m {
		font-size: var(--font-size-lg);
		font-weight: var(--fw-title);
		letter-spacing: -0.02em;
		text-align: center;
		flex: 1;
	}
	.cal-today-btn {
		appearance: none;
		border: 0.5px solid var(--border-strong);
		background: var(--ctrl-bg);
		color: var(--text-2);
		font-family: inherit;
		font-weight: var(--fw-tap);
		font-size: var(--font-size-xs);
		padding: 6px 12px;
		border-radius: var(--radius-pill);
		cursor: pointer;
		margin-right: 8px;
		transition:
			background var(--t-fast),
			color var(--t-fast);
	}
	.cal-today-btn:hover {
		background: var(--ctrl-bg-hover);
		color: var(--text);
	}
	/* Month-at-a-glance counters, all computed locally — no network, always right. */
	.cal-stats {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin: 0 0 var(--space-4);
	}
	.cal-stat {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		font-size: var(--font-size-xs);
		font-weight: var(--fw-tap);
		color: var(--text-2);
		padding: 5px 11px;
		border-radius: var(--radius-pill);
		background: var(--fill-soft);
		border: 0.5px solid var(--border);
	}
	.cal-stat b {
		color: var(--text);
		font-weight: var(--fw-title);
		font-variant-numeric: tabular-nums;
	}
	.cal-stat i {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		flex: 0 0 auto;
	}
	.dow {
		display: grid;
		grid-template-columns: repeat(7, 1fr);
		gap: 6px;
		margin-bottom: 8px;
	}
	.dow span {
		text-align: center;
		font-size: var(--font-size-2xs);
		font-weight: var(--fw-caps);
		color: var(--text-3);
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(7, 1fr);
		gap: 5px;
	}
	/* Cells are plain fills inside a solid card; colour carries the type, the ring carries today. */
	.cell {
		aspect-ratio: 1/0.92;
		border-radius: var(--radius-sm);
		border: 0.5px solid var(--border);
		background: var(--fill-soft);
		padding: 8px 8px 7px 14px;
		cursor: pointer;
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: 3px;
		overflow: hidden;
		font: inherit;
		color: inherit;
		text-align: left;
		transition:
			transform var(--t-fast),
			background var(--t-fast),
			box-shadow var(--t-fast);
	}
	/* A 3px spine reads as a vertical pattern down the month. */
	.spine {
		position: absolute;
		left: 5px;
		top: 7px;
		bottom: 7px;
		width: 3px;
		border-radius: 2px;
	}
	.cell.quiet .spine {
		opacity: 0.4;
	}
	.cell:hover {
		transform: translateY(-2px);
		background: var(--fill);
		box-shadow: var(--shadow-standard);
	}
	.cell.empty {
		background: transparent;
		border-color: transparent;
		cursor: default;
	}
	.cell.empty:hover {
		transform: none;
		box-shadow: none;
		background: transparent;
	}
	.cell.weekend {
		opacity: 0.42;
	}
	.dnum {
		font-size: var(--font-size-md);
		font-weight: var(--fw-title);
		line-height: 1;
		letter-spacing: -0.01em;
	}
	.cell.today {
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	.cell.today .dnum {
		color: var(--accent);
	}
	.cell.sel {
		box-shadow:
			inset 0 0 0 2px var(--text-3),
			var(--shadow-standard);
	}
	.cell.today.sel {
		box-shadow:
			inset 0 0 0 2px var(--accent),
			var(--shadow-standard);
	}
	/* The word only appears on days that are NOT what that weekday usually is. */
	.clabel {
		margin-top: auto;
		font-size: var(--font-size-3xs);
		font-weight: var(--fw-title);
		line-height: 1.15;
		color: var(--text-2);
		letter-spacing: -0.01em;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.cell.quiet .clabel {
		color: var(--text-3);
	}
	.evcount {
		position: absolute;
		top: 7px;
		right: 7px;
		min-width: 16px;
		height: 16px;
		padding: 0 4px;
		border-radius: var(--radius-pill);
		background: var(--accent);
		color: var(--on-accent);
		font-size: var(--font-size-3xs);
		font-weight: var(--fw-title);
		display: grid;
		place-items: center;
		line-height: 1;
	}
	@media (max-width: 520px) {
		.cell {
			padding: 6px 5px 5px 12px;
		}
		.dnum {
			font-size: var(--font-size-sm);
		}
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		justify-content: center;
		margin-top: var(--space-4);
		padding-top: var(--space-4);
		border-top: 0.5px solid var(--border);
	}
	.legend .chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: var(--font-size-xs);
		font-weight: var(--fw-tap);
		color: var(--text-2);
		background: var(--fill-soft);
		border: 0.5px solid var(--border);
		border-radius: var(--radius-pill);
		padding: 4px 10px;
	}
	.legend .chip i {
		width: 8px;
		height: 8px;
		border-radius: 50%;
	}
	.cal-foot {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-top: 12px;
		flex-wrap: wrap;
	}
	.cal-foot .mini-btn {
		padding: 6px 14px;
		font-size: var(--font-size-xs);
	}
	.cal-status {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: var(--font-size-xs);
		font-weight: var(--fw-tap);
		color: var(--text-2);
		padding: 4px 10px;
		border-radius: var(--radius-pill);
		background: var(--fill-soft);
		border: 0.5px solid var(--border);
	}
	.led {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--success);
		box-shadow: 0 0 7px var(--success);
	}
	.cal-detail {
		min-height: 0;
	}
	.dd-head {
		display: flex;
		align-items: baseline;
		gap: 9px;
		flex-wrap: wrap;
		margin-bottom: 10px;
	}
	.dd-dow {
		font-size: var(--font-size-2xs);
		font-weight: var(--fw-caps);
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--text-3);
	}
	.dd-day {
		font-size: var(--font-size-2xl);
		font-weight: var(--fw-title);
		letter-spacing: -0.025em;
		line-height: 1;
	}
	.sched-pill {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: var(--font-size-sm);
		font-weight: var(--fw-tap);
		padding: 8px 12px;
		border-radius: var(--radius-pill);
		background: var(--fill-soft);
		border: 0.5px solid var(--border);
	}
	.dd-rail {
		position: relative;
		display: flex;
		gap: 2px;
		height: 16px;
		border-radius: var(--radius-pill);
		background: var(--ring-track);
		margin-top: var(--space-4);
	}
	.dd-rail i {
		height: 100%;
		border-radius: 3px;
		min-width: 3px;
		display: block;
	}
	.dd-rail i:first-child {
		border-top-left-radius: var(--radius-pill);
		border-bottom-left-radius: var(--radius-pill);
	}
	.dd-rail i:last-child {
		border-top-right-radius: var(--radius-pill);
		border-bottom-right-radius: var(--radius-pill);
	}
	.dd-ends {
		display: flex;
		justify-content: space-between;
		font-size: var(--font-size-xs);
		color: var(--text-3);
		font-variant-numeric: tabular-nums;
		margin-top: 6px;
	}
	.dd-events {
		margin: 12px 0 0;
		padding: 0;
		list-style: none;
	}
	.dd-events li {
		display: flex;
		gap: 8px;
		align-items: flex-start;
		font-size: var(--font-size-md);
		padding: 8px 0;
		border-top: 0.5px solid var(--border);
	}
	.dd-events li:before {
		content: '';
		flex: 0 0 auto;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--warning);
		margin-top: 8px;
	}
	.linklike {
		all: unset;
		cursor: pointer;
		border-radius: var(--radius-xs);
		transition: color var(--t-fast);
	}
	.linklike:hover {
		color: var(--accent);
	}
	.linklike:focus-visible {
		box-shadow: var(--focus-ring);
	}
	.dd-mini {
		margin-top: 16px;
	}
	.dd-mini .row {
		display: grid;
		grid-template-columns: 3px 1fr auto;
		gap: 10px;
		align-items: center;
		font-size: var(--font-size-sm);
		padding: 7px 0;
		color: var(--text-2);
		border-top: 0.5px solid var(--border);
	}
	.dd-mini .row .sp {
		align-self: stretch;
		border-radius: 2px;
		min-height: 15px;
	}
	.dd-mini .row b {
		color: var(--text);
		font-weight: var(--fw-tap);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.dd-mini .row span {
		font-variant-numeric: tabular-nums;
	}
	.ev-row {
		display: grid;
		grid-template-columns: 96px 1fr;
		gap: 12px;
		align-items: baseline;
		padding: 12px 2px;
		width: 100%;
		border: 0;
		border-top: 0.5px solid var(--border);
		background: none;
		font: inherit;
		color: inherit;
		text-align: left;
		cursor: pointer;
		border-radius: var(--radius-xs);
		transition: background var(--t-fast);
	}
	.ev-row:first-of-type {
		border-top: none;
	}
	.ev-row:hover {
		background: var(--fill-soft);
	}
	.ev-date {
		font-size: var(--font-size-xs);
		font-weight: var(--fw-title);
		color: var(--text-2);
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	.ev-name {
		font-size: var(--font-size-md);
		font-weight: var(--fw-tap);
	}
</style>

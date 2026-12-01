<script>
	import Icon from '#lib/components/Icon.svelte';
	import { todayKey, ymdFromKey } from '#lib/state/clock.svelte.js';
	import { monthAt, monthGrid, dayDetail } from '#lib/schedule/calendar.js';
	import { eventsInMonth, fmtTime, nameOf, segColor } from '#lib/schedule/engine.js';
	import { fmtDate } from '#lib/schedule/time.js';
	import { live, syncCalendar } from '#lib/state/live.svelte.js';
	import { settings } from '#lib/state/settings.svelte.js';
	import { ui, openEvent } from '#lib/state/ui.svelte.js';
	import { ICON_SM, ICON_TOOLBAR } from '#lib/ui/icons.js';
	import { showToast } from '#lib/ui/toast.svelte.js';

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
	// How many week rows the month has (4 to 6): the cell height on a desktop is the window's height shared out over them.
	const weekRows = $derived(Math.ceil((grid.lead + grid.cells.length) / 7));
	// A mouse picks a day, a finger taps one.
	const picks =
		typeof matchMedia !== 'undefined' && matchMedia('(pointer: fine)').matches ? 'Select' : 'Tap';
	const isSel = (/** @type {number} */ d) =>
		!!selected && selected.y === month.year && selected.m === month.month0 + 1 && selected.d === d;

	// A busy month lists 50 events. Show the first few and let the student ask for
	// the rest, so the side column ends near the month card instead of 2,500px below.
	const EVENTS_SHOWN = 8;
	let showAll = $state(false);
	const shownEvents = $derived(showAll ? events : events.slice(0, EVENTS_SHOWN));

	/** @param {number} delta */
	function shift(delta) {
		ui.calOffset += delta;
		ui.calSelected = null;
		showAll = false;
	}
	function goToday() {
		ui.calOffset = 0;
		ui.calSelected = null;
		showAll = false;
	}

	/** @type {HTMLDivElement | undefined} */
	let detailCard = $state();
	/** @type {HTMLDivElement | undefined} */
	let calWrap = $state();
	/**
	 * Select a day. On a single-column layout the detail card sits below the
	 * grid, so bring it into view (clear of the Ask pill) or the tap seems to do nothing. Whether the layout is one
	 * column is read from the layout itself: it switches on the width the page has (a container query), which is not
	 * the window's width when a sidebar is on.
	 * @param {number} d
	 */
	function pick(d) {
		ui.calSelected = { y: month.year, m: month.month0 + 1, d };
		if (!calWrap || getComputedStyle(calWrap).gridTemplateColumns.split(' ').length > 1) return;
		const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
		requestAnimationFrame(() =>
			detailCard?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' })
		);
	}

	// The button shows progress while it runs (that is state); the result is a toast.
	let updating = $state(false);
	async function refresh() {
		updating = true;
		const ok = await syncCalendar(settings.grade);
		updating = false;
		if (ok) showToast('Calendar updated', { icon: 'check' });
		else showToast("Couldn't reach the school calendar. Try again.", { icon: 'warn', alert: true });
	}
</script>

<svelte:head><title>Calendar · Spartan Go</title></svelte:head>

<div class="cal-wrap" bind:this={calWrap}>
	<div class="surface card cal-main">
		<div class="cal-head">
			<button
				class="btn btn--icon"
				data-glass-interact
				aria-label="Previous month"
				title="Previous month"
				onclick={() => shift(-1)}><Icon name="left" size={ICON_TOOLBAR} /></button
			>
			<h1 class="m">{grid.title}</h1>
			<!-- Today and Next are one group, so that on a desktop the month's name can sit on the middle of the grid
			     (Previous on one side, this group on the other, the same width of room each). On a phone the group is
			     not a box (display: contents), and the header is the row it was. Tab order: Previous, Today, Next. -->
			<div class="cal-head-end">
				<button class="btn btn--compact cal-today-btn" data-glass-interact onclick={goToday}
					><span>Today</span></button
				>
				<button
					class="btn btn--icon"
					data-glass-interact
					aria-label="Next month"
					title="Next month"
					onclick={() => shift(1)}><Icon name="right" size={ICON_TOOLBAR} /></button
				>
			</div>
		</div>

		<div class="cal-stats">
			<span class="chip cal-stat"
				><b>{grid.stats.school}</b> {grid.stats.school === 1 ? 'school day' : 'school days'}</span
			>
			{#if grid.stats.irregular}<span class="chip cal-stat"
					><i style:background="var(--blk-6)"></i><b>{grid.stats.irregular}</b> off the usual schedule</span
				>{/if}
			{#if grid.stats.early}<span class="chip cal-stat"
					><i style:background="var(--blk-4)"></i><b>{grid.stats.early}</b> out early</span
				>{/if}
			{#if grid.stats.off}<span class="chip cal-stat"
					><i style:background="var(--blk-none)"></i><b>{grid.stats.off}</b> no school</span
				>{/if}
			{#if grid.stats.events}<span class="chip cal-stat"
					><i style:background="var(--warning)"></i><b>{grid.stats.events}</b>
					{grid.stats.events === 1 ? 'event' : 'events'}</span
				>{/if}
		</div>

		<div class="dow">
			{#each DOW as d (d)}<span>{d}</span>{/each}
		</div>
		<div class="grid" style:--cal-rows={weekRows}>
			{#each { length: grid.lead }, i (i)}<div class="cell empty"></div>{/each}
			{#each grid.cells as c (c.key)}
				<!-- A real button, so every day is keyboard-reachable (part of BUG-CAL-16). -->
				<button
					class="cell"
					class:today={c.today}
					class:sel={isSel(c.d)}
					class:weekend={c.weekend}
					class:quiet={c.quiet}
					aria-current={c.today ? 'date' : undefined}
					aria-pressed={isSel(c.d)}
					aria-label={fmtDate(month.year, month.month0 + 1, c.d, {
						weekday: 'long',
						month: 'long',
						day: 'numeric'
					}) + (c.events ? `, ${c.events} ${c.events === 1 ? 'event' : 'events'}` : '')}
					onclick={() => pick(c.d)}
				>
					{#if c.spine}<span class="spine" style:background={c.spine}></span>{/if}
					<span class="dnum">{c.d}</span>
					{#if c.events}<span class="label evcount">{c.events}</span>{/if}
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
			{#if live.ok}
				<!-- Status is a Badge (components/badge): a word and an icon, success on a 12% tint. The sentence is beside it. -->
				<span class="badge badge--success"><Icon name="check" size={ICON_SM} />Live</span>
				<span class="cal-status">Synced from the school calendar</span>
			{/if}
			<button class="btn btn--compact" data-glass-interact disabled={live.syncing} onclick={refresh}
				><span>{updating ? 'Updating…' : 'Update calendar'}</span></button
			>
		</div>
	</div>

	<div class="cal-side">
		<div class="surface card cal-detail" bind:this={detailCard}>
			{#if !detail}
				<div class="faint">{picks} any day to see its schedule and events.</div>
			{:else}
				<div class="dd-head">
					<span class="dd-dow">{detail.dow}</span><span class="dd-day">{detail.day}</span>
				</div>
				<span class="chip sched-pill"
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
				<div class="faint" style:padding="var(--space-2) 0">No events listed this month.</div>
			{:else}
				{#each shownEvents as e, i (i)}
					<button class="ev-row" onclick={() => openEvent({ ...e.ev, y: e.y, m: e.m, d: e.d })}>
						<span class="ev-date"
							>{fmtDate(e.y, e.m, e.d, { weekday: 'short', day: 'numeric' })}</span
						>
						<span class="ev-name">{e.ev.t}</span>
					</button>
				{/each}
				<!-- Stays in the page after it opens (it says "Show fewer"), so keyboard focus is not lost. -->
				{#if events.length > EVENTS_SHOWN}
					<button
						class="btn btn--compact ev-more"
						data-glass-interact
						aria-expanded={showAll}
						onclick={() => (showAll = !showAll)}
						><span
							>{#if showAll}Show fewer{:else}Show all <span class="digits">{events.length}</span> events{/if}</span
						></button
					>
				{/if}
			{/if}
		</div>
	</div>
</div>

<style>
	/* One column, then two once the PAGE is 840px wide (a container query on .page, src/app.css): the month's day cell
	   needs about 64px for its numeral, its count and its word, and the month is 1.75 of the 2.75 columns, so 840 is the
	   least that gives it that. It is the width the page has, not the window: a sidebar takes 252px of the window, and
	   at 900px that left the cells 45px wide with their numerals drawn over their counts. A phone never reaches it. */
	.cal-wrap {
		display: grid;
		gap: var(--space-5);
		grid-template-columns: minmax(0, 1fr);
		align-items: start;
	}
	/* The month card is a size container too: its cells follow what it is given (the compact cell, below). */
	.cal-main {
		min-width: 0;
		container-type: inline-size;
		container-name: month;
	}
	.cal-side {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
		min-width: 0;
	}
	@container page (min-width: 840px) {
		.cal-wrap {
			grid-template-columns: minmax(0, 1.75fr) minmax(0, 1fr);
			gap: var(--card-gap);
		}
		.cal-side {
			gap: var(--card-gap);
		}
	}
	.cal-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		margin-bottom: var(--space-4);
	}
	/* Not a box on a phone: Previous, the month, Today and Next are the row they always were. */
	.cal-head-end {
		display: contents;
	}
	.cal-head .m {
		font-family: var(--font-display);
		font-size: var(--font-size-xl);
		font-weight: var(--fw-title);
		line-height: var(--leading-normal);
		letter-spacing: var(--tracking-tight);
		text-align: center;
		white-space: nowrap;
		flex: 1;
	}
	.cal-head :global(.btn) {
		flex: 0 0 auto;
	}
	.cal-head .m {
		min-width: 0;
	}
	.cal-today-btn {
		margin-right: var(--space-2);
	}
	/* Month-at-a-glance counters, all computed locally — no network, always right.
	   They do nothing on press, so they are flat chips (the global .chip: a flat tint, ink
	   text and its 4px gap). A colour dot sits 8px from its word: its own 4px margin plus the gap. */
	.cal-stats {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin: 0 0 var(--space-5);
	}
	.cal-stat b {
		font-family: var(--font-numeric);
		font-variant-numeric: tabular-nums;
	}
	.cal-stat i,
	.legend .chip i,
	.sched-pill .swatch {
		width: var(--space-2);
		height: var(--space-2);
		border-radius: var(--radius-pill);
		flex: 0 0 auto;
		margin-right: var(--space-1);
	}
	.dow,
	.grid {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: var(--space-1);
	}
	.dow {
		margin-bottom: var(--space-2);
	}
	.dow span {
		text-align: center;
		font-size: var(--font-size-2xs);
		font-weight: var(--fw-caps);
		line-height: var(--leading-caps);
		color: var(--text-secondary);
		text-transform: uppercase;
		letter-spacing: var(--tracking-wide);
	}
	/* Day cells are solid tiles inside the card (the ground colour on white);
	   colour carries the type, the ring carries today. */
	.cell {
		aspect-ratio: 1/0.92;
		min-width: 0;
		border-radius: var(--radius-sm);
		border: 0.5px solid var(--edge);
		background: var(--bg);
		padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
		cursor: pointer;
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: var(--space-1);
		overflow: hidden;
		font-size: inherit;
		line-height: inherit;
		color: inherit;
		text-align: left;
		transition:
			border-color var(--t-fast),
			background var(--t-fast);
	}
	/* A 3px spine reads as a vertical pattern down the month. */
	.spine {
		position: absolute;
		left: var(--space-1);
		top: var(--space-2);
		bottom: var(--space-2);
		width: 3px;
		border-radius: var(--radius-pill);
	}
	.cell.quiet .spine {
		opacity: 0.4;
	}
	.cell:hover {
		border-color: var(--edge-strong);
	}
	.cell.empty {
		background: transparent;
		border-color: transparent;
		cursor: default;
	}
	/* Weekends step back without dimming their text below 4.5:1. */
	.cell.weekend {
		background: transparent;
	}
	.cell.weekend .dnum {
		color: var(--text-secondary);
	}
	.cell.weekend .spine {
		opacity: 0.42;
	}
	.dnum {
		font-family: var(--font-numeric);
		font-size: var(--font-size-md);
		font-weight: var(--fw-tap);
		line-height: var(--leading-tight);
		letter-spacing: var(--tracking-snug);
	}
	.cell.today {
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	.cell.today .dnum {
		color: var(--accent-text);
	}
	.cell.sel {
		box-shadow: inset 0 0 0 2px var(--text-primary);
	}
	.cell.today.sel {
		box-shadow: inset 0 0 0 3px var(--accent);
	}
	/* The today and selected rings are box-shadows too, so focus adds to them. */
	.cell:focus-visible {
		box-shadow: var(--focus-ring);
	}
	.cell.today:focus-visible {
		box-shadow:
			inset 0 0 0 2px var(--accent),
			var(--focus-ring);
	}
	.cell.today.sel:focus-visible {
		box-shadow:
			inset 0 0 0 3px var(--accent),
			var(--focus-ring);
	}
	.cell.sel:focus-visible {
		box-shadow:
			inset 0 0 0 2px var(--text-primary),
			var(--focus-ring);
	}
	/* The word only appears on days that are NOT what that weekday usually is. */
	.clabel {
		margin-top: auto;
		font-family: var(--font-numeric);
		font-variant-numeric: tabular-nums;
		font-size: var(--font-size-2xs);
		font-weight: var(--fw-tap);
		line-height: var(--leading-snug);
		color: var(--text-secondary);
		letter-spacing: var(--tracking-snug);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	/* The count is the system's neutral Label (.label in app.css: fill-subtle, ink): a count is not pressed, so it
	   does not take the pressed-chip accent wash. Only its place in the tile and its figure face are set here. */
	.evcount {
		position: absolute;
		top: var(--space-2);
		right: var(--space-2);
		justify-content: center;
		font-family: var(--font-numeric);
		font-variant-numeric: tabular-nums;
	}
	/* Phone: the month card gives its side padding to the grid and the gaps shrink
	   to a hairline, so a cell is 44-47px wide at 375-430px (min-height keeps the
	   44px touch height on narrower screens). The count becomes a dot (the number
	   is in the day's accessible name and in the detail card), and the label goes:
	   the spine colour and the legend carry the type. */
	@media (max-width: 520px) {
		.cal-main {
			--p: var(
				--space-2
			); /* the nested-radius rule: the day tiles sit one padding in from the card */
			padding: var(--space-3) var(--p);
		}
		.cal-head,
		.cal-stats,
		.legend,
		.cal-foot {
			padding-inline: var(--space-1);
		}
		.dow,
		.grid {
			gap: calc(var(--space-1) / 2);
		}
		.cal-head {
			gap: var(--space-2);
		}
		.cal-today-btn {
			margin-right: 0;
		}
		.cal-head .m {
			font-size: var(--font-size-md);
		}
		.cell {
			/* width is explicit: with aspect-ratio, min-height would otherwise
			   transfer to width and the cells would overlap at 320px. */
			width: 100%;
			aspect-ratio: 1/1;
			min-height: var(--target-touch);
			padding: var(--space-1) var(--space-1) var(--space-1) var(--space-2);
			border-radius: max(0px, calc(var(--radius-lg) - var(--p))); /* 20 - 8 = 12 */
		}
		.spine {
			top: var(--space-1);
			bottom: var(--space-1);
		}
		.dnum {
			font-size: var(--font-size-sm);
		}
		.clabel {
			display: none;
		}
		/* The dot is a marker, in the same colour the "events" counter and the
		   detail list use. */
		.evcount {
			top: auto;
			bottom: var(--space-1);
			right: var(--space-1);
			min-width: 0;
			width: var(--dot-size);
			height: var(--dot-size);
			padding: 0;
			background: var(--warning);
			font-size: 0;
		}
	}
	@media (max-width: 360px) {
		.cal-head .m {
			font-size: var(--font-size-sm);
		}
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-top: var(--space-5);
		padding-top: var(--space-5);
		border-top: 0.5px solid var(--border);
	}
	.cal-foot {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		margin-top: var(--space-4);
		flex-wrap: wrap;
	}
	/* At 320 the sentence beside the badge passes one line by a few pixels: two even lines, not "calendar" alone. */
	.cal-status {
		font-size: var(--type-fine);
		font-weight: var(--fw-small);
		color: var(--text-secondary);
		text-wrap: balance;
	}
	/* Clear of the Ask pill when a day tap scrolls it into view. */
	.cal-detail {
		min-height: 0;
		scroll-margin-bottom: calc(var(--space-20) + var(--space-4));
	}
	.dd-head {
		display: flex;
		align-items: baseline;
		gap: var(--space-2);
		flex-wrap: wrap;
		margin-bottom: var(--space-3);
	}
	.dd-dow {
		font-size: var(--font-size-sm);
		font-weight: var(--fw-caps);
		line-height: var(--leading-caps);
		letter-spacing: var(--tracking-wide);
		text-transform: uppercase;
		color: var(--text-secondary);
	}
	.dd-day {
		font-family: var(--font-display);
		font-size: var(--font-size-2xl);
		font-weight: var(--fw-title);
		letter-spacing: var(--tracking-tighter);
		line-height: var(--leading-tight);
	}
	.dd-rail {
		position: relative;
		display: flex;
		gap: 2px;
		height: var(--space-4);
		border-radius: var(--radius-pill);
		background: var(--ring-track);
		margin-top: var(--space-4);
	}
	.dd-rail i {
		height: 100%;
		border-radius: var(--radius-pill);
		min-width: 3px;
		display: block;
	}
	.dd-ends {
		display: flex;
		justify-content: space-between;
		font-family: var(--font-numeric);
		font-size: var(--type-fine);
		font-weight: var(--fw-small);
		line-height: var(--leading-fine);
		color: var(--text-secondary);
		font-variant-numeric: tabular-nums;
		margin-top: var(--space-1);
	}
	.dd-events {
		margin: var(--space-3) 0 0;
		padding: 0;
		list-style: none;
	}
	.dd-events li {
		display: flex;
		gap: var(--space-2);
		align-items: flex-start;
		font-size: var(--type-body);
		line-height: var(--leading-normal);
		padding: var(--space-2) 0;
		border-top: 0.5px solid var(--border);
	}
	.dd-events li:before {
		content: '';
		flex: 0 0 auto;
		width: var(--dot-size);
		height: var(--dot-size);
		border-radius: var(--radius-pill);
		background: var(--warning);
		margin-top: var(--space-2);
	}
	/* A text button that opens a dialog: link text, underlined, so it reads as pressable. */
	.linklike {
		all: unset;
		/* A 28px target with a pointer (the system's pointer size); touch gets the padded block below. */
		display: inline-flex;
		align-items: center;
		min-height: var(--target-pointer);
		cursor: pointer;
		border-radius: var(--radius-xs);
		color: var(--link);
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	.linklike:hover {
		text-decoration-thickness: 2px;
	}
	.linklike:focus-visible {
		box-shadow: var(--focus-ring);
	}
	@media (pointer: coarse) {
		.linklike {
			display: block;
			padding: var(--space-3) 0;
		}
	}
	.dd-mini {
		margin-top: var(--space-4);
	}
	.dd-mini .row {
		display: grid;
		grid-template-columns: 3px 1fr auto;
		gap: var(--space-3);
		align-items: center;
		font-size: var(--type-secondary);
		padding: var(--space-2) 0;
		color: var(--text-secondary);
		border-top: 0.5px solid var(--border);
	}
	.dd-mini .row .sp {
		align-self: stretch;
		border-radius: var(--radius-pill);
		min-height: 15px;
	}
	.dd-mini .row b {
		color: var(--text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.dd-mini .row span {
		font-family: var(--font-numeric);
		font-variant-numeric: tabular-nums;
	}
	.ev-row {
		display: grid;
		grid-template-columns: 96px 1fr;
		gap: var(--space-3);
		align-items: baseline;
		padding: var(--space-3) var(--space-2);
		margin-inline: calc(-1 * var(--space-2));
		width: calc(100% + 2 * var(--space-2));
		border: 0;
		border-top: 0.5px solid var(--border);
		background: none;
		font-size: inherit;
		line-height: inherit;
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
		background: var(--fill);
	}
	/* The date is grey on the hover fill (4.4:1 light, 4.2 dark): full ink there. */
	.ev-row:hover .ev-date {
		color: var(--text-primary);
	}
	.ev-date {
		font-family: var(--font-numeric);
		font-size: var(--type-fine);
		font-weight: var(--fw-tap);
		line-height: var(--leading-fine);
		color: var(--text-secondary);
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	.ev-name {
		font-size: var(--type-body);
		font-weight: var(--fw-tap);
		line-height: var(--leading-normal);
	}
	.ev-more {
		margin-top: var(--space-3);
	}

	/* ===== A DESKTOP CALENDAR ===== */
	/* The month card is a size container. When it is not wide enough for a cell's full chrome (the two-column layout at its
	   narrowest, where a cell is about 64px) it takes the phone's compact cell: the numeral, the count as a dot, the spine,
	   no word. The word is in the day's detail card and the legend carries the type. A cell needs about 76px for the full
	   chrome (a two-digit numeral and a two-digit count side by side, with the spine's room), and the card's content is 7
	   cells and 6 gaps of 4px: 7 x 76 + 24 = 556. Only above the phone (651px), where the phone's own rules above are what
	   draws it, so a phone is exactly as it was. */
	@media (min-width: 651px) {
		@container month (max-width: 556px) {
			.cell {
				padding: var(--space-1) var(--space-1) var(--space-1) var(--space-2);
			}
			.spine {
				top: var(--space-1);
				bottom: var(--space-1);
			}
			.dnum {
				font-size: var(--font-size-sm);
			}
			.clabel {
				display: none;
			}
			.evcount {
				top: auto;
				bottom: var(--space-1);
				right: var(--space-1);
				min-width: 0;
				width: var(--dot-size);
				height: var(--dot-size);
				padding: 0;
				background: var(--warning);
				font-size: 0;
			}
		}
	}
	/* A mouse answers a day, an event and an event row in one way: a step of fill (the system's hover fill), and the
	   hairline of a bordered tile gets stronger as well. The ring of today and of the selected day are shadows, so the fill
	   never replaces them. Nothing on touch. */
	@media (hover: hover) {
		.cell:hover:not(.empty) {
			background: var(--fill);
		}
	}
	@media (min-width: 861px) and (pointer: fine) {
		/* The month's name is the page's title (Section title, 28) and sits on the middle of the grid under it: the grid is
		   Previous | the month | Today and Next, with the same room on each side. The card beside it titles its own day one
		   rung down (Sub-section, 22), so no card on the page out-ranks the page. */
		.cal-head {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
			gap: var(--space-3);
		}
		.cal-head > :global(.btn:first-child) {
			justify-self: start;
		}
		.cal-head-end {
			display: flex;
			align-items: center;
			justify-self: end;
			gap: var(--space-2);
		}
		.cal-head .m {
			flex: none;
			font-size: var(--font-size-2xl);
			line-height: var(--leading-snug);
			letter-spacing: var(--tracking-tighter);
		}
		.cal-today-btn {
			margin-right: 0;
		}
		.dd-day {
			font-size: var(--font-size-xl);
			line-height: var(--leading-normal);
			letter-spacing: var(--tracking-tight);
		}
		/* The month follows the window's height: the rows share what is left of the window under the card's header and above its
		   legend and footer (about 5 x 80 = 400px of chrome, the capsule's room included), between a least (72px, three lines
		   of a cell's chrome) and a most (112px), so a short window shows the month and a tall one is not left with a small grid
		   in a big page. */
		.cell {
			aspect-ratio: auto;
			height: clamp(
				var(--cal-cell-min),
				calc((100svh - 5 * var(--space-20)) / var(--cal-rows, 6)),
				var(--cal-cell-max)
			);
		}
		/* A date is at most "27 Wed" (about 42px): the old 96px column cost every title about 40px. */
		.ev-row {
			grid-template-columns: var(--space-14) 1fr;
		}
	}
</style>

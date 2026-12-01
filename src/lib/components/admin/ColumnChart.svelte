<script>
	/**
	 * A column chart in plain SVG, for the owner's dashboard: one series (daily users) or stacked series (newest
	 * version and older ones). Built to the dataviz skill's mark specs: columns at most 24px wide with a 4px rounded
	 * top and a square base, a 2px gap between stacked segments, hairline solid gridlines, a legend only when there
	 * are two or more series, and value labels only on the biggest column and the newest.
	 *
	 * Nothing here is reachable by colour or by the pointer alone: one tab stop reads every column with the arrow
	 * keys (the same numbers as the hover card, announced politely), and "View as table" is a plain table of every
	 * value. All the text comes from the rows it is given; it adds none.
	 */
	import { niceScale, fmtInt } from '#lib/stats/adminView.js';

	/**
	 * @type {{
	 *   rows: { key: string, axis: string, title: string, values: number[] }[],
	 *   series: { key: string, label: string, color: string }[],
	 *   name: string,
	 *   unit: string
	 * }}
	 */
	let { rows, series, name, unit } = $props();

	const H = 220;
	const PAD_T = 20;
	const PAD_B = 28;
	const PAD_L = 34;
	const PAD_R = 10;
	const PLOT_H = H - PAD_T - PAD_B;

	let w = $state(0);
	let active = $state(-1);
	let announce = $state('');
	let focused = $state(false);

	const totals = $derived(rows.map((r) => r.values.reduce((a, b) => a + b, 0)));
	const scale = $derived(niceScale(Math.max(0, ...totals)));
	const slot = $derived(rows.length ? Math.max(0, w - PAD_L - PAD_R) / rows.length : 0);
	const bw = $derived(Math.min(24, Math.max(3, slot - 4)));
	/** @param {number} v */
	const yOf = (v) => PAD_T + PLOT_H - (v / scale.top) * PLOT_H;

	/** A column segment as a path: the top one gets the 4px rounded data end, the rest are square. */
	/** @param {number} x @param {number} y @param {number} width @param {number} h @param {boolean} round */
	function seg(x, y, width, h, round) {
		const r = round ? Math.min(4, width / 2, h) : 0;
		if (!r) return `M${x} ${y}h${width}v${h}h${-width}Z`;
		return `M${x} ${y + h}V${y + r}a${r} ${r} 0 0 1 ${r} ${-r}H${x + width - r}a${r} ${r} 0 0 1 ${r} ${r}V${y + h}Z`;
	}

	const cols = $derived(
		rows.map((r, i) => {
			const cx = PAD_L + slot * (i + 0.5);
			let acc = 0;
			const live = r.values.map((v, j) => ({ v, j })).filter((x) => x.v > 0);
			const segs = live.map(({ v, j }, n) => {
				const bottom = yOf(acc) - (n > 0 ? 2 : 0); // a 2px gap of card colour between touching fills
				const top = yOf(acc + v);
				acc += v;
				const h = Math.max(1, bottom - top);
				return {
					key: series[j].key,
					color: series[j].color,
					d: seg(cx - bw / 2, bottom - h, bw, h, n === live.length - 1)
				};
			});
			return { cx, segs, top: yOf(totals[i]) };
		})
	);

	const ticks = $derived(scale.ticks.map((t) => ({ t, y: yOf(t) })));
	// About 56px between x labels, counted back from the newest column so the newest always has one.
	const every = $derived(Math.max(1, Math.ceil(56 / Math.max(slot, 1))));
	const xLabels = $derived(
		rows.map((r, i) => ({ i, text: r.axis })).filter((x) => (rows.length - 1 - x.i) % every === 0)
	);

	// Value labels: the biggest column and the newest, and the newest only if it does not crowd the biggest.
	const bestIdx = $derived(
		totals.reduce((b, t, i) => (t > 0 && t >= (totals[b] ?? 0) ? i : b), -1)
	);
	const lastIdx = $derived(rows.length - 1);
	const labelled = $derived(
		[
			bestIdx,
			lastIdx !== bestIdx && totals[lastIdx] > 0 && (lastIdx - bestIdx) * slot >= 24 ? lastIdx : -1
		].filter((i) => i >= 0)
	);

	/** @param {number} i */
	function readout(i) {
		const r = rows[i];
		if (!r) return '';
		const total = totals[i];
		const parts =
			series.length > 1
				? ': ' + series.map((s, j) => `${s.label} ${fmtInt(r.values[j])}`).join(', ')
				: '';
		return `${r.title}, ${fmtInt(total)} ${unit}${parts}`;
	}

	/** @param {PointerEvent & { currentTarget: SVGSVGElement }} e */
	function onMove(e) {
		if (!slot) return;
		const x = e.clientX - e.currentTarget.getBoundingClientRect().left - PAD_L;
		const i = Math.floor(x / slot);
		active = i >= 0 && i < rows.length ? i : focused ? active : -1;
	}
	function onLeave() {
		if (!focused) active = -1;
	}
	function onFocus() {
		focused = true;
		if (active < 0) active = rows.length - 1;
		announce = readout(active);
	}
	function onBlur() {
		focused = false;
		active = -1;
	}
	/** @param {KeyboardEvent} e */
	function onKey(e) {
		const last = rows.length - 1;
		/** @type {Record<string, number>} */
		const to = {
			ArrowLeft: Math.max(0, (active < 0 ? last : active) - 1),
			ArrowRight: Math.min(last, (active < 0 ? last : active) + 1),
			Home: 0,
			End: last
		};
		if (!(e.key in to)) return;
		e.preventDefault();
		active = to[e.key];
		announce = readout(active);
	}

	// The card is 132px wide at least (66 each side of its centre). Kept clear of the value axis on the left and of
	// the plot's edge on the right, so it never covers a tick label.
	const TIP_HALF = 66;
	const tipLeft = $derived(
		active >= 0 && cols[active]
			? Math.min(
					Math.max(cols[active].cx, PAD_L + TIP_HALF + 4),
					Math.max(PAD_L + TIP_HALF + 4, w - PAD_R - TIP_HALF)
				)
			: 0
	);
</script>

<figure class="chart-fig">
	{#if series.length > 1}
		<ul class="legend" aria-label="Series">
			{#each series as s (s.key)}
				<li><i style:background={s.color}></i>{s.label}</li>
			{/each}
		</ul>
	{/if}

	<!-- A focusable group that reads one column at a time with the arrow keys (like a slider's keys), named by
	     its aria-label, with a table of every value after it, so the keys are an extra and never the only way. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
	<div
		class="chart"
		role="group"
		tabindex="0"
		aria-label="{name}. Use the left and right arrow keys to read one column at a time. A table of every value follows."
		bind:clientWidth={w}
		onfocus={onFocus}
		onblur={onBlur}
		onkeydown={onKey}
	>
		{#if w > 0}
			<svg
				width={w}
				height={H}
				viewBox="0 0 {w} {H}"
				aria-hidden="true"
				onpointermove={onMove}
				onpointerleave={onLeave}
			>
				{#each ticks as t (t.t)}
					<line class={t.t === 0 ? 'axis' : 'grid'} x1={PAD_L} x2={w - PAD_R} y1={t.y} y2={t.y} />
					<text class="tick" x={PAD_L - 8} y={t.y} text-anchor="end" dominant-baseline="central"
						>{fmtInt(t.t)}</text
					>
				{/each}
				{#if active >= 0 && cols[active]}
					<rect
						class="band"
						x={cols[active].cx - slot / 2}
						y={PAD_T}
						width={slot}
						height={PLOT_H}
					/>
				{/if}
				{#each cols as c, i (i)}
					{#each c.segs as s (s.key)}
						<path d={s.d} fill={s.color} />
					{/each}
				{/each}
				<!-- While a column is being read the hover card shows every value, and it could cover a neighbour's label. -->
				{#each active < 0 ? labelled : [] as i (i)}
					<text class="val" x={cols[i].cx} y={cols[i].top - 6} text-anchor="middle"
						>{fmtInt(totals[i])}</text
					>
				{/each}
				{#each xLabels as l (l.i)}
					<text class="tick" x={cols[l.i].cx} y={H - 8} text-anchor="middle">{l.text}</text>
				{/each}
			</svg>
			{#if active >= 0 && rows[active]}
				<div class="tip glass glass-popover" style:left="{tipLeft}px" aria-hidden="true">
					<div class="tip-title">{rows[active].title}</div>
					<div class="tip-main">{fmtInt(totals[active])} <span>{unit}</span></div>
					{#if series.length > 1}
						{#each series as s, j (s.key)}
							<div class="tip-row">
								<i style:background={s.color}></i><span>{s.label}</span><b
									>{fmtInt(rows[active].values[j])}</b
								>
							</div>
						{/each}
					{/if}
				</div>
			{/if}
		{/if}
	</div>
	<p class="sr" aria-live="polite">{announce}</p>

	<details class="twin">
		<summary class="btn btn--compact"><span>View as table</span></summary>
		<!-- A table that can scroll sideways on a phone has to be reachable by keyboard. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class="twin-wrap" role="region" tabindex="0" aria-label="{name}, as a table">
			<table>
				<caption class="sr">{name}</caption>
				<thead>
					<tr>
						<th scope="col">Date</th>
						{#each series as s (s.key)}<th scope="col" class="num">{s.label}</th>{/each}
						{#if series.length > 1}<th scope="col" class="num">Total</th>{/if}
					</tr>
				</thead>
				<tbody>
					{#each rows as r, i (r.key)}
						<tr>
							<th scope="row">{r.title}</th>
							{#each r.values as v, j (j)}<td class="num">{fmtInt(v)}</td>{/each}
							{#if series.length > 1}<td class="num">{fmtInt(totals[i])}</td>{/if}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</details>
</figure>

<style>
	.chart-fig {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		min-width: 0;
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-4);
		list-style: none;
		font-size: var(--type-fine);
		font-weight: var(--fw-small);
		color: var(--text-secondary);
	}
	.legend li {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
	}
	.legend i,
	.tip-row i {
		width: 10px;
		height: 10px;
		border-radius: 2px;
		flex: none;
	}
	.chart {
		position: relative;
		min-height: 220px;
		border-radius: var(--radius-xs);
		touch-action: pan-y;
	}
	svg {
		display: block;
		overflow: visible;
	}
	.grid {
		stroke: var(--viz-grid);
		stroke-width: 1;
	}
	.axis {
		stroke: var(--viz-axis);
		stroke-width: 1;
	}
	.band {
		fill: var(--fill-subtle);
	}
	.tick,
	.val {
		font-family: var(--font-numeric);
		font-size: var(--font-size-xs);
		font-variant-numeric: tabular-nums;
		letter-spacing: 0;
	}
	.tick {
		fill: var(--text-secondary);
		font-weight: var(--fw-small);
	}
	.val {
		fill: var(--text-primary);
		font-weight: var(--fw-tap);
	}
	/* The hover card: the Popover preset (.glass-popover in app.css: Opaque glass, the strong hairline, the popover
	   shadow, radius-sm), never over text it would hide: it sits at the top. */
	.tip {
		position: absolute;
		top: 0;
		z-index: 3;
		min-width: 132px;
		transform: translateX(-50%);
		padding: var(--space-2) var(--space-3);
		color: var(--text-primary);
		pointer-events: none;
	}
	.tip-title {
		font-size: var(--type-fine);
		font-weight: var(--fw-small);
		color: var(--text-primary);
	}
	.tip-main {
		font-family: var(--font-numeric);
		font-size: var(--font-size-base);
		font-weight: var(--fw-title);
		font-variant-numeric: tabular-nums;
		line-height: var(--leading-normal);
	}
	.tip-main span {
		font-family: var(--font-body);
		font-size: var(--type-fine);
		font-weight: var(--fw-small);
	}
	.tip-row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-family: var(--font-numeric);
		font-size: var(--type-fine);
		font-weight: var(--fw-small);
		font-variant-numeric: tabular-nums;
	}
	.tip-row span {
		font-family: var(--font-body);
		flex: 1;
	}
	.tip-row b {
		font-weight: var(--fw-tap);
	}
	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		margin: -1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	/* View as table: a compact grey pill that opens a plain table. */
	.twin summary {
		list-style: none;
		width: fit-content;
	}
	.twin summary::-webkit-details-marker {
		display: none;
	}
	.twin-wrap {
		margin-top: var(--space-3);
		max-height: 320px;
		overflow: auto;
		border: 0.5px solid var(--edge);
		border-radius: var(--radius-sm);
	}
	table {
		width: 100%;
		border-collapse: separate;
		border-spacing: 0;
		font-size: var(--type-secondary);
	}
	.twin-wrap:focus-visible {
		outline: none;
		box-shadow: var(--focus-ring);
	}
	th,
	td {
		padding: var(--space-2) var(--space-3);
		text-align: left;
		white-space: nowrap;
		border-bottom: 0.5px solid var(--edge);
		font-weight: var(--fw-small);
	}
	thead th {
		position: sticky;
		top: 0;
		background: var(--surface);
		font-size: var(--font-size-2xs);
		font-weight: var(--fw-caps);
		text-transform: uppercase;
		letter-spacing: var(--tracking-wide);
		color: var(--text-secondary);
	}
	tbody th {
		font-weight: var(--fw-tap);
	}
	.num {
		text-align: right;
	}
	td.num {
		font-family: var(--font-numeric);
		font-variant-numeric: tabular-nums;
	}
	tbody tr:last-child th,
	tbody tr:last-child td {
		border-bottom: none;
	}
</style>

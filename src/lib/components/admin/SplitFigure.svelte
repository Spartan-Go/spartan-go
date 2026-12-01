<script>
	/**
	 * One whole split into parts: a thin segmented bar (8px, fully rounded ends, a 2px gap between parts, no text on
	 * it) with the figures listed beside it, which is how the dataviz skill sets a split that is read next to its
	 * numbers. A part at zero draws nothing on the bar but still has its row. The rows are the plain-text
	 * alternative: name, count, and whole percentages that add up to 100.
	 */
	import { fmtInt } from '#lib/stats/adminView.js';

	/**
	 * @type {{
	 *   parts: { key: string, label: string, count: number, pct: number, color: string }[],
	 *   name: string,
	 *   unit: string
	 * }}
	 */
	let { parts, name, unit } = $props();
	const total = $derived(parts.reduce((a, p) => a + p.count, 0));
</script>

<div class="split-fig">
	<div
		class="split"
		role="img"
		aria-label="{name}: {parts.map((p) => `${p.label} ${p.pct}%`).join(', ')}"
	>
		{#each parts.filter((p) => p.count > 0) as p (p.key)}
			<span
				class="part"
				style:flex="{p.count} 1 0"
				style:background={p.color}
				title="{p.label}: {fmtInt(p.count)} {unit} ({p.pct}%)"
			></span>
		{/each}
	</div>
	<ul class="rows">
		{#each parts as p (p.key)}
			<li>
				<i style:background={p.color}></i>
				<span class="name">{p.label}</span>
				<span class="count">{fmtInt(p.count)}</span>
				<b class="pct">{p.pct}%</b>
			</li>
		{/each}
		<li class="sum">
			<span class="name">All</span>
			<span class="count">{fmtInt(total)}</span>
			<b class="pct">{total ? 100 : 0}%</b>
		</li>
	</ul>
</div>

<style>
	.split-fig {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}
	.split {
		display: flex;
		gap: 2px; /* the card shows through: the gap between parts */
		height: 8px;
		overflow: hidden;
		border-radius: var(--radius-pill);
	}
	.part {
		min-width: 2px;
	}
	.rows {
		display: flex;
		flex-direction: column;
		list-style: none;
	}
	.rows li {
		display: grid;
		/* The last column holds "100%": three digits and a percent sign at the tap weight, 4.5 digit widths in Nunito
		   (35px against a 4ch track of 31px at 13px), so 4ch let the sum row's figure run 4px past the column above it. */
		grid-template-columns: 10px minmax(0, 1fr) auto 5ch;
		align-items: baseline;
		gap: var(--space-3);
		padding: var(--space-2) 0;
		border-bottom: 0.5px solid var(--viz-grid);
		font-family: var(--font-numeric);
		font-size: var(--type-secondary);
		line-height: var(--leading-normal);
		font-variant-numeric: tabular-nums;
	}
	.rows li i {
		width: 10px;
		height: 10px;
		border-radius: 2px;
		align-self: center;
	}
	.rows li.sum {
		grid-template-columns: minmax(0, 1fr) auto 5ch;
		border-bottom: none;
		color: var(--text-secondary);
	}
	.name {
		min-width: 0;
		font-family: var(--font-body);
		font-weight: var(--fw-tap);
		overflow-wrap: anywhere;
	}
	.sum .name {
		font-weight: var(--fw-small);
	}
	.count {
		text-align: right;
		color: var(--text-secondary);
	}
	.pct {
		text-align: right;
		font-weight: var(--fw-tap);
	}
	.sum .pct {
		font-weight: var(--fw-small);
	}
</style>

<script>
	/**
	 * A meter list: one row per option, each a name, a figure and a bar under them (the bar drops under the name so
	 * the list holds at 320px). The track is a lighter step of the bar's own colour, so a row reads against its
	 * whole. Marks are 8px tall with a 4px rounded end and a square base. The words and numbers carry everything the
	 * bars show, so the bars are decorative.
	 *
	 * `color` is any CSS colour; the default is the first chart colour. Nothing is added to what the rows say.
	 * `numeric`: the names are figures that line up in a column (app versions), so they take the numeric face; a list of
	 * class or teacher names stays in the text face.
	 */

	/**
	 * @type {{
	 *   rows: { key: string, label: string, figure: string, detail?: string, fill: number, color?: string, dot?: boolean }[],
	 *   numeric?: boolean
	 * }}
	 */
	let { rows, numeric = false } = $props();
</script>

<ul class="meters">
	{#each rows as r (r.key)}
		<li>
			<div class="top">
				<span class="label" class:digits={numeric}>
					{#if r.dot}<i class="dot" style:background={r.color ?? 'var(--viz-1)'}></i>{/if}{r.label}
				</span>
				<span class="fig"
					><b>{r.figure}</b>{#if r.detail}<span>{r.detail}</span>{/if}</span
				>
			</div>
			<div class="track" aria-hidden="true" style:--bar={r.color ?? 'var(--viz-1)'}>
				{#if r.fill > 0}<div class="fill" style:width="{Math.min(100, r.fill)}%"></div>{/if}
			</div>
		</li>
	{/each}
</ul>

<style>
	.meters {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		list-style: none;
		min-width: 0;
	}
	.top {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
		margin-bottom: var(--space-1);
		font-size: var(--type-secondary);
		line-height: var(--leading-normal);
	}
	.label {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
		font-weight: var(--fw-tap);
		overflow-wrap: anywhere;
	}
	.dot {
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: var(--radius-pill);
	}
	.fig {
		flex: none;
		display: inline-flex;
		align-items: baseline;
		gap: var(--space-2);
		font-family: var(--font-numeric);
		font-variant-numeric: tabular-nums;
	}
	.fig b {
		font-weight: var(--fw-tap);
	}
	.fig span {
		font-size: var(--type-fine);
		font-weight: var(--fw-small);
		color: var(--text-secondary);
	}
	.track {
		height: 8px;
		border-radius: 4px;
		background: color-mix(in srgb, var(--bar) 14%, transparent);
	}
	.fill {
		height: 100%;
		min-width: 2px;
		border-radius: 0 4px 4px 0;
		background: var(--bar);
	}
</style>

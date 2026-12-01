<script>
	import { facts } from '#lib/schedule/home.js';
	import { keepParts } from '#lib/ui/wrap.js';

	/** @type {{ M: import('#lib/schedule/home.js').StageModel, today: {y:number,m:number,d:number} }} */
	let { M, today } = $props();
	// Recomputes every tick, so "in 12 min" counts down instead of freezing (BUG-HOME-03).
	const cells = $derived(facts(M, today));
</script>

{#if cells.length}
	<!-- The wrapper is the size container: two columns by default, one per fact
	     once the column is wide enough, so no cell is ever orphaned on its own row. -->
	<div class="facts-wrap">
		<div class="surface stage-facts" style:--n={cells.length}>
			{#each cells as c (c.k)}
				<div class="fcell">
					<div class="k">{c.k}</div>
					<div class="v" class:digits={c.num}>{c.v}</div>
					{#if c.ws}
						<!-- The compact count ("1h 40m") is for the eye; a screen reader gets it spelled out. -->
						<div class="w">
							<span aria-hidden="true">{keepParts(c.w)}</span><span class="sr">{c.ws}</span>
						</div>
					{:else}
						<div class="w">{keepParts(c.w)}</div>
					{/if}
				</div>
			{/each}
		</div>
	</div>
{/if}

<style>
	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	.facts-wrap {
		container-type: inline-size;
	}
	/* One card, plain cells, hairline dividers — never one card per fact. */
	.stage-facts {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		overflow: hidden;
	}
	.fcell {
		padding: var(--space-4) var(--space-5);
		min-width: 0;
	}
	/* Two columns: a rule above every row after the first, and a rule between
	   the columns. An odd last cell spans the full row. */
	.fcell:nth-child(even) {
		border-left: 0.5px solid var(--border);
	}
	.fcell:nth-child(n + 3) {
		border-top: 0.5px solid var(--border);
	}
	.fcell:last-child:nth-child(odd) {
		grid-column: 1 / -1;
	}
	@container (min-width: 640px) {
		.stage-facts {
			grid-template-columns: repeat(var(--n), minmax(0, 1fr));
		}
		.fcell:nth-child(n + 3) {
			border-top: 0;
		}
		.fcell:nth-child(even) {
			border-left: 0;
		}
		.fcell:last-child:nth-child(odd) {
			grid-column: auto;
		}
		.fcell + .fcell {
			border-left: 0.5px solid var(--border);
		}
	}
	.k {
		font-size: var(--font-size-2xs);
		font-weight: var(--fw-caps);
		line-height: var(--leading-normal);
		letter-spacing: var(--tracking-wide);
		text-transform: uppercase;
		color: var(--text-secondary);
		margin-bottom: var(--space-1);
	}
	/* A long value (a holiday name) wraps to two lines instead of an ellipsis. */
	.v {
		font-size: var(--type-body);
		font-weight: var(--fw-tap);
		color: var(--text-primary);
		line-height: var(--leading-normal);
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
	}
	.w {
		font-family: var(--font-numeric);
		font-variant-numeric: tabular-nums;
		font-size: var(--type-fine);
		font-weight: var(--fw-small);
		color: var(--text-secondary);
		margin-top: var(--space-1);
		line-height: var(--leading-relaxed); /* fine print: 1.5 (foundations/typography roles) */
		/* "Mon, Nov 23 · in 7 days" in a 128px cell breaks between its parts (keepParts, src/lib/ui/wrap.js), in two even halves,
		   not a full line and a lone "days"; a part wider than the cell breaks inside it rather than run out of the card. */
		text-wrap: balance;
		overflow-wrap: break-word;
	}
</style>

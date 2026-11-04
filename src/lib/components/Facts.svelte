<script>
	import { facts } from '#lib/schedule/home.js';

	/** @type {{ M: import('#lib/schedule/home.js').StageModel, today: {y:number,m:number,d:number} }} */
	let { M, today } = $props();
	// Recomputes every tick, so "in 3:12" counts down instead of freezing (BUG-HOME-03).
	const cells = $derived(facts(M, today));
</script>

{#if cells.length}
	<div class="surface stage-facts">
		{#each cells as c (c.k)}
			<div class="fcell">
				<div class="k">{c.k}</div>
				<div class="v">{c.v}</div>
				<div class="w">{c.w}</div>
			</div>
		{/each}
	</div>
{/if}

<style>
	/* One card, plain cells, hairline dividers — never one card per fact. */
	.stage-facts {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(168px, 1fr));
		border-radius: var(--radius-lg);
	}
	.fcell {
		padding: var(--space-4) var(--space-5);
		border-left: 0.5px solid var(--border);
		min-width: 0;
	}
	.fcell:first-child {
		border-left: 0;
	}
	.k {
		font-size: var(--font-size-2xs);
		font-weight: var(--fw-caps);
		letter-spacing: 0.07em;
		text-transform: uppercase;
		color: var(--text-3);
		margin-bottom: 5px;
	}
	.v {
		font-size: var(--font-size-md);
		font-weight: var(--fw-title);
		color: var(--text);
		line-height: 1.25;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.w {
		font-size: var(--font-size-xs);
		color: var(--text-2);
		margin-top: 3px;
		line-height: 1.35;
	}
	@media (max-width: 760px) {
		.stage-facts {
			grid-template-columns: 1fr;
		}
		.fcell {
			border-left: 0;
			border-top: 0.5px solid var(--border);
		}
		.fcell:first-child {
			border-top: 0;
		}
	}
</style>

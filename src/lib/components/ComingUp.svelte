<script>
	import { upcomingEvents, evDateLabel } from '#lib/schedule/engine.js';
	import { openEvent } from '#lib/state/ui.svelte.js';

	/** @type {{ today: {y:number,m:number,d:number} }} */
	let { today } = $props();
	const list = $derived(upcomingEvents(today, 5));
</script>

{#if list.length}
	<div class="surface card coming-up">
		<div class="list-head"><div class="eyebrow">Coming up</div></div>
		<div class="chip-rail">
			{#each list as e, i (i)}
				<button class="ev-item" onclick={() => openEvent({ ...e.ev, y: e.y, m: e.m, d: e.d })}>
					<span class="d">{evDateLabel(today, e.y, e.m, e.d)}</span><span class="t">{e.ev.t}</span>
				</button>
			{/each}
		</div>
	</div>
{/if}

<style>
	/* Rows are solid: the page ground inside the card, a hairline. */
	.chip-rail {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}
	.ev-item {
		display: flex;
		flex-direction: row;
		align-items: baseline;
		gap: var(--space-3);
		width: 100%;
		padding: 10px var(--space-3);
		text-align: left;
		border-radius: var(--radius-xs);
		border: 0.5px solid var(--edge);
		cursor: pointer;
		background: var(--bg);
		font-size: inherit;
		line-height: inherit;
		color: inherit;
		transition: border-color var(--t-fast);
	}
	.ev-item:hover {
		border-color: var(--edge-strong);
	}
	/* The hairline alone was a step from 5% to 12% black, which nobody sees; the row takes the system's hover fill as
	   well, like the Calendar's events. Nothing on touch. */
	@media (hover: hover) {
		.ev-item:hover {
			background: var(--fill);
		}
	}
	/* A fixed label column, wide enough for "TOMORROW", so every title starts on
	   the same x. */
	.d {
		flex: 0 0 var(--space-20);
		min-width: 0;
		font-size: var(--font-size-2xs);
		font-weight: var(--fw-caps);
		line-height: var(--leading-caps);
		color: var(--text-secondary);
		text-transform: uppercase;
		letter-spacing: var(--tracking-wide);
		white-space: nowrap;
	}
	.t {
		flex: 1 1 auto;
		min-width: 0;
		font-size: var(--type-body);
		font-weight: var(--fw-tap);
		line-height: var(--leading-normal);
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
	}
	@media (pointer: coarse) {
		.ev-item {
			min-height: 44px;
		}
	}
</style>

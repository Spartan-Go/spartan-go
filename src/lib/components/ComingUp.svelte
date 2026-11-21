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
		padding: var(--pad-control) var(--space-3);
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
	   the same x. The label is set in the numeric face ("in 2 days" changes in place). Blink rounds a font's descent to
	   whole pixels, and at 11px Nunito's is 4 where Quicksand's was 3, so with the same line height the label hung a pixel
	   lower on the title's baseline and made every row a pixel taller: --figure-trim-2xs comes off its line height (half
	   a pixel on each side), and a row is the height it was. */
	.d {
		font-family: var(--font-numeric);
		font-variant-numeric: tabular-nums;
		flex: 0 0 var(--space-20);
		min-width: 0;
		font-size: var(--font-size-2xs);
		font-weight: var(--fw-caps);
		line-height: calc(var(--leading-caps) * 1em - var(--figure-trim-2xs));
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
			min-height: var(--target-touch);
		}
	}
</style>

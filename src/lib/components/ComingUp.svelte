<script>
	import { upcomingEvents, evDateLabel } from '#lib/schedule/engine.js';
	import { openEvent } from '#lib/state/ui.svelte.js';

	/** @type {{ today: {y:number,m:number,d:number} }} */
	let { today } = $props();
	const list = $derived(upcomingEvents(today, 5));
</script>

{#if list.length}
	<div class="surface card">
		<div class="list-head"><div class="eyebrow">Coming up</div></div>
		<div class="chip-rail">
			{#each list as e, i (i)}
				<button class="ev-chip" onclick={() => openEvent({ ...e.ev, y: e.y, m: e.m, d: e.d })}>
					<span class="d">{evDateLabel(today, e.y, e.m, e.d)}</span><span class="t">{e.ev.t}</span>
				</button>
			{/each}
		</div>
	</div>
{/if}

<style>
	/* In the narrow side column a horizontal scroll rail is useless — stack them. */
	.chip-rail {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}
	/* <button> defaults to text-align:center, which floated every title into the middle. */
	.ev-chip {
		display: flex;
		flex-direction: row;
		align-items: baseline;
		gap: var(--space-3);
		width: 100%;
		padding: 9px 14px;
		text-align: left;
		border-radius: var(--radius-md);
		border: 0.5px solid var(--border-strong);
		cursor: pointer;
		background: var(--fill-soft);
		font: inherit;
		color: inherit;
	}
	.ev-chip:hover {
		background: var(--fill-subtle);
	}
	.d {
		flex: 0 0 auto;
		min-width: 62px;
		font-size: var(--font-size-2xs);
		font-weight: var(--fw-caps);
		color: var(--text-3);
		text-transform: uppercase;
		letter-spacing: 0.04em;
		white-space: nowrap;
	}
	.t {
		flex: 1 1 auto;
		min-width: 0;
		font-size: var(--font-size-sm);
		font-weight: var(--fw-tap);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>

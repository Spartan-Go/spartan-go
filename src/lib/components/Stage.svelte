<script>
	import { fmtDate, clockParts, longCountdown } from '#lib/schedule/time.js';
	import { fmtTime, typeLabel, typeColor, segColor } from '#lib/schedule/engine.js';
	import { stageMeta, greeting, railSegments } from '#lib/schedule/home.js';
	import WeekStrip from './WeekStrip.svelte';
	import Facts from './Facts.svelte';

	/** @type {{ M: import('#lib/schedule/home.js').StageModel, today: {y:number,m:number,d:number} }} */
	let { M, today } = $props();

	const eyebrowDate = $derived(
		fmtDate(M.p.y, M.p.m, M.p.d, { weekday: 'long', month: 'long', day: 'numeric' })
	);

	// The big clock: mm:ss to the next bell, or days/hours to the next first bell.
	const clock = $derived.by(() => {
		if (M.target === null) {
			if (M.away == null) return null;
			const c = longCountdown(M.away);
			return { main: c.main, tail: ' ' + c.tail, urgent: false };
		}
		const left = M.target - M.nowMin;
		const c = clockParts(left);
		return { main: c.main, tail: ':' + c.sec, urgent: left <= 1 };
	});

	// The day bar shows today, or on a day off, the shape of the day you're waiting for.
	const rail = $derived.by(() => {
		const live = M.real.length > 0;
		const src = live
			? { periods: M.periods, start: M.dayStart, end: M.dayEnd }
			: M.next
				? { periods: M.next.periods, start: M.next.dayStart, end: M.next.dayEnd }
				: null;
		if (!src) return null;
		const span = src.end - src.start || 1;
		return {
			segs: railSegments(src.periods, src.start, src.end).map((s) => ({
				...s,
				cls: !live ? 'future' : M.nowMin >= s.p.end ? 'past' : M.nowMin < s.p.start ? 'future' : ''
			})),
			mark:
				live && M.nowMin >= src.start && M.nowMin <= src.end
					? Math.max(0, Math.min(100, ((M.nowMin - src.start) / span) * 100))
					: null,
			start: src.start,
			end: src.end
		};
	});
</script>

<div class="stage-main">
	<div class="stage-eyebrow">
		{eyebrowDate} <span class="swatch" style:background={typeColor(M.type)}></span>
		{typeLabel(M.type)}
	</div>
	<div class="stage-greet">{greeting(M.p.hour)}</div>
	<div>
		<div class="stage-state">{M.state}</div>
		{#key M.title}<h1 class="stage-title">{M.title}</h1>{/key}
		<div class="stage-meta">{stageMeta(M)}</div>
	</div>
	<div>
		<!-- No countdown after the last bell: leave no empty clock-sized gap. -->
		{#if clock}
			<div class="stage-clock" class:urgent={clock.urgent}>
				{clock.main}<span class="sec">{clock.tail}</span>
			</div>
		{/if}
		<div class="stage-clock-label">{M.label}</div>
	</div>
	{#if rail}
		<div>
			<div class="stage-rail">
				{#each rail.segs as s, i (i)}
					<i class={s.cls} style:flex-basis="{s.basis}%" style:background={segColor(s.p)}></i>
				{/each}
				{#if rail.mark !== null}<span class="nowmark" style:left="{rail.mark}%"></span>{/if}
			</div>
			<div class="stage-ends">
				<span>{fmtTime(rail.start)}</span><span>{fmtTime(rail.end)}</span>
			</div>
		</div>
	{/if}
	<WeekStrip {today} />
	<Facts {M} {today} />
</div>

<style>
	.stage-main {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
		min-width: 0;
	}
	.stage-eyebrow {
		font-size: var(--font-size-sm);
		font-weight: var(--fw-caps);
		letter-spacing: 0.09em;
		text-transform: uppercase;
		color: var(--text-3);
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}
	.stage-greet {
		font-size: clamp(22px, 3vw, 34px);
		font-weight: var(--fw-tap);
		letter-spacing: -0.02em;
		color: var(--text-2);
		line-height: 1.1;
	}
	.stage-state {
		font-size: var(--font-size-sm);
		font-weight: var(--fw-caps);
		letter-spacing: 0.09em;
		text-transform: uppercase;
		color: var(--accent);
		margin-bottom: var(--space-2);
	}
	/* line-height .95 puts the "y" of "Monday" below the line box, so the space
	   under the headline has to be explicit or it collides with the meta line.
	   {#key} remounts it on change, so the entrance animation finally plays. */
	.stage-title {
		font-size: clamp(40px, 7.5vw, 92px);
		font-weight: var(--fw-tap);
		letter-spacing: -0.035em;
		line-height: 0.95;
		margin: 0 0 var(--space-4);
		animation: briefIn 0.45s cubic-bezier(0.2, 0.9, 0.3, 1);
	}
	.stage-meta {
		font-size: var(--font-size-md);
		color: var(--text-2);
	}
	.stage-clock {
		font-size: clamp(64px, 13vw, 168px);
		font-weight: var(--fw-tap);
		letter-spacing: -0.05em;
		line-height: 0.88;
		font-variant-numeric: tabular-nums;
		margin: 0;
		min-height: 0.88em;
	}
	.stage-clock .sec {
		color: var(--text-2);
	}
	.stage-clock.urgent {
		color: var(--accent);
	}
	.stage-clock.urgent .sec {
		animation: stageBreathe 1s ease-in-out infinite;
	}
	.stage-clock-label {
		font-size: var(--font-size-sm);
		color: var(--text-3);
		margin-top: var(--space-2);
	}
	/* The day bar. Thick enough that the SHAPE of the day reads at a glance. */
	.stage-rail {
		position: relative;
		display: flex;
		gap: 2px;
		height: 22px;
		border-radius: var(--radius-pill);
		background: var(--ring-track);
		overflow: visible;
	}
	.stage-rail i {
		height: 100%;
		border-radius: 3px;
		min-width: 3px;
		display: block;
	}
	.stage-rail i:first-child {
		border-top-left-radius: var(--radius-pill);
		border-bottom-left-radius: var(--radius-pill);
	}
	.stage-rail i:last-of-type {
		border-top-right-radius: var(--radius-pill);
		border-bottom-right-radius: var(--radius-pill);
	}
	.stage-rail i.past {
		opacity: 0.34;
	}
	.stage-rail i.future {
		opacity: 0.55;
	}
	/* The marker is now the SAME element every second, so this transition finally runs. */
	.stage-rail .nowmark {
		position: absolute;
		top: -5px;
		bottom: -5px;
		width: 3px;
		border-radius: 3px;
		background: var(--text);
		box-shadow: 0 0 0 2px var(--bg);
		transform: translateX(-50%);
		transition: left 1s linear;
	}
	.stage-ends {
		display: flex;
		justify-content: space-between;
		font-size: var(--font-size-xs);
		color: var(--text-3);
		font-variant-numeric: tabular-nums;
	}
</style>

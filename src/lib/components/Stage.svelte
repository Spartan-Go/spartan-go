<script>
	import { untrack } from 'svelte';
	import { fmtDate, clockParts, longCountdown } from '#lib/schedule/time.js';
	import { fmtTime, typeLabel, typeColor, segColor } from '#lib/schedule/engine.js';
	import { stageMeta, greeting, railSegments } from '#lib/schedule/home.js';
	import WeekStrip from './WeekStrip.svelte';
	import Facts from './Facts.svelte';
	import { wallpaper } from '#lib/state/wallpaper.svelte.js';

	/** @type {{ M: import('#lib/schedule/home.js').StageModel, today: {y:number,m:number,d:number} }} */
	let { M, today } = $props();

	// The title's entrance plays when it CHANGES (it remounts), never on first
	// paint, where it would hold the page's largest text at opacity 0.
	const firstTitle = untrack(() => M.title);
	let titleChanged = $state(false);
	$effect.pre(() => {
		if (M.title !== firstTitle) titleChanged = true;
	});

	const meta = $derived(stageMeta(M));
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

	// The countdown as plain text for assistive tech: "12:34 until the bell" is what the digits say.
	// One element carries it (role="timer"), so it can be restyled, glass digits included, without
	// touching how it is read.
	const clockText = $derived(clock ? `${clock.main}${clock.tail} ${M.label}`.trim() : '');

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
	<!-- With a wallpaper on, the hero (everything that would sit bare on the photo) is one big Regular glass
	     card: the glass cards of the design system, copy in --text-primary. Without one it is not a card at
	     all, just the same column on the flat ground. Facts is a solid card and stays outside it. -->
	<div class="stage-plate plate" class:glass={wallpaper.src}>
		<!-- One caption line: the greeting, the date and the day type. -->
		<div class="stage-eyebrow">
			<span>{greeting(M.p.hour)} &middot; {eyebrowDate}</span>
			<span class="swatch" style:background={typeColor(M.type)}></span>
			<span>{typeLabel(M.type)}</span>
		</div>
		<div class="stage-head">
			<div class="stage-state">{M.state}</div>
			{#key M.title}<h1 class="stage-title" class:enter={titleChanged}>{M.title}</h1>{/key}
			{#if meta}<div class="stage-meta">{meta}</div>{/if}
			<!-- No countdown after the last bell: the label sits with the title,
		     not in an empty clock-sized gap. -->
			{#if !clock && M.label}<div class="stage-meta">{M.label}</div>{/if}
		</div>
		{#if clock}
			<div class="stage-time">
				<div class="stage-clock" class:urgent={clock.urgent} role="timer" aria-label={clockText}>
					{clock.main}<span class="sec">{clock.tail}</span>
				</div>
				<div class="stage-clock-label">{M.label}</div>
			</div>
		{/if}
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
	</div>
	<Facts {M} {today} />
</div>

<style>
	.stage-main {
		display: flex;
		flex-direction: column;
		gap: var(--space-6);
		min-width: 0;
	}
	/* The hero column. Layout-identical to before without a wallpaper (the same flex column and gap that
	   .stage-main used to be); with one it is a card, so it takes padding. */
	.stage-plate {
		display: flex;
		flex-direction: column;
		gap: var(--space-6);
		min-width: 0;
	}
	.stage-plate:global(.glass) {
		padding: var(--space-6);
	}
	@media (max-width: 520px) {
		.stage-plate:global(.glass) {
			padding: var(--space-5);
		}
	}
	.stage-eyebrow {
		font-size: var(--font-size-sm);
		font-weight: var(--fw-caps);
		line-height: var(--leading-normal);
		letter-spacing: var(--tracking-wide);
		text-transform: uppercase;
		color: var(--text-secondary);
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
	}
	/* State, title and meta are one block: tight proximity inside, the larger
	   gap of the column outside. */
	.stage-head {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}
	.stage-state {
		font-size: var(--font-size-sm);
		font-weight: var(--fw-caps);
		line-height: var(--leading-normal);
		letter-spacing: var(--tracking-wide);
		text-transform: uppercase;
		color: var(--accent-text);
	}
	/* The hero line. {#key} remounts it on change, so the entrance plays. */
	.stage-title {
		font-size: var(--font-size-6xl);
		font-weight: var(--fw-hero);
		letter-spacing: var(--tracking-tighter);
		line-height: var(--leading-tight);
	}
	.stage-title.enter {
		animation: briefIn 0.35s var(--ease-spring);
	}
	.stage-meta {
		font-size: var(--type-secondary);
		line-height: var(--leading-relaxed);
		color: var(--text-secondary);
	}
	.stage-clock {
		font-size: var(--font-size-clock);
		font-weight: var(--fw-tap);
		letter-spacing: var(--tracking-tightest);
		line-height: var(--leading-tight);
		font-variant-numeric: tabular-nums;
		min-height: 1em;
	}
	.stage-clock .sec {
		color: var(--text-secondary);
	}
	.stage-clock.urgent {
		color: var(--accent-text);
	}
	.stage-clock.urgent .sec {
		animation: stageBreathe 1s var(--ease) infinite;
	}
	.stage-clock-label {
		font-size: var(--type-fine);
		font-weight: var(--fw-small);
		color: var(--text-secondary);
		margin-top: var(--space-2);
	}
	/* The day bar. Thick enough that the SHAPE of the day reads at a glance. */
	.stage-rail {
		position: relative;
		display: flex;
		gap: 2px;
		height: var(--space-5);
		border-radius: var(--radius-pill);
		background: var(--ring-track);
		overflow: visible;
	}
	.stage-rail i {
		height: 100%;
		border-radius: var(--radius-pill);
		min-width: 3px;
		display: block;
	}
	.stage-rail i.past {
		opacity: 0.34;
	}
	.stage-rail i.future {
		opacity: 0.55;
	}
	/* The marker is the SAME element every second, so this transition runs. */
	.stage-rail .nowmark {
		position: absolute;
		top: calc(-1 * var(--space-1));
		bottom: calc(-1 * var(--space-1));
		width: 3px;
		border-radius: var(--radius-pill);
		background: var(--text-primary);
		box-shadow: 0 0 0 2px var(--bg);
		transform: translateX(-50%);
		transition: left 1s linear;
	}
	.stage-ends {
		display: flex;
		justify-content: space-between;
		margin-top: var(--space-2);
		font-size: var(--type-fine);
		font-weight: var(--fw-small);
		color: var(--text-secondary);
		font-variant-numeric: tabular-nums;
	}
</style>

<script>
	import { untrack } from 'svelte';
	import { fmtDate } from '#lib/schedule/time.js';
	import { fmtTime, typeLabel, typeColor, segColor } from '#lib/schedule/engine.js';
	import { stageMeta, greeting, railSegments, clockModel } from '#lib/schedule/home.js';
	import WeekStrip from './WeekStrip.svelte';
	import Facts from './Facts.svelte';
	import StageClock from './StageClock.svelte';
	import { wallpaper } from '#lib/state/wallpaper.svelte.js';
	import { yourName } from '#lib/state/yourName.svelte.js';
	import { cleanName } from '#lib/state/yourName.js';
	import { titleTier, holdTogether } from '#lib/ui/hero.js';

	/** @type {{ M: import('#lib/schedule/home.js').StageModel, today: {y:number,m:number,d:number} }} */
	let { M, today } = $props();

	// The title's entrance plays when it CHANGES (it remounts), never on first
	// paint, where it would hold the page's largest text at opacity 0.
	const firstTitle = untrack(() => M.title);
	let titleChanged = $state(false);
	$effect.pre(() => {
		if (M.title !== firstTitle) titleChanged = true;
	});

	// The line under the title, its times and counts held whole, so a narrow phone wraps it between parts (src/lib/ui/hero.js).
	const meta = $derived(holdTogether(stageMeta(M)));
	// The first name a student typed in Settings, or '' (the usual case: nothing below changes). It is read here, on its own,
	// and never goes into M, which Ask and the briefing also read. Cleaned again on the way in: a saved value is only text.
	const name = $derived(cleanName(yourName.value));
	const eyebrowDate = $derived(
		fmtDate(M.p.y, M.p.m, M.p.d, { weekday: 'long', month: 'long', day: 'numeric' })
	);

	// The big clock counts down in whole minutes (rounded up), and in seconds only in the last minute. clockModel gives
	// strings and a boolean, so nothing downstream runs (or touches the DOM) until the text really changes.
	const clock = $derived(clockModel(M, { seconds: true }));
	const main = $derived(clock.main);
	const tail = $derived(clock.tail);
	// "12 minutes", spelled out for assistive tech: the digits say "12 min", the timer says the same thing in words.
	const spoken = $derived(clock.spoken);
	// The last minute: the tail breathes, calmly (the digits already say "45 sec").
	const urgent = $derived(clock.urgent);
	const hasClock = $derived(clock.hasClock);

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

{#snippet head()}
	<!-- One caption line: the greeting, the date and the day type. With a name the greeting becomes its own quiet line
	     above (once, by the school's clock) and the caption keeps the date and the type, so nothing is said twice. -->
	<div class="stage-eyebrow">
		{#if name}
			<p class="stage-hello">{greeting(M.p.hour)}, <bdi>{name}</bdi></p>
			<span>{eyebrowDate}</span>
		{:else}
			<span>{greeting(M.p.hour)}&nbsp;&middot; {eyebrowDate}</span>
		{/if}
		<!-- The colour dot and its word are one unit, so a narrow card wraps before the pair, never between them
		     ("a status colour always travels with its word"). -->
		<span class="stage-type"
			><span class="swatch" style:background={typeColor(M.type)}></span>{typeLabel(M.type)}</span
		>
	</div>
	<div class="stage-head">
		<div class="stage-state">{M.state}</div>
		{#key M.title}<h1 class="stage-title" class:enter={titleChanged} data-len={titleTier(M.title)}>
				{M.title}
			</h1>{/key}
		{#if meta}<div class="stage-meta">{meta}</div>{/if}
		<!-- No countdown after the last bell: the label sits with the title,
		     not in an empty clock-sized gap. -->
		{#if !hasClock && M.label}<div class="stage-meta">{M.label}</div>{/if}
	</div>
{/snippet}

{#snippet foot()}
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
{/snippet}

<div class="stage-main">
	<!-- The hero is ONE COLUMN at every width: the eyebrow, the state, the day's name, the schedule line, then the
	     countdown on its own row under them, its caption directly under it, then the day bar and the week.
	     With a wallpaper on, the hero is Regular glass cards: the glass cards of the design system, copy in
	     --text-primary. The countdown sits BETWEEN two of them, straight on the photo, because glass digits
	     cannot sit inside glass (and a nested backdrop-filter could not see the photo): a card above it
	     (eyebrow, state, title, meta) and a card below it (day bar, week). Reading order is unchanged.
	     Without a wallpaper it is not a card at all, just one column on the flat ground. With a wallpaper
	     but no countdown (after the last bell) it is one card. Facts is a solid card and stays outside. -->
	{#if wallpaper.src && hasClock}
		<div class="stage-plate plate glass">{@render head()}</div>
		<StageClock {main} {tail} {urgent} label={M.label} {spoken} />
		<div class="stage-plate plate glass">{@render foot()}</div>
	{:else}
		<div class="stage-plate plate" class:glass={wallpaper.src}>
			{@render head()}
			{#if hasClock}<StageClock {main} {tail} {urgent} label={M.label} {spoken} />{/if}
			{@render foot()}
		</div>
	{/if}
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
		border-radius: var(--radius-xl); /* a hero glass card: radius 28 (foundations/radius, M7) */
	}
	@media (max-width: 520px) {
		.stage-plate:global(.glass) {
			padding: var(--space-5);
		}
	}
	/* A short screen (a 320x568 phone, a phone on its side): the hero is three blocks stacked (card, clock, card)
	   and the Ask button floats over the bottom, so the label under the clock must not end up beneath it. Tighter
	   gaps and card padding give back about 24px, which clears it on the smallest phones. */
	@media (max-height: 640px) {
		.stage-main,
		.stage-plate {
			gap: var(--space-4);
		}
		.stage-plate:global(.glass) {
			padding: var(--space-4);
		}
	}
	.stage-eyebrow {
		font-size: var(--font-size-sm);
		font-weight: var(--fw-caps);
		line-height: var(--leading-normal);
		letter-spacing: var(--tracking-wide);
		text-transform: uppercase;
		/* Primary ink: this line carries the day type, and under the floating capsule's shadow secondary ink measured
		   4.34:1 on the ground (4.7:1 clear of it; "where a label carries essential meaning, use text-primary"). */
		color: var(--text-primary);
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
	}
	.stage-type {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		white-space: nowrap;
	}
	/* The greeting and the date are one line until the card is too narrow for it (the wider Quicksand capitals pass a
	   295px card at 375, by 1px, and in the wallpaper card at 360 and 320), and then they split into two even lines,
	   not a full line and a lone "16". */
	.stage-eyebrow > span:first-child {
		text-wrap: balance;
	}
	/* With a name, the date is no longer the first child: it still splits into two even lines, never a lone "16". */
	.stage-hello + span {
		text-wrap: balance;
	}
	/* The hello line, only when a student typed a name in Settings. Its own row at the top of the caption (it fills the
	   row, so the date and the type wrap under it), in sentence case and a lighter weight so it stays quiet, in primary ink
	   for the same reason as the caption. One line of a fixed height whatever the name is: it never wraps (a name is cut
	   with an ellipsis), so the hero never moves when "morning" becomes "afternoon" at noon, and it has no animation. */
	.stage-hello {
		flex: 0 0 100%;
		min-width: 0;
		margin: 0;
		font-size: var(--type-secondary);
		font-weight: var(--fw-small);
		letter-spacing: normal;
		text-transform: none;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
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
		/* The hero role: the Hero display rung (68) on a phone and a tablet, the Page display rung (56) on a desktop. */
		font-size: var(--type-hero-title);
		font-weight: var(--fw-hero);
		letter-spacing: var(--tracking-tighter);
		line-height: var(--leading-tight);
		/* A name a student typed can hold a word wider than the column ("Environmental" is 312px at 48px, a 320px phone's
		   column 288px): it breaks inside the word instead of running out of the card and scrolling the page sideways. A word
		   that fits is not touched, and the app's own titles never come near. */
		overflow-wrap: anywhere;
	}
	.stage-title.enter {
		animation: briefIn 0.35s var(--ease-spring);
	}
	/* "ends 11:40 AM", "8:30 AM – 3:15 PM · 8 periods": times and counts, so the figure face. */
	.stage-meta {
		font-family: var(--font-numeric);
		/* The line under the title: Secondary text on a phone, a Lead (19) on a desktop, where it is the sentence that
		   says what the display type means. */
		font-size: var(--type-hero-lead);
		line-height: var(--leading-relaxed);
		color: var(--text-secondary);
		/* One line where it fits. Where it does not, two even lines, never a full line and one lone word. */
		text-wrap: balance;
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
	/* The day bar's end times sit under it, as before. */
	.stage-ends {
		display: flex;
		justify-content: space-between;
		margin-top: var(--space-2);
		font-family: var(--font-numeric);
		font-size: var(--type-fine);
		font-weight: var(--fw-small);
		line-height: var(--leading-fine);
		color: var(--text-secondary);
		font-variant-numeric: tabular-nums;
	}

	/* ===== A WIDE COLUMN: the title and the line under it are bounded ===== */
	/* On a desktop, a tablet and a phone on its side the title is the page's own headline, so a name the student chose
	   can never decide the height of the hero (src/lib/ui/hero.js): the long tier is one rung smaller, and the title and
	   the line under it stop at three and two lines. The descenders get room inside the clip. The gate is the window's
	   width and not the pointer (a 70-character name was ten lines tall and cut at the card's edge on an iPad);
	   651px is the first width a portrait phone never reaches (the phone column stays as it was). */
	@media (min-width: 651px) {
		.stage-title,
		.stage-meta {
			display: -webkit-box;
			-webkit-box-orient: vertical;
			overflow: hidden;
			overflow-wrap: anywhere;
		}
		.stage-title {
			-webkit-line-clamp: 3;
			line-clamp: 3;
			padding-block: 0.1em;
			margin-block: -0.1em;
		}
		.stage-title[data-len='l'] {
			font-size: var(--font-size-4xl);
		}
		.stage-meta {
			-webkit-line-clamp: 2;
			line-clamp: 2;
		}
	}
</style>

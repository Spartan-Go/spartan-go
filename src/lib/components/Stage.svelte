<script>
	import { untrack } from 'svelte';
	import { fmtDate } from '#lib/schedule/time.js';
	import { fmtTime, typeLabel, typeColor, segColor } from '#lib/schedule/engine.js';
	import { stageMeta, greeting, railSegments, clockModel } from '#lib/schedule/home.js';
	import WeekStrip from './WeekStrip.svelte';
	import Facts from './Facts.svelte';
	import StageClock from './StageClock.svelte';
	import { wallpaper } from '#lib/state/wallpaper.svelte.js';
	import { titleTier } from '#lib/hero.js';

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
	<!-- One caption line: the greeting, the date and the day type. -->
	<div class="stage-eyebrow">
		<span>{greeting(M.p.hour)}&nbsp;&middot; {eyebrowDate}</span>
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
		<div class="stage-dayrail">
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

<div class="stage-main" class:stage-main--split={wallpaper.src && hasClock}>
	<!-- With a wallpaper on, the hero is Regular glass cards: the glass cards of the design system, copy in
	     --text-primary. The countdown sits BETWEEN two of them, straight on the photo, because glass digits
	     cannot sit inside glass (and a nested backdrop-filter could not see the photo): a card above it
	     (eyebrow, state, title, meta) and a card below it (day bar, week). Reading order is unchanged.
	     Without a wallpaper it is not a card at all, just one column on the flat ground. With a wallpaper
	     but no countdown (after the last bell) it is one card. Facts is a solid card and stays outside.
	     In a column 640px wide or more (a container query on the stage's column, below) the same elements are a
	     COMPOSITION, in the same DOM order: the head and the countdown side by side, the day bar and the week
	     under both. With a wallpaper the head card and the bare countdown are side by side and the foot card is
	     under them, so the glass digits still sit beside a glass card, never inside one. -->
	{#if wallpaper.src && hasClock}
		<div class="stage-plate stage-plate--head plate glass">{@render head()}</div>
		<StageClock {main} {tail} {urgent} label={M.label} {spoken} />
		<div class="stage-plate stage-plate--foot plate glass">{@render foot()}</div>
	{:else}
		<div class="stage-plate plate" class:glass={wallpaper.src} class:has-clock={hasClock}>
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

	/* ===== A DESKTOP IS NOT A STRETCHED PHONE: the hero in a wide column ===== */
	/* On a desktop, a tablet and a phone on its side the title is the page's own headline, so a name the student chose
	   can never decide the height of the hero (src/lib/hero.js): the long tier is one rung smaller, and the title and
	   the line under it stop at three and two lines. The descenders get room inside the clip. The gate is the window's
	   width and not the pointer, because the head is a half-width column on an iPad as on a desktop (a 70-character name
	   was ten lines tall and cut at the card's edge there); 651px is the first width a portrait phone never reaches (the
	   phone column stays as it was). */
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
	/* The composition. The stage's column is a size container (container-name hero, src/routes/+page.svelte), so this
	   is decided by the width the hero is given, not by the window: a sidebar takes 252px of it. 640px is room for a
	   head of about 290px beside numerals of about 340 (115px digits, over the 96px glass floor), and it is the least
	   that keeps the hero, the day bar and the week above the fold of a 1280x720 window with the sidebar on and a
	   wallpaper (the stage's column is 664px there); at 720 the three glass blocks were stacked and the week was
	   under the fold. Below it nothing changes: it is the one column above.
	   The columns are fractions of the column and never the numerals' own width, so the zone the numerals are fitted
	   to (StageClock.svelte measures it) does not depend on the size they end up at. */
	@container hero (min-width: 640px) {
		/* The head is half a column here, on a tablet as on a desktop: the roles of a desktop hero (the Page display rung,
		   a Lead under it, Secondary text under the numerals), whatever the pointer. */
		.stage-main {
			--type-hero-title: var(--font-size-5xl);
			--type-hero-lead: var(--font-size-lg);
			--type-hero-label: var(--font-size-md);
		}
		/* Without a wallpaper (one plate): eyebrow over the head on the left, the countdown on the right across both, and
		   the day bar and the week under them. The head sits on the numerals' baseline: its last line is level with the
		   label. */
		.stage-plate.has-clock:not(:global(.glass)) {
			display: grid;
			/* the same columns as the wallpaper's split below, so the numerals have the same cell on either ground */
			grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
			grid-template-rows: auto 1fr;
			grid-template-areas:
				'eyebrow time'
				'head time'
				'rail rail'
				'week week';
			gap: var(--card-gap);
		}
		.stage-plate.has-clock:not(:global(.glass)) > .stage-eyebrow {
			grid-area: eyebrow;
		}
		.stage-plate.has-clock:not(:global(.glass)) > .stage-head {
			grid-area: head;
			align-self: end;
		}
		.stage-plate.has-clock:not(:global(.glass)) > :global(.stage-time) {
			grid-area: time;
			align-self: end;
		}
		.stage-plate.has-clock:not(:global(.glass)) > .stage-dayrail {
			grid-area: rail;
		}
		.stage-plate.has-clock:not(:global(.glass)) > :global(.stage-week) {
			grid-area: week;
		}
		/* With a wallpaper: the head card and the bare countdown on one row (the head a little narrower, the numerals
		   a little wider), the foot card and the facts under both. The countdown is centred on the card's height. */
		.stage-main--split {
			display: grid;
			grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
			grid-template-areas:
				'head time'
				'foot foot'
				'facts facts';
			gap: var(--card-gap);
		}
		.stage-main--split > .stage-plate--head {
			grid-area: head;
		}
		.stage-main--split > :global(.stage-time) {
			grid-area: time;
			justify-content: center;
		}
		.stage-main--split > .stage-plate--foot {
			grid-area: foot;
		}
		.stage-main--split > :global(.facts-wrap) {
			grid-area: facts;
		}
	}
</style>

<script>
	import { wallpaper } from '#lib/state/wallpaper.svelte.js';
	import { clockName } from '#lib/schedule/home.js';
	import {
		chooseClockStyle,
		clockGround,
		clockSizes,
		plateMinWidth
	} from '#lib/clock/clock-style.js';
	import { mainDigits, isShortCount, sizingTails, widestEm } from '#lib/clock/clock-glyphs.js';
	import { computedTokens, parsePx } from '#lib/ui/tokens.js';
	import { fontsEpoch } from '#lib/state/fonts.svelte.js';
	import ClockDigits from './ClockDigits.svelte';

	/**
	 * The big countdown and its label. Two looks, chosen here and exposed as data-clock-style (see
	 * src/lib/clock/clock-style.js): solid (plain two-tone ink: the flat ground, which is every screen until a student picks
	 * a wallpaper) and plate (ink on a Regular glass capsule: any wallpaper). What the digits sit on is
	 * data-clock-ground, photo or flat. All of the styling is in src/app.css, keyed by those attributes.
	 * @type {{ main: string, tail: string, urgent: boolean, label: string, spoken: string }}
	 */
	let { main, tail, urgent, label, spoken } = $props();

	// ---- what the screen is showing
	let theme = $state(document.documentElement.dataset.theme ?? 'light');
	$effect(() => {
		const mo = new MutationObserver(
			() => (theme = document.documentElement.dataset.theme ?? 'light')
		);
		mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
		return () => mo.disconnect();
	});

	// ---- the layout: how wide the zone is, and how wide the digits are in em (measured in the real font)
	/** @type {HTMLElement | undefined} */
	let zone = $state();
	let zoneW = $state(0);
	let vw = $state(0);
	let vh = $state(0);
	let emW = $state(0);
	/** One digit's width in em: a one-digit value is sized as a two-digit one, so the clock does not swell at 9 min. */
	let digitEm = $state(0);

	$effect(() => {
		// fontsEpoch: the digits' width in em is a property of the font, and a late swap to Nunito (or the system face
		// on a cold load) changes it with no resize and no new text, so it is measured again when a font arrives.
		void [main, tail, zoneW, vw, vh, wallpaper.src, fontsEpoch()];
		if (!zone) return;
		// Measured on the hidden probes, at a fixed 100 px in the probe weight (--fw-clock-probe): a glyph's width is not exactly
		// proportional to its size (hinting, rounding), so measuring the real digits at whatever size they happen
		// to have would size them 2% too wide or too narrow. A minute or second count has one probe for each tail
		// (sizingTails) and the WIDER decides, so the digits keep their size at the step from "2 min" to "59 sec".
		const runs = [...zone.querySelectorAll('.clock-probe [data-run]')];
		if (!runs.length) return;
		const fs = parseFloat(getComputedStyle(runs[0]).fontSize);
		if (!fs) return;
		const rects = runs.map((r) => r.getBoundingClientRect());
		emW = widestEm(rects.map((r) => r.width / fs));
		// The character box (.g), not its slot: the slot has the window padding around it (app.css).
		const d = [...runs[0].querySelectorAll('[data-part="main"] .g')].find((e) =>
			/\d/.test(e.textContent ?? '')
		);
		digitEm = d ? d.getBoundingClientRect().width / fs : 0;
	});

	const platePad = $derived.by(() => {
		void theme;
		// Resolved by the browser (src/lib/ui/tokens.js): the text of a token is respelled by the production minifier.
		return zone
			? (parsePx(computedTokens(zone, { pad: ['padding-left', '--clock-plate-pad'] }).pad) ?? 0)
			: 0;
	});
	const sizes = $derived(
		clockSizes({
			zoneW,
			// A one-digit minute or second (9 min, 9 sec) is sized as a two-digit one, so the clock does not swell at the
			// end of every period or at the end of every ten seconds. Hours and days change far less often and are
			// sized as they are.
			emW: emW + (isShortCount(tail) && mainDigits(main) < 2 ? digitEm : 0),
			platePad
		})
	);

	const groundKind = $derived(clockGround(!!wallpaper.src));
	const style = $derived(chooseClockStyle({ hasWallpaper: !!wallpaper.src }));

	// The plate keeps the width of a two-digit minute at 9 min, and of a two-digit second at 9 sec (plateMinWidth,
	// src/lib/clock/clock-style.js): without it the capsule would snap narrower in the first frame of "10 min" to "9 min",
	// while the digits are still sliding.
	// Set straight on the element, not through state, so it is already in place when the change animation measures.
	$effect(() => {
		// sizes.platePx: the digits' size is the token or what the column fits, whichever is less. It is worked out from the digits
		// that change, so for the length of one frame the page still holds the size of the frame before (the digit
		// measured for the new count is not in yet), and a width taken from the page then is the wrong one. The widths are
		// therefore taken at the size the digits WILL have: the measured width, scaled by wanted over actual.
		void [main, tail, style, zoneW, theme, fontsEpoch(), sizes.platePx];
		if (!zone) return;
		const face = zone.querySelector('.clock-face');
		const run = face?.querySelector('[data-run]');
		const digit = run?.querySelector('[data-part="main"] .g');
		const cs = face ? getComputedStyle(face) : null;
		const fsNow = run ? parseFloat(getComputedStyle(run).fontSize) : 0;
		const tokenFs = parsePx(computedTokens(zone, { fs: ['font-size', '--font-size-clock'] }).fs);
		const fsWant = tokenFs !== null && sizes.platePx > 0 ? Math.min(tokenFs, sizes.platePx) : fsNow;
		const k = fsNow > 0 && fsWant > 0 ? fsWant / fsNow : 1;
		const min =
			face && run && digit && cs
				? plateMinWidth({
						plate: style === 'plate',
						minutes: isShortCount(tail),
						digits: mainDigits(main),
						runW: run.getBoundingClientRect().width * k,
						digitW: digit.getBoundingClientRect().width * k,
						// padding and border, both sides: the capsule is border-box, so its width is the run plus these
						frameW:
							parseFloat(cs.paddingLeft) +
							parseFloat(cs.paddingRight) +
							parseFloat(cs.borderLeftWidth) +
							parseFloat(cs.borderRightWidth)
					})
				: null;
		if (min === null) zone.style.removeProperty('--clock-plate-min');
		else zone.style.setProperty('--clock-plate-min', min + 'px');
	});

	// The countdown is one element: role="timer" has no live announcements by default (aria-live is off), so a
	// screen reader gives the time when you reach it and does not speak every minute, or, in the last minute, every
	// second; the glyphs are painted and hidden from it, so the digits are never read twice. The visible label below
	// is part of the name ("45 seconds until the bell").
	const name = $derived(clockName(spoken, label));
</script>

<svelte:window bind:innerWidth={vw} bind:innerHeight={vh} />

<div
	class="stage-time"
	data-clock-style={style}
	data-clock-ground={groundKind}
	bind:clientWidth={zoneW}
	bind:this={zone}
	style:--clock-fit-ink={sizes.inkPx ? sizes.inkPx + 'px' : undefined}
	style:--clock-fit-plate={sizes.platePx ? sizes.platePx + 'px' : undefined}
>
	<div class={['clock-face', style === 'plate' && 'glass plate plate-clock']}>
		<div
			class="stage-clock"
			class:urgent
			role="timer"
			aria-label={name}
			data-clock-style={style}
			data-clock-ground={groundKind}
		>
			<ClockDigits {main} {tail} />
		</div>
	</div>
	<!-- Never shown: the same digits at a fixed size, to measure how wide they are in em (one copy for each tail the
	     size must cover: "min" and "sec" for a minute or second count). The box is 0 by 0 and clips, so a wide copy
	     can never add scrollable width to the page. -->
	<div class="clock-probe-box" aria-hidden="true">
		{#each sizingTails(tail) as t (t)}
			<div class="stage-clock clock-probe" data-clock-style="probe">
				<ClockDigits {main} tail={t} still />
			</div>
		{/each}
	</div>
	<!-- The text is in a span: a child of .glass is raised above its ::before tint, a bare text node is not. A glass
	     chip is for a label floating over a photo: on the flat ground the label is plain text. -->
	<div
		class={['stage-clock-label', urgent && 'urgent', style === 'plate' && 'glass plate plate-chip']}
		aria-hidden="true"
	>
		<span>{label}</span>
	</div>
</div>

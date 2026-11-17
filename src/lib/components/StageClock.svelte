<script>
	import { wallpaper } from '#lib/state/wallpaper.svelte.js';
	import { wallpaperInfo, releaseWallpaperInfo } from '#lib/state/wallpaper-photo.js';
	import { clockName } from '#lib/schedule/home.js';
	import { chooseClockStyle, clockSizes, plateMinWidth } from '#lib/clock-style.js';
	import { mainDigits } from '#lib/clock-glyphs.js';
	import { trackGround } from '#lib/glass-ground.js';
	import {
		photoRegion,
		photoPoint,
		regionStats,
		scrollOffsets,
		worstOf,
		legible
	} from '#lib/legibility.js';
	import { computedTokens, parseColor, parsePx } from '#lib/tokens.js';
	import { fontsEpoch } from '#lib/state/fonts.svelte.js';
	import ClockDigits from './ClockDigits.svelte';

	/**
	 * The big countdown and its label. Three looks, chosen here and exposed as data-clock-style (see
	 * src/lib/clock-style.js): solid (no wallpaper: today's ink digits), glass (a wallpaper, digits of 96 px or
	 * more, a photo that passes the legibility test) and plate (ink on a Regular glass capsule). All of the
	 * styling is in src/app.css, keyed by that attribute.
	 * @type {{ main: string, tail: string, urgent: boolean, label: string, spoken: string }}
	 */
	let { main, tail, urgent, label, spoken } = $props();

	// ---- what the screen can do, and what it is showing
	const NO_GLASS_Q =
		'(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)';
	const canClip = () =>
		typeof CSS !== 'undefined' &&
		(CSS.supports('background-clip', 'text') || CSS.supports('-webkit-background-clip', 'text'));
	/** Reduced transparency, more contrast, forced colors or no background-clip: text: no glass digits. */
	let noGlass = $state(!canClip() || matchMedia(NO_GLASS_Q).matches);
	$effect(() => {
		const mq = matchMedia(NO_GLASS_Q);
		const on = () => (noGlass = !canClip() || mq.matches);
		mq.addEventListener('change', on);
		return () => mq.removeEventListener('change', on);
	});
	let theme = $state(document.documentElement.dataset.theme ?? 'light');
	$effect(() => {
		const mo = new MutationObserver(
			() => (theme = document.documentElement.dataset.theme ?? 'light')
		);
		mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
		return () => mo.disconnect();
	});

	// ---- the photo: its size and a small grid of its colours, measured once per photo (in memory only).
	// undefined = not measured yet, null = it would not decode.
	let photo = $state(
		/** @type {import('#lib/state/wallpaper-photo.js').PhotoInfo | null | undefined} */ (undefined)
	);
	$effect(() => {
		const src = wallpaper.src;
		photo = undefined;
		if (!src) {
			// No wallpaper (never set, or just removed): nothing keeps the old photo's bytes in memory.
			releaseWallpaperInfo();
			return;
		}
		let live = true;
		wallpaperInfo(src).then((i) => live && (photo = i));
		return () => (live = false);
	});

	// ---- the layout: how wide the zone is, and how wide the digits are in em (measured in the real font)
	/** @type {HTMLElement | undefined} */
	let zone = $state();
	let zoneW = $state(0);
	let vw = $state(0);
	let vh = $state(0);
	let emW = $state(0);
	/** The run's height in em (the line box), so the copy's magnification centre is where it really is. */
	let runEm = $state(0);
	/** How far the page can scroll, for the legibility test (the clock slides over the fixed photo as it does). */
	let maxScroll = $state(0);
	/** The zone's top-left in DOCUMENT coordinates, and the photo's box in the viewport. */
	let spot = $state({ x: 0, y: 0 });
	let wbox = $state({ x: 0, y: 0, w: 0, h: 0 });
	/** One digit's width in em: a one-digit value is sized as a two-digit one, so the clock does not swell at 9 min. */
	let digitEm = $state(0);

	$effect(() => {
		// fontsEpoch: the digits' width in em is a property of the font, and a late swap to Nunito (or the system face
		// on a cold load) changes it with no resize and no new text, so it is measured again when a font arrives.
		void [main, tail, zoneW, vw, vh, wallpaper.src, fontsEpoch()];
		if (!zone || !wallpaper.src) return;
		// Measured on the hidden probe, at a fixed 100 px in the glass weight: a glyph's width is not exactly
		// proportional to its size (hinting, rounding), so measuring the real digits at whatever size they happen
		// to have would size them 2% too wide or too narrow.
		const run = zone.querySelector('.clock-probe [data-run]');
		if (!run) return;
		const fs = parseFloat(getComputedStyle(run).fontSize);
		if (!fs) return;
		const rr = run.getBoundingClientRect();
		emW = rr.width / fs;
		runEm = rr.height / fs;
		maxScroll = Math.max(0, document.documentElement.scrollHeight - innerHeight);
		// The character box (.g), not its slot: the slot has the window padding around it (app.css).
		const d = [...run.querySelectorAll('[data-part="main"] .g')].find((e) =>
			/\d/.test(e.textContent ?? '')
		);
		digitEm = d ? d.getBoundingClientRect().width / fs : 0;
		const z = zone.getBoundingClientRect();
		spot = { x: z.left + scrollX, y: z.top + scrollY };
		const img = document.querySelector('.wallpaper img');
		const b = img ? img.getBoundingClientRect() : null;
		wbox = b ? { x: b.left, y: b.top, w: b.width, h: b.height } : { x: 0, y: 0, w: vw, h: vh };
	});

	const platePad = $derived.by(() => {
		void theme;
		// Resolved by the browser (src/lib/tokens.js): the text of a token is respelled by the production minifier.
		return zone
			? (parsePx(computedTokens(zone, { pad: ['padding-left', '--clock-plate-pad'] }).pad) ?? 0)
			: 0;
	});
	const sizes = $derived(
		clockSizes({
			zoneW,
			// A one-digit minute (9 min) is sized as a two-digit one, so the clock does not swell at the end of every
			// period. Hours and days change far less often and are sized as they are.
			emW: emW + (tail === 'min' && mainDigits(main) < 2 ? digitEm : 0),
			platePad
		})
	);

	// ---- will glass digits read where the clock sits? (src/lib/legibility.js)
	const verdict = $derived.by(() => {
		void theme;
		const ph = photo;
		if (!ph || !zone || !wbox.w || !sizes.glassPx) return null;
		// Through the browser, never the token's text: the production minifier respells rgba() as #rrggbbaa, and a
		// parser written for the source text left every wallpaper on the plate in the built app (src/lib/tokens.js).
		const t = computedTokens(zone, {
			wash: ['color', '--wallpaper-wash'],
			tint: ['color', '--clock-glass-tint']
		});
		const wash = parseColor(t.wash);
		const tint = parseColor(t.tint);
		if (!wash || !tint) return null;
		// Where the ink of the digits would be, as wide as the run, centred in the zone, and only the glyph height,
		// not the whole line box. Measured on the real render (see the calibration table in legibility.js): the ink
		// runs from 0.12 to 0.90 of the font size below the top of the line box (in Nunito, the countdown's face, at
		// the glass weight: 0.134 to 0.865, measured in Chrome with measureText over "50 min", "12 min", "1h 05m",
		// "9 min", "1d 16h" and "88 min", so the box still holds it, a little wide). The photo is fixed and the page
		// scrolls, so the clock is read at several scroll offsets, from rest to the last one that still shows it,
		// and the worst reading decides: a look chosen at rest must hold wherever the clock can be seen.
		const px = sizes.glassPx;
		const w = Math.min(zoneW, emW * px);
		const x = spot.x + (zoneW - w) / 2;
		const reads = scrollOffsets({
			top: spot.y,
			height: runEm * px,
			maxScroll
		}).map((sy) => {
			const rect = { x, y: spot.y - sy + 0.12 * px, w, h: 0.78 * px };
			const ink = photoRegion({ box: wbox, photo: ph, rect, margin: 0 });
			const centre = photoPoint({
				box: wbox,
				photo: ph,
				x: x + w / 2,
				y: spot.y - sy + (runEm * px) / 2
			});
			const region = photoRegion({ box: wbox, photo: ph, rect });
			return { region, stats: regionStats(ph.grid, region, { wash, tint }, { ink, centre }) };
		});
		const rest = reads[0];
		const stats = worstOf(reads.map((r) => r.stats));
		return { ...stats, rest: rest.stats, region: rest.region, legible: legible(stats) };
	});

	const style = $derived(
		chooseClockStyle({
			hasWallpaper: !!wallpaper.src,
			ready: photo !== undefined,
			legible: !!verdict?.legible && !!photo?.url,
			glassPx: sizes.glassPx,
			noGlass
		})
	);
	/** Until the photo has been measured the look is not known: hold the clock back, do not flash a look. */
	const pending = $derived(!!wallpaper.src && photo === undefined);

	// The plate keeps the width of a two-digit minute at 9 min (plateMinWidth, src/lib/clock-style.js): without it
	// the capsule would snap narrower in the first frame of "10 min" to "9 min", while the digits are still sliding.
	// Set straight on the element, not through state, so it is already in place when the change animation measures.
	$effect(() => {
		void [main, tail, style, zoneW, theme, fontsEpoch()];
		if (!zone) return;
		const face = zone.querySelector('.clock-face');
		const run = face?.querySelector('[data-run]');
		const digit = run?.querySelector('[data-part="main"] .g');
		const cs = face ? getComputedStyle(face) : null;
		const min =
			face && run && digit && cs
				? plateMinWidth({
						plate: style === 'plate',
						minutes: tail === 'min',
						digits: mainDigits(main),
						runW: run.getBoundingClientRect().width,
						digitW: digit.getBoundingClientRect().width,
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

	const ground = $derived({
		enabled: style === 'glass',
		photo: photo ? { w: photo.w, h: photo.h } : null,
		url: photo?.url ?? ''
	});

	// The countdown is one element: role="timer" has no live announcements by default (aria-live is off), so a
	// screen reader gives the time when you reach it and does not speak every minute; the glyphs are painted
	// and hidden from it, so the digits are never read twice. The visible label below is part of the name.
	const name = $derived(clockName(spoken, label));
</script>

<svelte:window bind:innerWidth={vw} bind:innerHeight={vh} />

<div
	class="stage-time"
	data-clock-style={style}
	data-clock-pending={pending ? '' : undefined}
	data-clock-stats={import.meta.env.DEV && verdict
		? JSON.stringify({
				dead: verdict.dead,
				tex: verdict.tex,
				rest: verdict.rest,
				region: verdict.region
			})
		: undefined}
	bind:clientWidth={zoneW}
	bind:this={zone}
	use:trackGround={ground}
	style:--clock-fit-glass={sizes.glassPx ? sizes.glassPx + 'px' : undefined}
	style:--clock-fit-plate={sizes.platePx ? sizes.platePx + 'px' : undefined}
>
	<div class={['clock-face', style === 'plate' && 'glass plate plate-clock']}>
		<div class="stage-clock" class:urgent role="timer" aria-label={name} data-clock-style={style}>
			<ClockDigits {main} {tail} still={pending} />
		</div>
	</div>
	{#if wallpaper.src}
		<!-- Never shown: the same digits at a fixed size, to measure how wide they are in em. The box is 0 by 0
		     and clips, so the wide copy can never add scrollable width to the page. -->
		<div class="clock-probe-box" aria-hidden="true">
			<div class="stage-clock clock-probe" data-clock-style="probe">
				<ClockDigits {main} {tail} still />
			</div>
		</div>
	{/if}
	<!-- The text is in a span: a child of .glass is raised above its ::before tint, a bare text node is not. -->
	<div
		class={['stage-clock-label', urgent && 'urgent', style !== 'solid' && 'glass plate plate-chip']}
		aria-hidden="true"
	>
		<span>{label}</span>
	</div>
</div>

<script>
	import { onMount, tick, untrack } from 'svelte';
	import { asset } from '$app/paths';
	import { ACCENTS, PERIOD_LABELS } from '#lib/schedule/data.js';
	import { lunchDescription } from '#lib/schedule/engine.js';
	import {
		settings,
		customNames,
		customMeta,
		setSetting,
		setClassName,
		setClassMeta,
		setShareStats,
		buildShareLink
	} from '#lib/state/settings.svelte.js';
	import { enableNotify } from '#lib/state/notify.js';
	import { ondevice, checkOnDevice, downloadOnDevice } from '#lib/state/ondevice.svelte.js';
	import { ui } from '#lib/state/ui.svelte.js';
	import { wallpaper, setWallpaperFromFile, clearWallpaper } from '#lib/state/wallpaper.svelte.js';
	import { APP_VERSION } from '#lib/changelog.js';
	import { PRIVACY } from '#lib/privacy.js';
	import { statsUi, checkCollecting, clearAskCounts } from '#lib/state/stats.svelte.js';
	import Icon from '#lib/components/Icon.svelte';
	import { ICON_SM } from '#lib/icons.js';
	import { showToast } from '#lib/toast.svelte.js';

	/** @typedef {import('#lib/state/settings.svelte.js').Settings} Settings */
	/** @type {{key: keyof Settings, label: string, desc: string, opts: [string,string][]}[]} */
	const SCHOOL = [
		{
			key: 'grade',
			label: 'Grade level',
			desc: '7/8 and 9–12 have different bell times.',
			opts: [
				['middleSchool', '7 / 8'],
				['highSchool', '9–12']
			]
		}
	];
	const periodKeys = $derived(
		(settings.showP0 ? ['PERIOD_0'] : []).concat([
			'PERIOD_1',
			'PERIOD_2',
			'PERIOD_3',
			'PERIOD_4',
			'PERIOD_5',
			'PERIOD_6'
		])
	);
	/** @type {Record<string,string>} */ const LABELS = PERIOD_LABELS;
	/** @type {Record<string,string>} */ const SWATCHES = ACCENTS;

	let shareLink = $state('');
	// The result is a toast, not a label that flips back after a few seconds. The link
	// stays in the field below the button either way, so a failed copy can be done by hand.
	async function copyShare() {
		shareLink = buildShareLink(location.origin, location.pathname.replace(/settings\/?$/, ''));
		try {
			await navigator.clipboard.writeText(shareLink);
			showToast('Share link copied', { icon: 'copy' });
		} catch {
			showToast("Couldn't copy. Select the link below and copy it.", { icon: 'warn', alert: true });
		}
	}

	// On-device AI only shows where Chrome can actually run it.
	onMount(() => {
		checkOnDevice();
	});
	// A download started before a reload reports no progress here, so poll
	// until Chrome says it's done. Reads availability only; checkOnDevice runs
	// in the timer, outside the effect, so this can't loop.
	$effect(() => {
		if (ondevice.availability !== 'downloading') return;
		const id = setInterval(checkOnDevice, 5000);
		return () => clearInterval(id);
	});
	// The download keeps its permanent home in the row (the button label and the Ready tag);
	// the toasts only mark when it starts and when it ends. downloadOnDevice runs first, in
	// the click itself: Chrome only lets the download start from a fresh user gesture.
	function startDownload() {
		downloadOnDevice();
		showToast('Downloading the on-device AI. Keep this tab open.');
	}
	/** @type {string | undefined} */
	let prevAvailability;
	$effect(() => {
		const now = ondevice.availability;
		const was = prevAvailability;
		prevAvailability = now;
		// The first run only records the state, so the page-load check never raises a toast.
		if (was !== 'downloading') return;
		untrack(() => {
			if (now === 'available')
				showToast('On-device AI is ready. Ask now works offline.', { icon: 'check' });
			else if (now === 'downloadable' || now === 'unavailable')
				showToast("The download didn't finish. Try again.", { icon: 'warn', alert: true });
		});
	});
	const onDeviceShown = $derived(
		['downloadable', 'downloading', 'available'].includes(ondevice.availability)
	);
	const downloadLabel = $derived(
		ondevice.progress > 0
			? 'Downloading ' + Math.round(ondevice.progress * 100) + '%'
			: 'Downloading…'
	);

	// ---- Privacy. The first switch is the master: while it is off nothing is counted, nothing is sent, and the
	// second one (class names) is switched off too, so turning counting back on is a fresh choice about names.
	// Turning it off also forgets the Ask tallies waiting to go.
	/** @param {boolean} v */
	function onShareStats(v) {
		setShareStats(v);
		if (!v) clearAskCounts();
	}
	// The "Not collecting right now." line needs one tiny request to the server, so it is only made once the
	// Privacy card has actually been scrolled into view, and never for a student who has the switch off.
	/** @type {HTMLElement | undefined} */ let privacyCard = $state();
	let privacySeen = $state(false);
	$effect(() => {
		if (!privacyCard || privacySeen) return;
		if (typeof IntersectionObserver === 'undefined') {
			privacySeen = true;
			return;
		}
		const io = new IntersectionObserver((entries) => {
			if (entries.some((e) => e.isIntersecting)) {
				privacySeen = true;
				io.disconnect();
			}
		});
		io.observe(privacyCard);
		return () => io.disconnect();
	});
	$effect(() => {
		if (privacySeen && settings.shareStats) untrack(() => checkCollecting());
	});

	// ---- wallpaper. The file input is hidden; the "Choose photo" button opens it, so the control is a real
	// button that the keyboard and a screen reader reach. The result is a toast (set, removed, or the error).
	/** @type {HTMLInputElement | undefined} */ let wallInput = $state();
	/** @type {HTMLButtonElement | undefined} */ let wallChoose = $state();
	/** @param {Event & { currentTarget: HTMLInputElement }} e */
	async function pickWallpaper(e) {
		const input = e.currentTarget;
		const file = input.files?.[0];
		// Reset first, so choosing the same file again still fires a change.
		input.value = '';
		await setWallpaperFromFile(file);
	}
	async function removeWallpaper() {
		clearWallpaper();
		// The Remove button is gone now; keep keyboard focus in the row.
		await tick();
		wallChoose?.focus();
	}
</script>

<svelte:head><title>Settings · Spartan Go</title></svelte:head>

{#snippet seg(
	/** @type {keyof Settings} */ key,
	/** @type {[string,string][]} */ opts,
	/** @type {string} */ label
)}
	<div class="seg" role="group" aria-label={label}>
		{#each opts as [v, label] (v)}
			<button
				class:is-active={String(settings[key]) === v}
				aria-pressed={String(settings[key]) === v}
				onclick={() => setSetting(key, /** @type {any} */ (v))}>{label}</button
			>
		{/each}
	</div>
{/snippet}

<!-- A section caption. With a wallpaper on it is a Regular glass label chip, so it never sits bare on the photo. -->
{#snippet caption(/** @type {string} */ text)}
	<h2 class="eyebrow plate plate-chip" class:glass={wallpaper.src}><span>{text}</span></h2>
{/snippet}

<!-- The shipped switch (52 by 32): a real checkbox (role=switch) under a drawn track and knob. -->
{#snippet toggle(
	/** @type {boolean} */ checked,
	/** @type {(v:boolean)=>void | Promise<void>} */ onchange,
	/** @type {string} */ label,
	/** @type {boolean} */ disabled = false
)}
	<label class="switch">
		<input
			type="checkbox"
			role="switch"
			{checked}
			{disabled}
			aria-label={label}
			onchange={async (e) => {
				const el = e.currentTarget;
				await onchange(el.checked);
				// A change that was refused (notifications blocked) assigns the setting its own
				// value, so nothing re-renders; put the switch back to what the setting says.
				el.checked = checked;
			}}
		/>
	</label>
{/snippet}

<div class="settings-wrap">
	<!-- With a wallpaper on, the title sits on a Regular glass plate instead of bare on the photo. -->
	<h1 class="set-title plate plate-title" class:glass={wallpaper.src}><span>Settings</span></h1>

	<!-- Grouped idiom: a caption on the ground, and a solid white card of rows
	     beneath it with a hairline between rows. -->
	<section class="group">
		{@render caption('Your school')}
		<div class="surface rows">
			{#each SCHOOL as row (row.key)}
				<div class="setting stack">
					<div>
						<div class="lbl">{row.label}</div>
						<div class="desc">{row.desc}</div>
					</div>
					{@render seg(row.key, row.opts, row.label)}
				</div>
			{/each}
			<div class="setting stack">
				<!-- Live: updates as you change grade, lunch or 24-hour time (BUG-SET-03). -->
				<div>
					<div class="lbl">Lunch</div>
					<div class="desc">{lunchDescription()}</div>
				</div>
				{@render seg(
					'lunchSlot',
					[
						['auto', 'Auto'],
						['early', 'Early'],
						['late', 'Late']
					],
					'Lunch'
				)}
			</div>
			<div class="setting">
				<div>
					<div class="lbl">Show Period 0</div>
					<div class="desc">Only if you have a zero period.</div>
				</div>
				{@render toggle(settings.showP0, (v) => setSetting('showP0', v), 'Show Period 0')}
			</div>
			<div class="setting">
				<div>
					<div class="lbl">24-hour time</div>
					<div class="desc">Show 15:30 instead of 3:30 PM.</div>
				</div>
				{@render toggle(settings.h24, (v) => setSetting('h24', v), '24-hour time')}
			</div>
		</div>
	</section>

	<section class="group">
		{@render caption('Display')}
		<div class="surface rows">
			<div class="setting stack">
				<div>
					<div class="lbl">Navigation</div>
					<div class="desc">Top bar, or a left sidebar on wide screens.</div>
				</div>
				{@render seg(
					'nav',
					[
						['top', 'Top bar'],
						['side', 'Sidebar']
					],
					'Navigation'
				)}
			</div>
		</div>
	</section>

	<section class="group">
		{@render caption('Appearance')}
		<div class="surface rows">
			<div class="setting stack">
				<div>
					<div class="lbl">Theme</div>
					<div class="desc">Light, dark, or match your device.</div>
				</div>
				{@render seg(
					'appearance',
					[
						['light', 'Light'],
						['dark', 'Dark'],
						['system', 'Auto']
					],
					'Theme'
				)}
			</div>
			<div class="setting stack">
				<div>
					<div class="lbl">Accent color</div>
					<div class="desc">Tints buttons, today, and highlights.</div>
				</div>
				<div class="swatches" role="group" aria-label="Accent color">
					{#each Object.keys(SWATCHES) as k (k)}
						<button
							class="swatch-btn"
							class:on={settings.accent === k}
							aria-label={k}
							aria-pressed={settings.accent === k}
							style:--swatch={SWATCHES[k]}
							onclick={() => setSetting('accent', k)}
						></button>
					{/each}
				</div>
			</div>
			<div class="setting stack">
				<div>
					<div class="lbl" id="wall-lbl">Wallpaper</div>
					<div class="desc">Use a photo as your background.</div>
				</div>
				<div class="wall-actions" role="group" aria-labelledby="wall-lbl">
					{#if wallpaper.src}
						<img class="wall-thumb" src={wallpaper.src} alt="Your current wallpaper" />
					{/if}
					<button
						class="btn btn--compact"
						data-glass-interact
						bind:this={wallChoose}
						onclick={() => wallInput?.click()}><span>Choose photo</span></button
					>
					{#if wallpaper.src}
						<button class="btn btn--compact" data-glass-interact onclick={removeWallpaper}
							><span>Remove</span></button
						>
					{/if}
					<input
						type="file"
						accept="image/*"
						hidden
						bind:this={wallInput}
						onchange={pickWallpaper}
					/>
				</div>
			</div>
		</div>
	</section>

	<section class="group">
		{@render caption('Notifications')}
		<div class="surface rows">
			<div class="setting">
				<div>
					<div class="lbl">Class reminders</div>
					<div class="desc">Alerts before each class — while Spartan Go is open in a tab.</div>
				</div>
				{@render toggle(settings.notify, enableNotify, 'Class reminders')}
			</div>
			<div class="setting stack">
				<div>
					<div class="lbl">Remind me before</div>
					<div class="desc">How early to alert you.</div>
				</div>
				{@render seg(
					'notifyMin',
					[
						['2', '2 min'],
						['5', '5 min'],
						['10', '10 min']
					],
					'Remind me before'
				)}
			</div>
		</div>
	</section>

	{#if onDeviceShown}
		<section class="group">
			{@render caption('Offline')}
			<div class="surface rows">
				<div class="setting">
					<div>
						<div class="lbl">On-device AI</div>
						<div class="desc">
							Answers questions with no internet, using the AI built into Chrome. One-time download
							of a few GB.
						</div>
					</div>
					{#if ondevice.availability === 'available'}
						<span class="od-ready"><Icon name="check" size={ICON_SM} />Ready</span>
					{:else if ondevice.availability === 'downloading'}
						<button class="btn btn--compact od-btn" disabled><span>{downloadLabel}</span></button>
					{:else}
						<button class="btn btn--compact od-btn" data-glass-interact onclick={startDownload}
							><span>Download</span></button
						>
					{/if}
				</div>
			</div>
		</section>
	{/if}

	<section class="group">
		{@render caption('My classes')}
		<div class="surface card">
			<div class="desc lead">
				Add your class name, room, and teacher for each period. Leave blank to reset.
			</div>
			<div class="names-grid">
				{#each periodKeys as k (k)}
					<!-- Each field has a visible label. Its accessible name also carries the period,
					     so a list of fields still reads "Period 1 class name", "Period 2 class name". -->
					<div class="class-row">
						<div class="cl-label" id="cl-{k}">{LABELS[k]}</div>
						<div class="field">
							<label for="cn-{k}" id="cn-l-{k}">Class name</label>
							<input
								class="input"
								type="text"
								id="cn-{k}"
								placeholder="Class name"
								aria-labelledby="cl-{k} cn-l-{k}"
								value={customNames[k] ?? ''}
								oninput={(e) => setClassName(k, e.currentTarget.value)}
							/>
						</div>
						<div class="cl-two">
							<div class="field">
								<label for="cr-{k}" id="cr-l-{k}">Room</label>
								<input
									class="input"
									type="text"
									id="cr-{k}"
									placeholder="Room"
									aria-labelledby="cl-{k} cr-l-{k}"
									value={customMeta[k]?.room ?? ''}
									oninput={(e) => setClassMeta(k, 'room', e.currentTarget.value)}
								/>
							</div>
							<div class="field">
								<label for="ct-{k}" id="ct-l-{k}">Teacher</label>
								<input
									class="input"
									type="text"
									id="ct-{k}"
									placeholder="Teacher"
									aria-labelledby="cl-{k} ct-l-{k}"
									value={customMeta[k]?.teacher ?? ''}
									oninput={(e) => setClassMeta(k, 'teacher', e.currentTarget.value)}
								/>
							</div>
						</div>
					</div>
				{/each}
			</div>
		</div>
	</section>

	<section class="group">
		{@render caption('Share')}
		<div class="surface card">
			<div class="desc lead">
				Send your classes + settings to a friend — opening the link sets up their app instantly.
			</div>
			<!-- The one solid primary in this group. -->
			<div class="share-row">
				<button class="btn-primary btn--compact" onclick={copyShare}>Copy share link</button>
			</div>
			{#if shareLink}
				<div class="field share-link">
					<label for="share-link">Share link</label>
					<input
						class="input"
						id="share-link"
						readonly
						value={shareLink}
						onfocus={(e) => e.currentTarget.select()}
					/>
				</div>
			{/if}
		</div>
	</section>

	<section class="group" id="privacy" bind:this={privacyCard}>
		{@render caption('Privacy')}
		<div class="surface rows">
			<div class="setting">
				<div>
					<div class="lbl">{PRIVACY.stats.label}</div>
					<div class="desc">{PRIVACY.stats.desc}</div>
				</div>
				{@render toggle(settings.shareStats, onShareStats, PRIVACY.stats.label)}
			</div>
			<div class="setting">
				<div>
					<div class="lbl">{PRIVACY.classes.label}</div>
					<div class="desc">{PRIVACY.classes.desc}</div>
				</div>
				{@render toggle(
					settings.shareClasses,
					(v) => setSetting('shareClasses', v),
					PRIVACY.classes.label,
					!settings.shareStats
				)}
			</div>
			<div class="setting">
				<div>
					<div class="lbl">See exactly what is counted</div>
					<div class="desc">The full list, in plain words, of what is and is not shared.</div>
				</div>
				<button
					class="btn btn--compact"
					data-glass-interact
					aria-haspopup="dialog"
					onclick={() => (ui.privacyOpen = true)}><span>What is shared</span></button
				>
			</div>
			{#if settings.shareStats && statsUi.collecting === false}
				<div class="setting note">
					<div class="desc">{PRIVACY.notCollecting}</div>
				</div>
			{/if}
		</div>
	</section>

	<section class="group">
		{@render caption('About')}
		<div class="surface card">
			<p class="about-p">
				<b>Spartan Go</b> is a student-built bell-schedule app for La Cañada, inspired by LCHS Go.
			</p>
			<p class="about-p">
				What's different: it <b>auto-syncs the school's live calendar</b>, so minimum days,
				assemblies, and no-school days update themselves — no one has to type them in. Add your own
				class names, rooms, and teachers, pick a theme and accent, and install it like an app.
			</p>
			<p class="about-p">{PRIVACY.aboutLine}</p>
			<p class="about-p faint">
				Not an official school app. Schedule and events come from the LCUSD calendar feed.
			</p>
		</div>
	</section>

	<div class="surface rows">
		<div class="setting">
			<div>
				<div class="lbl">Update log</div>
				<div class="desc">Version {APP_VERSION} · everything that has changed, newest first.</div>
			</div>
			<button class="btn btn--compact" data-glass-interact onclick={() => (ui.logOpen = true)}
				><span>View</span></button
			>
		</div>
	</div>

	<!-- The credit lines the design system prints in its own footer (foundations/icons), word for word: the licence is a
	     link, and the changes made to the icons are listed (CC BY asks for both). -->
	<footer class="footer plate plate-note" class:glass={wallpaper.src}>
		<span
			>Made by a student · inspired by LCHS Go<br />Icons: Solar Icon Set,
			<a
				class="link"
				href="https://creativecommons.org/licenses/by/4.0/"
				target="_blank"
				rel="noopener">CC BY 4.0</a
			>, modified (resized, recoloured, secondary tone 0.45).<br />Fonts: Quicksand and Nunito,
			<a class="link" href={asset('licenses/OFL.txt')} target="_blank" rel="noopener"
				>SIL Open Font License 1.1</a
			>.</span
		>
	</footer>
</div>

<style>
	.settings-wrap {
		max-width: var(--content-max);
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-8);
	}
	.set-title {
		font-size: var(--font-size-2xl);
		letter-spacing: var(--tracking-tighter);
		line-height: var(--leading-snug);
	}
	.group {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}
	/* A card of settings rows has no padding of its own: each row carries its
	   own, with a hairline between rows. */
	.rows {
		padding: 0;
		overflow: hidden;
	}
	.setting {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-5);
		padding: var(--space-4) var(--space-5);
	}
	.setting + .setting {
		border-top: 0.5px solid var(--border);
	}
	/* A quiet line at the foot of the Privacy card: it carries no control, so it has no height to hold. */
	.setting.note {
		padding-block: var(--space-3);
	}
	.setting.note .desc {
		margin-top: 0;
	}
	/* The Privacy card is a jump target for the About line; keep it clear of the floating top bar. */
	#privacy {
		scroll-margin-top: var(--space-20);
	}
	.setting > :first-child {
		min-width: 0;
	}
	/* A control never shrinks to make room: the description wraps instead, so a
	   button keeps its full padding at 320-390px. */
	.setting > :global(.btn),
	.setting > :global(.btn-primary) {
		flex: 0 0 auto;
	}
	.lbl {
		font-weight: var(--fw-tap);
		font-size: var(--type-body);
		line-height: var(--leading-normal);
		/* "Share anonymous usage counts" no longer fits one line in a 245px column at 390 (Quicksand is wider): two even
		   lines, not a full line and a lone "counts". */
		text-wrap: balance;
	}
	.desc {
		font-size: var(--type-secondary);
		font-weight: var(--fw-small);
		line-height: var(--leading-relaxed);
		color: var(--text-secondary);
		margin-top: 2px;
	}
	.desc.lead {
		margin-top: 0;
		margin-bottom: var(--space-4);
	}
	/* The wallpaper row: a thumbnail of the saved photo, then the buttons. On a phone the row stacks
	   (like the other control rows) and the group wraps, so nothing overflows at 320px. */
	.wall-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
	}
	.wall-thumb {
		display: block;
		flex: 0 0 auto;
		width: var(--space-14);
		height: var(--space-10);
		object-fit: cover;
		border-radius: var(--radius-xs);
		border: 0.5px solid var(--border-strong);
	}
	.od-btn {
		flex: 0 0 auto;
		font-family: var(--font-numeric);
		font-variant-numeric: tabular-nums;
	}
	.od-ready {
		flex: 0 0 auto;
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		font-size: var(--type-fine);
		font-weight: var(--fw-tap);
		color: var(--text-secondary);
	}
	.od-ready :global(svg) {
		color: var(--success-text);
	}
	.swatches {
		display: inline-flex;
		gap: var(--space-2);
		flex-wrap: wrap;
		justify-content: flex-end;
	}
	/* The button is the target; the 26px disc is drawn on ::before from --swatch.
	   26px to look at on a mouse, a full 44px target on touch. */
	.swatch-btn {
		position: relative;
		width: 26px;
		height: 26px;
		padding: 0;
		border: 0;
		border-radius: var(--radius-pill);
		background: transparent;
		cursor: pointer;
	}
	.swatch-btn::before {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: var(--radius-pill);
		border: 0.5px solid var(--border-strong);
		background: var(--swatch);
		transition: transform var(--t-fast);
	}
	.swatch-btn:hover::before {
		transform: scale(1.08);
	}
	/* The gap ring is the card colour, so the swatch reads as cut out. */
	.swatch-btn.on::before {
		box-shadow:
			0 0 0 2px var(--surface),
			0 0 0 4px var(--text-primary);
	}
	.swatch-btn:focus-visible {
		box-shadow: none;
	}
	.swatch-btn:focus-visible::before {
		box-shadow:
			0 0 0 2px var(--surface),
			0 0 0 4px var(--accent-text);
	}
	@media (pointer: coarse) {
		.swatches {
			gap: 0;
		}
		.swatch-btn {
			width: 44px;
			height: 44px;
		}
		.swatch-btn::before {
			inset: calc((44px - 26px) / 2);
		}
	}
	.names-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-3);
	}
	/* Solid rows inside the card: the page ground and a hairline. Inputs on them
	   take the other ground. */
	.class-row {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: var(--space-3);
		border-radius: var(--radius-sm);
		background: var(--bg);
		border: 0.5px solid var(--border);
	}
	.class-row .input {
		--input-bg: var(--surface);
	}
	.cl-label {
		font-size: var(--font-size-sm);
		font-weight: var(--fw-tap);
		color: var(--text-secondary);
	}
	.cl-two {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
	}
	.share-row {
		display: flex;
	}
	.share-link {
		margin-top: var(--space-3);
	}
	.about-p {
		font-size: var(--type-secondary);
		font-weight: var(--fw-small);
		line-height: var(--leading-relaxed);
		color: var(--text-secondary);
		margin: 0 0 var(--space-3);
		max-width: var(--prose-max);
	}
	.about-p:last-child {
		margin-bottom: 0;
	}
	.about-p b {
		color: var(--text-primary);
	}
	.footer {
		text-align: center;
		font-size: var(--type-fine);
		font-weight: var(--fw-small);
		color: var(--text-secondary);
		line-height: var(--leading-relaxed); /* fine print: 1.5 (foundations/typography) */
		/* The credits are long lines on a 320px phone: each wraps in two even halves. */
		text-wrap: balance;
	}
	/* The licence is a link: ink with an underline (the global .link blue is under 4.5:1 on a glass plate over a photo,
	   where the design system reads accent text as ink), and its name never breaks in the middle. */
	.footer a {
		color: var(--text-primary);
		white-space: nowrap;
	}
	/* Phone: a control that needs room goes under its label, full width, so the
	   label never wraps to four lines and the swatches never break 5 + 3. Switch
	   rows stay on one line. */
	@media (max-width: 520px) {
		.names-grid {
			grid-template-columns: 1fr;
		}
		.setting {
			padding: var(--space-4);
		}
		.setting.stack {
			flex-direction: column;
			align-items: stretch;
			gap: var(--space-3);
		}
		.setting.stack .seg {
			width: 100%;
			flex-wrap: nowrap;
		}
		.setting.stack .seg button {
			flex: 1 1 0;
			padding: 0 var(--space-2);
		}
		.setting.stack .swatches {
			display: flex;
			flex-wrap: nowrap;
			justify-content: space-between;
		}
	}
	/* Eight 44px targets do not fit one phone row: lay them out 4 + 4. */
	@media (max-width: 520px) and (pointer: coarse) {
		.setting.stack .swatches {
			display: grid;
			grid-template-columns: repeat(4, 44px);
			justify-content: space-between;
		}
	}
</style>

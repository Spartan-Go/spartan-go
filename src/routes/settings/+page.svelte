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
	import { APP_VERSION } from '#lib/updates/changelog.js';
	import { cleanName, nameTooLong } from '#lib/state/yourName.js';
	import { yourName, setYourName } from '#lib/state/yourName.svelte.js';
	import { PRIVACY } from '#lib/stats/privacy.js';
	import { statsUi, checkCollecting, clearAskCounts } from '#lib/state/stats.svelte.js';
	import Icon from '#lib/components/Icon.svelte';
	import Switch from '#lib/components/Switch.svelte';
	import { ICON_SM } from '#lib/ui/icons.js';
	import { radioGroup, tabStop } from '#lib/ui/radio-group.js';
	import { showToast } from '#lib/ui/toast.svelte.js';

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
	const accentKeys = Object.keys(SWATCHES);
	// The swatches are two even sets, so a row that cannot hold all of them wraps between the sets (4 + 4) and never
	// leaves one or two alone on a second row.
	const accentSets = [
		accentKeys.slice(0, Math.ceil(accentKeys.length / 2)),
		accentKeys.slice(Math.ceil(accentKeys.length / 2))
	];

	// The name field saves as you type, like the class fields. It stops growing at the limit (in whole characters, so an
	// emoji counts as one), and when you leave it shows exactly what was kept (spaces tidied, hidden characters gone). While you
	// type, the field is yours: it is set once when the page opens and never written back, because the saved name is the
	// tidy one ("Maya " is "Maya"), and writing that back would eat the space before the next letter of "Maya Jones".
	/** The text the field showed after the last key, to put back when one more typed letter would pass the limit. */
	let nameShown = untrack(() => yourName.value);
	/** @param {Event & {currentTarget: HTMLInputElement, isComposing?: boolean, inputType?: string}} e */
	function typeName(e) {
		const el = e.currentTarget;
		// A keyboard that is still composing a word (Japanese, Chinese, a phone's word suggestions) must not have its text
		// replaced under it: only save what is kept, and tidy the field when the word is done (the compositionend event).
		if (e.isComposing) return setYourName(el.value);
		if (nameTooLong(el.value)) {
			const added = el.value.length - nameShown.length;
			if (e.inputType === 'insertText' && added > 0 && added <= 2) {
				// one more typed letter past the limit is refused where it was typed, and the caret stays put
				const at = Math.max(0, (el.selectionStart ?? 0) - added);
				el.value = nameShown;
				el.setSelectionRange(at, at);
			} else el.value = cleanName(el.value); // a paste or a drop is cut at the limit
		}
		nameShown = el.value;
		setYourName(el.value);
	}
	/** @param {Event & {currentTarget: HTMLInputElement}} e */
	function leaveName(e) {
		// Switching to another window blurs the field too, but it is still the one in front: leave the text alone then.
		if (document.activeElement === e.currentTarget) return;
		nameShown = e.currentTarget.value = yourName.value;
	}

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

<!-- One option is always selected, so a segmented control here is a radiogroup (components/segmented): one Tab
     stop, the arrow keys move and select (src/lib/ui/radio-group.js). -->
{#snippet seg(
	/** @type {keyof Settings} */ key,
	/** @type {[string,string][]} */ opts,
	/** @type {string} */ label
)}
	{@const anyOn = opts.some(([v]) => String(settings[key]) === v)}
	<div class="seg" role="radiogroup" aria-label={label} use:radioGroup>
		{#each opts as [v, text], i (v)}
			{@const on = String(settings[key]) === v}
			<button
				type="button"
				class:is-active={on}
				role="radio"
				aria-checked={on}
				tabindex={tabStop(on, anyOn, i)}
				onclick={() => setSetting(key, /** @type {any} */ (v))}>{text}</button
			>
		{/each}
	</div>
{/snippet}

<!-- A section caption. With a wallpaper on it is a Regular glass label chip, so it never sits bare on the photo. -->
{#snippet caption(/** @type {string} */ text)}
	<h2 class="eyebrow plate plate-chip" class:glass={wallpaper.src}><span>{text}</span></h2>
{/snippet}

<!-- A switch row (components/switch): the title, the hint and the Switch, all inside one <label>, so the whole row
     is the touch target (at least 44px tall) and a tap on the words flips the switch. The switch is named by the title
     and described by the hint. `onchange` may refuse the change (Class reminders with notifications blocked): the
     switch springs back. -->
{#snippet switchRow(
	/** @type {string} */ id,
	/** @type {string} */ title,
	/** @type {string} */ hint,
	/** @type {boolean} */ checked,
	/** @type {(v:boolean)=>void | Promise<void>} */ onchange,
	/** @type {boolean} */ disabled = false
)}
	<label class="setting switch-row">
		<span class="row-text">
			<span class="lbl" id="sw-{id}">{title}</span>
			<span class="desc" id="sw-{id}-d">{hint}</span>
		</span>
		<Switch {checked} {onchange} {disabled} labelledby="sw-{id}" describedby="sw-{id}-d" />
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
			{@render switchRow(
				'p0',
				'Show Period 0',
				'Only if you have a zero period.',
				settings.showP0,
				(v) => setSetting('showP0', v)
			)}
			{@render switchRow(
				'h24',
				'24-hour time',
				'Show 15:30 instead of 3:30 PM.',
				settings.h24,
				(v) => setSetting('h24', v)
			)}
			<!-- Optional. Home says hello with it. It is saved on this phone, in an item of its own, and goes nowhere else:
			     not a request, not a usage count, not the share link (the Share card says so too). -->
			<div class="setting name-row">
				<div>
					<label class="lbl" for="your-name">Your name (optional)</label>
					<div class="desc" id="your-name-d">
						Home says hello with it. It stays on this phone and is never sent anywhere.
					</div>
				</div>
				<input
					class="input"
					type="text"
					id="your-name"
					placeholder="First name"
					aria-describedby="your-name-d"
					autocomplete="off"
					autocapitalize="words"
					autocorrect="off"
					spellcheck="false"
					dir="auto"
					enterkeyhint="done"
					value={untrack(() => yourName.value)}
					oninput={typeName}
					oncompositionend={typeName}
					onblur={leaveName}
				/>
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
				<!-- One accent is always chosen: a radiogroup, as the segmented controls are. -->
				<div class="swatches" role="radiogroup" aria-label="Accent color" use:radioGroup>
					{#each accentSets as set, n (n)}
						<span class="swatch-set">
							{#each set as k (k)}
								<button
									type="button"
									class="swatch-btn"
									class:on={settings.accent === k}
									role="radio"
									aria-label={k}
									aria-checked={settings.accent === k}
									tabindex={tabStop(
										settings.accent === k,
										accentKeys.includes(settings.accent),
										accentKeys.indexOf(k)
									)}
									style:--swatch={SWATCHES[k]}
									onclick={() => setSetting('accent', k)}
								></button>
							{/each}
						</span>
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
			{@render switchRow(
				'notify',
				'Class reminders',
				'Alerts before each class — while Spartan Go is open in a tab.',
				settings.notify,
				enableNotify
			)}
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
						<span class="badge badge--success"><Icon name="check" size={ICON_SM} />Ready</span>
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

	<section class="group group--wide">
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
				Your name stays on your phone.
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
			{@render switchRow(
				'stats',
				PRIVACY.stats.label,
				PRIVACY.stats.desc,
				settings.shareStats,
				onShareStats
			)}
			{@render switchRow(
				'classes',
				PRIVACY.classes.label,
				PRIVACY.classes.desc,
				settings.shareClasses,
				(v) => setSetting('shareClasses', v),
				!settings.shareStats
			)}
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
		</div>
		<!-- An aside under the card, not a row in it (a tinted block in a hairline row reads as a box in a box). -->
		{#if settings.shareStats && statsUi.collecting === false}
			<p class="callout privacy-note" role="note"><strong>{PRIVACY.notCollecting}</strong></p>
		{/if}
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
				><span>View update log</span></button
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
	/* One readable column (--content-max, 920) on a phone, a tablet and any page narrower than 1000px. */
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
	/* The name row: the field goes under its label at every width (a text field is too wide to sit beside it), and stops
	   short of the card's edge on a big screen. */
	.setting.name-row {
		flex-direction: column;
		align-items: stretch;
		gap: var(--space-3);
	}
	.name-row .input {
		max-width: 22rem;
	}
	/* A switch row is a <label>: the whole row, 52px tall or more, is the touch target. */
	.switch-row {
		cursor: pointer;
	}
	.switch-row:has(:global(.switch:disabled)) {
		cursor: default;
	}
	/* The aside under the Privacy card. */
	.privacy-note {
		margin-top: var(--space-2);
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
	.setting > :global(.btn-primary),
	.setting > :global(.badge) {
		flex: 0 0 auto;
	}
	/* The title and the hint are spans inside a switch row's <label>, divs elsewhere: both stack. */
	.lbl,
	.desc {
		display: block;
	}
	.lbl {
		font-weight: var(--fw-tap);
		font-size: var(--type-body);
		line-height: var(--leading-normal);
		/* "Share anonymous usage counts" no longer fits one line in a 245px column at 390 (Quicksand is wider): two even
		   lines, not a full line and a lone "counts". */
		text-wrap: balance;
	}
	/* Running text keeps to a readable line (typography: 65 to 75 characters). */
	.desc {
		max-width: var(--prose-max);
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
	/* The option names here carry the meaning (Early, Late, Sidebar, Dark, 10 min), and the system's grey for an
	   inactive label measures 3.9:1 on the track (a known exception, components/segmented): "do not carry essential
	   meaning in one; set it in text-primary". The thumb and aria-checked say which option is on. */
	.setting .seg button {
		color: var(--text-primary);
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
	/* The eight swatches are two sets of four. The row takes what the label leaves (flex: 1 1 0, its least being the
	   widest set), so the real width decides: all eight in one row when they fit beside the label, and when they do not
	   the sets wrap between themselves, 4 + 4, never 6 + 2 or 7 + 1. A stacked row (the phone's, below) takes the sets
	   apart again (display: contents), so the swatches there are the row of eight, or the 4 x 2 grid, they always were. */
	.swatches {
		--swatch-gap: var(--space-2);
		display: flex;
		flex: 1 1 0;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: var(--swatch-gap);
	}
	.swatch-set {
		display: flex;
		gap: var(--swatch-gap);
	}
	/* The button is the target and the disc is drawn on ::before from --swatch. A pointer gets a 28px target (the
	   system's pointer size); touch gets a 44px one, so --pad is the room round the 28px disc. The ring that marks
	   the selected swatch and the focus ring both sit OUTSIDE the disc: the focus ring is the system's own
	   (--focus-ring), drawn on ::after just beyond the selected ring, so it shows on every swatch. */
	.swatch-btn {
		--pad: 0px;
		position: relative;
		width: var(--target-pointer);
		height: var(--target-pointer);
		padding: 0;
		border: 0;
		border-radius: var(--radius-pill);
		background: transparent;
		cursor: pointer;
	}
	.swatch-btn::before {
		content: '';
		position: absolute;
		inset: var(--pad);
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
	.swatch-btn:focus-visible::after {
		content: '';
		position: absolute;
		inset: calc(var(--pad) - var(--space-1));
		border-radius: var(--radius-pill);
		box-shadow: var(--focus-ring);
		pointer-events: none;
	}
	/* Forced colors would repaint the discs in one colour and drop the ring's shadow: keep the disc's own colour
	   (it is the thing being chosen) and mark the selected one with an outline. */
	@media (forced-colors: active) {
		.swatch-btn::before {
			forced-color-adjust: none;
		}
		.swatch-btn.on::before {
			outline: 2px solid Highlight;
			outline-offset: 3px;
		}
	}
	@media (pointer: coarse) {
		.swatches {
			--swatch-gap: 0px;
		}
		.swatch-btn {
			--pad: calc((var(--target-touch) - var(--target-pointer)) / 2);
			width: var(--target-touch);
			height: var(--target-touch);
		}
	}
	.names-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-6) var(--space-5);
	}
	/* A period is a group of three fields, shown by spacing and a label, not by a box inside the card
	   (spacing: "group, do not decorate"). The fields take the card's input fill (--bg) like every other. */
	.class-row {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}
	.cl-label {
		font-size: var(--type-fine);
		font-weight: var(--fw-tap);
		line-height: var(--leading-caps);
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
			gap: var(--space-4);
		}
		/* One column: the periods are separated by the page's hairline. */
		.class-row + .class-row {
			padding-top: var(--space-4);
			border-top: 0.5px solid var(--border);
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
			flex: initial;
			flex-wrap: nowrap;
			justify-content: space-between;
		}
		.setting.stack .swatch-set {
			display: contents;
		}
	}
	/* Eight touch targets do not fit one phone row: lay them out 4 + 4. */
	@media (max-width: 520px) and (pointer: coarse) {
		.setting.stack .swatches {
			display: grid;
			grid-template-columns: repeat(4, var(--target-touch));
			justify-content: space-between;
		}
	}

	/* ===== A WIDE PAGE: two columns of cards, on the page's own edge ===== */
	/* Settings is a page of cards and controls that is scanned, not a text that is read, and a card of rows with a control
	   at the far end is a field of empty space between a label and its control when it is wide (576px of it in a 920px
	   column on a 1240px page, and a page 2900px tall). From a PAGE 700px wide (a container query on .page: a sidebar
	   takes 252px of the window, so this is a 972px window with it and a 740px one without) the cards are two columns
	   of the page's own box, so the title and the cards start on the capsule's edge and end on the content's, and a card's
	   rows are 334px or more wide. 700 is the least that holds the eight swatches in a row (8 x 28 + 7 x 8 = 280, in a
	   column of 334 less its 40px of padding); a page narrower than that is the single column above, where a card is under
	   700px wide and the gap in a row stays under 400. The columns are CSS columns, not a grid with a column of its own: the document
	   order is the reading order (the left column from the top, then the right), the tab order is the document's, and
	   each card is whole in one column. The title, the classes card (three fields across) and the credits span both
	   columns. When the optional Offline card is there the two columns end up to 220px apart before the classes card:
	   five cards that cannot be split or reordered have no better division (the reading order is a contract). */
	@container page (min-width: 700px) {
		.settings-wrap {
			display: block;
			max-width: none;
			columns: 2;
			column-gap: var(--space-8);
		}
		/* A card is a size container only once there are columns, so a phone's card is the plain block it always was. */
		.group {
			container-type: inline-size;
			container-name: group;
		}
		.settings-wrap > * {
			break-inside: avoid;
			margin-bottom: var(--space-8);
		}
		.settings-wrap > .set-title,
		.settings-wrap > .group--wide,
		.settings-wrap > .footer {
			column-span: all;
		}
		/* A margin at the end of a column is cut off where the columns end, so the credits take the gap of their own. */
		.settings-wrap > .footer {
			margin-top: var(--space-2);
			margin-bottom: 0;
		}
		.names-grid {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
	/* A column this narrow (a page 700 to 870px wide) takes a phone's row: the control goes under its label, full width.
	   420 is under the 432px a column has when there are three (a page 1360px wide), so those never take it. */
	@container group (max-width: 420px) {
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
			flex: initial;
			flex-wrap: nowrap;
			justify-content: space-between;
		}
		.setting.stack .swatch-set {
			display: contents;
		}
		/* Eight touch targets do not fit one row of a column this narrow either: 4 + 4, as on a phone. */
		@media (pointer: coarse) {
			.setting.stack .swatches {
				display: grid;
				grid-template-columns: repeat(4, var(--target-touch));
			}
		}
	}
	/* From a page 1360px wide (a 1680px window with the top bar, and the sidebar's 252px more) the cards are three
	   columns of about 440px: at two, a column was 760px and a row's label and its control were 460px apart. */
	@container page (min-width: 1360px) {
		.settings-wrap {
			columns: 3;
		}
	}
	/* The title is a plate over a photo (a Regular glass chip, 12px 24px of padding for 13px captions), which on a 28px
	   heading was 56px tall and moved every card 35px down when a wallpaper was set. On a desktop it takes the chip's
	   padding at heading scale (4px by 16px), and without a wallpaper it reserves the same 4px above and below, so a
	   wallpaper changes the title's look and nothing's place (nor the captions', below). */
	@media (min-width: 861px) and (pointer: fine) {
		.set-title {
			padding-block: var(--space-1);
			border-block: 0.5px solid transparent; /* the chip's hairline edge, so it adds nothing when it appears */
		}
		.set-title.glass.plate-title {
			padding-inline: var(--space-4);
		}
		/* The section captions are chips over a photo (7px 14px and a hairline edge, 33px high for 17px of text), so they
		   take the same room without one, and no card moves when a wallpaper is set. */
		.group > h2.eyebrow:not(.glass) {
			padding: var(--glass-chip-pad);
			padding-inline: 0;
			border-block: 0.5px solid transparent;
		}
	}
</style>

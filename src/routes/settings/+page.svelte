<script>
	import { ACCENTS, PERIOD_LABELS } from '#lib/schedule/data.js';
	import { lunchDescription } from '#lib/schedule/engine.js';
	import {
		settings,
		customNames,
		customMeta,
		setSetting,
		setClassName,
		setClassMeta,
		buildShareLink
	} from '#lib/state/settings.svelte.js';
	import { enableNotify } from '#lib/state/notify.js';
	import { ui } from '#lib/state/ui.svelte.js';
	import { APP_VERSION } from '#lib/changelog.js';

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
	let shareLabel = $state('Copy share link');
	/** @type {ReturnType<typeof setTimeout> | undefined} */ let shareRevert;
	async function copyShare() {
		shareLink = buildShareLink(location.origin, location.pathname.replace(/settings\/?$/, ''));
		clearTimeout(shareRevert);
		try {
			await navigator.clipboard.writeText(shareLink);
			shareLabel = 'Copied';
		} catch {
			shareLabel = 'Select the link above ↑';
		}
		// It used to stay on "Select the link above" forever after a failure (BUG-SET-13).
		shareRevert = setTimeout(() => (shareLabel = 'Copy share link'), 2600);
	}
</script>

<svelte:head><title>Settings · Spartan Go</title></svelte:head>

{#snippet seg(/** @type {keyof Settings} */ key, /** @type {[string,string][]} */ opts)}
	<div class="seg" role="group">
		{#each opts as [v, label] (v)}
			<button
				class:on={String(settings[key]) === v}
				aria-pressed={String(settings[key]) === v}
				onclick={() => setSetting(key, /** @type {any} */ (v))}>{label}</button
			>
		{/each}
	</div>
{/snippet}

{#snippet toggle(
	/** @type {boolean} */ checked,
	/** @type {(v:boolean)=>void} */ onchange,
	/** @type {string} */ label
)}
	<label class="switch">
		<input
			type="checkbox"
			{checked}
			aria-label={label}
			onchange={(e) => onchange(e.currentTarget.checked)}
		/>
		<span class="track"></span><span class="knob"></span>
	</label>
{/snippet}

<div class="settings-wrap">
	<h1 class="set-title">Settings</h1>

	<div class="surface card">
		<div class="eyebrow">Your school</div>
		{#each SCHOOL as row (row.key)}
			<div class="setting">
				<div>
					<div class="lbl">{row.label}</div>
					<div class="desc">{row.desc}</div>
				</div>
				{@render seg(row.key, row.opts)}
			</div>
		{/each}
		<div class="setting">
			<!-- Live: updates as you change grade, lunch or 24-hour time (BUG-SET-03). -->
			<div>
				<div class="lbl">Lunch</div>
				<div class="desc">{lunchDescription()}</div>
			</div>
			{@render seg('lunchSlot', [
				['auto', 'Auto'],
				['early', 'Early'],
				['late', 'Late']
			])}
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

	<div class="surface card">
		<div class="eyebrow">Display</div>
		<div class="setting">
			<div>
				<div class="lbl">Navigation</div>
				<div class="desc">Top bar, or a left sidebar on wide screens.</div>
			</div>
			{@render seg('nav', [
				['top', 'Top bar'],
				['side', 'Sidebar']
			])}
		</div>
	</div>

	<div class="surface card">
		<div class="eyebrow">Appearance</div>
		<div class="setting">
			<div>
				<div class="lbl">Theme</div>
				<div class="desc">Light, dark, or match your device.</div>
			</div>
			{@render seg('appearance', [
				['light', 'Light'],
				['dark', 'Dark'],
				['system', 'Auto']
			])}
		</div>
		<div class="setting">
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
						style:background={SWATCHES[k]}
						onclick={() => setSetting('accent', k)}
					></button>
				{/each}
			</div>
		</div>
	</div>

	<div class="surface card">
		<div class="eyebrow">Notifications</div>
		<div class="setting">
			<div>
				<div class="lbl">Class reminders</div>
				<div class="desc">Alerts before each class — while Spartan Go is open in a tab.</div>
			</div>
			{@render toggle(settings.notify, enableNotify, 'Class reminders')}
		</div>
		<div class="setting">
			<div>
				<div class="lbl">Remind me before</div>
				<div class="desc">How early to alert you.</div>
			</div>
			{@render seg('notifyMin', [
				['2', '2 min'],
				['5', '5 min'],
				['10', '10 min']
			])}
		</div>
	</div>

	<div class="surface card">
		<div class="eyebrow">My classes</div>
		<div class="desc">
			Add your class name, room, and teacher for each period. Leave blank to reset.
		</div>
		<div class="names-grid">
			{#each periodKeys as k (k)}
				<div class="class-row">
					<div class="cl-label">{LABELS[k]}</div>
					<input
						class="cl-input"
						type="text"
						placeholder="Class name"
						aria-label="{LABELS[k]} class name"
						value={customNames[k] ?? ''}
						oninput={(e) => setClassName(k, e.currentTarget.value)}
					/>
					<div class="cl-two">
						<input
							class="cl-input"
							type="text"
							placeholder="Room"
							aria-label="{LABELS[k]} room"
							value={customMeta[k]?.room ?? ''}
							oninput={(e) => setClassMeta(k, 'room', e.currentTarget.value)}
						/>
						<input
							class="cl-input"
							type="text"
							placeholder="Teacher"
							aria-label="{LABELS[k]} teacher"
							value={customMeta[k]?.teacher ?? ''}
							oninput={(e) => setClassMeta(k, 'teacher', e.currentTarget.value)}
						/>
					</div>
				</div>
			{/each}
		</div>
	</div>

	<div class="surface card">
		<div class="eyebrow">Share</div>
		<div class="desc">
			Send your classes + settings to a friend — opening the link sets up their app instantly.
		</div>
		<div class="share-row"><button class="mini-btn" onclick={copyShare}>{shareLabel}</button></div>
		{#if shareLink}
			<input
				class="cl-input share-link"
				readonly
				value={shareLink}
				aria-label="Share link"
				onfocus={(e) => e.currentTarget.select()}
			/>
		{/if}
	</div>

	<div class="surface card">
		<div class="eyebrow">About</div>
		<p class="about-p">
			<b>Spartan Go</b> is a student-built bell-schedule app for La Cañada, inspired by LCHS Go.
		</p>
		<p class="about-p">
			What's different: it <b>auto-syncs the school's live calendar</b>, so minimum days,
			assemblies, and no-school days update themselves — no one has to type them in. Add your own
			class names, rooms, and teachers, pick a theme and accent, and install it like an app.
		</p>
		<p class="about-p faint">
			Not an official school app. Schedule and events come from the LCUSD calendar feed.
		</p>
	</div>

	<div class="surface card">
		<div class="setting log-row">
			<div>
				<div class="lbl">Update log</div>
				<div class="desc">Version {APP_VERSION} · everything that has changed, newest first.</div>
			</div>
			<button class="mini-btn" onclick={() => (ui.logOpen = true)}>View</button>
		</div>
	</div>

	<div class="footer">
		Made by a student · inspired by LCHS Go<br />Icons: Solar Icon Set, CC BY 4.0, modified
	</div>
</div>

<style>
	.settings-wrap {
		max-width: 900px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}
	.settings-wrap :global(.card) {
		padding: var(--space-4) var(--space-5);
	}
	.set-title {
		font-size: var(--font-size-xl);
		font-weight: var(--fw-title);
		letter-spacing: -0.02em;
		margin: 2px 4px;
	}
	.eyebrow {
		margin-bottom: 4px;
	}
	.setting {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-5);
		padding: 11px 0;
		border-top: 0.5px solid var(--border);
	}
	.setting.log-row {
		border-top: none;
		padding-top: 2px;
	}
	.lbl {
		font-weight: var(--fw-tap);
		font-size: var(--font-size-md);
	}
	.desc {
		font-size: var(--font-size-sm);
		color: var(--text-3);
		margin-top: 2px;
	}
	.swatches {
		display: inline-flex;
		gap: 8px;
		flex-wrap: wrap;
		justify-content: flex-end;
	}
	.swatch-btn {
		width: 26px;
		height: 26px;
		border-radius: 50%;
		border: 0.5px solid var(--border-strong);
		cursor: pointer;
		padding: 0;
		transition: transform var(--t-fast);
		position: relative;
	}
	.swatch-btn:hover {
		transform: scale(1.08);
	}
	.swatch-btn.on {
		box-shadow:
			0 0 0 2px var(--bg),
			0 0 0 4px var(--text);
	}
	.names-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
		margin-top: 8px;
	}
	@media (max-width: 520px) {
		.names-grid {
			grid-template-columns: 1fr;
		}
	}
	.class-row {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 12px;
		border-radius: var(--radius-md);
		background: var(--fill-soft);
		border: 0.5px solid var(--border);
	}
	.cl-label {
		font-size: var(--font-size-xs);
		font-weight: var(--fw-title);
		color: var(--text-2);
		letter-spacing: 0.02em;
	}
	.cl-input {
		width: 100%;
		border: 0.5px solid var(--border);
		background: var(--fill);
		color: var(--text);
		border-radius: var(--radius-xs);
		padding: 10px 12px;
		font-size: var(--font-size-sm);
		font-family: inherit;
	}
	.cl-input::placeholder {
		color: var(--text-3);
	}
	.cl-input:focus {
		outline: 2px solid var(--accent);
		outline-offset: 0;
	}
	.cl-two {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
	}
	.share-row {
		margin-top: 10px;
	}
	.share-link {
		margin-top: 10px;
	}
	.about-p {
		font-size: var(--font-size-sm);
		line-height: 1.6;
		color: var(--text-2);
		margin: 0 0 10px;
	}
	.about-p:last-child {
		margin-bottom: 0;
	}
	.about-p b {
		color: var(--text);
		font-weight: var(--fw-title);
	}
	.footer {
		text-align: center;
		font-size: var(--font-size-xs);
		color: var(--text-3);
		margin-top: 8px;
		line-height: 1.7;
	}
</style>

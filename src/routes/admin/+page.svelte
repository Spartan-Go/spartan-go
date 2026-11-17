<script>
	/**
	 * The owner's dashboard. Not linked from anywhere in the app, not in the offline copy, noindex. It asks for the
	 * dashboard key once (kept for this tab only), then shows what GET /api/stats/summary returned: how many
	 * devices use the app, which grade group, which settings, which versions, how Ask ends, and the class and
	 * teacher names that at least 5 students share. Counts only; there is no per-student record to show.
	 */
	import { onMount, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { admin, start, stop, signIn, refresh, signOut } from '#lib/state/admin.svelte.js';
	import {
		kpis,
		gradeSplit,
		settingGroups,
		versionAdoption,
		askUsage,
		nameBoard,
		impact,
		IMPACT_CAVEAT,
		hasCounts,
		fmtInt,
		fmtDate
	} from '#lib/adminView.js';
	import { ACCENTS, ACCENTS_DARK } from '#lib/schedule/data.js';
	import { lens } from '#lib/glass-lens.js';
	import { showToast } from '#lib/toast.svelte.js';
	import Icon from '#lib/components/Icon.svelte';
	import { ICON_SM } from '#lib/icons.js';
	import ColumnChart from '#lib/components/admin/ColumnChart.svelte';
	import SplitFigure from '#lib/components/admin/SplitFigure.svelte';
	import MeterRows from '#lib/components/admin/MeterRows.svelte';

	/** The one line each problem gets. Calm, and never says whether a key is set on the server. */
	const PROBLEMS = {
		empty: 'Type your key first.',
		badkey: "That key didn't work. Check it and try again.",
		expired: "That key isn't accepted any more. Type it again.",
		offline: "Couldn't reach the server. Check your connection and try again.",
		unavailable: "The server couldn't read the counts just now. Try again in a minute.",
		unexpected: "The server's answer wasn't what this page expects."
	};
	/** @param {string} p */
	const say = (p) => /** @type {Record<string, string>} */ (PROBLEMS)[p] ?? '';

	// ---- the key form
	let typed = $state('');
	/** @type {HTMLInputElement | undefined} */ let keyInput = $state();
	/** @type {HTMLHeadingElement | undefined} */ let heading = $state();

	/** @param {SubmitEvent} e */
	async function onSubmit(e) {
		e.preventDefault();
		const ok = await signIn(typed);
		if (ok) {
			typed = ''; // the key now lives in the tab's session and the module, not in the field
			await tick();
			heading?.focus();
		} else keyInput?.focus();
	}
	async function leave() {
		signOut();
		typed = '';
		await tick();
		keyInput?.focus();
	}

	// ---- the numbers
	const s = $derived(admin.summary);
	const counted = $derived(s ? hasCounts(s) : false);
	const k = $derived(s ? kpis(s) : null);
	const grade = $derived(s ? gradeSplit(s) : null);
	const groups = $derived(s ? settingGroups(s) : []);
	const ver = $derived(s ? versionAdoption(s) : null);
	let askRange = $state(/** @type {'latest7'|'last30'} */ ('latest7'));
	const ask = $derived(s ? askUsage(s, askRange) : null);
	const classes = $derived(s ? nameBoard(s.classes) : null);
	const teachers = $derived(s ? nameBoard(s.teachers) : null);
	const imp = $derived(s ? impact(s) : null);
	/** Shown where a card has nothing yet because no complete day had enough devices. */
	const needMore = $derived(
		s
			? `Nothing to show yet. A day needs at least ${s.minDayPings} devices before its settings are shown.`
			: ''
	);

	// The accent group draws each bar in the swatch colour the app itself uses (dark has three lighter ones).
	let dark = $state(false);
	onMount(() => {
		const root = document.documentElement;
		const read = () => (dark = root.dataset.theme === 'dark');
		read();
		const mo = new MutationObserver(read);
		mo.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
		start();
		return () => {
			mo.disconnect();
			stop();
		};
	});
	/** @param {string} key */
	const swatch = (key) => {
		/** @type {Record<string, string>} */ const light = ACCENTS;
		/** @type {Record<string, string>} */ const night = ACCENTS_DARK;
		return (dark && night[key]) || light[key];
	};

	const dailyRows = $derived(
		s
			? s.daily.map((d) => ({
					key: d.date,
					axis: fmtDate(d.date),
					title: fmtDate(d.date, 'weekday'),
					values: [d.pings]
				}))
			: []
	);
	const adoptionRows = $derived(
		ver
			? ver.byDay.map((d) => ({
					key: d.date,
					axis: fmtDate(d.date),
					title: fmtDate(d.date, 'weekday'),
					values: [d.newest, d.older]
				}))
			: []
	);
	const ASK_COLORS = [
		'var(--viz-1)',
		'var(--viz-2)',
		'var(--viz-3)',
		'var(--viz-4)',
		'var(--viz-5)'
	];

	/** @param {number} ms */
	const clock = (ms) =>
		new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

	async function copySummary() {
		if (!imp?.ready) return;
		try {
			await navigator.clipboard.writeText(imp.text);
			showToast('Summary copied', { icon: 'check' });
		} catch {
			showToast("Couldn't copy. Select the text and copy it.", { icon: 'warn', alert: true });
		}
	}

	let showAllClasses = $state(false);
	let showAllTeachers = $state(false);
	const FEW = 8;
</script>

<svelte:head>
	<title>Owner dashboard · Spartan Go</title>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

<!-- The bar: Standard preset, Clear material, with the ambient blur band behind it, like the app's own. -->
<div class="nav-band" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
<header class="adm-bar glass" data-material="clear" use:lens>
	<div class="adm-in">
		<a class="brand" href={resolve('/')} aria-label="Spartan Go, open the app"
			><b>Spartan <span>Go</span></b></a
		>
		{#if admin.status === 'ready' || admin.status === 'error' || admin.status === 'loading'}
			<!-- While a kept key is being tried (up to 25 s if the server is slow) the owner can still sign out. -->
			<div class="adm-actions">
				<button
					class="btn btn--compact"
					data-glass-interact
					disabled={admin.busy || admin.status === 'loading'}
					onclick={() => (admin.status === 'error' ? start() : refresh())}
				>
					<span class="with-icon"><Icon name="refresh" size={ICON_SM} />Refresh</span>
				</button>
				<button class="btn btn--compact" data-glass-interact onclick={leave}
					><span>Sign out</span></button
				>
			</div>
		{/if}
	</div>
</header>

<div class="adm">
	{#if admin.status === 'signedout'}
		<form class="signin surface card" onsubmit={onSubmit}>
			<h1 bind:this={heading} tabindex="-1">Owner dashboard</h1>
			<p class="lead">
				Type the dashboard key. It is kept in this tab only, and forgotten when you sign out or
				close the tab.
			</p>
			<div class="field">
				<label for="adm-key">Dashboard key</label>
				<input
					id="adm-key"
					class="input"
					type="password"
					name="key"
					autocomplete="off"
					autocapitalize="none"
					spellcheck="false"
					bind:this={keyInput}
					bind:value={typed}
					aria-invalid={admin.problem ? 'true' : undefined}
					aria-describedby={admin.problem ? 'adm-err' : undefined}
				/>
			</div>
			{#if admin.problem}
				<p class="err" id="adm-err" role="alert">
					<Icon name="warn" size={ICON_SM} /><span>{say(admin.problem)}</span>
				</p>
			{/if}
			<button class="btn-primary" type="submit" disabled={admin.busy}
				>{admin.busy ? 'Checking…' : 'Show dashboard'}</button
			>
		</form>
	{:else if admin.status === 'loading'}
		<div class="head"><h1 bind:this={heading} tabindex="-1">Dashboard</h1></div>
		<div class="kpis" aria-busy="true" aria-label="Loading the counts">
			{#each [0, 1, 2, 3] as i (i)}<div class="skeleton kpi-skel"></div>{/each}
		</div>
		<div class="skeleton chart-skel" aria-hidden="true"></div>
	{:else if admin.status === 'error' && !s}
		<div class="head"><h1 bind:this={heading} tabindex="-1">Dashboard</h1></div>
		<section class="surface card notice-card">
			<p class="err" role="alert">
				<Icon name="warn" size={ICON_SM} /><span>{say(admin.problem)}</span>
			</p>
			<p class="lead">Your key is still saved for this tab. Try again, or sign out.</p>
		</section>
	{:else if s && k && grade && ver && ask && classes && teachers && imp}
		<div class="head">
			<h1 bind:this={heading} tabindex="-1">Dashboard</h1>
			<p class="sub">
				Complete days up to <time datetime={s.through}>{fmtDate(s.through, 'long')}</time>, updated
				{clock(admin.fetchedAt)}. Today is left out until it is over. Counts only: there is no
				record of any student.
			</p>
			{#if admin.problem}
				<p class="err stale" role="alert">
					<Icon name="warn" size={ICON_SM} />
					<span>{say(admin.problem)} These numbers are from {clock(admin.fetchedAt)}.</span>
				</p>
			{/if}
		</div>

		{#if !s.collecting}
			<p class="notice" role="status">
				<Icon name="warn" size={ICON_SM} />
				<span
					>Counting is off on the server, so no new counts are arriving.{counted
						? ' These are the numbers saved before it was turned off.'
						: ''}</span
				>
			</p>
		{/if}

		{#if !counted}
			<section class="surface card empty">
				<h2>Nothing has been counted yet</h2>
				<p class="lead">
					{#if s.collecting}
						Counting is on. A phone sends one count a day, about 5 seconds after the app opens, so
						the first numbers appear once students have opened it. Check back after a school day.
					{:else}
						To start counting, set <code>STATS_ENABLED</code> to <code>1</code> in the server's settings
						and deploy. Until then phones send nothing, and there is nothing to show here.
					{/if}
				</p>
			</section>
		{:else}
			<div class="kpis">
				<article class="kpi">
					<div class="k-label">Devices that opened the app</div>
					<div class="k-value">{fmtInt(k.installs.value)}</div>
					<div class="k-sub">
						{k.installs.since ? `since ${fmtDate(k.installs.since, 'long')}` : 'all time'}
					</div>
				</article>
				<article class="kpi">
					<div class="k-label">Latest school day</div>
					<div class="k-value">{k.latest ? fmtInt(k.latest.value) : '—'}</div>
					<div class="k-sub">
						{k.latest ? `devices on ${fmtDate(k.latest.date, 'weekday')}` : 'no school day yet'}
					</div>
				</article>
				<article class="kpi">
					<div class="k-label">7-day average</div>
					<div class="k-value">
						{k.average.value >= 10
							? fmtInt(Math.round(k.average.value))
							: k.average.value.toFixed(1)}
					</div>
					<div class="k-sub">
						{k.average.days >= 7
							? 'users a day, last 7 days'
							: `users a day, last ${k.average.days} ${k.average.days === 1 ? 'day' : 'days'} of counting`}
					</div>
				</article>
				<article class="kpi">
					<div class="k-label">Best day</div>
					<div class="k-value">{k.best ? fmtInt(k.best.value) : '—'}</div>
					<div class="k-sub">{k.best ? fmtDate(k.best.date, 'weekday') : 'no day yet'}</div>
				</article>
			</div>

			<div class="grid">
				<section class="surface card c8" aria-labelledby="h-daily">
					<h2 id="h-daily">Daily users</h2>
					<p class="sub">Devices that opened the app each day, last 30 complete days.</p>
					<ColumnChart
						rows={dailyRows}
						series={[{ key: 'users', label: 'Daily users', color: 'var(--viz-1)' }]}
						name="Daily users, last 30 days"
						unit="devices"
					/>
				</section>

				<section class="surface card c4" aria-labelledby="h-grade">
					<h2 id="h-grade">Grade level</h2>
					<p class="sub">
						Last 7 complete days. A device counts once for each day it opens the app.
					</p>
					{#if grade.total > 0}
						<p class="figure">
							<b>{grade.rows[0].pct}%</b>
							<span>in grades 7 and 8</span>
						</p>
						<SplitFigure
							name="Grade level, last 7 days"
							unit="device-days"
							parts={grade.rows.map((r, i) => ({
								...r,
								color: i === 0 ? 'var(--viz-1)' : 'var(--viz-2)'
							}))}
						/>
					{:else}
						<p class="none">{needMore}</p>
					{/if}
				</section>

				<section class="surface card c12" aria-labelledby="h-settings">
					<h2 id="h-settings">Settings people chose</h2>
					<p class="sub">
						Last 7 complete days, as a share of each setting's own counts. A day with fewer than {s.minDayPings}
						devices is left out.
					</p>
					<div class="groups">
						{#each [...groups.filter((g) => !g.swatches), ...groups.filter((g) => g.swatches)] as g (g.id)}
							<section class="group" class:wide={g.swatches} aria-labelledby="g-{g.id}">
								<h3 class="eyebrow" id="g-{g.id}">{g.title}</h3>
								{#if g.total > 0}
									<MeterRows
										rows={g.rows.map((r) => ({
											key: r.key,
											label: r.label,
											figure: r.pct + '%',
											detail: fmtInt(r.count),
											fill: r.pct,
											...(g.swatches && swatch(r.key) ? { color: swatch(r.key), dot: true } : {})
										}))}
									/>
								{:else}
									<p class="none">{needMore}</p>
								{/if}
							</section>
						{/each}
					</div>
				</section>

				<section class="surface card c6" aria-labelledby="h-version">
					<h2 id="h-version">App version</h2>
					{#if ver.rows.length && ver.newest}
						<p class="sub">
							<b class="big">{ver.newestPct}%</b> of the last 7 days were on the newest version, {ver.newest}.
						</p>
						<MeterRows
							rows={ver.rows.map((r) => ({
								key: r.key,
								label: r.isNewest ? `${r.label} (newest)` : r.label,
								figure: r.pct + '%',
								detail: fmtInt(r.count),
								fill: r.pct,
								color: r.isNewest ? 'var(--viz-1)' : 'var(--viz-other)'
							}))}
						/>
						<h3 class="eyebrow sp">Last 14 days</h3>
						<ColumnChart
							rows={adoptionRows}
							series={[
								{ key: 'newest', label: `Version ${ver.newest}`, color: 'var(--viz-1)' },
								{ key: 'older', label: 'Older versions', color: 'var(--viz-other)' }
							]}
							name="Devices by app version, last 14 days"
							unit="devices"
						/>
					{:else}
						<p class="none">{needMore}</p>
					{/if}
				</section>

				<section class="surface card c6 c-start" aria-labelledby="h-ask">
					<div class="card-head">
						<div>
							<h2 id="h-ask">Ask usage</h2>
							<p class="sub">How questions ended. Counts only: the questions are never sent.</p>
						</div>
						<div class="seg" role="group" aria-label="Time range">
							<button
								class:is-active={askRange === 'latest7'}
								aria-pressed={askRange === 'latest7'}
								onclick={() => (askRange = 'latest7')}>7 days</button
							>
							<button
								class:is-active={askRange === 'last30'}
								aria-pressed={askRange === 'last30'}
								onclick={() => (askRange = 'last30')}>30 days</button
							>
						</div>
					</div>
					{#if ask.total > 0}
						<SplitFigure
							name="How Ask questions ended"
							unit="questions"
							parts={ask.rows.map((r, i) => ({ ...r, color: ASK_COLORS[i] }))}
						/>
					{:else}
						<p class="none">No questions in this range.</p>
					{/if}
				</section>

				{#each [{ id: 'classes', title: 'Classes', noun: 'class', b: classes, all: showAllClasses }, { id: 'teachers', title: 'Teachers', noun: 'teacher', b: teachers, all: showAllTeachers }] as list (list.id)}
					{@const top = list.b.shown[0]?.count ?? 1}
					{@const rows = list.all ? list.b.shown : list.b.shown.slice(0, FEW)}
					<section class="surface card c6" aria-labelledby="h-{list.id}">
						<h2 id="h-{list.id}">{list.title}</h2>
						<p class="sub">
							Only names that at least {list.b.k} students share, from students who chose to share them.
						</p>
						{#if list.b.state === 'none'}
							<p class="none">
								No {list.noun} names have been shared. Students can turn on “Share my class names” in
								Settings.
							</p>
						{:else}
							{#if list.b.state === 'hidden-only'}
								<p class="none">No {list.noun} name has {list.b.k} students yet.</p>
							{:else}
								<MeterRows
									rows={rows.map((r) => ({
										key: r.name,
										label: r.name,
										figure: fmtInt(r.count),
										detail: r.count === 1 ? 'student' : 'students',
										fill: (r.count / top) * 100
									}))}
								/>
								{#if list.b.shown.length > FEW}
									<button
										class="btn btn--compact more"
										data-glass-interact
										aria-expanded={list.all}
										onclick={() =>
											list.id === 'classes'
												? (showAllClasses = !showAllClasses)
												: (showAllTeachers = !showAllTeachers)}
										><span>{list.all ? 'Show fewer' : `Show all ${list.b.shown.length}`}</span
										></button
									>
								{/if}
							{/if}
							{#if list.b.note}<p class="hidden-note">{list.b.note}</p>{/if}
							{#if list.b.fullNote}<p class="hidden-note" role="status">{list.b.fullNote}</p>{/if}
						{/if}
					</section>
				{/each}

				<section class="surface card c12" aria-labelledby="h-impact">
					<h2 id="h-impact">Impact</h2>
					<p class="sub">
						Headline sentences made from the numbers above, for a resume or a presentation.
					</p>
					{#if imp.ready}
						<ul class="impact">
							{#each imp.sentences as line (line)}<li>{line}</li>{/each}
						</ul>
						<div class="impact-foot">
							<button class="btn-primary with-icon" onclick={copySummary}
								><Icon name="copy" size={ICON_SM} />Copy summary</button
							>
							<p class="fine">{IMPACT_CAVEAT} It is added to the end of the copied summary.</p>
						</div>
					{:else}
						<p class="none">
							{#if imp.reason === 'off'}
								Counting is off, so there is nothing to summarise yet.
							{:else if imp.reason === 'empty'}
								Nothing has been counted yet.
							{:else}
								Not enough days of counts yet. The summary appears after 3 school days with counts.
							{/if}
						</p>
					{/if}
				</section>

				<section class="surface card c12 reading" aria-labelledby="h-reading">
					<h2 id="h-reading">How to read these numbers</h2>
					<ul>
						<li>
							A device counts once a day, about 5 seconds after the app opens. “Device-days” are
							those counts added up. A new phone is counted from the second day it opens the app, so
							its student has time to switch counting off.
						</li>
						<li>
							Only finished days are shown, so one phone's settings cannot be read by refreshing the
							page. A day with fewer than {s.minDayPings} devices still has its total in the daily chart,
							but its settings and Ask counts are left out of everything else.
						</li>
						<li>
							Only phones with “Share anonymous usage counts” on are counted, so real use is a
							little higher.
						</li>
						<li>
							Clearing a browser's data makes a phone look new again, and one student on two
							browsers counts twice.
						</li>
						<li>
							Class and teacher names are checked and cleaned on the phone and again on the server,
							and only appear here when at least {s.classes.k} counts share them. The server cannot tell
							whether those came from {s.classes.k} different students: anyone who knows the address could
							send made-up counts.
						</li>
					</ul>
				</section>
			</div>
		{/if}
	{/if}
</div>

<style>
	/* ---- the bar */
	.adm-bar {
		position: fixed;
		top: calc(var(--space-4) + env(safe-area-inset-top, 0px));
		left: max(var(--space-4), env(safe-area-inset-left, 0px));
		right: max(var(--space-4), env(safe-area-inset-right, 0px));
		max-width: var(--page-max);
		margin-inline: auto;
		height: var(--bar-h);
		z-index: 150;
		border-radius: var(--radius-pill);
		box-shadow: var(--glass-capsule-shadow);
	}
	.adm-in {
		height: 100%;
		padding: 0 var(--space-3) 0 var(--space-6);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
	}
	.adm-actions {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
	/* The brand link is a control: on a touch screen it is a full 44px target like every other control here. */
	@media (pointer: coarse) {
		.brand {
			display: inline-flex;
			align-items: center;
			min-height: 44px;
		}
	}
	.with-icon {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
	}
	@media (max-width: 420px) {
		.adm-in {
			padding-left: var(--space-4);
		}
	}

	/* ---- the page */
	.adm {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
		min-width: 0;
	}
	h1 {
		font-size: var(--font-size-2xl);
		letter-spacing: var(--tracking-tighter);
		line-height: var(--leading-snug);
	}
	/* The heading takes focus after sign-in so a keyboard or screen reader lands on the content; it is not a control,
	   so it draws no ring. */
	h1:focus,
	h1:focus-visible {
		outline: none;
		box-shadow: none;
	}
	h2 {
		font-size: var(--font-size-lg);
		letter-spacing: var(--tracking-tight);
		line-height: var(--leading-normal);
	}
	.head {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}
	.sub,
	.lead,
	.fine {
		font-size: var(--type-secondary);
		font-weight: var(--fw-small);
		line-height: var(--leading-relaxed);
		color: var(--text-secondary);
	}
	.fine {
		font-size: var(--type-fine);
	}
	.big {
		font-family: var(--font-numeric);
		font-weight: var(--fw-title);
		color: var(--text-primary);
		font-variant-numeric: tabular-nums;
	}
	.figure {
		display: flex;
		align-items: baseline;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.figure b {
		font-family: var(--font-display);
		font-size: var(--font-size-3xl);
		font-weight: var(--fw-title);
		line-height: var(--leading-snug);
		letter-spacing: var(--tracking-tighter);
		font-variant-numeric: tabular-nums;
	}
	.figure span {
		font-size: var(--type-secondary);
		font-weight: var(--fw-small);
		color: var(--text-secondary);
	}
	.none {
		font-size: var(--type-secondary);
		font-weight: var(--fw-small);
		line-height: var(--leading-relaxed);
		color: var(--text-secondary);
	}
	code {
		font-family: var(--font-mono);
		font-size: 0.92em;
	}

	/* ---- sign in */
	.signin {
		width: min(100%, 440px);
		margin: var(--space-8) auto 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}
	.signin .btn-primary {
		align-self: flex-start;
	}
	.signin .btn-primary:disabled {
		opacity: 0.6;
		cursor: default;
	}
	.err {
		display: flex;
		align-items: flex-start;
		gap: var(--space-2);
		font-size: var(--type-secondary);
		font-weight: var(--fw-tap);
		line-height: var(--leading-relaxed);
		color: var(--danger-text);
	}
	.err :global(svg) {
		flex: none;
		margin-top: calc((var(--type-secondary) * var(--leading-relaxed) - var(--icon-size-sm)) / 2);
	}
	.notice {
		display: flex;
		align-items: flex-start;
		gap: var(--space-2);
		padding: var(--space-3) var(--space-4);
		border-radius: var(--radius-sm);
		background: var(--surface);
		border: 0.5px solid var(--edge);
		font-size: var(--type-secondary);
		font-weight: var(--fw-tap);
		line-height: var(--leading-relaxed);
	}
	.notice :global(svg) {
		flex: none;
		margin-top: calc((var(--type-secondary) * var(--leading-relaxed) - var(--icon-size-sm)) / 2);
	}
	.notice-card,
	.empty {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		align-items: flex-start;
	}

	/* ---- loading */
	.skeleton {
		border-radius: var(--radius-md);
		background: var(--viz-grid);
		animation: pulse 1.5s var(--ease) infinite;
	}
	.kpi-skel {
		height: 112px;
	}
	.chart-skel {
		height: 280px;
	}

	/* ---- KPI cards */
	.kpis {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(148px, 1fr));
		gap: var(--space-5);
	}
	.kpi {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		min-width: 0;
		padding: var(--space-5);
		border-radius: var(--radius-md);
		border: 0.5px solid var(--edge);
		background: var(--surface);
	}
	.k-label {
		font-size: var(--type-secondary);
		font-weight: var(--fw-small);
		color: var(--text-secondary);
	}
	.k-value {
		font-family: var(--font-display);
		font-size: var(--font-size-2xl);
		font-weight: var(--fw-title);
		line-height: var(--leading-snug);
		letter-spacing: var(--tracking-tighter);
		font-variant-numeric: tabular-nums;
	}
	.k-sub {
		font-size: var(--type-fine);
		font-weight: var(--fw-small);
		line-height: var(--leading-normal);
		color: var(--text-secondary);
	}

	/* ---- the grid of cards */
	.grid {
		display: grid;
		grid-template-columns: repeat(12, minmax(0, 1fr));
		gap: var(--space-5);
	}
	.grid > .card {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}
	.grid > .card > .sub {
		margin-top: calc(-1 * var(--space-3));
	}
	.c4 {
		grid-column: span 4;
	}
	/* A short card beside a tall one keeps its own height instead of stretching into blank space. */
	.grid > .c4,
	.grid > .c-start {
		align-self: start;
	}
	.c6 {
		grid-column: span 6;
	}
	.c8 {
		grid-column: span 8;
	}
	.c12 {
		grid-column: span 12;
	}
	@media (max-width: 960px) {
		.c4,
		.c6,
		.c8 {
			grid-column: 1 / -1;
		}
	}
	@media (max-width: 520px) {
		.grid > .card,
		.signin {
			padding: var(--space-5) var(--space-4);
		}
		.kpi {
			padding: var(--space-4);
		}
	}
	.card-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: var(--space-3);
	}
	.card-head > div:first-child {
		min-width: 0;
		flex: 1 1 200px;
	}
	.card-head .sub {
		margin-top: 0;
	}
	/* The shared segmented control greys the label of the option that is off (--text-secondary on the track
	   measures 3.9:1 in light, 4.2:1 in dark). On this page both labels are full ink; the thumb and aria-pressed
	   say which one is on. */
	.card-head :global(.seg button) {
		color: var(--text-primary);
	}
	.grid > .card > .card-head + :global(*) {
		margin-top: 0;
	}

	/* ---- settings groups */
	.groups {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: var(--space-8) var(--space-10);
	}
	.group {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		min-width: 0;
	}
	/* The accent colours are eight rows: they take the full width, listed in columns, after the short groups. */
	.group.wide {
		grid-column: 1 / -1;
	}
	.group.wide :global(.meters) {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: var(--space-3) var(--space-10);
	}
	.sp {
		margin-top: var(--space-2);
	}

	/* ---- names */
	.more {
		align-self: flex-start;
	}
	.hidden-note {
		font-size: var(--type-fine);
		font-weight: var(--fw-small);
		color: var(--text-secondary);
	}

	/* ---- impact */
	.impact {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		list-style: none;
		max-width: var(--prose-max);
	}
	.impact li {
		font-size: var(--font-size-base);
		font-weight: var(--fw-tap);
		line-height: var(--leading-relaxed);
		letter-spacing: var(--tracking-snug);
		-webkit-user-select: text;
		user-select: text;
	}
	.impact-foot {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-4);
	}
	.impact-foot .fine {
		flex: 1 1 260px;
	}

	/* ---- notes */
	.reading ul {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding-left: var(--space-5);
		max-width: var(--prose-max);
		font-size: var(--type-secondary);
		font-weight: var(--fw-small);
		line-height: var(--leading-relaxed);
		color: var(--text-secondary);
	}
</style>

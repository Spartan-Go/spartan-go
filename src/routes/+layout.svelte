<script>
	import '../app.css';
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import EventModal from '#lib/components/EventModal.svelte';
	import LogModal from '#lib/components/LogModal.svelte';
	import { ACCENTS, ACCENTS_DARK } from '#lib/schedule/data.js';
	import { settings, importShared } from '#lib/state/settings.svelte.js';
	import { startClock, nowParts, todayKey, ymdFromKey } from '#lib/state/clock.svelte.js';
	import { syncCalendar } from '#lib/state/live.svelte.js';
	import { loadBrief } from '#lib/state/brief.svelte.js';
	import { checkNotifications } from '#lib/state/notify.js';
	import { ui, closeOverlays } from '#lib/state/ui.svelte.js';

	/** @type {{ children: import('svelte').Snippet }} */
	let { children } = $props();

	const NAV = /** @type {const} */ ([
		{ path: '/', label: 'Home', icon: 'home' },
		{ path: '/calendar', label: 'Calendar', icon: 'calendar' },
		{ path: '/settings', label: 'Settings', icon: 'gear' }
	]);

	// ---- URL handling: runs BEFORE the first render, so an imported theme,
	// nav and accent apply on this same load (PLAT-25).
	const params = new URLSearchParams(location.search);
	/** @type {string | null} */
	let deepLink = null;
	if (params.has('import')) {
		try {
			// Legacy links put raw base64 in the URL, so a "+" arrives as a space.
			// Put it back, which also keeps those old links working (BUG-SET-01).
			importShared(String(params.get('import')).replace(/ /g, '+'));
		} catch {
			/* malformed link: keep the student's existing data (PLAT-17) */
		}
	}
	// Separate from the import, so a bad import can't cancel the deep link (BUG-SET-02).
	if (params.has('calendar')) deepLink = '/calendar';
	else if (params.has('settings')) deepLink = '/settings';
	const hadQuery = location.search !== '';

	// ---- theme: follows the system unless the student picked one.
	let systemDark = $state(matchMedia('(prefers-color-scheme: dark)').matches);
	$effect(() => {
		const mq = matchMedia('(prefers-color-scheme: dark)');
		const on = () => (systemDark = mq.matches);
		mq.addEventListener('change', on);
		return () => mq.removeEventListener('change', on);
	});
	$effect(() => {
		const dark = settings.appearance === 'dark' || (settings.appearance === 'system' && systemDark);
		const root = document.documentElement;
		root.dataset.theme = dark ? 'dark' : 'light';
		/** @type {Record<string,string>} */ const a = ACCENTS;
		/** @type {Record<string,string>} */ const ad = ACCENTS_DARK;
		root.style.setProperty(
			'--accent',
			(dark && ad[settings.accent]) || a[settings.accent] || a.blue
		);
		document
			.querySelector('meta[name="theme-color"]')
			?.setAttribute('content', dark ? '#1c1c1e' : '#ffffff');
	});
	$effect(() => {
		document.documentElement.dataset.nav = settings.nav;
	});
	// The calendar earns more width than a column of prose does.
	$effect(() => {
		document.documentElement.dataset.view = page.url.pathname.startsWith('/calendar') ? 'cal' : '';
	});

	// ---- the one tick: drives every countdown, and reminders on any page.
	$effect(() => {
		const id = setInterval(() => checkNotifications(nowParts()), 1000);
		return () => clearInterval(id);
	});

	// ---- live calendar + briefing. Re-sync when the grade band changes.
	let synced = $state(false);
	$effect(() => {
		const grade = settings.grade;
		// untrack: syncCalendar reads live.grade, which it also writes. Tracked,
		// that re-ran this effect and fetched the feed twice.
		untrack(() => {
			synced = false;
			syncCalendar(grade).finally(() => (synced = true));
		});
	});
	// Briefing: once the sync has SETTLED either way (it used to wait for a
	// success forever — BUG-AI-02), and again when the date or lunch changes
	// (BUG-AI-04, BUG-AI-05). Cached per day, so this is usually free.
	// A string, so it changes once a day even though the clock ticks every second.
	const dayKey = $derived(todayKey());
	$effect(() => {
		if (!synced) return;
		const key = dayKey;
		void settings.lunchSlot;
		void settings.showP0;
		// untrack: loadBrief reads state (the clock, brief.text) that must NOT
		// become dependencies — tracked, this called /api/summary every second.
		untrack(() => loadBrief(ymdFromKey(key)));
	});

	function focusAsk() {
		if (ui.event || ui.logOpen) return; // don't scroll the page behind a modal (BUG-AI-20)
		ui.askPending = true;
		if (page.url.pathname !== '/') goto(resolve('/'));
	}

	/** @param {KeyboardEvent} e */
	function onKey(e) {
		if (e.key === 'Escape') return closeOverlays();
		const t = /** @type {HTMLElement} */ (e.target);
		const typing = t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable;
		if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
			e.preventDefault();
			focusAsk();
		}
	}

	onMount(() => {
		startClock();
		// Drop the query so a reload doesn't import again. Through the router,
		// not history.replaceState, which SvelteKit's history would overwrite.
		if (deepLink)
			goto(resolve(/** @type {'/calendar'|'/settings'} */ (deepLink)), { replace: true });
		else if (hadQuery) goto(resolve(/** @type {'/'} */ (page.url.pathname)), { replace: true });
		// Same URL as before the port: installed copies already have a worker
		// registered here, and a different path would leave the old one in charge.
		// The app boots from async modules, so `load` has usually fired by now
		// and a listener for it would never run.
		if ('serviceWorker' in navigator) {
			const register = () => navigator.serviceWorker.register('/serviceWorker.js').catch(() => {});
			if (document.readyState === 'complete') register();
			else addEventListener('load', register, { once: true });
		}
	});
</script>

<svelte:window onkeydown={onKey} />

<div class="bg"></div>
<div class="nav-blur-band" aria-hidden="true">
	<div class="nbb nbb1"></div>
	<div class="nbb nbb2"></div>
	<div class="nbb nbb3"></div>
	<div class="nbb nbb4"></div>
	<div class="nbb nbb5"></div>
</div>
<div class="edge-bottom" aria-hidden="true">
	<div class="eb eb1"></div>
	<div class="eb eb2"></div>
	<div class="eb eb3"></div>
	<div class="eb eb4"></div>
	<div class="eb eb5"></div>
</div>

<header class="site-header">
	<div class="hdr-inner">
		<div class="brand"><b>Spartan<span> Go</span></b></div>
		<nav class="tabs">
			{#each NAV as n (n.path)}
				<a class="navbtn" class:on={page.url.pathname === n.path} href={resolve(n.path)}
					>{n.label}</a
				>
			{/each}
		</nav>
	</div>
</header>

<aside class="site-sidebar">
	<div class="sb-inner">
		<div class="sb-brand"><b>Spartan<span> Go</span></b></div>
		<nav>
			{#each NAV as n (n.path)}
				<a class="navlink" class:on={page.url.pathname === n.path} href={resolve(n.path)}>
					<span class="ic"><Icon name={n.icon} /></span>
					{n.label}
				</a>
			{/each}
		</nav>
	</div>
</aside>

<main>
	{#key page.url.pathname}<section class="page">{@render children()}</section>{/key}
</main>

<!-- Ask is the point of the app, so it follows you off the Home page. -->
<button class="ask-fab" aria-label="Ask your schedule" onclick={focusAsk}>
	<span class="ic"><Icon name="ask" /></span><span class="lbl">Ask</span><kbd>/</kbd>
</button>

<EventModal />
<LogModal />

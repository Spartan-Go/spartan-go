<script>
	import '../app.css';
	// After app.css: the press-glass rules must follow the .btn and .glass rules.
	import '#lib/glass-interact.css';
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import { ICON_SM } from '#lib/icons.js';
	import { attach } from '#lib/glass-interact.js';
	import { lens } from '#lib/glass-lens.js';
	import EventModal from '#lib/components/EventModal.svelte';
	import LogModal from '#lib/components/LogModal.svelte';
	import Toast from '#lib/components/Toast.svelte';
	import Wallpaper from '#lib/components/Wallpaper.svelte';
	import { toast, dismissToast } from '#lib/toast.svelte.js';
	import { ACCENTS, ACCENTS_DARK } from '#lib/schedule/data.js';
	import { settings, importShared } from '#lib/state/settings.svelte.js';
	import { startClock, nowParts, todayKey, ymdFromKey } from '#lib/state/clock.svelte.js';
	import { syncCalendar } from '#lib/state/live.svelte.js';
	import { loadBrief } from '#lib/state/brief.svelte.js';
	import { checkNotifications } from '#lib/state/notify.js';
	import { ui, closeOverlays } from '#lib/state/ui.svelte.js';
	import { APP_VERSION } from '#lib/changelog.js';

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
		// Blue is the design system's own accent: the token blocks in app.css
		// carry it, including its lighter dark-mode value. Any other pick is set
		// inline, and data-accent lets app.css keep text made from it at 4.5:1.
		const custom = settings.accent !== 'blue' && a[settings.accent] ? settings.accent : null;
		if (custom) root.style.setProperty('--accent', (dark && ad[custom]) || a[custom]);
		else root.style.removeProperty('--accent');
		root.dataset.accent = custom ?? 'blue';
		// Native controls and the browser chrome follow the resolved theme. The
		// chrome colour is read from the ground token, so there is no hex here.
		root.style.colorScheme = dark ? 'dark' : 'light';
		const ground = getComputedStyle(root).getPropertyValue('--bg').trim();
		for (const m of document.querySelectorAll('meta[name="theme-color"]'))
			m.setAttribute('content', ground);
	});
	$effect(() => {
		document.documentElement.dataset.nav = settings.nav;
	});

	// A page enters (fades in) only on a client navigation. The first node is
	// created with the flag still false and never gains it, so the first paint is
	// never held at opacity 0; every node created by a later navigation has it.
	const firstPath = untrack(() => page.url.pathname);
	let navigated = $state(false);
	$effect.pre(() => {
		if (page.url.pathname !== firstPath) navigated = true;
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
		// reset: false. The router otherwise resets the page to the top right after
		// the Ask panel mounts, cancelling its scroll to the composer (the composer
		// sat below the fold with focus in it). The panel scrolls itself into view.
		if (page.url.pathname !== '/') goto(resolve('/'), { reset: false });
	}

	/** @param {KeyboardEvent} e */
	function onKey(e) {
		if (e.key === 'Escape') {
			// Escape closes the topmost layer only: a dialog if one is open, else the toast.
			if (toast.open && !ui.event && !ui.logOpen) return dismissToast();
			return closeOverlays();
		}
		const t = /** @type {HTMLElement} */ (e.target);
		const typing = t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable;
		if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
			e.preventDefault();
			focusAsk();
		}
	}

	onMount(() => {
		startClock();
		// Press glass: every [data-glass-interact], now and later (events are delegated).
		const detachGlass = attach();
		// From here on a theme switch fades the ground; the first paint never did.
		const ready = requestAnimationFrame(() => (document.documentElement.dataset.ready = ''));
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
		return () => {
			cancelAnimationFrame(ready);
			detachGlass();
		};
	});
</script>

<svelte:window onkeydown={onKey} />

<!-- The opt-in wallpaper (Settings → Appearance): a fixed ground layer behind everything. Nothing renders without one. -->
<Wallpaper />

<div class="nav-band" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
<div class="edge-blur edge-blur--top" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
<div class="edge-blur edge-blur--bottom" aria-hidden="true">
	<i></i><i></i><i></i><i></i><i></i>
</div>

<!-- Top bar: Standard preset, Clear material, Mixed variant (this capsule plus the
     .nav-band above it). Press glass on the links is glow only: they sit in a bar.
     The lens bends the page at the capsule's rim (Chromium, floating capsules only). -->
<header class="site-header site-header--media glass" data-material="clear" use:lens>
	<div class="hdr-inner">
		<div class="brand"><b>Spartan <span>Go</span></b></div>
		<nav class="tabs" aria-label="Primary">
			{#each NAV as n (n.path)}
				<a
					class="navbtn"
					data-glass-interact="glow"
					aria-current={page.url.pathname === n.path ? 'page' : undefined}
					href={resolve(n.path)}><span>{n.label}</span></a
				>
			{/each}
		</nav>
	</div>
</header>

<aside class="site-sidebar glass" data-material="standard" aria-label="Sidebar">
	<div class="sb-inner">
		<div class="sb-brand"><b>Spartan <span>Go</span></b></div>
		<nav class="sb-nav" aria-label="Primary">
			{#each NAV as n (n.path)}
				<a
					class="navlink"
					aria-current={page.url.pathname === n.path ? 'page' : undefined}
					href={resolve(n.path)}
				>
					<span class="ic"><Icon name={n.icon} size={ICON_SM} /></span>
					{n.label}
				</a>
			{/each}
		</nav>
		<div class="sb-controls">
			<button class="navlink" onclick={() => (ui.logOpen = true)}>
				<span class="ic"><Icon name="spark" size={ICON_SM} /></span>
				What&rsquo;s new
			</button>
			<div class="sb-version">Version {APP_VERSION}</div>
		</div>
	</div>
</aside>

<main>
	{#key page.url.pathname}<section class="page" class:enter={navigated}>
			{@render children()}
		</section>{/key}
</main>

<!-- Ask is the point of the app, so it follows you off the Home page. -->
<!-- Standard preset, Clear material, press glass (grow), the lens at the rim. -->
<button
	class="ask-fab glass"
	data-material="clear"
	data-glass-interact
	use:lens
	aria-label="Ask your schedule"
	onclick={focusAsk}
>
	<span class="ic"><Icon name="ask" size={ICON_SM} /></span><span class="lbl">Ask</span><kbd>/</kbd>
</button>

<EventModal />
<LogModal />
<Toast />

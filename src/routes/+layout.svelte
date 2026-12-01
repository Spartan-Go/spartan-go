<script>
	import '../app.css';
	// After app.css: the press-glass rules must follow the .btn and .glass rules.
	import '#lib/ui/glass-interact.css';
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import { ICON_SM } from '#lib/ui/icons.js';
	import { attach } from '#lib/ui/glass-interact.js';
	import { lens } from '#lib/ui/glass-lens.js';
	import EventModal from '#lib/components/EventModal.svelte';
	import LogModal from '#lib/components/LogModal.svelte';
	import PrivacyModal from '#lib/components/PrivacyModal.svelte';
	import WhatsNew from '#lib/components/WhatsNew.svelte';
	import Toast from '#lib/components/Toast.svelte';
	import Wallpaper from '#lib/components/Wallpaper.svelte';
	import { toast, dismissToast, showToast } from '#lib/ui/toast.svelte.js';
	import { ACCENTS, ACCENTS_DARK } from '#lib/schedule/data.js';
	import {
		settings,
		importShared,
		shareCodeFromUrl,
		takeMoved,
		hasCodeInUrl
	} from '#lib/state/settings.svelte.js';
	import { startClock, nowParts, todayKey, ymdFromKey } from '#lib/state/clock.svelte.js';
	import { syncCalendar } from '#lib/state/live.svelte.js';
	import { loadBrief } from '#lib/state/brief.svelte.js';
	import { checkNotifications } from '#lib/state/notify.js';
	import { ui, closeOverlays } from '#lib/state/ui.svelte.js';
	import { whatsNew, planWhatsNew } from '#lib/state/whatsnew.svelte.js';
	import { startStats } from '#lib/state/stats.svelte.js';
	import { APP_VERSION } from '#lib/updates/changelog.js';

	/** @type {{ children: import('svelte').Snippet }} */
	let { children } = $props();

	// The owner's /admin dashboard draws its own bar and has none of the app's chrome: no capsule, sidebar, Ask
	// pill, scroll edges or wallpaper. Nothing in the app links to it.
	const bare = $derived(/^\/admin(\/|$)/.test(page.url.pathname));

	const NAV = /** @type {const} */ ([
		{ path: '/', label: 'Home', icon: 'home' },
		{ path: '/calendar', label: 'Calendar', icon: 'calendar' },
		{ path: '/settings', label: 'Settings', icon: 'gear' }
	]);

	// ---- "What's new": decided first of all, before a share-link import or the first calendar sync
	// writes anything, because either would make a brand-new phone look like a returning one.
	planWhatsNew();

	// ---- URL handling: runs BEFORE the first render, so an imported theme,
	// nav and accent apply on this same load (PLAT-25).
	const params = new URLSearchParams(location.search);
	/** @type {string | null} */
	let deepLink = null;
	// New share links carry their code after a "#", which a browser never sends to the website; links made before
	// 2.2 carry it after a "?" and still work (BUG-SET-01 explains the "+" repair inside).
	const shareCode = shareCodeFromUrl(location.search, location.hash);
	if (shareCode !== null) {
		try {
			importShared(shareCode);
		} catch {
			/* malformed link: keep the student's existing data (PLAT-17) */
		}
	}
	// A student arriving from the old address (docs/moving-hosts.md) brings their own settings, names and rooms after a
	// "#moved=", which is never sent to the website either. A share code above wins, a phone that already has saved data
	// here is never overwritten, and a bad code changes nothing: takeMoved decides, and never throws.
	const moved = takeMoved(location.hash, shareCode);
	// Separate from the import, so a bad import can't cancel the deep link (BUG-SET-02).
	if (params.has('calendar')) deepLink = '/calendar';
	else if (params.has('settings')) deepLink = '/settings';
	// A moved code in the address is cleaned out the same way, applied or not: the class names inside it must not stay
	// in the address bar or in the history entry.
	const hadQuery = location.search !== '' || shareCode !== null || moved.present;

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
		// The owner's dashboard has no schedule on it, so it neither fetches the calendar nor asks for a briefing
		// (which is an AI call). Leaving it for a page that does runs this effect again.
		if (bare) return;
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
		if (ui.event || ui.logOpen || ui.privacyOpen || whatsNew.open) return; // don't scroll the page behind a modal (BUG-AI-20)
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
			if (toast.open && !ui.event && !ui.logOpen && !ui.privacyOpen && !whatsNew.open)
				return dismissToast();
			return closeOverlays();
		}
		const t = /** @type {HTMLElement} */ (e.target);
		const typing = t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable;
		if (e.key === '/' && !bare && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
			e.preventDefault();
			focusAsk();
		}
	}

	onMount(() => {
		startClock();
		// Press glass: every [data-glass-interact], now and later (events are delegated).
		const detachGlass = attach();
		// Drop the query so a reload doesn't import again. Through the router,
		// not history.replaceState, which SvelteKit's history would overwrite.
		const leaving = deepLink
			? goto(resolve(/** @type {'/calendar'|'/settings'} */ (deepLink)), { replace: true })
			: hadQuery
				? goto(resolve(/** @type {'/'} */ (page.url.pathname)), { replace: true })
				: null;
		// The router only cleans an address that is one of the app's pages. An old /index.html or /calendar.html, or any
		// other path the server hands the app, would keep the code (the class names inside it) in the address bar and in
		// the history entry. So once the router is done, if a code is still there, take it out by hand. The state of the
		// entry is kept as it is, so the router's Back and Forward still work.
		if (hadQuery)
			Promise.resolve(leaving)
				.catch(() => {})
				.then(() => {
					try {
						if (hasCodeInUrl(location.search, location.hash))
							history.replaceState(history.state, '', location.pathname);
					} catch {
						/* an address that cannot be rewritten stays as it is */
					}
				});
		// After the first paint, so the message's own timer starts when the student can see it.
		if (moved.applied)
			showToast(
				'Your settings came over from the old address.' +
					// Reminders cannot come over switched on: a browser's permission belongs to one address.
					(moved.remindersOff ? ' Class reminders are off here: turn them on in Settings.' : ''),
				{ icon: 'check' }
			);
		// Same URL as before the port: installed copies already have a worker
		// registered here, and a different path would leave the old one in charge.
		// The app boots from async modules, so `load` has usually fired by now
		// and a listener for it would never run.
		if ('serviceWorker' in navigator) {
			const register = () => navigator.serviceWorker.register('/serviceWorker.js').catch(() => {});
			if (document.readyState === 'complete') register();
			else addEventListener('load', register, { once: true });
		}
		// Anonymous usage counts: about 5 seconds after the app is up and idle, and only if the student has
		// them on and the server says collection is on (src/lib/state/stats.svelte.js). Never on /admin.
		const stopStats = startStats();
		return () => {
			detachGlass();
			stopStats();
		};
	});
</script>

<svelte:window onkeydown={onKey} />

<!-- The opt-in wallpaper (Settings → Appearance): a fixed ground layer behind everything. Nothing renders without one. -->
{#if !bare}
	<Wallpaper />
{/if}

{#if !bare}
	<!-- components/bars: "Add a skip link before the bar." It is the first thing Tab reaches; it moves focus to <main>
	     (the hash alone would also scroll the router) and shows only while it has focus. -->
	<a
		class="skip"
		href="#main"
		onclick={(e) => {
			e.preventDefault();
			document.getElementById('main')?.focus();
		}}>Skip to content</a
	>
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
			<a class="brand" href={resolve('/')}><b>Spartan <span>Go</span></b></a>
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

	<!-- Regular material (blur 8), the sidebar's own (components/sidebar: Preset Standard, Material Regular). -->
	<aside class="site-sidebar glass" data-material="regular" aria-label="Sidebar">
		<div class="sb-inner">
			<a class="sb-brand" href={resolve('/')}><b>Spartan <span>Go</span></b></a>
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
{/if}

<main id="main" tabindex="-1" class:bare>
	{#key page.url.pathname}<section class="page" class:enter={navigated && !bare}>
			{@render children()}
		</section>{/key}
</main>

<!-- Ask is the point of the app, so it follows you off the Home page. -->
<!-- Standard preset, Clear material, press glass (grow), the lens at the rim. -->
{#if !bare}
	<button
		class="ask-fab glass"
		data-material="clear"
		data-glass-interact
		use:lens
		aria-label="Ask your schedule"
		onclick={focusAsk}
	>
		<span class="ic"><Icon name="ask" size={ICON_SM} /></span><span class="lbl">Ask</span><kbd
			>/</kbd
		>
	</button>
{/if}

<EventModal />
<LogModal />
<PrivacyModal />
<WhatsNew />
<Toast />

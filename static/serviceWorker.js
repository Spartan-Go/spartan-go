/*
 * Spartan Go service worker — offline app shell, network-first.
 *
 * Deliberately a plain static file at /serviceWorker.js rather than SvelteKit's
 * /service-worker.js: every installed copy already has a worker registered at
 * this exact path, and a different path would leave the old one in charge.
 */
const CACHE = 'spartan-go-v6'; // v6: the app's error-page node joins the shell (first boot offline); v5: the self-hosted fonts
const PAGES = ['/', '/calendar', '/settings'];
const SHELL = [...PAGES, '/manifest.json', '/icon.svg', '/icon-mask.svg'];
const FONT = /\.woff2?(?:[?#].*)?$/i; // a font file name, in a page or in a stylesheet (see precacheFonts)

// SvelteKit's JS and CSS have hashed file names this worker can't know ahead
// of time, so read them out of the pages it just cached. Without them, an app
// installed and then opened offline had its HTML but none of its code.
async function precache() {
	const c = await caches.open(CACHE);
	await c.addAll(SHELL);
	const code = new Set();
	const fonts = new Set();
	for (const p of PAGES) {
		const res = await c.match(location.origin + p);
		const html = res ? await res.text() : '';
		for (const m of html.matchAll(/["'](?:\.?\/)?(_app\/immutable\/[^"']+)["']/g))
			(FONT.test(m[1]) ? fonts : code).add('/' + m[1]);
	}
	await c.addAll([...code]);
	await precacheFonts(c, fonts, [...code].filter((u) => u.endsWith('.css')));
	await precacheNodes(c, [...code]);
}

// SvelteKit loads one file at boot that no page names: the error page's node (nodes/1.HASH.js). The pages modulepreload
// the others (0, 2, 4, 5), so an app installed and then opened offline at once had its HTML and most of its code and
// still came up blank ("Failed to fetch dynamically imported module .../nodes/1..."); it only worked after a second
// online visit had cached that node on the way past. The app's entry file lists every node it can load, so the nodes
// are read from there. Only node 1 is added (SvelteKit's error page node, always 1): the pages preload the others
// themselves, and the owner's dashboard is another node that no student's phone needs. Best effort, like the fonts.
async function precacheNodes(c, code) {
	for (const path of code.filter((u) => /\/entry\/app\.[^/]+\.js$/.test(u))) {
		const res = await c.match(location.origin + path);
		const js = res ? await res.text() : '';
		const nodes = new Set();
		for (const m of js.matchAll(/nodes\/1\.[\w-]+\.js/g)) nodes.add('/_app/immutable/' + m[0]);
		await Promise.all(
			[...nodes].map(async (u) => {
				if (!(await c.match(location.origin + u))) await c.add(u).catch(() => {});
			})
		);
	}
}

// The two self-hosted fonts (Quicksand and Nunito, hashed names such as /_app/immutable/assets/nunito-var.AbC123.woff2).
// Without them an app opened offline for the first time had its layout but another typeface. The pages name them (a
// <link rel="preload"> per font, written at build time by src/hooks.server.js); the stylesheet's @font-face rules name
// them too, so the cached stylesheets are read as well, in case a page ever stops saying so. Added one by one and
// best effort, apart from the addAll above, which is all or nothing: a font that cannot be fetched must not stop the
// scripts and styles from being kept.
async function precacheFonts(c, fonts, sheets) {
	for (const path of sheets) {
		const res = await c.match(location.origin + path);
		const css = res ? await res.text() : '';
		for (const m of css.matchAll(/url\(\s*["']?([^"')\s]+)["']?\s*\)/gi)) {
			if (!FONT.test(m[1])) continue;
			const url = new URL(m[1], location.origin + path);
			if (url.origin === location.origin) fonts.add(url.pathname);
		}
	}
	await Promise.all(
		[...fonts].map(async (u) => {
			if (!(await c.match(location.origin + u))) await c.add(u).catch(() => {});
		})
	);
}

self.addEventListener('install', (e) => {
	e.waitUntil(precache().catch(() => {}));
	self.skipWaiting();
});

self.addEventListener('activate', (e) => {
	e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
	self.clients.claim();
});

// Network-first, so a deploy shows up on the next open; the cache is only the
// offline fallback.
self.addEventListener('fetch', (e) => {
	const req = e.request;
	const url = new URL(req.url);
	if (req.method !== 'GET' || url.origin !== location.origin) return;
	// Never cache live data: the calendar feed, the briefing, Ask. /cdn-cgi/ is Cloudflare's own path on every site it
	// serves (its challenge and trace pages), never part of the app.
	if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/cdn-cgi/')) return;
	// The owner's dashboard is never kept for offline use: it is not in PAGES above, and a visit does not copy it
	// into the cache either (docs/privacy.md says so). Its numbers come from /api/stats, which is skipped just above.
	if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) return;

	// One cache entry per path: every ?import= link used to become its own entry (BUG-PLAT-03).
	const key = url.origin + url.pathname;
	e.respondWith(
		fetch(req)
			.then((res) => {
				// Only cache successes — 404s and 500s used to be cached too (BUG-PLAT-03).
				if (res.ok) {
					const copy = res.clone();
					caches.open(CACHE).then((c) => c.put(key, copy)).catch(() => {});
				}
				return res;
			})
			.catch(async () => {
				const hit = await caches.match(key);
				if (hit) return hit;
				// Fall back to the app shell for PAGE loads only. It used to answer
				// failed icon and manifest requests with HTML too (BUG-PLAT-04).
				if (req.mode === 'navigate') return (await caches.match(url.origin + '/')) || Response.error();
				return Response.error();
			})
	);
});

// Class reminders on Android must come from here (see src/lib/state/notify.js).
self.addEventListener('notificationclick', (e) => {
	e.notification.close();
	e.waitUntil(
		self.clients.matchAll({ type: 'window' }).then((list) => (list[0] ? list[0].focus() : self.clients.openWindow('/')))
	);
});

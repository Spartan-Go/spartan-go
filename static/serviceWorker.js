/*
 * Spartan Go service worker — offline app shell, network-first.
 *
 * Deliberately a plain static file at /serviceWorker.js rather than SvelteKit's
 * /service-worker.js: every installed copy already has a worker registered at
 * this exact path, and a different path would leave the old one in charge.
 */
const CACHE = 'spartan-go-v4';
const PAGES = ['/', '/calendar', '/settings'];
const SHELL = [...PAGES, '/manifest.json', '/icon.svg', '/icon-mask.svg'];

// SvelteKit's JS and CSS have hashed file names this worker can't know ahead
// of time, so read them out of the pages it just cached. Without them, an app
// installed and then opened offline had its HTML but none of its code.
async function precache() {
	const c = await caches.open(CACHE);
	await c.addAll(SHELL);
	const code = new Set();
	for (const p of PAGES) {
		const res = await c.match(location.origin + p);
		const html = res ? await res.text() : '';
		for (const m of html.matchAll(/["'](?:\.?\/)?(_app\/immutable\/[^"']+)["']/g)) code.add('/' + m[1]);
	}
	await c.addAll([...code]);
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
	// Never cache live data: the calendar feed, the briefing, Ask.
	if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/.netlify/')) return;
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

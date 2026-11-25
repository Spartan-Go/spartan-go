/*
 * Spartan Go bridge: a kill switch at the path the old app registered its worker, /serviceWorker.js. A phone that has
 * the old app installed re-checks that file on its own, finds this one and installs it. It has no fetch handler, so it
 * never answers a request: it only clears the old app away and goes.
 *
 *  1. install: take over at once, without waiting for the old worker's windows to close.
 *  2. activate: delete every cache the old app kept (its pages, code and fonts, so no stale copy of it can be shown),
 *     unregister this worker, then send every open window to its own address again. An installed app that was showing
 *     the old cached app reloads into the bridge's screen instead.
 *
 * It does not touch localStorage (a worker cannot) and it never claims windows it did not already control, so a window
 * is reloaded at most once and nothing loops: after this the address has no worker at all.
 */
self.addEventListener('install', function () {
	self.skipWaiting();
});

self.addEventListener('activate', function (event) {
	event.waitUntil(
		(async function () {
			try {
				var names = await caches.keys();
				await Promise.all(
					names.map(function (name) {
						return caches.delete(name);
					})
				);
			} catch {
				/* nothing to delete */
			}
			try {
				await self.registration.unregister();
			} catch {
				/* the browser drops an idle worker anyway */
			}
			try {
				var windows = await self.clients.matchAll({ type: 'window' });
				await Promise.all(
					windows.map(function (client) {
						return client.navigate(client.url).catch(function () {});
					})
				);
			} catch {
				/* a window that cannot be reloaded stays as it is */
			}
		})()
	);
});

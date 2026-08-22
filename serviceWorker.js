/* Spartan Go service worker — offline app shell + cache-first assets */
const CACHE = "spartan-go-v2";
const ASSETS = ["/", "/index.html", "/manifest.json", "/icon.svg", "/icon-mask.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

// Network-first: always try the network so updates show immediately; fall back
// to cache only when offline. (Cache-first would serve stale code after a deploy.)
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // pass through cross-origin
  if (url.pathname.startsWith("/.netlify/")) return; // never cache the live calendar function
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(e.request).then((c) => c || caches.match("/index.html")))
  );
});

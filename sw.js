/* ---------------------------------------------------------
   CS Notes service worker: makes the site work offline.

   - Pages: network first (so a new release arrives as soon as you're online),
     falling back to the saved copy when you're offline or the network is slow.
   - The site's own scripts and styles carry a version tag (the ?v= tag), so each version
     is saved under its own address and a saved page always gets the files it was
     built with.
   - Google Fonts are saved the first time they load.
   - Everything else (accounts, the cloud database...) is left alone.
   A new copy of this file waits until the page asks it to take over (the
   "Refresh" button), so the page never changes underneath someone reading it.
--------------------------------------------------------- */
const CACHE = "csn-static-v1";
const FONTS = "csn-fonts-v1";
const EXTRA = ["manifest.json", "icon.svg", "icon-192.png", "icon-512.png", "apple-touch-icon.png"];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const wanted = new Set(EXTRA);
    try {
      const res = await fetch("index.html", { cache: "no-store" });
      const html = await res.clone().text();
      await cache.put("index.html", res);
      // the page's own files, exactly as index.html asks for them (with their version tags)
      const re = /(?:src|href)="([^"#]+\.(?:js|css)(?:\?[^"]*)?)"/g;
      let m;
      while ((m = re.exec(html))) if (!/^(https?:)?\/\//.test(m[1])) wanted.add(m[1]);
    } catch (e) { /* offline during install: the first visit's own requests fill the cache instead */ }
    await Promise.allSettled([...wanted].map(u => cache.add(new Request(u, { cache: "reload" }))));
    // forget saved files of older versions
    const keep = new Set([...wanted].map(u => new URL(u, self.registration.scope).href));
    for (const req of await cache.keys()) {
      if (/\?v=/.test(req.url) && !keep.has(req.url)) await cache.delete(req);
    }
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== CACHE && name !== FONTS) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener("message", event => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

async function networkFirstPage(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await Promise.race([
      fetch(request),
      new Promise((_, reject) => setTimeout(() => reject(new Error("slow")), 4000)),
    ]);
    if (res && res.ok) cache.put("index.html", res.clone());
    return res;
  } catch (e) {
    return (await cache.match("index.html")) || Response.error();
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res && (res.ok || res.type === "opaque")) cache.put(request, res.clone());
  return res;
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  const update = fetch(request).then(res => { if (res && (res.ok || res.type === "opaque")) cache.put(request, res.clone()); return res; }).catch(() => null);
  return hit || (await update) || Response.error();
}

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (/\/api\//.test(url.pathname)) return;
    // the page itself is always network-first, however it is asked for (opening it, or the page checking for a newer version)
    if (req.mode === "navigate" || /\/(index\.html)?$/.test(url.pathname)) { event.respondWith(networkFirstPage(req)); return; }
    event.respondWith(cacheFirst(req, CACHE).catch(() => Response.error()));
    return;
  }
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    event.respondWith(staleWhileRevalidate(req, FONTS));
  }
});

/* Shop Book offline copy (service worker), from the Book app kit.
   On install it saves a copy of every app file on the phone; after that the app opens from that copy, with or
   without signal. build-app.ps1 changes VERSION on every publish, which makes the phone fetch the new files once
   and drop the old copy. Saved entries are not in here: they live in the app's own storage (IndexedDB
   "shopbook"), and an update never touches them.
   Every cache name starts with "shopbook-". All the Book apps share one website (dmw314159-jpg.github.io), so a
   shared name would let one app delete another app's offline copy. */
const VERSION = "2026.12.16-2149";
const CACHE = "shopbook-" + VERSION;
const FONTS = "shopbook-fonts"; // Google Fonts, if the app adds any, cached the first time they load
const FILES = [
  "./", "index.html", "app.css", "app.js", "manifest.webmanifest",
  "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png",
  "img/garage-board.jpg", "img/range-board.jpg", "img/gun-rifle.png", "img/gun-pistol.png", "img/gun-shotgun.png"
  // the app's own pictures (also allowed in publish.ps1)
];

self.addEventListener("install", e => {
  // cache:"reload" skips the browser's own HTTP cache, so a new version never mixes in stale files
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  // deletes only this app's own old copies, never another Book app's
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("shopbook-") && k !== CACHE && k !== FONTS).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(caches.open(FONTS).then(async c => {
      const hit = await c.match(e.request);
      const net = fetch(e.request).then(r => { if (r.ok || r.type === "opaque") c.put(e.request, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }
  // only this app's own files; the Google Sheet and anything else go straight to the network
  if (url.origin !== location.origin || !url.pathname.startsWith(new URL("./", self.location).pathname)) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});

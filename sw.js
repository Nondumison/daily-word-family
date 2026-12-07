// Offline support: caches the whole app on first visit.
importScripts("edition.js");
const NAME = (self.EDITION && self.EDITION.cache) || "daily-word";
const CACHE = NAME + "-v1.7.0";
// The Bible text lives in its own cache so app updates don't download it again.
const BIBLE = NAME + "-bible-v1";
const FILES = [
  "./", "index.html", "edition.js", "styles.css", "theme.js", "content.js", "nkjv.js", "parse.js", "app.js", "manifest.webmanifest",
  "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png",
  "vendor/pdf.min.mjs", "vendor/pdf.worker.min.mjs"
];
self.addEventListener("install", e => {
  e.waitUntil(Promise.all([
    caches.open(CACHE).then(c => c.addAll(FILES)),
    caches.open(BIBLE).then(c => c.match("bible/bsb.json").then(hit => hit || c.add("bible/bsb.json"))).catch(() => {})
  ]).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith(NAME + "-") && k !== CACHE && k !== BIBLE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (url.origin === location.origin && url.pathname.includes("/bible/")) {
    e.respondWith(caches.open(BIBLE).then(c => c.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).then(res => {
      if (res.ok) c.put(e.request, res.clone());
      return res;
    }))));
    return;
  }
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).then(res => {
      if (res.ok && url.origin === location.origin) {
        const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match("index.html")))
  );
});

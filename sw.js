// オフラインでも最後に見た画面を表示できるよう、静的ファイルをキャッシュ
const V = "namiyomi-v1";
const CORE = ["./", "index.html", "css/style.css", "js/app.js", "js/data.js", "js/physics.js", "js/forecast.js", "js/advice.js", "js/charts.js", "data/spots.json", "icons/icon.svg"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(CORE)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => { const cp = r.clone(); caches.open(V).then((c) => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request)));
});

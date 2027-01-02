const C = "windsock-app-51", T = "windsock-tiles-3", SHELL = ["./", "app.js?v=51", "style.css?v=51", "maplibre-gl.css", "maplibre-gl-csp.js", "maplibre-gl-csp-worker.js", "d3.min.js", "topojson.min.js", "airports.csv", "land.json", "icon-192.png", "geist.woff2", "board.woff2", "mark.svg", "places.json", "explore.json", "tools.js?v=51", "now.js?v=51", "sky.js?v=51", "sock.js?v=51"];
for (let z = 0; z < 3; z++) for (let x = 0; x < 2 ** z; x++) for (let y = 0; y < 2 ** z; y++) SHELL.push(`tiles/${z}/${x}/${y}.jpg`);
addEventListener("install", e => e.waitUntil(caches.open(C).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "no-cache" })))).then(() => skipWaiting())));
addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith("windsock-") && x != C && x != T).map(x => caches.delete(x)))).then(() => clients.claim())));
// Satellite and aircraft pictures you have already seen stay on the phone, up to 1,500 of them, so the map works in the air
async function tile(req) {
  const c = await caches.open(T), hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) { await c.put(req, r.clone()); if (Math.random() < .05) { const k = await c.keys(); await Promise.all(k.slice(0, Math.max(0, k.length - 1500)).map(x => c.delete(x))); } }
  return r;
}
addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method != "GET") return;
  if (u.hostname == "tiles.maps.eox.at" || /^(upload|thumb)\.wikimedia\.org$/.test(u.hostname) && e.request.mode == "cors") return e.respondWith(tile(e.request));
  if (u.origin != location.origin || u.pathname.endsWith("/version.json")) return;
  e.respondWith(fetch(u.href, { cache: "no-cache" }).then(r => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(C).then(x => x.put(e.request, c))); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error())));
});
// Alerts from your server
addEventListener("push", e => {
  let m = {}; try { m = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(m.title || "Airsock", { body: m.body || "Something changed on your flight.", icon: "icon-192.png", badge: "icon-192.png", data: { k: m.k || "" } }));
});
addEventListener("notificationclick", e => {
  e.notification.close();
  const k = e.notification.data?.k;
  e.waitUntil(clients.matchAll({ type: "window" }).then(async l => {
    const c = l.find(x => new URL(x.url).pathname.endsWith("/live.html") == false);
    if (!c) return clients.openWindow("./" + (k ? "?k=" + encodeURIComponent(k) : ""));
    await c.focus(); if (k) c.postMessage({ k });
  }));
});

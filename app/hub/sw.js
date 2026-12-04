// Keeps a copy of the app on the phone so it opens even when the laptop is off.
// The list itself is never cached here (api/ requests always go to the network).
const SHELL = "hub-shell-v16";
const FILES = ["./", "hub.css", "shared.js", "ideas.js", "parse.js", "builds.js", "core.js", "home.js", "calendar.js", "projects.js", "routines.js", "focus.js", "inbox.js", "media.js", "partsdb.js", "stock.js", "scan.js", "orders.js", "shopping.js", "labels.js", "settings.js", "analytics.js", "palette.js", "boot.js", "vendor/jsQR.js", "manifest.webmanifest", "icon-180.png", "icon-512.png",
  "fonts/bricolage-grotesque-latin-standard-normal.woff2", "fonts/bricolage-grotesque-latin-ext-standard-normal.woff2",
  "fonts/inter-latin-wght-normal.woff2", "fonts/inter-latin-ext-wght-normal.woff2"];

self.addEventListener("install", (e) => { e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.includes("/api/")) return;
  const key = req.mode === "navigate" ? new URL("./", self.registration.scope).href : req;
  // cached copy first (opens instantly, even over a slow connection), refreshed in the background for next time.
  // A new version of the app changes SHELL above, which replaces the whole cache on the next start.
  e.respondWith((async () => {
    const cache = await caches.open(SHELL);
    const hit = await cache.match(key);
    const fresh = fetch(req).then((res) => { if (res.ok) cache.put(key, res.clone()); return res; });
    if (hit) { e.waitUntil(fresh.catch(() => {})); return hit; }
    try { return await fresh; } catch { return new Response("Offline", { status: 503 }); }
  })());
});

// phone notifications from the hub (routines due, project ready, reminders)
self.addEventListener("push", (e) => {
  let m = {}; try { m = e.data ? e.data.json() : {}; } catch { m = { title: "Lynxiv Hub", body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(m.title || "Lynxiv Hub", { body: m.body || "", icon: "icon-180.png", badge: "icon-180.png", tag: m.tag || m.title, data: { url: m.url || "#home" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = new URL("./" + (e.notification.data?.url || ""), self.registration.scope).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) { if ("focus" in w) { await w.focus(); w.navigate?.(target).catch(() => {}); return; } }
    await self.clients.openWindow(target);
  })());
});

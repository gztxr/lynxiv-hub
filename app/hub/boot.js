// Start-up: draw from the local copy at once, then sync with the laptop.
"use strict";
(() => {
  const H = window.Hub, { $ } = H;
  document.body.classList.toggle("is-desktop", !!H.desktop);
  if (H.desktop) {
    // window buttons sit at the right end of the top bar
    $("deskbar").append($("titlebar").querySelector(".winctl"));
    $("deskDrag").addEventListener("dblclick", () => H.desktop.window("max"));
    document.querySelectorAll("[data-win]").forEach((b) => b.addEventListener("click", () => H.desktop.window(b.dataset.win)));
  } else if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
    // a new version of the app was installed: reload right away if you just opened it, otherwise offer it
    const hadOne = !!navigator.serviceWorker.controller, t0 = Date.now();
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadOne) return;
      if (Date.now() - t0 < 4000 && !H.sheet.isOpen) return location.reload();
      H.toast("The app was updated.", "Reload", () => location.reload());
    });
  }
  // no pinch / double-tap zoom on the phone
  ["gesturestart", "gesturechange"].forEach((t) => document.addEventListener(t, (e) => e.preventDefault()));

  $("fab").addEventListener("click", () => H.capture());
  // phone: show the slim title bar once the big title has scrolled away; tuck the ⚡ button away while scrolling down
  let lastY = 0;
  $("view").addEventListener("scroll", () => {
    const y = $("view").scrollTop;
    document.body.classList.toggle("scrolled", y > 54);
    if (Math.abs(y - lastY) > 6) { document.body.classList.toggle("fab-away", y > lastY && y > 120); lastY = y; }
  }, { passive: true });
  $("railCapture").addEventListener("click", () => H.capture());
  $("railSearch").addEventListener("click", () => H.Palette.open());
  $("deskInbox").addEventListener("click", () => H.go(H.enabled("inbox") ? "inbox" : "home"));
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); H.Palette.toggle(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "j") { e.preventDefault(); H.capture(); }
    else if (e.key === "/" && !H.sheet.isOpen && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "") && !document.activeElement?.isContentEditable) { e.preventDefault(); H.Palette.open(); }
    else if (e.key === "Escape" && H.sheet.isOpen) H.sheet.close();
  });
  // links from printed QR labels: #item/<id> opens a part, #loc/<place> lists what's in that place
  function deepLink() {
    const h = location.hash.slice(1);
    if (h.startsWith("item/")) { H.Stock.openItem(decodeURIComponent(h.slice(5))); return true; }
    if (h.startsWith("loc/")) { H.Stock.openPlace(decodeURIComponent(h.slice(4))); return true; }
    // home-screen shortcuts (long-press the app icon on Android / desktop Chrome)
    if (h === "scan") { H.go("stock"); H.Scan.open(); return true; }
    if (h === "new-item") { H.go("stock"); H.Stock.edit(null); return true; }
    if (h === "capture") { H.go("home"); H.capture(); return true; }
    return false;
  }
  window.addEventListener("hashchange", () => { if (deepLink()) return; const id = location.hash.slice(1); if (id && id !== H.current) H.go(id); });

  // footer in the rail: phone link on desktop
  const foot = $("railFoot");
  if (H.desktop && !H.desktop.remote) {
    const b = H.button("Open data folder", "ghost small", () => H.desktop.openFolder(), "folder");
    foot.append(b);
  }

  // keep "today" right if the app stays open past midnight, and come back fresh when reopened
  let day = H.D.today();
  setInterval(() => { if (H.D.today() !== day) { day = H.D.today(); H.refresh(); } }, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { H.reload(); H.flush(); } });
  window.addEventListener("online", () => { H.flush(); H.reload(); });

  const linked = /^#((item|loc)\/|scan$|new-item$|capture$)/.test(location.hash);
  H.render(true);
  H.reload().then(() => { if (linked) deepLink(); });
  H.listen();
  setInterval(() => { if (!H.S.online) H.reload(); }, 15000);
})();

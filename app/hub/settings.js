// Settings: which sections you use, currency, your phone link, sharing project lists.
"use strict";
(() => {
  const H = window.Hub, { el, icon, S } = H;
  const MODS = [["calendar", "Calendar", "Events, repeats, iPhone Calendar alerts"], ["routines", "Routines", "Chores that come back"], ["focus", "Focus", "Timer for one small step"], ["inbox", "Inbox", "Quick captures to sort later"]];
  const setting = (data) => H.change({ op: "settings", data });

  function render(root) {
    const st = S.hub.settings || {}, mods = st.modules || {};
    H.header(root, { eyebrow: "Settings", title: "Make it yours" });

    const m = H.section(root, "Sections");
    m.append(el("p", "muted small sec-hint", "Projects, Stock, Shopping and Ideas are always on. Switch off what you don't use; nothing is deleted."));
    const ul = el("ul", "card set-list");
    MODS.forEach(([k, label, hint]) => {
      const on = mods[k] !== false;
      const li = el("li");
      const tx = el("span", "r-tx"); tx.append(el("strong", null, label), el("small", null, hint));
      const sw = el("button", "switch"); sw.type = "button"; sw.setAttribute("role", "switch"); sw.setAttribute("aria-checked", String(on)); sw.setAttribute("aria-label", label);
      sw.append(el("i"));
      sw.addEventListener("click", () => setting({ modules: { [k]: !on } }));
      li.append(tx, sw); ul.append(li);
    });
    m.append(ul);

    root.append(notifications(st));

    const c = H.section(root, "Basics");
    const nm = H.input({ value: st.name || "", maxLength: 40, placeholder: "e.g. Max" }); nm.style.maxWidth = "260px";
    nm.addEventListener("change", () => setting({ name: nm.value.trim() }));
    c.append(H.field("Your name (for the greeting on Overview)", nm));
    const cur = H.input({ value: st.currency || "€", maxLength: 4 }); cur.style.maxWidth = "120px";
    cur.addEventListener("change", () => setting({ currency: cur.value.trim() || "€" }));
    c.append(H.field("Currency symbol or code (€, $, £, CHF…)", cur));

    const l = H.section(root, "Project list");
    l.append(el("p", "muted small sec-hint", "Share your project ideas or add someone else's. Importing only adds projects you don't have yet (matched by name)."));
    l.append(libraryButtons());

    if (H.desktop) {
      const p = H.section(root, "Phone");
      const box = el("div", "card phone-box");
      box.append(el("p", "muted", "Scan with your iPhone camera (Tailscale on), open in Safari, then Share → Add to Home Screen."));
      H.call("GET", "api/link").then(({ base }) => {
        const img = new Image(); img.className = "phone-qr"; img.alt = "Phone link QR code"; img.src = "api/qr?text=" + encodeURIComponent(base);
        box.prepend(img);
      }).catch(() => box.append(el("p", "bad", "The server isn't reachable.")));
      box.append(el("p", "muted small", "The link contains your private key. Don't post it anywhere."));
      p.append(box);
    }
    const w = H.section(root, "iPhone widget");
    w.append(el("p", "muted small sec-hint", "Low parts, today's events and your active project on the home screen. Uses the free Scriptable app."));
    w.append(H.button("Set up the widget", "ghost", widgetSheet, "home"));
    root.append(backupSection(st));
    if (H.desktop) {
      const d = H.section(root, "Data");
      if (!H.desktop.remote) d.append(H.button("Open data folder", "ghost", () => H.desktop.openFolder(), "folder"));
      d.append(el("p", "muted small sec-hint", H.desktop.remote ? "This app uses the hub on another computer (set as “remote” in config.json)." :
        "Want the hub to run when this laptop is off? Move it to a Raspberry Pi with scripts/move-to-pi.sh (see the README)."));
    }
  }

  // ---------------------------------------------------------------- iPhone home-screen widget (Scriptable)
  function widgetScript(base) {
    return `// Lynxiv Hub widget for Scriptable. Contains your private hub link: don't share it.
const HUB = ${JSON.stringify(base)};
const C = { bg: new Color("#0f1712"), tx: new Color("#f1ead8"), dim: new Color("#9aa79c"), ok: new Color("#9fd38a"), warn: new Color("#f0a35e"), bad: new Color("#ee6b78") };
let d = null;
try { const r = new Request(HUB + "api/widget"); r.timeoutInterval = 8; d = await r.loadJSON(); Keychain.set("lynxiv-widget", JSON.stringify(d)); }
catch (e) { try { d = JSON.parse(Keychain.get("lynxiv-widget")); d.stale = true; } catch (e2) {} }
const w = new ListWidget(); w.backgroundColor = C.bg; w.url = HUB; w.setPadding(12, 14, 12, 14);
const big = config.widgetFamily === "medium" || config.widgetFamily === "large";
const line = (t, color, size, bold) => { const x = w.addText(t); x.textColor = color || C.tx; x.font = bold ? Font.boldSystemFont(size || 13) : Font.systemFont(size || 13); x.lineLimit = 1; return x; };
const head = w.addStack(); head.centerAlignContent();
const h = head.addText("Lynxiv Hub"); h.font = Font.boldSystemFont(13); h.textColor = C.ok;
head.addSpacer();
if (d && d.stale) { const s = head.addText("offline"); s.font = Font.systemFont(10); s.textColor = C.dim; }
w.addSpacer(6);
if (!d) { line("Can't reach your hub.", C.dim); line("Is Tailscale on?", C.dim, 11); }
else {
  const out = d.low.filter((x) => x.out).length, low = d.low.length - out;
  if (d.active.length) { const a = d.active[0]; line(a.name, C.tx, 13, true); if (a.next) line("Next: " + a.next, C.dim, 11); w.addSpacer(4); }
  if (out || low) line([out ? out + " out" : "", low ? low + " low" : ""].filter(Boolean).join(" · "), out ? C.bad : C.warn, 13, true);
  if (big) d.low.slice(0, 3).forEach((x) => line("  " + x.name, C.dim, 11));
  if (d.events.length) { w.addSpacer(4); d.events.slice(0, big ? 3 : 1).forEach((e) => line((e.time ? e.time + "  " : "") + e.title, C.tx, 12)); }
  if (d.arriving) line(d.arriving + " parcel" + (d.arriving > 1 ? "s" : "") + " due", C.ok, 12);
  else if (d.onTheWay) line(d.onTheWay + " on the way", C.dim, 11);
  if (!d.active.length && !out && !low && !d.events.length) line(d.ready ? d.ready + " project" + (d.ready > 1 ? "s" : "") + " ready to start" : "All clear", C.dim, 12);
}
w.addSpacer();
w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
if (config.runsInWidget) Script.setWidget(w); else await w.presentMedium();
Script.complete();
`;
  }
  async function widgetSheet() {
    let base = ""; try { base = (await H.call("GET", "api/link")).base; } catch { return H.toast("Your laptop needs to be reachable for this."); }
    const code = widgetScript(base);
    H.sheet.open({ eyebrow: "iPhone widget", title: "Hub on your home screen", render(body) {
      body.append(el("p", "lead", "A widget with your low parts, today's events and the project you're on. Tapping it opens the hub."));
      const ol = el("ol", "steps-num sync-steps");
      ["Install “Scriptable” from the App Store (free).", "Tap “Copy script” below.", "In Scriptable, tap +, paste, and name it “Lynxiv Hub”. Tap ▶ once to check it works.",
        "On the home screen, long-press → Edit → Add Widget → Scriptable. Pick a size, add it, then tap it and choose the “Lynxiv Hub” script."].forEach((t) => ol.append(el("li", null, t)));
      body.append(ol);
      body.append(H.button("Copy script", "primary block", async () => { try { await navigator.clipboard.writeText(code); H.toast("Script copied"); } catch { H.toast("Couldn't copy. Select the text below instead."); } }, "copy"));
      const pre = el("pre", "code-box", code); body.append(pre);
      body.append(el("p", "muted small", "The script contains your private hub link, so don't share it. It refreshes about every 15 minutes, and shows the last copy when your laptop isn't reachable."));
    } });
  }

  // ---------------------------------------------------------------- phone notifications
  const b64 = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const raw = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
  async function subscription() { try { const reg = await navigator.serviceWorker.getRegistration(); return reg ? await reg.pushManager.getSubscription() : null; } catch { return null; } }
  async function turnOn() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      return H.toast(/iPhone|iPad/.test(navigator.userAgent) ? "Add the hub to your Home Screen first (Share → Add to Home Screen), then turn this on from there." : "This browser can't show notifications.");
    }
    if (!H.S.online) return H.toast("Your laptop needs to be reachable for this.");
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return H.toast("Notifications are blocked. Allow them in your phone's settings for Lynxiv Hub.");
    try {
      const reg = await navigator.serviceWorker.ready;
      const { key } = await H.call("GET", "api/push/key");
      const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
      await H.call("POST", "api/push/subscribe", { subscription: sub.toJSON() });
      H.toast("Notifications are on for this phone"); H.render(false);
    } catch (e) { H.toast("Couldn't turn on notifications: " + (e.message || e)); }
  }
  async function turnOff() {
    const sub = await subscription(); if (!sub) return;
    try { await H.call("POST", "api/push/unsubscribe", { endpoint: sub.endpoint }); } catch {}
    await sub.unsubscribe().catch(() => {}); H.toast("Notifications are off for this phone"); H.render(false);
  }
  function notifications(st) {
    const n = st.notify || {};
    const sec = el("section", "sec"); const h = el("div", "sec-h"); h.append(el("h2", null, "Notifications")); sec.append(h);
    const box = el("div", "card set-list notif");
    const status = el("li"); const tx = el("span", "r-tx"); const t1 = el("strong", null, "This phone"), t2 = el("small", null, "…"); tx.append(t1, t2); status.append(tx); box.append(status);
    if (H.desktop) { t1.textContent = "On your phone"; t2.textContent = "Notifications go to your phone. Turn them on in the phone app, under Settings."; }
    else subscription().then((sub) => {
      t2.textContent = sub ? "On. You'll get the ones switched on below." : "Off. Get a nudge for routines and projects that are ready.";
      const b = sub ? H.button("Turn off", "ghost small", turnOff) : H.button("Turn on", "primary small", turnOn, "bell");
      status.append(b);
      if (sub) { const t = H.button("Test", "ghost small", () => H.call("POST", "api/push/test").then((r) => H.toast(r.sent ? "Sent. It should arrive in a moment." : "No phone is signed up yet.")).catch(() => H.toast("Your laptop needs to be reachable."))); status.append(t); }
    });
    const sw = (k, label, hint, on) => {
      const li = el("li"); const t = el("span", "r-tx"); t.append(el("strong", null, label), el("small", null, hint));
      const b = el("button", "switch"); b.type = "button"; b.setAttribute("role", "switch"); b.setAttribute("aria-checked", String(on)); b.setAttribute("aria-label", label); b.append(el("i"));
      b.addEventListener("click", () => setting({ notify: { [k]: !on } }));
      li.append(t, b); box.append(li);
    };
    if (H.enabled("routines")) sw("routines", "Routines due today", "Once a day", n.routines !== false);
    sw("ready", "Project ready to build", "When the last missing part arrives", n.ready !== false);
    if (H.enabled("calendar")) sw("events", "Event reminders", "Leave off if you subscribed to the calendar in the Calendar app (it already alerts you)", n.events === true);
    const li = el("li"); const t = el("span", "r-tx"); t.append(el("strong", null, "Daily nudge at"), el("small", null, "For routines"));
    const hr = H.select(Array.from({ length: 24 }, (_, i) => [i, H.timeLabel(String(i).padStart(2, "0") + ":00")]), n.hour ?? 9);
    hr.classList.add("hour"); hr.addEventListener("change", () => setting({ notify: { hour: Number(hr.value) } }));
    li.append(t, hr); box.append(li);
    sec.append(box);
    return sec;
  }

  // ---------------------------------------------------------------- second backup
  function backupSection(st) {
    const sec = el("section", "sec"); const h = el("div", "sec-h"); h.append(el("h2", null, "Backup")); sec.append(h);
    sec.append(el("p", "muted small sec-hint", "The hub keeps hourly copies in its data folder. Add a second place (a USB stick, another disk, a synced folder) so a broken disk doesn't take everything. It's copied once a day, and the last 14 days are kept."));
    const box = el("div", "card backup-box"); sec.append(box);
    const line = el("p", "muted small", "…"); 
    const draw = (b) => {
      box.replaceChildren();
      const p = el("p"); p.append(el("strong", null, b.dir || "No second place yet")); box.append(p);
      line.className = "small " + (b.error ? "bad" : "muted");
      line.textContent = b.error ? b.error : b.last ? "Last copy: " + new Date(b.last).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : b.dir ? "Not copied yet." : "";
      box.append(line);
      const row = el("div", "web-links");
      if (H.desktop && !H.desktop.remote && H.desktop.chooseFolder) row.append(H.button(b.dir ? "Change folder" : "Choose folder", b.dir ? "ghost small" : "primary small", async () => {
        const d = await H.desktop.chooseFolder(); if (!d) return; setting({ backupDir: d }); setTimeout(run, 600);
      }, "folder"));
      else if (!b.dir) row.append(el("span", "muted small", "Choose the folder in the desktop app."));
      if (b.dir) row.append(H.button("Copy now", "ghost small", run, "download"));
      if (b.dir && H.desktop) row.append(H.button("Stop", "ghost small", () => { setting({ backupDir: "" }); setTimeout(load, 400); }, "x"));
      box.append(row);
    };
    const load = () => H.call("GET", "api/backup").then(draw).catch(() => { box.replaceChildren(el("p", "muted small", "Shows when your laptop is reachable.")); });
    const run = () => H.call("POST", "api/backup").then((b) => { draw(b); H.toast(b.error ? b.error : "Copied"); }).catch(() => H.toast("Your laptop needs to be reachable."));
    load();
    return sec;
  }

  function libraryButtons() {
    const row = el("div", "web-links");
    const dl = el("a", "btn ghost", "Download my list"); dl.href = "api/projects.csv"; dl.download = "projects.csv"; dl.prepend(icon("download"));
    const file = el("input"); file.type = "file"; file.accept = ".csv,text/csv"; file.hidden = true;
    file.addEventListener("change", async () => {
      const f = file.files[0]; file.value = ""; if (!f) return;
      try {
        const r = await H.call("POST", "api/projects/import", { csv: await f.text() });
        H.toast(r.added ? `Added ${H.plural(r.added, "project")}` + (r.skipped ? ` (${r.skipped} you already had)` : "") : "Nothing new in that list");
        H.loadLib();
      } catch (e) { H.toast(e.status ? e.message : "Your laptop needs to be reachable to import."); }
    });
    row.append(H.button("Import a list", "ghost", () => file.click(), "upload"), dl, file);
    if (H.desktop && !H.desktop.remote) row.append(H.button("Edit in spreadsheet", "ghost", () => H.desktop.editProjects(), "edit"));
    return row;
  }

  H.Settings = { libraryButtons };
  H.view({ id: "settings", label: "Settings", icon: "gear", order: 99, blurb: "Sections, currency, phone link", render });
})();

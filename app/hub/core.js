// Lynxiv Hub core: data + sync (with an offline queue), navigation, sheets, toasts, quick capture.
// Runs in the desktop app (window.desktop is set by its preload) and on the phone (home-screen web app).
"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const NS = "http://www.w3.org/2000/svg";
  const icon = (name) => { const s = document.createElementNS(NS, "svg"); const u = document.createElementNS(NS, "use"); u.setAttribute("href", "#i-" + name); s.append(u); return s; };
  const D = window.HubDates;
  const desktop = window.desktop || null;
  const CLIENT = (desktop ? "desktop-" : "phone-") + Math.random().toString(36).slice(2, 10);
  const fmt = (n) => String(Math.round(n * 100) / 100);
  const plural = (n, w) => n + " " + w + (n === 1 ? "" : "s");
  const byName = (a, b) => a.localeCompare(b, undefined, { sensitivity: "base" });
  const newId = () => (desktop ? "d" : "p") + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const level = (it) => (it.qty <= 0 ? "out" : it.min > 0 && it.qty <= it.min ? "low" : "ok");

  // ---------------------------------------------------------------- state (+ local copies so the phone works offline)
  const K = { items: "stock-cache-v1", queue: "stock-queue-v1", hub: "hub-cache-v1", lib: "stock-projects-v1", builds: "stock-builds-v1" };
  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v ?? d; } catch { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const S = {
    items: read(K.items, []),
    hub: Object.assign({ inbox: [], routines: [], events: [], sessions: [], shopping: [], settings: {} }, read(K.hub, {})),
    lib: read(K.lib, { projects: [], types: [] }),
    builds: read(K.builds, { builds: [], limit: 3 }),
    online: false,
  };
  let queue = read(K.queue, []);
  let flushing = false;

  async function call(method, rel, body) {
    const r = await fetch(rel, { method, cache: "no-store", headers: { "Content-Type": "application/json", "X-Client": CLIENT }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || "Server error"), { status: r.status, reason: data.reason, id: data.id });
    return data;
  }

  // a change: applied right away to what you see, then sent (or kept until the laptop is reachable)
  function applyOp(st, op) {
    const it = (id) => st.items.find((x) => x.id === id);
    switch (op.op) {
      case "bump": { const x = it(op.id); if (x) x.qty = Math.max(0, Math.round((x.qty + op.delta) * 100) / 100); break; }
      case "save": { const i = st.items.findIndex((x) => x.id === op.item.id); if (i >= 0) st.items[i] = { ...st.items[i], ...op.item }; else st.items.push({ qty: 0, min: 0, unit: "", category: "", location: "", note: "", ...op.item }); break; }
      case "remove": st.items = st.items.filter((x) => x.id !== op.id); break;
      case "hsave": { const l = st.hub[op.col]; const i = l.findIndex((x) => x.id === op.item.id); if (i >= 0) l[i] = { ...l[i], ...op.item }; else l.push({ ...op.item }); break; }
      case "hdel": st.hub[op.col] = st.hub[op.col].filter((x) => x.id !== op.id); break;
      case "settings": st.hub.settings = { ...st.hub.settings, ...op.data, modules: { ...(st.hub.settings.modules || {}), ...(op.data.modules || {}) } }; break;
      case "rdone": case "rskip": { const l = st.hub.routines; const i = l.findIndex((x) => x.id === op.id); if (i >= 0) l[i] = op.op === "rdone" ? D.routineDone(l[i], op.at) : D.routineSkip(l[i]); break; }
    }
    return st;
  }
  function send(op) {
    switch (op.op) {
      case "bump": return call("POST", `api/items/${encodeURIComponent(op.id)}/bump`, { delta: op.delta, why: op.why || "" });
      case "save": return call("POST", "api/items", op.item);
      case "remove": return call("DELETE", `api/items/${encodeURIComponent(op.id)}`);
      case "hsave": return call("POST", `api/hub/${op.col}`, op.item);
      case "hdel": return call("DELETE", `api/hub/${op.col}/${encodeURIComponent(op.id)}`);
      case "rdone": return call("POST", `api/hub/routines/${encodeURIComponent(op.id)}/done`, { at: op.at });
      case "rskip": return call("POST", `api/hub/routines/${encodeURIComponent(op.id)}/skip`, {});
      case "settings": return call("POST", "api/settings", op.data);
    }
  }
  function cache() { write(K.items, S.items); write(K.hub, S.hub); }
  function change(op) {
    const last = queue[queue.length - 1];
    if (op.op === "bump" && last && last.op === "bump" && last.id === op.id && (last.why || "") === (op.why || "") && !flushing) last.delta = Math.round((last.delta + op.delta) * 100) / 100;
    else queue.push(op);
    applyOp(S, JSON.parse(JSON.stringify(op)));
    write(K.queue, queue); cache(); updateSync();
    flush();
  }
  // shorthands for the hub collections
  const save = (col, item) => { const full = { id: item.id || newId(), ...item }; change({ op: "hsave", col, item: full }); return full; };
  const del = (col, id) => change({ op: "hdel", col, id });

  async function flush() {
    if (flushing || !queue.length) return;
    flushing = true; let sent = 0;
    try {
      while (queue.length) {
        const op = queue[0];
        try { await send(op); sent++; }
        catch (e) {
          if (!e.status) { setOnline(false); break; }   // laptop unreachable: keep it for later
          if (e.status >= 500) break;                    // laptop had a problem: retry later
          toast(e.message || "A change couldn't be saved.");
        }
        queue.shift(); write(K.queue, queue); updateSync();
      }
    } finally { flushing = false; }
    if (sent && !queue.length) { setOnline(true); reload(); }
  }

  async function reload() {
    try {
      const [items, hub] = await Promise.all([call("GET", "api/items"), call("GET", "api/hub")]);
      const st = { items, hub };
      queue.forEach((op) => applyOp(st, JSON.parse(JSON.stringify(op))));
      S.items = st.items; S.hub = Object.assign({ inbox: [], routines: [], events: [], sessions: [], shopping: [], settings: {} }, st.hub);
      setOnline(true); cache();
      if (queue.length) flush();
      loadBuilds(); if (!libLoaded) loadLib();
    } catch { setOnline(false); }
    refresh();
  }
  async function loadBuilds() { try { const b = await call("GET", "api/builds"); if (JSON.stringify(b) === JSON.stringify(S.builds)) return; S.builds = b; write(K.builds, S.builds); refresh(); } catch {} }
  // the project list only changes when it's edited, so it's fetched at start and when the server says so
  let libLoaded = false;
  async function loadLib() { try { const l = await call("GET", "api/projects"); libLoaded = true; if (JSON.stringify(l) === JSON.stringify(S.lib)) return; S.lib = l; write(K.lib, S.lib); refresh(); } catch {} }

  let es = null;
  function listen() {
    if (es) es.close();
    es = new EventSource("api/events");
    es.onmessage = (e) => { try { const ev = JSON.parse(e.data); if (ev.origin === "projects") { loadLib(); loadBuilds(); } else if (ev.origin !== CLIENT) reload(); else loadBuilds(); } catch {} };
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) { setOnline(false); setTimeout(listen, 4000); } };
  }

  function setOnline(v) { S.online = v; updateSync(); }
  function updateSync() {
    const n = queue.length;
    $("sync").className = "sync " + (S.online ? (n ? "" : "live") : "off");
    $("syncText").textContent = S.online ? (n ? "Syncing…" : "Synced") : n ? `Offline · ${plural(n, "change")} waiting` : "Offline";
    $("offline").hidden = S.online;
    $("offlineMsg").textContent = n ? `${plural(n, "change")} saved here. They'll sync when your laptop is back.` : "You can keep making changes. They'll sync when your laptop is back.";
  }

  // ---------------------------------------------------------------- views + navigation
  const views = [];
  // calendar, routines, focus and inbox can be switched off in Settings
  const enabled = (mod) => !mod || (S.hub.settings?.modules || {})[mod] !== false;
  const shown = () => views.filter((v) => enabled(v.module));
  let current = (location.hash || "#home").slice(1);
  const scrollMem = {};
  function view(def) { views.push(def); views.sort((a, b) => a.order - b.order); }
  function go(id, opts) {
    if (!shown().some((v) => v.id === id)) id = "home";
    if (current !== id) { scrollMem[current] = $("view").scrollTop; current = id; history.replaceState(null, "", "#" + id); }
    const v = views.find((x) => x.id === id);
    if (opts && v.open) v.open(opts);
    render(true);
    $("view").scrollTop = 0;
  }
  let pending = false, queued = 0;
  // data changed: redraw once on the next frame (several changes arriving together = one redraw)
  function refresh() { if (!queued) queued = requestAnimationFrame(() => { queued = 0; refreshNow(); }); }
  // redraw now, unless you're typing in the page (then wait until you leave the field)
  function refreshNow() {
    const bell = $("deskInbox")?.querySelector("i"); if (bell) bell.hidden = !(enabled("inbox") && (S.hub.inbox || []).length);
    const a = document.activeElement;
    if (a && $("view").contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { if (!pending) { pending = true; a.addEventListener("blur", () => { pending = false; refresh(); }, { once: true }); } return; }
    render(false);
    if ($("sheet").dataset.live && !$("sheet").hidden && !$("sheet").contains(document.activeElement)) sheetLive?.();
  }
  function render(userNav) {
    const v = shown().find((x) => x.id === current) || views[0];
    current = v.id;
    // rail (desktop) and tab bar (phone)
    const nav = $("nav"); nav.replaceChildren();
    shown().forEach((x) => {
      if (x.group && !nav.querySelector(`[data-group="${x.group}"]`)) { const g = el("div", "nav-h", x.group); g.dataset.group = x.group; nav.append(g); }
      const b = el("button", "nav-item"); b.type = "button"; b.setAttribute("aria-current", String(x.id === v.id));
      b.append(icon(x.icon), el("span", null, x.label));
      const badge = x.badge?.(); if (badge) b.append(el("b", "badge " + (badge.cls || ""), badge.text ?? badge));
      b.addEventListener("click", () => go(x.id)); nav.append(b);
    });
    const tb = $("tabbar"); tb.replaceChildren();
    const tabs = shown().filter((x) => x.tab);
    const inMore = !tabs.some((x) => x.id === v.id);
    tabs.forEach((x) => tb.append(tab(x.label, x.icon, x.id === v.id, () => go(x.id), x.badge?.())));
    const moreBadge = shown().filter((x) => !x.tab).map((x) => x.badge?.()).find((b) => b && b.cls === "hot");
    tb.append(tab("More", "dots", inMore, openMore, moreBadge));
    // the page
    const root = $("view");
    const keep = userNav ? 0 : root.scrollTop;
    root.replaceChildren(); root.dataset.view = v.id;
    $("topTitle").textContent = v.label;
    // entrance animation only when you open a page, not when data refreshes it
    root.classList.remove("enter");
    if (userNav) { void root.offsetWidth; root.classList.add("enter"); clearTimeout(enterT); enterT = setTimeout(() => root.classList.remove("enter"), 900); document.body.classList.add("navving"); setTimeout(() => document.body.classList.remove("navving"), 450); }
    v.render(root);
    if (userNav) [...root.children].slice(0, 12).forEach((c, i) => c.style.setProperty("--i", i));
    if (!userNav) root.scrollTop = keep;
  }
  let enterT = 0;
  // numbers that count up when a page opens (Home tiles)
  function countUp(node, to, suffix = "") {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !(to > 0)) return;
    const t0 = performance.now(), dur = Math.min(700, 300 + to * 20);
    const step = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); node.textContent = Math.round(to * e) + suffix; if (k < 1) requestAnimationFrame(step); };
    node.textContent = "0" + suffix; requestAnimationFrame(step);
  }
  function tab(label, ic, on, fn, badge) {
    const b = el("button", "tab"); b.type = "button"; b.setAttribute("aria-current", String(on));
    const i = el("span", "tab-ic"); i.append(icon(ic)); if (badge && /\b(bad|hot)\b/.test(badge.cls || "")) i.append(el("i", "dot " + badge.cls));
    b.append(i, el("span", null, label)); b.addEventListener("click", fn); return b;
  }
  function openMore() {
    sheet.open({ title: "More", render(body) {
      const g = el("div", "more-grid");
      shown().forEach((x) => {
        const b = el("button", "more-item"); b.type = "button";
        const i = el("span", "more-ic"); i.append(icon(x.icon));
        const t = el("span"); t.append(el("strong", null, x.label), el("small", null, x.blurb || ""));
        b.append(i, t); const bd = x.badge?.(); if (bd) b.append(el("b", "badge " + (bd.cls || ""), bd.text ?? bd));
        b.addEventListener("click", () => { sheet.close(); go(x.id); }); g.append(b);
      });
      body.append(g);
    } });
  }

  // page header used by every view
  function header(root, { eyebrow, title, sub, actions }) {
    const h = el("header", "page-head");
    const t = el("div", "page-titles");
    if (eyebrow) t.append(el("div", "eyebrow", eyebrow));
    t.append(el("h1", null, title));
    if (sub) { const p = el("p", "page-sub"); typeof sub === "string" ? (p.textContent = sub) : p.append(...[].concat(sub)); t.append(p); }
    h.append(t);
    if (actions && actions.length) { const a = el("div", "page-actions"); actions.forEach((x) => x && a.append(x)); h.append(a); }
    root.append(h); return h;
  }
  function button(label, cls, fn, ic) {
    const b = el("button", "btn " + (cls || "")); b.type = "button";
    if (ic) b.append(icon(ic)); if (label) { b.append(el("span", null, label)); if (ic) { b.setAttribute("aria-label", label); b.title = label; } }
    if (fn) b.addEventListener("click", fn); return b;
  }
  function section(root, title, extra) {
    const s = el("section", "sec");
    const h = el("div", "sec-h"); h.append(el("h2", null, title));
    if (extra) h.append(extra);
    s.append(h); root.append(s); return s;
  }
  function empty(root, title, text, action) {
    const e = el("div", "empty"); e.append(el("h3", null, title), el("p", null, text)); if (action) e.append(action); root.append(e); return e;
  }

  // ---------------------------------------------------------------- sheet (side panel on desktop, bottom sheet on phone)
  let sheetLive = null, sheetClose = null, closing = 0, openT = 0;
  const sheet = {
    open({ eyebrow, title, render, live, onClose, wide }) {
      if (closing) { clearTimeout(closing); closing = 0; $("sheet").classList.remove("closing"); $("scrim").classList.remove("closing"); }
      $("sheetEyebrow").textContent = eyebrow || ""; $("sheetTitle").textContent = title || "";
      const body = $("sheetBody"); body.replaceChildren(); body.scrollTop = 0;
      render(body);
      sheetLive = live ? () => { body.replaceChildren(); render(body); } : null;
      $("sheet").dataset.live = live ? "1" : ""; $("sheet").classList.toggle("wide", !!wide);
      sheetClose = onClose || null;
      $("scrim").hidden = false; $("sheet").hidden = false; document.body.classList.add("sheet-open");
      $("sheet").classList.add("opening"); clearTimeout(openT); openT = setTimeout(() => $("sheet").classList.remove("opening"), 450);
      if (!matchMedia("(pointer: coarse)").matches) setTimeout(() => (body.querySelector("[autofocus]") || $("sheetClose")).focus(), 30);
      else { const af = body.querySelector("[autofocus]"); if (af) setTimeout(() => af.focus(), 320); }
    },
    retitle(title, eyebrow) { $("sheetTitle").textContent = title; if (eyebrow !== undefined) $("sheetEyebrow").textContent = eyebrow; },
    close() {
      if ($("sheet").hidden || closing) return;
      document.activeElement?.blur();
      sheetLive = null; const f = sheetClose; sheetClose = null; f?.();
      // slide out, then hide (a new sheet opened meanwhile cancels this)
      const done = () => { closing = 0; $("sheet").classList.remove("closing"); $("scrim").classList.remove("closing"); $("scrim").hidden = true; $("sheet").hidden = true; document.body.classList.remove("sheet-open"); };
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) done();
      else { $("sheet").classList.add("closing"); $("scrim").classList.add("closing"); closing = setTimeout(done, 190); }
      refresh();
    },
    get isOpen() { return !$("sheet").hidden && !closing; },
  };
  $("sheetClose").addEventListener("click", () => sheet.close());
  $("scrim").addEventListener("click", () => sheet.close());
  (() => { // swipe the sheet down by its handle to close (phone)
    const sh = $("sheet"); let y0 = null;
    [sh.querySelector(".grab"), sh.querySelector(".sheet-head")].forEach((h) => {
      h.addEventListener("touchstart", (e) => { y0 = e.touches[0].clientY; sh.style.transition = "none"; }, { passive: true });
      h.addEventListener("touchmove", (e) => { if (y0 == null) return; sh.style.transform = `translateY(${Math.max(0, e.touches[0].clientY - y0)}px)`; }, { passive: true });
      h.addEventListener("touchend", (e) => { if (y0 == null) return; const dy = e.changedTouches[0].clientY - y0; y0 = null; sh.style.transition = "transform .2s ease"; sh.style.transform = ""; if (dy > 110) sheet.close(); });
    });
  })();

  // ---------------------------------------------------------------- toast
  let tt = null;
  function toast(msg, label, act) {
    $("toastMsg").textContent = msg;
    const a = $("toastAct"); a.hidden = !label; a.textContent = label || "";
    a.onclick = act ? () => { $("toast").hidden = true; act(); } : null;
    const t = $("toast"); t.hidden = true; void t.offsetWidth; t.hidden = false;
    clearTimeout(tt); tt = setTimeout(() => (t.hidden = true), label ? 6000 : 2800);
  }

  // ---------------------------------------------------------------- form helpers
  function field(label, input, hint) {
    const f = el("label", "field"); f.append(el("span", "field-l", label), input); if (hint) f.append(el("em", "field-hint", hint)); return f;
  }
  function input(attrs) { const i = el(attrs?.tag || "input", "inp"); Object.entries(attrs || {}).forEach(([k, v]) => { if (k !== "tag") i[k] = v; }); return i; }
  function select(options, value) {
    const s = el("select", "inp"); options.forEach(([v, l]) => { const o = new Option(l, v); if (String(v) === String(value)) o.selected = true; s.append(o); }); return s;
  }
  function segmented(options, value, onChange) {
    const w = el("div", "seg"); w.setAttribute("role", "radiogroup");
    options.forEach(([v, l]) => {
      const b = el("button", null, l); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(v === value));
      b.addEventListener("click", () => { w.querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", String(x === b))); onChange(v); });
      w.append(b);
    });
    return w;
  }
  // two-tap delete button (no pop-up dialogs)
  function dangerButton(label, fn) {
    const b = button(label, "danger ghost", null, "trash");
    b.addEventListener("click", () => {
      if (!b.classList.contains("armed")) { b.classList.add("armed"); b.lastChild.textContent = "Tap again to confirm"; setTimeout(() => { b.classList.remove("armed"); b.lastChild.textContent = label; }, 3500); return; }
      fn();
    });
    return b;
  }

  const money = (n) => { const c = S.hub.settings?.currency || "€"; const v = (Math.round(n * 100) / 100).toFixed(2); return /^[A-Z]{3}$/.test(c) ? v + " " + c : c + v; };
  // time helpers
  const greet = () => { const h = new Date().getHours(); return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };
  const dayLabel = (d) => { const t = D.today(); const n = D.diffDays(t, d); if (n === 0) return "Today"; if (n === 1) return "Tomorrow"; if (n === -1) return "Yesterday"; return D.parse(d).toLocaleDateString(undefined, { weekday: n > -7 && n < 7 ? "long" : "short", day: "numeric", month: "short" }); };
  const timeLabel = (t) => { if (!t) return ""; const [h, m] = t.split(":").map(Number); return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }); };

  // ---------------------------------------------------------------- quick capture
  const captureHandlers = [];
  const captureSuggest = []; // (text) -> {label, icon, run} | null // other sections add "turn into…" targets (each may name its module)
  function capture(prefill) {
    sheet.open({ eyebrow: "Quick capture", title: "What's on your mind?", render(body) {
      const t = input({ tag: "textarea", rows: 3, placeholder: enabled("inbox") ? "An idea, a task, something to buy… Sort it out later." : "Something to buy, a part, a project idea…", value: prefill || "", autofocus: true });
      t.classList.add("capture-input"); t.setAttribute("autofocus", "");
      const toInbox = enabled("inbox");
      const saveIt = () => {
        const text = t.value.trim(); if (!text) { t.focus(); return; }
        if (toInbox) { save("inbox", { text, created: Date.now() }); sheet.close(); toast("Saved to your inbox", "Open", () => go("inbox")); }
        else { save("shopping", { name: text, qty: 1, created: Date.now() }); sheet.close(); toast("Added to your shopping list", "Open", () => go("shopping")); }
      };
      t.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); (sug.firstChild?.click ? sug.firstChild.click() : saveIt()); } });
      body.append(t);
      // "10 220 ohm resistors, drawer 2" (typed or dictated with the keyboard's mic) -> a part, straight away
      const sug = el("div", "capture-sug");
      const suggest = () => { sug.replaceChildren(); for (const f of captureSuggest) { const r = f(t.value.trim()); if (r) { sug.append(button(r.label, "primary block", () => { sheet.close(); r.run(); }, r.icon)); break; } } };
      t.addEventListener("input", suggest); suggest();
      body.append(sug);
      const row = el("div", "capture-row");
      row.append(toInbox ? button("Save to inbox", "primary", saveIt, "inbox") : button("Add to shopping list", "primary", saveIt, "cart"));
      body.append(row);
      body.append(el("div", "capture-or", "or make it straight into"));
      const chips = el("div", "capture-chips");
      captureHandlers.filter((h) => enabled(h.module)).forEach((h) => {
        const b = button(h.label, "chip", () => { const text = t.value.trim(); sheet.close(); h.make(text); }, h.icon);
        chips.append(b);
      });
      body.append(chips);
    } });
  }

  window.Hub = {
    $, el, icon, D, S, desktop, CLIENT, fmt, plural, byName, newId, level,
    call, change, save, del, reload, loadBuilds, loadLib, listen, flush,
    view, go, render, refresh, header, button, section, empty, sheet, toast,
    field, input, select, segmented, dangerButton, greet, dayLabel, timeLabel,
    capture, captureHandlers, captureSuggest, enabled, money, countUp, get current() { return current; }, views: () => views,
    freeItems: () => window.StockBuilds.freeItems(S.items, S.builds.builds),
  };
})();

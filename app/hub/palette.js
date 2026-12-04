// Search everything (Ctrl+K or "/"): parts, places, projects, ideas, events, shopping, sections and actions.
"use strict";
(() => {
  const H = window.Hub, { el, icon, S, D } = H;
  let box = null, sel = 0, results = [];

  function actions() {
    const a = [
      ["Add a part", "plus", () => H.Stock.edit(null)],
      ["Import an order", "upload", () => H.Orders.importSheet()],
      ["Quick capture", "bolt", () => H.capture()],
      ["New project", "hammer", () => { H.go("projects"); H.Projects.openNew(); }],
      ["Scan a label or barcode", "scan", () => { H.go("stock"); H.Scan.open(); }],
      ["Print QR labels", "qr", () => H.Labels.open()],
    ];
    if (H.enabled("calendar")) a.push(["New event", "cal", () => { H.go("calendar"); H.Cal.edit(null); }]);
    return a.map(([label, ic, run]) => ({ kind: "Action", label, ic, run }));
  }
  function sources() {
    const out = [];
    S.items.forEach((it) => out.push({ kind: "Part", label: it.name, sub: [it.location, `${H.fmt(it.qty)}${it.unit ? " " + it.unit : ""} left`].filter(Boolean).join(" · "), ic: "box",
      extra: [it.category, it.code, it.note].join(" "), run: () => { H.go("stock"); H.Stock.edit(it); } }));
    [...new Set(S.items.map((i) => i.location).filter(Boolean))].forEach((p) => out.push({ kind: "Place", label: p, sub: H.plural(S.items.filter((i) => i.location === p).length, "part"), ic: "pin", run: () => H.Stock.openPlace(p) }));
    (S.builds.builds || []).forEach((b) => out.push({ kind: "Project", label: b.name, sub: window.StockBuilds.STATUS[b.status] || b.status, ic: "hammer", run: () => H.Projects.open(b.id) }));
    (S.lib.projects || []).forEach((p) => out.push({ kind: "Idea", label: p.name, sub: p.for, ic: "bulb", extra: p.needs, run: () => H.Ideas.openByName(p.name) }));
    if (H.enabled("calendar")) (S.hub.events || []).forEach((e) => out.push({ kind: "Event", label: e.title, sub: D.parse(e.date).toLocaleDateString(undefined, { day: "numeric", month: "short" }) + (e.time ? " " + H.timeLabel(e.time) : ""), ic: "cal", extra: e.location + " " + e.note, run: () => { H.go("calendar"); H.Cal.edit(e); } }));
    (S.hub.shopping || []).filter((x) => !x.done).forEach((x) => out.push({ kind: x.ordered ? "On the way" : "To buy", label: x.name, sub: x.ordered ? H.Orders.etaText({ eta: x.eta }) : `${H.fmt(x.qty)}×`, ic: "cart", run: () => { H.go("shopping"); H.Shopping.edit(x); } }));
    H.views().filter((v) => !v.module || H.enabled(v.module)).forEach((v) => out.push({ kind: "Go to", label: v.label, sub: v.blurb, ic: v.icon, run: () => H.go(v.id) }));
    return [...out, ...actions()];
  }
  // every word has to appear; the name counts more than the rest, and a match at the start most
  function search(q) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [...actions(), ...H.views().filter((v) => !v.module || H.enabled(v.module)).slice(0, 6).map((v) => ({ kind: "Go to", label: v.label, sub: v.blurb, ic: v.icon, run: () => H.go(v.id) }))];
    const rank = { Part: 0, Place: 1, Project: 2, Action: 3, "On the way": 4, "To buy": 4, Event: 5, "Go to": 6, Idea: 7 };
    return sources().map((r) => {
      const name = r.label.toLowerCase(), all = (name + " " + (r.sub || "") + " " + (r.extra || "")).toLowerCase();
      if (!words.every((w) => all.includes(w))) return null;
      let score = 0; words.forEach((w) => { if (name.startsWith(w)) score += 6; else if (name.includes(" " + w)) score += 4; else if (name.includes(w)) score += 3; else score += 1; });
      return { ...r, score: score - rank[r.kind] * 0.3 };
    }).filter(Boolean).sort((a, b) => b.score - a.score || a.label.localeCompare(b.label)).slice(0, 14);
  }

  function open() {
    if (box) return box.querySelector("input").focus();
    if (H.sheet.isOpen) H.sheet.close();
    box = el("div", "palette"); box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Search everything");
    const panel = el("div", "palette-panel");
    const row = el("label", "palette-in"); row.append(icon("search"));
    const inp = el("input"); inp.type = "search"; inp.placeholder = "Search parts, places, projects, ideas, events… or type an action"; inp.setAttribute("aria-label", "Search everything"); inp.autocomplete = "off";
    row.append(inp, el("kbd", null, "Esc"));
    const ul = el("ul", "palette-list"); ul.setAttribute("role", "listbox");
    panel.append(row, ul); box.append(panel);
    const draw = () => { results = search(inp.value); drawRows(); };
    const drawRows = () => {
      sel = Math.min(sel, Math.max(0, results.length - 1));
      ul.replaceChildren();
      if (!results.length) { ul.append(el("li", "palette-empty", `Nothing for “${inp.value}”.`)); return; }
      results.forEach((r, i) => {
        const li = el("li", "palette-row" + (i === sel ? " on" : "")); li.setAttribute("role", "option"); li.setAttribute("aria-selected", String(i === sel));
        const tx = el("span", "r-tx"); tx.append(el("strong", null, r.label)); if (r.sub) tx.append(el("small", null, r.sub));
        li.append(el("span", "palette-ic"), tx, el("em", null, r.kind)); li.firstChild.append(icon(r.ic || "search"));
        li.addEventListener("mousemove", () => { if (sel !== i) { sel = i; mark(); } });
        li.addEventListener("click", () => pick(i));
        ul.append(li);
      });
    };
    const mark = () => ul.querySelectorAll(".palette-row").forEach((li, i) => { li.classList.toggle("on", i === sel); li.setAttribute("aria-selected", String(i === sel)); if (i === sel) li.scrollIntoView({ block: "nearest" }); });
    // after a short pause, parts from the parts database you don't have yet
    let dbt = 0, seq = 0;
    inp.addEventListener("input", () => {
      sel = 0; draw();
      clearTimeout(dbt); const q = inp.value.trim(), my = ++seq;
      if (q.length < 3) return;
      dbt = setTimeout(async () => {
        const r = await H.PartsDb.search(q, 6); if (my !== seq || !box) return;
        const have = new Set(S.items.map((i) => i.name.toLowerCase()));
        const extra = r.filter((p) => !have.has(p.name.toLowerCase())).map((p) => ({ kind: "Add from database", label: p.name, sub: [p.code, p.desc].filter(Boolean).join(" · ").slice(0, 90), ic: "plus",
          run: () => { H.go("stock"); H.Stock.edit(null, { name: p.name, dbPart: p }); } }));
        if (!extra.length) return;
        results = [...results.filter((x) => x.kind !== "Add from database"), ...extra]; drawRows();
      }, 220);
    });
    inp.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(results.length - 1, sel + 1); mark(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); mark(); }
      else if (e.key === "Enter") { e.preventDefault(); pick(sel); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    });
    box.addEventListener("mousedown", (e) => { if (e.target === box) close(); });
    document.body.append(box);
    draw(); inp.focus();
  }
  function pick(i) { const r = results[i]; if (!r) return; close(); r.run(); }
  function close() { box?.remove(); box = null; }
  H.Palette = { open, close, toggle: () => (box ? close() : open()), search };
})();

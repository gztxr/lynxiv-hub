// "My projects": the projects you've decided to build. Shared by the desktop app and the phone app.
// Each app passes a ctx with its own DOM helpers and an api(method, path, body) function.
"use strict";
(function (root) {
  const DAY = 864e5;
  const STATUS = { active: "Active", ready: "Ready to start", waiting: "Waiting for parts", parked: "Parked", done: "Built" };

  const days = (t) => Math.floor((Date.now() - t) / DAY);
  function ago(t) { const d = days(t); return d <= 0 ? "today" : d === 1 ? "yesterday" : d + " days ago"; }
  const stale = (t) => (days(t) >= 14 ? "stale2" : days(t) >= 7 ? "stale1" : "");
  function progress(b) { const n = b.steps.length, d = b.steps.filter((s) => s.done).length; return { n, d, pct: n ? Math.round((d / n) * 100) : 0 }; }
  const nextStep = (b) => b.steps.find((s) => !s.done);
  // item id -> {qty, for:[project names]} for parts held by active projects
  function reserved(builds) {
    const m = new Map();
    for (const b of builds || []) if (b.status === "active") for (const r of b.reserved || []) {
      const e = m.get(r.id) || { qty: 0, for: [] }; e.qty += r.qty; e.for.push(b.name); m.set(r.id, e);
    }
    return m;
  }
  // items with reserved parts taken off, for matching project ideas
  function freeItems(items, builds) { const m = reserved(builds); return items.map((it) => ({ ...it, qty: Math.max(0, it.qty - (m.get(it.id)?.qty || 0)) })); }

  function bar(ctx, b) {
    const p = progress(b); const w = ctx.el("div", "b-bar"); const i = ctx.el("i"); i.style.width = p.pct + "%"; w.append(i); return w;
  }
  async function run(ctx, p, okMsg) {
    try { const r = await p; if (okMsg) ctx.toast(typeof okMsg === "function" ? okMsg(r) : okMsg); ctx.refresh(); return r; }
    catch (e) { ctx.toast(e.message || "That didn't work."); return null; }
  }

  // ---------------------------------------------------------------- compact card (strip + list)
  function mini(ctx, b) {
    const c = ctx.el("article", "b-mini " + b.status + " " + (b.status === "active" ? stale(b.touched) : ""));
    c.tabIndex = 0; c.setAttribute("role", "button");
    const top = ctx.el("div", "b-mini-top"); top.append(ctx.el("h4", null, b.name));
    if (b.status === "active") top.append(ctx.el("span", "b-ago", ago(b.touched)));
    c.append(top);
    if (b.status === "active" || b.status === "parked") {
      const ns = nextStep(b);
      if (ns) { const n = ctx.el("p", "b-next"); n.append(ctx.el("b", null, "Next: "), ns.text); c.append(n); }
      else if (b.steps.length) c.append(ctx.el("p", "b-next", "All steps done. Press Finish!"));
      if (b.steps.length) { const p = progress(b); const row = ctx.el("div", "b-prog"); row.append(bar(ctx, b), ctx.el("span", null, `${p.d}/${p.n}`)); c.append(row); }
    } else if (b.status === "waiting") {
      const miss = b.parts.filter((n) => !n.ok);
      const etas = miss.map((n) => ctx.eta?.(n.label, n.items) || null);
      c.append(ctx.el("p", "b-miss", "Needs: " + miss.map((n, i) => n.label + (etas[i] ? ` (${etas[i].text})` : "")).join(", ")));
      if (miss.length && etas.every(Boolean)) { const last = etas.map((e) => e.eta).filter(Boolean).sort().pop(); c.append(ctx.el("p", "b-eta", last ? `Everything ordered · ready ~${ctx.short(last)}` : "Everything is ordered")); }
    } else if (b.status === "ready") {
      c.append(ctx.el("p", "b-next", "You have every part. Start when you have a free slot."));
    } else if (b.status === "done") {
      c.append(ctx.el("p", "b-next", "Built " + new Date(b.finished).toLocaleDateString()));
    }
    c.addEventListener("click", () => ctx.open(b));
    c.addEventListener("keydown", (e) => { if (e.key === "Enter") ctx.open(b); });
    return c;
  }

  // ---------------------------------------------------------------- strip on the main screen
  function strip(ctx, data) {
    const bs = data.builds || [];
    const active = bs.filter((b) => b.status === "active"), ready = bs.filter((b) => b.status === "ready");
    if (!active.length && !ready.length) return null;
    const s = ctx.el("section", "b-strip");
    const h = ctx.el("div", "b-strip-h"); h.append(ctx.el("h3", null, "My projects"));
    const go = ctx.el("button", "b-link", ready.length && active.length < data.limit ? `${ready.length} ready to start →` : "All projects →"); go.type = "button";
    go.addEventListener("click", ctx.showAll); h.append(go);
    const row = ctx.el("div", "b-strip-row");
    (active.length ? active : ready.slice(0, 2)).forEach((b) => row.append(mini(ctx, b)));
    s.append(h, row); return s;
  }

  // ---------------------------------------------------------------- full list
  function list(ctx, box, data) {
    const bs = data.builds || [];
    const by = (st) => bs.filter((b) => b.status === st).sort((a, b) => (st === "done" ? b.finished - a.finished : b.touched - a.touched));
    const active = by("active");
    const head = ctx.el("div", "b-head");
    head.append(ctx.el("p", null, active.length >= data.limit ? `${active.length} of ${data.limit} active: finish or park one before starting another.` : `${active.length} of ${data.limit} active`));
    const nb = ctx.el("button", "b-btn", "+ New project"); nb.type = "button"; nb.addEventListener("click", () => ctx.openNew()); head.append(nb);
    box.append(head);
    if (!bs.length) {
      const e = ctx.el("div", "b-empty");
      e.append(ctx.el("h3", null, "No projects yet"), ctx.el("p", null, "Open a project idea and press “Start this project”, or add one of your own unfinished projects with “New project”."));
      box.append(e); return;
    }
    const sec = (title, rows, note) => {
      if (!rows.length) return;
      const h = ctx.el("div", "group-h"); h.append(ctx.el(ctx.hTag || "h3", null, title), ctx.el("span", null, String(rows.length)));
      if (note) h.append(ctx.el("em", null, note));
      const g = ctx.el("div", "b-grid"); rows.forEach((b) => g.append(mini(ctx, b)));
      const w = ctx.el("section", "b-sec"); w.append(h, g); box.append(w);
    };
    sec("Active", active, active.some((b) => stale(b.touched)) ? "orange = untouched for a week" : "");
    sec("Ready to start", by("ready"));
    sec("Waiting for parts", by("waiting"), "moves to Ready when the parts are in stock");
    sec("Parked", by("parked"), "parts released; pick it up any time");
    sec("Built", by("done"));
  }

  // ---------------------------------------------------------------- detail panel
  function panel(ctx, body, b, data) {
    body.replaceChildren();
    const partTap = (li, id, name) => { if (!ctx.partInfo || !name) return; li.classList.add("tap"); li.tabIndex = 0; li.addEventListener("click", () => ctx.partInfo(id, name)); };
    const api = ctx.api;
    const top = ctx.el("div", "b-status");
    top.append(ctx.el("span", "b-pill " + b.status, STATUS[b.status] || b.status));
    if (b.status !== "done") top.append(ctx.el("span", "b-ago " + (b.status === "active" ? stale(b.touched) : ""), "last worked on " + ago(b.touched)));
    body.append(top);
    if (b.for) body.append(ctx.el("p", "b-for", b.for));
    const st = ctx.stats?.(b); if (st) body.append(st);

    // actions
    const acts = ctx.el("div", "b-acts");
    const btn = (label, cls, fn) => { const x = ctx.el("button", "b-btn " + (cls || ""), label); x.type = "button"; x.addEventListener("click", fn); acts.append(x); return x; };
    const activeCount = (data.builds || []).filter((x) => x.status === "active").length;
    if (b.status === "active") {
      btn("Finish", "primary", async () => {
        const used = (b.reserved || []).map((r) => `${r.qty}× ${r.name}`).join("\n");
        if (!ctx.confirm(`Finish “${b.name}”?` + (used ? `\n\nThese parts come out of your stock:\n${used}` : ""))) return;
        const r = await run(ctx, api("POST", `api/builds/${b.id}/finish`), "Built! It's on your shelf now.");
        if (r) ctx.close();
      });
      btn("Park", "", async () => { const r = await run(ctx, api("POST", `api/builds/${b.id}/park`), "Parked. Its parts are free again."); if (r) panel(ctx, body, r, data); });
    } else if (b.status === "ready" || b.status === "parked") {
      const full = activeCount >= data.limit;
      const s = btn(b.status === "parked" ? "Resume" : "Start", "primary", async () => {
        const r = await run(ctx, api("POST", `api/builds/${b.id}/start`), "Started. Its parts are reserved."); if (r) panel(ctx, body, r, data);
      });
      if (full) { s.disabled = true; acts.append(ctx.el("span", "b-hint", `You have ${data.limit} active projects. Finish or park one first.`)); }
      else if (b.status === "parked" && b.missing) { s.disabled = true; acts.append(ctx.el("span", "b-hint", "Some parts are missing now.")); }
    } else if (b.status === "waiting") {
      acts.append(ctx.el("span", "b-hint", "This moves to “Ready to start” as soon as the missing parts are in your stock."));
    }
    if (acts.childNodes.length) body.append(acts);

    // steps
    if (b.steps.length || b.status !== "done") {
      const p = progress(b);
      const h = ctx.el("div", "b-h"); h.append(ctx.el("h3", null, "Steps"), ctx.el("span", null, b.steps.length ? `${p.d} of ${p.n} done` : ""));
      body.append(h);
      if (b.steps.length) body.append(bar(ctx, b));
      const ul = ctx.el("ul", "b-steps");
      const next = nextStep(b);
      b.steps.forEach((s, i) => {
        const li = ctx.el("li", (s.done ? "done" : "") + (s === next && b.status === "active" ? " next" : ""));
        const cb = ctx.el("button", "b-check"); cb.type = "button"; cb.setAttribute("role", "checkbox"); cb.setAttribute("aria-checked", String(s.done));
        cb.setAttribute("aria-label", s.text); if (s.done) cb.append(ctx.icon("check"));
        cb.disabled = b.status === "done";
        cb.addEventListener("click", async () => {
          const was = s.done;
          const r = await run(ctx, api("POST", `api/builds/${b.id}/step`, { index: i, done: !was })); if (!r) return;
          panel(ctx, body, r, data);
          ctx.undo?.(was ? "Step unticked" : "Step done", async () => { const u = await run(ctx, api("POST", `api/builds/${b.id}/step`, { index: i, done: was })); if (u) panel(ctx, body, u, data); });
        });
        const tx = ctx.el("div", "b-step-tx"); tx.append(ctx.el("span", null, s.text));
        if (s.note) tx.append(ctx.el("small", "b-step-note", s.note));
        li.append(cb, tx);
        if (s === next && b.status === "active") li.append(ctx.el("em", null, "next"));
        // a note per step: pin numbers, values, what you found out
        const nb = ctx.el("button", "b-note-btn" + (s.note ? " has" : "")); nb.type = "button"; nb.title = s.note ? "Edit note" : "Add a note"; nb.setAttribute("aria-label", nb.title + ": " + s.text); nb.append(ctx.icon("edit"));
        nb.addEventListener("click", () => {
          if (li.querySelector(".b-step-edit")) return;
          const box = ctx.el("div", "b-step-edit");
          const ta = ctx.el("textarea", "b-ta"); ta.rows = 2; ta.value = s.note || ""; ta.placeholder = "e.g. GPIO 4 → DHT data, 10k pull-up";
          const sv = ctx.el("button", "b-btn primary", "Save note"); sv.type = "button";
          sv.addEventListener("click", async () => { const r = await run(ctx, api("POST", `api/builds/${b.id}/step`, { index: i, note: ta.value })); if (r) panel(ctx, body, r, data); });
          box.append(ta, sv); li.append(box); ta.focus();
        });
        li.append(nb);
        ul.append(li);
      });
      body.append(ul);
      if (b.status !== "done") {
        const ed = ctx.el("button", "b-link", b.steps.length ? "Edit steps" : "Add steps"); ed.type = "button";
        ed.addEventListener("click", () => {
          const ta = ctx.el("textarea", "b-ta"); ta.rows = Math.max(4, b.steps.length + 1); ta.value = b.steps.map((s) => s.text).join("\n");
          ta.placeholder = "One step per line. Keep each one small (15–30 minutes).";
          const save = ctx.el("button", "b-btn primary", "Save steps"); save.type = "button";
          save.addEventListener("click", async () => { const r = await run(ctx, api("POST", `api/builds/${b.id}`, { steps: ta.value.split("\n") })); if (r) panel(ctx, body, r, data); });
          const hint = ctx.el("p", "b-hint", "One step per line. Small steps are easier to start on a low-energy day.");
          ed.replaceWith(ta, hint, save); ta.focus();
        });
        body.append(ed);
      }
    }

    // parts
    if (b.status === "active" && (b.reserved || []).length) {
      body.append(ctx.el("h3", "b-h1", "Reserved parts"));
      const ul = ctx.el("ul", "b-parts"); b.reserved.forEach((r) => { const li = ctx.el("li"); li.append(ctx.icon("check"), ctx.el("span", null, `${r.qty}× ${r.name}`)); partTap(li, r.id, r.name); ul.append(li); }); body.append(ul);
    } else if (b.status === "done" && (b.used || []).length) {
      body.append(ctx.el("h3", "b-h1", "Parts used"));
      const ul = ctx.el("ul", "b-parts"); b.used.forEach((r) => { const li = ctx.el("li"); li.append(ctx.icon("check"), ctx.el("span", null, `${r.qty}× ${r.name}`)); ul.append(li); }); body.append(ul);
    } else if ((b.parts || []).length) {
      body.append(ctx.el("h3", "b-h1", "Parts"));
      const ul = ctx.el("ul", "b-parts");
      b.parts.forEach((n) => { const li = ctx.el("li", n.ok ? "" : "miss"); const e = !n.ok && ctx.eta?.(n.label, n.items); li.append(n.ok ? ctx.icon("check") : ctx.el("i"), ctx.el("span", null, (n.n > 1 ? n.n + "× " : "") + n.label), ctx.el("small", e ? "eta" : null, n.ok ? n.items[0] : e ? e.text : "missing")); if (n.ok) partTap(li, null, n.items[0]); ul.append(li); });
      body.append(ul);
    }

    // wiring: which pin goes where, with checks for clashes and risky pins
    if (window.HubParse) body.append(wiringBox(ctx, b, async (wiring, board) => { const r = await run(ctx, api("POST", `api/builds/${b.id}`, { wiring, board })); if (r) panel(ctx, body, r, data); }));

    // notes
    body.append(ctx.el("h3", "b-h1", "Notes"));
    const note = ctx.el("textarea", "b-ta"); note.rows = 4; note.value = b.note || "";
    note.placeholder = "Where you left off, pin numbers, links to the guide you're following…";
    let t = null;
    const saveNote = () => { clearTimeout(t); if (note.value !== (b.note || "")) { b.note = note.value; api("POST", `api/builds/${b.id}`, { note: note.value }).catch(() => ctx.toast("Couldn't save the note.")); } };
    note.addEventListener("input", () => { clearTimeout(t); t = setTimeout(saveNote, 800); });
    note.addEventListener("blur", saveNote);
    body.append(note);

    // photos of the build and links to guides, code, schematics
    if (ctx.photoStrip) { body.append(ctx.el("h3", "b-h1", "Photos")); body.append(ctx.photoStrip(b, (ids) => api("POST", `api/builds/${b.id}`, { photos: ids }))); }
    body.append(ctx.el("h3", "b-h1", "Links"));
    const links = b.links || [];
    const lu = ctx.el("ul", "b-links");
    const saveLinks = async (list) => { const r = await run(ctx, api("POST", `api/builds/${b.id}`, { links: list })); if (r) panel(ctx, body, r, data); };
    links.forEach((l, i) => {
      const li = ctx.el("li"); const a = ctx.el("a", null, l.label || l.url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60)); a.href = l.url; a.target = "_blank"; a.rel = "noopener noreferrer";
      const rm = ctx.el("button", "b-note-btn"); rm.type = "button"; rm.setAttribute("aria-label", "Remove link"); rm.append(ctx.icon("x"));
      rm.addEventListener("click", () => saveLinks(links.filter((_, j) => j !== i)));
      li.append(ctx.icon("link"), a, rm); lu.append(li);
    });
    body.append(lu);
    const lrow = ctx.el("div", "b-link-add");
    const lurl = ctx.el("input", "b-in"); lurl.type = "url"; lurl.placeholder = "https://… guide, code, schematic";
    const llab = ctx.el("input", "b-in"); llab.placeholder = "Name (optional)"; llab.maxLength = 80;
    const ladd = ctx.el("button", "b-btn", "Add link"); ladd.type = "button";
    ladd.addEventListener("click", () => { const u = lurl.value.trim(); if (!/^https?:\/\/\S+$/i.test(u)) { lurl.classList.add("invalid"); lurl.focus(); return; } saveLinks([...links, { label: llab.value.trim(), url: u }]); });
    lrow.append(lurl, llab, ladd); body.append(lrow);

    const del = ctx.el("button", "b-del", b.status === "done" ? "Remove from shelf" : "Delete project"); del.type = "button";
    del.addEventListener("click", async () => {
      if (!ctx.confirm(`Delete “${b.name}”?` + (b.status === "active" ? " Its reserved parts become free again." : ""))) return;
      const r = await run(ctx, api("DELETE", `api/builds/${b.id}`), "Deleted."); if (r) ctx.close();
    });
    body.append(del);
  }

  // ---------------------------------------------------------------- wiring table
  function guessBoard(b) {
    const names = [...(b.reserved || []).map((r) => r.name), ...(b.used || []).map((r) => r.name), ...(b.parts || []).flatMap((p) => [p.label, ...(p.items || [])])].join(" | ");
    const m = names.match(/[^|]*(esp32[^|]*|esp8266[^|]*|nodemcu[^|]*|wemos[^|]*|d1 mini[^|]*|pico[^|]*|rp2040[^|]*|arduino[^|]*)/i);
    return m ? m[0].trim() : "";
  }
  function wiringBox(ctx, b, save) {
    const wrap = ctx.el("section", "b-wiring");
    const rows = (b.wiring || []).map((w) => ({ ...w }));
    const board = b.board || guessBoard(b);
    const h = ctx.el("div", "b-h"); h.append(ctx.el("h3", null, "Wiring"), ctx.el("span", null, rows.length ? `${rows.length} connection${rows.length > 1 ? "s" : ""}` : ""));
    wrap.append(h);
    const check = window.HubParse.wiring(rows, board);
    if (!rows.length) wrap.append(ctx.el("p", "b-hint", "Write down which pin goes where. It warns you about pins used twice and pins that can break the board."));
    const bl = ctx.el("label", "b-board"); bl.append(ctx.el("span", null, "Board"));
    const bi = ctx.el("input", "b-in"); bi.value = board; bi.placeholder = "e.g. ESP32 DevKit"; bi.maxLength = 80; bl.append(bi);
    if (check.board) bl.append(ctx.el("em", null, "pin checks for " + check.board));
    wrap.append(bl);
    const tbl = ctx.el("div", "b-wire-tbl");
    const dl = ctx.el("datalist"); dl.id = "pins-" + b.id; wrap.append(dl);
    const fillPins = () => { const pins = ctx.boardPins?.(bi.value) || []; dl.replaceChildren(...pins.map((p) => { const o = ctx.el("option"); o.value = p; return o; })); };
    bi.addEventListener("change", () => { fillPins(); draw(); }); fillPins();
    const draw = () => {
      tbl.replaceChildren();
      const c = window.HubParse.wiring(rows, bi.value);
      rows.forEach((w, i) => {
        const r = ctx.el("div", "b-wire-row");
        const pin = ctx.el("input", "b-in pin"); pin.value = w.pin; pin.placeholder = "GPIO4"; pin.maxLength = 40; pin.setAttribute("aria-label", "Board pin"); pin.setAttribute("list", dl.id);
        const to = ctx.el("input", "b-in"); to.value = w.to; to.placeholder = "DHT22 data"; to.maxLength = 120; to.setAttribute("aria-label", "Goes to");
        pin.addEventListener("input", () => (w.pin = pin.value)); to.addEventListener("input", () => (w.to = to.value));
        pin.addEventListener("change", draw);
        const rm = ctx.el("button", "b-note-btn"); rm.type = "button"; rm.setAttribute("aria-label", "Remove connection"); rm.append(ctx.icon("x"));
        rm.addEventListener("click", () => { rows.splice(i, 1); draw(); });
        r.append(pin, ctx.el("span", "arrow", "→"), to, rm);
        tbl.append(r);
        c.warnings.filter((x) => x.row === i).forEach((x) => tbl.append(ctx.el("p", "b-warn " + x.level, x.text)));
      });
    };
    draw(); wrap.append(tbl);
    const acts = ctx.el("div", "b-acts");
    const add = ctx.el("button", "b-btn", "+ Connection"); add.type = "button"; add.addEventListener("click", () => { rows.push({ pin: "", to: "", note: "" }); draw(); tbl.querySelector(".b-wire-row:last-child .pin")?.focus(); });
    const sv = ctx.el("button", "b-btn primary", "Save wiring"); sv.type = "button"; sv.addEventListener("click", () => save(rows.filter((w) => w.pin.trim() || w.to.trim()), bi.value.trim()));
    acts.append(add, sv); wrap.append(acts);
    return wrap;
  }

  // ---------------------------------------------------------------- new project form
  function newForm(ctx, body) {
    body.replaceChildren();
    body.append(ctx.el("p", "b-for", "Add something you've already started or want to do. Break it into small steps so it's easy to pick up again."));
    const name = ctx.el("input", "b-in"); name.placeholder = "Project name, e.g. Fix the bike light"; name.maxLength = 120;
    const steps = ctx.el("textarea", "b-ta"); steps.rows = 6; steps.placeholder = "Steps, one per line\ne.g.\nFind the old lamp parts\nOrder a new switch\nSolder the switch in";
    const go = ctx.el("button", "b-btn primary", "Add and start"); go.type = "button";
    const later = ctx.el("button", "b-btn", "Add for later"); later.type = "button";
    const make = async (start) => {
      if (!name.value.trim()) { name.focus(); ctx.toast("Give it a name."); return; }
      const r = await run(ctx, ctx.api("POST", "api/builds", { name: name.value, steps: steps.value.split("\n"), start }),
        (r) => r.started ? "Started." : r.reason === "limit" ? "Added. You already have 3 active, so it's in Ready to start." : "Added.");
      if (r) ctx.open(r.build);
    };
    go.addEventListener("click", () => make(true)); later.addEventListener("click", () => make(false));
    const acts = ctx.el("div", "b-acts"); acts.append(go, later);
    body.append(ctx.el("h3", "b-h1", "Name"), name, ctx.el("h3", "b-h1", "Steps"), steps, acts);
    setTimeout(() => name.focus(), 50);
  }

  // start a project from an idea
  async function startIdea(ctx, p) {
    try {
      const r = await ctx.api("POST", "api/builds", { from: p.name, start: true });
      ctx.toast(r.started ? "Started! Its parts are reserved." : r.reason === "limit" ? "Added to Ready to start. You already have 3 active projects." :
        "Added to Waiting for parts. It moves to Ready when you have them.");
      ctx.refresh(); return r.build;
    } catch (e) {
      if (e.id) { ctx.toast("It's already in My projects."); return { id: e.id }; }
      ctx.toast(e.message || "That didn't work."); return null;
    }
  }

  root.StockBuilds = { strip, list, panel, newForm, startIdea, reserved, freeItems, STATUS };
})(typeof window !== "undefined" ? window : globalThis);

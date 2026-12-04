// Projects (your builds) and Ideas (the project library matched against your stock).
"use strict";
(() => {
  const H = window.Hub, { el, icon, S } = H;
  const B = () => window.StockBuilds, I = () => window.StockIdeas;
  let openId = null, afterCreate = null;

  const ctx = {
    el, icon, hTag: "h3",
    api: (m, rel, body) => (S.online ? H.call(m, rel, body) : Promise.reject(new Error("Your laptop needs to be reachable for this."))),
    confirm: (m) => window.confirm(m), toast: (m) => H.toast(m),
    refresh: () => { H.loadBuilds(); H.reload(); },
    open: (b) => { const f = afterCreate; afterCreate = null; f?.(); H.loadBuilds().then(() => open(b.id)); },
    openNew: () => openNew(),
    close: () => H.sheet.close(),
    showAll: () => H.go("projects"),
    undo: (m, fn) => H.undo(m, fn),
    photoStrip: (b, save) => { let ids = b.photos || []; return H.Photos.strip({ get: () => ids, set: (v) => { ids = v; save(v).catch(() => H.toast("Couldn't save the photos.")); } }); },
    // missing part on the way? -> {eta, text}
    eta: (label, items) => { const e = H.Orders.etaFor(label, items); return e ? { eta: e.eta, text: H.Orders.etaText(e) } : null; },
    short: (d) => H.Orders.short(d),
    stats: (b) => statsLine(b),
    partInfo: (id, name) => partInfo(id, name),
    // the pins of the board named in the wiring table (from your part, which got them from the parts database)
    boardPins: (name) => { const n = String(name || "").trim().toLowerCase(); if (!n) return []; const it = S.items.find((i) => i.name.toLowerCase() === n) || S.items.find((i) => i.pins?.length && (i.name.toLowerCase().includes(n) || n.includes(i.name.toLowerCase()))); return it?.pins || []; },
  };
  // time spent (focus sessions on this project) and what its parts cost
  const sessionMins = (s) => Math.max(0, Math.round(((s.end || Date.now()) - s.start) / 60000));
  function buildTime(b) { const ss = (S.hub.sessions || []).filter((s) => s.buildId === b.id); return { mins: ss.reduce((a, s) => a + sessionMins(s), 0), n: ss.length }; }
  function buildCost(b) {
    const list = b.status === "done" ? b.used || [] : b.status === "active" ? b.reserved || [] : null;
    let total = 0, priced = 0, n = 0;
    if (list) list.forEach((r) => { n++; const it = S.items.find((i) => i.id === r.id || i.name === r.name); if (it && it.price) { total += it.price * r.qty; priced++; } });
    else (b.parts || []).forEach((p) => { n++; const it = p.ok && S.items.find((i) => i.name === p.items[0]); const pr = it && it.price ? it.price : I().priceOf(S.lib.types, p.key); if (pr) { total += pr * (p.n || 1); priced++; } });
    return { total, priced, n };
  }
  const hm = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? " " + (m % 60) + " min" : ""}` : `${m} min`);
  function statsLine(b) {
    const t = buildTime(b), c = buildCost(b);
    if (!t.mins && !c.priced) return null;
    const row = el("div", "b-stats");
    if (t.mins) { const x = el("span"); x.append(icon("focus"), `${hm(t.mins)} worked`, el("small", null, ` · ${H.plural(t.n, "session")}`)); row.append(x); }
    if (c.priced) { const x = el("span"); x.append(icon("cart"), `${c.priced < c.n ? "at least " : ""}${H.money(c.total)} in parts`); x.title = c.priced < c.n ? `${c.n - c.priced} part(s) have no price` : ""; row.append(x); }
    return row;
  }
  // a part inside a project: its pinout picture, datasheet and notes, without leaving the project
  function partInfo(id, name) {
    const it = S.items.find((i) => i.id === id) || S.items.find((i) => i.name === name);
    const back = openId;
    if (!it) return H.toast(name + " isn't in your stock.");
    H.sheet.open({ eyebrow: "Part", title: it.name, render(body) {
      const meta = el("div", "idea-meta"); if (it.location) meta.append(el("span", null, it.location)); meta.append(el("span", null, `have ${H.fmt(it.qty)}`)); body.append(meta);
      if (it.pinout) { const img = new Image(); img.className = "pinout-big"; img.src = H.Photos.url(it.pinout); img.alt = "Pinout of " + it.name; img.addEventListener("click", () => H.Photos.view(it.pinout)); body.append(img); }
      else body.append(el("p", "muted small", "No pinout picture yet. Add one in the part (a photo or screenshot of the pin diagram)."));
      const links = el("div", "web-links");
      if (it.sheetFile) { const a = el("a", "btn primary small", "Datasheet (PDF)"); a.href = "files/" + it.sheetFile + ".pdf"; a.target = "_blank"; a.append(icon("ext")); links.append(a); }
      if (it.datasheet) { const a = el("a", "btn ghost small", "Datasheet link"); a.href = it.datasheet; a.target = "_blank"; a.rel = "noopener noreferrer"; a.append(icon("ext")); links.append(a); }
      const q = el("a", "btn ghost small", "Search pinout"); q.href = "https://www.google.com/search?tbm=isch&q=" + encodeURIComponent(it.name + " pinout"); q.target = "_blank"; q.rel = "noopener noreferrer"; q.append(icon("search")); links.append(q);
      body.append(links);
      if (it.pins && it.pins.length) body.append(el("h3", "sub-h", "Pins"), H.PartsDb.pinChips(it.pins));
      if (it.note) body.append(el("p", "prose", it.note));
      const acts = el("div", "sheet-acts");
      if (back) acts.append(H.button("Back to the project", "ghost", () => open(back), "left"));
      acts.append(H.button("Edit part", "ghost", () => H.Stock.edit(it), "edit"));
      body.append(acts);
    } });
  }
  function fill(body) {
    const b = (S.builds.builds || []).find((x) => x.id === openId);
    if (!b) { H.sheet.close(); return; }
    H.sheet.retitle(b.name, "Project");
    B().panel(ctx, body, b, S.builds);
    // focus on the next step straight from the project
    const ns = b.steps.findIndex((s) => !s.done);
    if (b.status === "active" && ns >= 0 && H.enabled("focus")) {
      const acts = body.querySelector(".b-acts");
      const f = H.button("Focus on next step", "primary", () => { H.sheet.close(); H.Focus.start({ buildId: b.id, step: ns, label: b.steps[ns].text }); }, "focus");
      acts?.prepend(f);
      acts?.querySelectorAll(".b-btn.primary").forEach((x) => { if (x !== f) x.classList.remove("primary"); });
    }
  }
  function open(id) {
    openId = id;
    H.sheet.open({ eyebrow: "Project", title: "", live: true, render: fill, onClose: () => (openId = null) });
  }
  function openNew(name, onSaved) {
    afterCreate = onSaved || null;
    H.sheet.open({ eyebrow: "Projects", title: "New project", onClose: () => (afterCreate = null), render(body) { B().newForm(ctx, body); if (name) { const i = body.querySelector(".b-in"); if (i) i.value = name; } } });
  }

  function render(root) {
    const bs = S.builds.builds || [];
    const nA = bs.filter((b) => b.status === "active").length, built = bs.filter((b) => b.status === "done").length;
    H.header(root, { eyebrow: "Projects", title: "What you're building", sub: [`${nA} of ${S.builds.limit} active · `, el("span", "good", `${built} built`)],
      actions: [H.button("Ideas", "ghost", () => H.go("ideas"), "bulb"), H.button("New project", "primary", () => openNew(), "plus")] });
    const box = el("div", "builds"); root.append(box);
    B().list(ctx, box, S.builds);
    // the page header already shows the count and "New project"; keep only the "you're full" warning
    if (nA < S.builds.limit) box.querySelector(".b-head")?.remove(); else box.querySelector(".b-head .b-btn")?.remove();
  }

  // ---------------------------------------------------------------- ideas
  const picked = new Set(), expanded = new Set(); let showMore = false, q = "", cat = null;
  function renderIdeas(root) {
    const all = I().match(S.lib.projects, S.lib.types, H.freeItems());
    const ready = all.filter((p) => !p.missing).length, one = all.filter((p) => p.missing === 1).length;
    const acts = [H.button("My projects", "ghost", () => H.go("projects"), "hammer"), H.button("Add your own idea", "primary", () => addIdea(), "plus")];
    acts.push(H.button("Share / import", "ghost", () => H.sheet.open({ eyebrow: "Ideas", title: "Your project list", render(b) {
      b.append(el("p", "lead", "Ideas come from a simple spreadsheet (CSV). Download yours to share it, or import a list someone sent you. Only projects you don't have yet are added."));
      b.append(H.Settings.libraryButtons());
      b.append(el("p", "muted small", "Columns: name, for, needs, optional, difficulty, time, how, steps. Parts in “needs” are separated by ; and use the part types from part-types.csv (e.g. esp32;oled;button)."));
    } }), "upload"));
    H.header(root, { eyebrow: "Ideas", title: "What you could build", sub: [el("span", "good", `${ready} ready with your parts`), ` · ${one} missing one part · ${all.length} in the list`], actions: acts });
    // parts in your stock that no idea knows about yet
    const unknown = S.items.filter((it) => it.qty > 0 && !I().typesOf(it, S.lib.types).length).sort((a, b) => H.byName(a.name, b.name));
    if (unknown.length && S.lib.types.length) {
      const c = el("section", "card unknown");
      const h = el("div", "card-h"); const t = el("h2"); t.append(icon("bulb"), `${H.plural(unknown.length, "part")} no idea uses yet`); h.append(t); c.append(h);
      c.append(el("p", "muted small", "Tell the app what kind of part it is and every project that needs that kind starts counting it. Or write your own idea with it."));
      const ul = el("ul", "unknown-list");
      unknown.forEach((it) => {
        const li = el("li"); li.append(el("span", null, it.name));
        li.append(H.button("What is it?", "chip small", () => teach(it), "edit"), H.button("Guides", "chip small", () => partSheet(it), "ext"));
        ul.append(li);
      });
      c.append(ul); root.append(c);
    }
    if (!q && cat === null) H.Analytics.unlockCard(root, 3)?.classList.add("in-ideas");
    // categories: electronics, home & garden, workshop, 3D printing, Raspberry Pi, misc, your own
    const cats = new Map(); all.forEach((p) => { const c = p.category || "Electronics"; cats.set(c, (cats.get(c) || 0) + 1); });
    if (cats.size > 1) {
      const order = ["Electronics", "Home & garden", "Workshop", "3D printing", "Raspberry Pi", "Misc", "My ideas"];
      const row = el("div", "chips-row filters idea-cats");
      const chip = (label, n, on, fn) => { const b = H.button("", "chip"); b.setAttribute("aria-pressed", String(on)); b.append(label, el("b", null, String(n))); b.addEventListener("click", fn); row.append(b); };
      chip("All", all.length, cat === null, () => { cat = null; H.render(false); });
      [...cats.keys()].sort((a, b) => ((order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99)) || a.localeCompare(b)).forEach((c) => chip(c, cats.get(c), cat === c, () => { cat = c; H.render(false); }));
      root.append(row);
      const on = row.querySelector('[aria-pressed="true"]');
      if (on && cat !== null) requestAnimationFrame(() => { row.scrollLeft = on.offsetLeft - 16; });
    }
    const search = el("label", "search");
    const inp = H.input({ type: "search", placeholder: "Search projects or parts", value: q }); search.append(icon("search"), inp);
    root.append(search);
    const listBox = el("div"); root.append(listBox);
    let qt = 0; // wait until you pause typing
    inp.addEventListener("input", () => { clearTimeout(qt); qt = setTimeout(() => { q = inp.value; fillIdeas(listBox, all); }, 140); });
    fillIdeas(listBox, all);
  }
  function fillIdeas(box, all) {
    box.replaceChildren();
    const s = q.trim().toLowerCase();
    const inCat = cat === null ? all : all.filter((p) => (p.category || "Electronics") === cat);
    const list = !s ? inCat : inCat.filter((p) => [p.name, p.for, ...p.needs.map((n) => n.label + " " + n.items.join(" "))].join(" ").toLowerCase().includes(s));
    if (!S.lib.projects.length) return H.empty(box, "No project list yet", "It loads from your laptop the first time the hub can reach it.");
    if (!list.length) return H.empty(box, "No match", `No project matches “${q}”.`);
    // 12 cards per section at first (building 150 cards at once makes phones stutter)
    const sec = (title, rows) => {
      if (!rows.length) return;
      const x = H.section(box, title, el("span", "count", String(rows.length))); const g = el("div", "idea-grid");
      const lim = s || expanded.has(title) ? rows.length : 12;
      rows.slice(0, lim).forEach((p) => g.append(ideaCard(p))); x.append(g);
      if (rows.length > lim) x.append(H.button(`Show all ${rows.length}`, "ghost block more-btn", () => { expanded.add(title); rows.slice(lim).forEach((p) => g.append(ideaCard(p))); x.querySelector(".more-btn").remove(); }));
    };
    sec("Ready to build", list.filter((p) => !p.missing));
    sec("Missing one part", list.filter((p) => p.missing === 1));
    const more = list.filter((p) => p.missing > 1);
    if (showMore || s || cat !== null) sec("Need more parts", more);
    else if (more.length) box.append(H.button(`Show ${more.length} more that need more parts`, "ghost block", () => { showMore = true; fillIdeas(box, all); }));
    // search the web with your own parts
    const web = el("section", "card websearch");
    web.append(el("h2", null, "Find more online"), el("p", "muted", "Pick some of your parts, then search for projects that use them."));
    const chips = el("div", "chips-row left");
    const inStock = S.items.filter((it) => it.qty > 0).sort((a, b) => H.byName(a.name, b.name));
    const links = el("div", "web-links");
    const upd = () => {
      links.replaceChildren();
      const query = inStock.filter((it) => picked.has(it.id)).map((it) => I().partQuery(it.name)).join(" ");
      I().links(query + " project").forEach((l) => { const a = el("a", "btn ghost small" + (query ? "" : " disabled"), l.label); if (query) { a.href = l.url; a.target = "_blank"; a.rel = "noopener noreferrer"; } a.append(icon("ext")); links.append(a); });
    };
    inStock.forEach((it) => {
      const b = H.button(I().partQuery(it.name), "chip"); b.setAttribute("aria-pressed", String(picked.has(it.id)));
      b.addEventListener("click", () => { picked.has(it.id) ? picked.delete(it.id) : picked.add(it.id); b.setAttribute("aria-pressed", String(picked.has(it.id))); upd(); });
      chips.append(b);
    });
    upd(); web.append(chips, links); box.append(web);
  }
  function partsList(p) {
    const ul = el("ul", "parts");
    const row = (n, opt) => {
      const li = el("li", n.ok ? "have" : opt ? "opt" : "miss");
      li.append(n.ok ? icon("check") : el("i"), el("span", null, (n.n > 1 ? n.n + "× " : "") + n.label), el("small", null, n.ok ? n.items[0] : opt ? "optional" : n.have ? `have ${n.have}` : "need"));
      ul.append(li);
    };
    p.needs.forEach((n) => row(n, false)); p.optional.forEach((n) => row(n, true));
    return ul;
  }
  function ideaCard(p) {
    const c = el("article", "card idea" + (p.missing ? "" : " ready")); c.tabIndex = 0;
    const top = el("div", "idea-top"); top.append(el("h3", null, p.name));
    const meta = el("div", "idea-meta"); if (p.difficulty) meta.append(el("span", "diff " + p.difficulty.toLowerCase(), p.difficulty)); if (p.time) meta.append(el("span", null, p.time));
    top.append(meta); c.append(top);
    if (p.for) c.append(el("p", "idea-for", p.for));
    c.append(partsList(p));
    c.addEventListener("click", () => openIdea(p)); c.addEventListener("keydown", (e) => { if (e.key === "Enter") openIdea(p); });
    return c;
  }
  function openIdea(p) {
    H.sheet.open({ eyebrow: "Idea", title: p.name, render(b) {
      const meta = el("div", "idea-meta");
      if (p.difficulty) meta.append(el("span", "diff " + p.difficulty.toLowerCase(), p.difficulty));
      if (p.time) meta.append(el("span", null, p.time));
      if (p.category && p.category !== "Electronics") meta.append(el("span", null, p.category));
      meta.append(el("span", p.missing ? "bad" : "good", p.missing ? `missing ${p.missing} part${p.missing > 1 ? "s" : ""}` : "you have every part"));
      b.append(meta);
      if (p.for) b.append(el("p", "lead", p.for));
      const existing = (S.builds.builds || []).find((x) => x.source === p.name && x.status !== "done");
      b.append(H.button(existing ? "Open in My projects" : p.missing ? "Add to My projects" : "Start this project", "primary", async () => {
        if (existing) return open(existing.id);
        if (!S.online) return H.toast("Your laptop needs to be reachable for this.");
        const r = await B().startIdea(ctx, p); if (r) { await H.loadBuilds(); open(r.id); }
      }, existing ? "hammer" : "play"));
      if (!existing && p.missing) b.append(el("p", "muted small", "It waits in “Waiting for parts” and moves to Ready by itself when you have them."));
      // what the missing parts cost, and one tap to put them on the list
      const miss = p.needs.filter((n) => !n.ok).map((n) => { const pr = I().priceOf(S.lib.types, n.key); const q = Math.max(1, n.n - n.have); return { n, q, pr, cost: pr >= 2 ? pr * q : pr }; });
      if (miss.length) {
        const box = el("div", "card buy-box");
        const known = miss.filter((m) => m.pr), total = known.reduce((a, m) => a + m.cost, 0);
        box.append(el("p", null, `To buy: ${miss.map((m) => (m.q > 1 ? m.q + "× " : "") + m.n.label).join(", ")}`));
        if (known.length) box.append(el("small", "muted", `About ${H.money(total)}${known.length < miss.length ? " plus the parts without a typical price" : ""}, at typical cheap-shop prices.`));
        box.append(H.button("Add missing parts to shopping list", "ghost small", () => {
          const have = new Set((S.hub.shopping || []).filter((x) => !x.done).map((x) => x.name.toLowerCase()));
          const added = miss.filter((m) => !have.has(m.n.label.toLowerCase())).map((m) => H.save("shopping", { name: m.n.label, qty: m.q, price: m.pr && m.pr < 2 ? m.pr : m.pr || 0, created: Date.now() }));
          if (!added.length) return H.toast("They're on your list already.");
          H.undo(`Added ${H.plural(added.length, "part")} to your shopping list`, () => added.forEach((x) => H.del("shopping", x.id)));
        }, "cart"));
        b.append(box);
      }
      if (p.how) b.append(el("h3", "sub-h", "How it works"), el("p", "prose", p.how));
      const steps = String(p.steps || "").split(";").map((s) => s.trim()).filter(Boolean);
      if (steps.length) { const ol = el("ol", "steps-num"); steps.forEach((s) => ol.append(el("li", null, s))); b.append(el("h3", "sub-h", "Build steps"), ol); }
      b.append(el("h3", "sub-h", "Parts"), partsList(p), el("h3", "sub-h", "Full guides and videos"));
      const links = el("div", "web-links"); I().links(I().projectQuery(p)).forEach((l) => { const a = el("a", "btn ghost small", l.label); a.href = l.url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.append(icon("ext")); links.append(a); });
      b.append(links);
    } });
  }

  // ---------------------------------------------------------------- new parts: teach a type, guides, own ideas
  const typeLabel = (id) => (S.lib.types.find((t) => t.type === id) || {}).label || id;
  // ideas (from your list) that need any of these part types
  function ideasUsing(ids) {
    const want = new Set(ids);
    return S.lib.projects.filter((p) => String(p.needs + ";" + (p.optional || "")).split(";").map((x) => x.trim().replace(/^\d+\s*x\s+/i, "").toLowerCase()).some((k) => want.has(k)));
  }
  // "teach": this item is a kind of <type> (adds a word from its name to that type)
  function teach(it, then) {
    let pick = null, query = "";
    H.sheet.open({ eyebrow: "New part", title: "What is “" + it.name + "”?", render(body) {
      const word = H.input({ value: I().partQuery(it.name).toLowerCase(), maxLength: 60 });
      body.append(H.field("Match parts whose name contains", word, "Any part with this in its name will count. Keep it short and specific, e.g. “raspberry pi 5”."));
      const search = H.input({ type: "search", placeholder: "Search kinds of parts, e.g. sensor, display, board" });
      body.append(H.field("It's a kind of…", search));
      const list = el("ul", "type-pick"); body.append(list);
      const fillList = () => {
        list.replaceChildren();
        const ql = query.trim().toLowerCase();
        const types = S.lib.types.filter((t) => !ql || (t.label + " " + t.type + " " + t.matches).toLowerCase().includes(ql)).slice(0, 40);
        types.forEach((t) => {
          const li = el("li", pick === t.type ? "on" : ""); li.append(el("strong", null, t.label), el("small", null, H.plural(ideasUsing([t.type]).length, "idea")));
          li.addEventListener("click", () => { pick = t.type; fillList(); }); list.append(li);
        });
        const nw = el("li", "new" + (pick === "" ? " on" : "")); nw.append(el("strong", null, "+ New kind of part" + (ql ? ": “" + query.trim() + "”" : "")), el("small", null, "for parts that fit nothing above"));
        nw.addEventListener("click", () => { pick = ""; fillList(); }); list.append(nw);
      };
      search.addEventListener("input", () => { query = search.value; fillList(); });
      fillList();
      const acts = el("div", "sheet-acts");
      acts.append(H.button("Save", "primary", async () => {
        if (pick === null) return H.toast("Pick what kind of part it is, or “New kind of part”.");
        if (!word.value.trim()) { word.classList.add("invalid"); return; }
        try {
          const r = await H.call("POST", "api/types", pick ? { type: pick, word: word.value } : { label: query.trim() || I().partQuery(it.name), word: word.value });
          await H.loadLib();
          const n = ideasUsing([r.type]).length;
          H.sheet.close();
          H.toast(`${it.name} now counts as ${r.label}` + (n ? ` · ${H.plural(n, "idea")} use it` : " · no ideas use it yet"), n ? "See them" : "Add an idea", () => (n ? search_(r.label) : addIdea({ need: r.type })));
          then?.(r);
        } catch (e) { H.toast(e.status ? e.message : "Your laptop needs to be reachable for this."); }
      }, "check"));
      body.append(acts);
    } });
  }
  function search_(text) { q = text; showMore = true; H.go("ideas"); }
  // per-part panel (used by the stock editor too): ideas that use it + guides on the web
  function partPanel(it) {
    const box = el("div", "part-panel");
    const types = I().typesOf(it, S.lib.types);
    const ideas = ideasUsing(types.map((t) => t.id));
    box.append(el("h3", "sub-h", "Projects with this part"));
    if (types.length) {
      box.append(el("p", "muted small", "Counts as " + types.map((t) => t.label).join(", ") + "."));
      if (ideas.length) box.append(H.button(`See ${H.plural(ideas.length, "idea")} from your list`, "ghost small", () => { H.sheet.close(); search_(types[0].label); }, "bulb"));
      else box.append(el("p", "muted small", "None of your ideas use that yet."));
    } else {
      box.append(el("p", "muted small", "No idea in your list knows this part yet."));
      box.append(H.button("Tell the app what it is", "ghost small", () => teach(it), "edit"));
    }
    box.append(H.button("Write an idea with it", "ghost small", () => addIdea({ item: it }), "plus"));
    box.append(el("p", "muted small", "Guides and projects for it online:"));
    const links = el("div", "web-links");
    I().links(I().partQuery(it.name) + " project").forEach((l) => { const a = el("a", "btn ghost small", l.label); a.href = l.url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.append(icon("ext")); links.append(a); });
    box.append(links);
    return box;
  }
  function partSheet(it) { H.sheet.open({ eyebrow: "Part", title: it.name, render(b) { b.append(partPanel(it)); } }); }

  // write your own idea: pick the parts it needs from what you have
  function addIdea(preset = {}) {
    const chosen = new Map(); // key -> {label, type?, item?}
    const inStock = S.items.filter((it) => it.qty > 0).sort((a, b) => H.byName(a.name, b.name));
    const keyFor = (it) => { const t = I().typesOf(it, S.lib.types)[0]; return t ? { key: t.id, label: t.label } : { key: "item:" + it.id, label: it.name, item: it }; };
    if (preset.item) { const k = keyFor(preset.item); chosen.set(k.key, k); }
    if (preset.need) chosen.set(preset.need, { key: preset.need, label: typeLabel(preset.need) });
    let diff = "easy";
    H.sheet.open({ eyebrow: "Ideas", title: "Your own idea", wide: true, render(body) {
      const name = H.input({ placeholder: "e.g. Pi 5 home server", maxLength: 120 }); name.setAttribute("autofocus", "");
      const what = H.input({ placeholder: "What it's for, in one line", maxLength: 300 });
      body.append(H.field("Name", name), H.field("What for", what));
      const chips = el("div", "chips-row left idea-parts");
      const draw = () => {
        chips.replaceChildren();
        const seen = new Set();
        inStock.forEach((it) => {
          const k = keyFor(it); if (seen.has(k.key)) return; seen.add(k.key);
          const b = H.button(k.item ? it.name : k.label, "chip"); b.setAttribute("aria-pressed", String(chosen.has(k.key)));
          b.addEventListener("click", () => { chosen.has(k.key) ? chosen.delete(k.key) : chosen.set(k.key, k); draw(); });
          chips.append(b);
        });
      };
      draw();
      const other = H.input({ placeholder: "Parts you don't have yet, separated by commas, e.g. relay, servo" });
      body.append(H.field("Parts it needs", chips, "Tap the parts from your stock it uses."), H.field("Other parts", other, "Use the part type names (relay, servo, oled…) so the app can tell when you have them."));
      body.append(H.segmented([["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"]], diff, (v) => (diff = v)));
      const time = H.input({ placeholder: "e.g. 2 h, a weekend", maxLength: 40 });
      const how = H.input({ tag: "textarea", rows: 3, placeholder: "How it works (optional)" });
      const steps = H.input({ tag: "textarea", rows: 5, placeholder: "Steps, one per line (optional)" });
      body.append(H.field("Time", time), H.field("How it works", how), H.field("Steps", steps));
      const acts = el("div", "sheet-acts");
      acts.append(H.button("Save idea", "primary", async () => {
        if (!name.value.trim()) { name.classList.add("invalid"); return name.focus(); }
        const extra = other.value.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
        if (!chosen.size && !extra.length) return H.toast("Pick at least one part.");
        try {
          const needs = [];
          for (const c of chosen.values()) {
            if (c.item) { const r = await H.call("POST", "api/types", { label: I().partQuery(c.item.name), word: I().partQuery(c.item.name).toLowerCase() }); needs.push(r.type); }
            else needs.push(c.key);
          }
          await H.call("POST", "api/projects", { name: name.value.trim(), for: what.value.trim(), needs: [...needs, ...extra], difficulty: diff, time: time.value.trim(), how: how.value.trim(), steps: steps.value.split("\n") });
          await H.loadLib();
          H.sheet.close(); search_(name.value.trim());
          H.toast("Idea saved to your list");
        } catch (e) { H.toast(e.status ? e.message : "Your laptop needs to be reachable for this."); }
      }, "check"));
      body.append(acts);
    } });
  }

  // open one idea by name (search everywhere)
  function openByName(name) { const p = I().match(S.lib.projects, S.lib.types, H.freeItems()).find((x) => x.name === name); if (p) { H.go("ideas"); openIdea(p); } }
  H.Ideas = { teach, partPanel, addIdea, search: search_, openByName };
  H.Projects = { open, openNew };
  H.captureHandlers.push({ label: "Project", icon: "hammer", make: (text, onSaved) => openNew(text, onSaved) });
  H.view({ id: "projects", label: "Projects", icon: "hammer", order: 1, tab: true, group: "Workbench", blurb: "What you're building", render,
    badge: () => { const bs = S.builds.builds || []; const n = bs.filter((b) => b.status === "active").length; const stale = bs.some((b) => b.status === "active" && Date.now() - b.touched > 7 * 864e5); return n ? { text: `${n}/${S.builds.limit}`, cls: stale ? "warn" : "" } : ""; } });
  H.view({ id: "ideas", label: "Ideas", icon: "bulb", order: 4, group: "Workbench", blurb: "Projects you can build with your parts", render: renderIdeas,
    badge: () => { const n = I().match(S.lib.projects, S.lib.types, H.freeItems()).filter((p) => !p.missing).length; return n ? { text: String(n), cls: "good" } : ""; } });
})();

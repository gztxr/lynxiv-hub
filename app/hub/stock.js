// Stock: what you have, how many, and what's running low.
"use strict";
(() => {
  const H = window.Hub, { el, icon, S } = H;
  const st = { filter: "all", cat: null, q: "", sort: "name", loc: null };

  function reservedMap() { return window.StockBuilds.reserved(S.builds.builds); }

  function render(root) {
    const counts = { all: S.items.length, ok: 0, low: 0, out: 0 };
    S.items.forEach((it) => counts[H.level(it)]++);
    const acts = [H.button("Import order", "ghost", () => H.Orders.importSheet(), "upload"), H.button("Scan", "ghost", () => H.Scan.open(), "scan"), H.button("Labels", "ghost", () => H.Labels.open(), "qr"), H.button("Add item", "primary", () => edit(null), "plus")];
    if (H.desktop) {
      acts.unshift(H.button("", "icon ghost", async () => { try { const r = await H.desktop.importCsv(); if (r) { H.toast(`Imported ${H.plural(r.added, "item")}`); H.reload(); } } catch (e) { H.toast(e.message); } }, "upload"),
        H.button("", "icon ghost", async () => { try { const r = await H.desktop.exportCsv(); if (r) H.toast(`Exported ${H.plural(r.count, "item")}`); } catch (e) { H.toast(e.message); } }, "download"),
        ...(H.desktop.remote ? [] : [H.button("", "icon ghost", () => H.desktop.openFolder(), "folder")]));
      acts[0].title = "Import a stock CSV"; acts[1].title = "Export CSV"; if (!H.desktop.remote) acts[2].title = "Open data folder";
    }
    const sub = [H.plural(counts.all, "item")];
    if (counts.low) sub.push(" · ", el("span", "warn", counts.low + " low"));
    if (counts.out) sub.push(" · ", el("span", "bad", counts.out + " out"));
    H.header(root, { eyebrow: "Stock", title: "What you have", sub, actions: acts });

    const bar = el("div", "toolbar");
    const search = el("label", "search");
    const inp = H.input({ type: "search", placeholder: "Search items, places, notes", value: st.q }); search.append(icon("search"), inp);
    bar.append(search);
    bar.append(H.segmented([["name", "A–Z"], ["need", "Needs restock"], ["recent", "Recent"]], st.sort, (v) => { st.sort = v; fill(listBox); }));
    root.append(bar);

    const chips = el("div", "chips-row filters");
    const chip = (label, n, on, fn, cls) => { const b = H.button("", "chip " + (cls || "")); b.setAttribute("aria-pressed", String(on)); b.append(label, el("b", null, String(n))); b.addEventListener("click", fn); chips.append(b); };
    chip("All", counts.all, st.filter === "all" && st.cat === null, () => { st.filter = "all"; st.cat = null; H.render(false); });
    chip("Low", counts.low, st.filter === "low", () => { st.filter = "low"; st.cat = null; H.render(false); }, "low");
    chip("Out", counts.out, st.filter === "out", () => { st.filter = "out"; st.cat = null; H.render(false); }, "out");
    const cats = new Map(); S.items.forEach((i) => cats.set(i.category, (cats.get(i.category) || 0) + 1));
    [...cats.keys()].sort((a, b) => (a === "") - (b === "") || H.byName(a, b)).forEach((k) => chip(k || "Uncategorised", cats.get(k), st.cat === k, () => { st.cat = k; st.filter = "all"; H.render(false); }));
    root.append(chips);
    if (st.loc !== null) {
      const f = el("div", "loc-filter"); f.append(icon("pin"), el("span", null, "In " + (st.loc || "no place")), H.button("Show everything", "ghost small", () => { st.loc = null; H.render(false); }, "x"));
      root.append(f);
    }

    const listBox = el("div", "stock-list"); root.append(listBox);
    inp.addEventListener("input", () => { st.q = inp.value; fill(listBox); });
    fill(listBox);
    H.$("catList").replaceChildren(...uniq(S.items.map((i) => i.category)).map((v) => new Option(v)));
    H.$("locList").replaceChildren(...uniq(S.items.map((i) => i.location)).map((v) => new Option(v)));
  }
  const uniq = (a) => [...new Set(a.filter(Boolean))].sort(H.byName);

  function fill(box) {
    box.replaceChildren();
    const q = st.q.trim().toLowerCase();
    const need = (it) => (it.qty <= 0 ? -1 : it.min > 0 ? it.qty / it.min : 99);
    const list = S.items.filter((it) => (st.filter === "all" || H.level(it) === st.filter) && (st.cat === null || it.category === st.cat) &&
      (st.loc === null || (it.location || "").toLowerCase() === st.loc.toLowerCase()) &&
      (!q || [it.name, it.category, it.location, it.note, it.code].join(" ").toLowerCase().includes(q)));
    if (st.sort === "need") list.sort((a, b) => need(a) - need(b) || H.byName(a.name, b.name));
    else if (st.sort === "recent") list.sort((a, b) => b.updated - a.updated);
    else list.sort((a, b) => H.byName(a.name, b.name));
    if (!S.items.length) return H.empty(box, "Nothing tracked yet", "Add the first thing you have.", H.button("Add an item", "primary", () => edit(null), "plus"));
    if (!list.length) return H.empty(box, "Nothing here", q ? `No item matches “${st.q}”.` : "No items in this view.");
    const rsv = reservedMap();
    const grouped = st.sort === "name" && st.cat === null && !q;
    const groups = new Map();
    list.forEach((it) => { const k = grouped ? it.category || "" : ""; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); });
    [...groups.keys()].sort((a, b) => (a === "") - (b === "") || H.byName(a, b)).forEach((k) => {
      const sec = grouped ? H.section(box, k || "Uncategorised", el("span", "count", String(groups.get(k).length))) : box;
      const g = el("div", "item-grid"); groups.get(k).forEach((it) => g.append(card(it, rsv))); sec.append(g);
    });
  }

  function card(it, rsv) {
    const lv = H.level(it);
    const c = el("article", "card item " + lv); c.dataset.id = it.id;
    if (it.photo) { const th = new Image(); th.className = "item-th"; th.src = H.Photos.url(it.photo, true); th.alt = ""; th.loading = "lazy"; c.append(th); c.classList.add("has-th"); }
    const info = el("div", "item-info");
    const nm = el("div", "item-name"); nm.append(el("span", null, it.name));
    if (lv !== "ok") nm.append(el("span", "pill " + lv, lv === "low" ? "Low" : "Out"));
    info.append(nm);
    const meta = [];
    if (it.location) { const m = el("span"); m.append(icon("pin"), it.location); meta.push(m); }
    const r = rsv.get(it.id); if (r) { const m = el("span", "rsv"); m.title = "Reserved for " + r.for.join(", "); m.append(icon("hammer"), `${H.fmt(r.qty)} reserved`); meta.push(m); }
    if (meta.length) { const m = el("div", "item-meta"); m.append(...meta); info.append(m); }
    const ctl = el("div", "stepper");
    const minus = H.button("", "step", (e) => { e.stopPropagation(); bump(it, -1); }, "minus"); minus.setAttribute("aria-label", "One less " + it.name);
    const plus = H.button("", "step", (e) => { e.stopPropagation(); bump(it, 1); }, "plus"); plus.setAttribute("aria-label", "One more " + it.name);
    const num = el("div", "num"); num.append(el("strong", null, H.fmt(it.qty))); if (it.unit) num.append(el("small", null, it.unit));
    ctl.append(minus, num, plus);
    const cap = it.min > 0 ? it.min * 3 : Math.max(10, it.qty);
    const meter = el("div", "meter"); const f = el("i"); f.style.width = Math.min(100, (it.qty / cap) * 100) + "%"; meter.append(f);
    c.append(info, ctl, meter);
    c.addEventListener("click", () => edit(it));
    // phone: swipe right for one more, left for one less
    H.swipe(c, { right: { label: "+1", icon: "plus", cls: "ok", fn: () => bump(it, 1) }, left: it.qty > 0 ? { label: "−1", icon: "minus", cls: "warn", fn: () => bump(it, -1) } : null });
    return c;
  }
  // quick taps add up into one "Undo" (e.g. three taps on − → "Arduino Uno: 5 → 2 · Undo")
  let burst = null;
  function bump(it, d) {
    const cur0 = S.items.find((x) => x.id === it.id) || it;
    if (cur0.qty + d < 0) return;
    if (!burst || burst.id !== it.id || Date.now() - burst.t > 6000) burst = { id: it.id, from: cur0.qty, total: 0 };
    burst.total = Math.round((burst.total + d) * 100) / 100; burst.t = Date.now();
    H.change({ op: "bump", id: it.id, delta: d });
    redraw(it.id, true);
    const cur = S.items.find((x) => x.id === it.id), b = burst;
    if (cur && b.total) H.undo(`${cur.name}: ${H.fmt(b.from)} → ${H.fmt(cur.qty)}`, () => { if (burst === b) burst = null; H.change({ op: "bump", id: it.id, delta: -b.total }); redraw(it.id); });
  }
  function redraw(id, pulse) {
    const old = document.querySelector(`.item[data-id="${CSS.escape(id)}"]`);
    const cur = S.items.find((x) => x.id === id);
    if (old && cur) { const fresh = card(cur, reservedMap()); old.replaceWith(fresh); if (pulse) fresh.querySelector(".num strong").classList.add("bump"); }
  }

  function parseNum(v) { v = String(v).trim().replace(",", "."); if (v === "") return 0; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : null; }
  function edit(it, preset) {
    const isNew = !it;
    H.sheet.open({ eyebrow: isNew ? "New item" : "Stock item", title: isNew ? "Add to your stock" : it.name, render(body) {
      const name = H.input({ placeholder: "e.g. ESP32 dev board", value: it ? it.name : preset?.name || "", maxLength: 120 });
      const qty = H.input({ inputMode: "decimal", value: it ? H.fmt(it.qty) : String(preset?.qty || 1) }); qty.classList.add("qty");
      const step = (d) => { const n = parseNum(qty.value) ?? 0; qty.value = H.fmt(Math.max(0, n + d)); };
      const stepper = el("div", "stepper big"); stepper.append(H.button("", "step", () => step(-1), "minus"), qty, H.button("", "step", () => step(1), "plus"));
      const unit = H.input({ placeholder: "unit", value: it ? it.unit : "", maxLength: 20 }); unit.setAttribute("list", "unitList");
      const qrow = el("div", "qrow"); qrow.append(stepper, unit);
      const cat = H.input({ placeholder: "e.g. Microcontrollers", value: it ? it.category : st.cat || "", maxLength: 60 }); cat.setAttribute("list", "catList");
      const loc = H.input({ placeholder: "e.g. Drawer 2", value: it ? it.location : preset?.location || "", maxLength: 60 }); loc.setAttribute("list", "locList");
      const min = H.input({ inputMode: "decimal", value: it ? H.fmt(it.min) : "0" });
      const note = H.input({ tag: "textarea", rows: 3, value: it ? it.note : "", placeholder: "Model, pinout, anything to remember…" });
      const price = H.input({ inputMode: "decimal", value: it && it.price ? H.fmt(it.price) : "", placeholder: "0.00" });
      const sheet = H.input({ type: "url", value: it ? it.datasheet || "" : "", placeholder: "https://… datasheet or pinout" });
      const shop = H.input({ type: "url", value: it ? it.shop || "" : "", placeholder: "https://… where you buy it" });
      const okUrl = (v) => !v.trim() || /^https?:\/\/\S+$/i.test(v.trim());
      // photo: saved right away for an existing part, with the part for a new one
      let photo = it ? it.photo || "" : preset?.photo || "";
      const pstrip = H.Photos.strip({ max: 1, label: "Add a photo", get: () => (photo ? [photo] : []),
        set: (ids) => { photo = ids[0] || ""; if (it) H.change({ op: "save", item: { id: it.id, photo } }); } });
      pstrip.classList.add("item-photo");
      const code = H.input({ value: preset?.code ?? (it ? it.code || "" : ""), placeholder: "Barcode or product code (optional)", maxLength: 80 });
      const coderow = el("div", "qrow"); coderow.append(code, H.button("", "icon ghost", () => H.Scan.open((t) => edit(it, { ...(preset || {}), code: t, keep: collect() })), "scan"));
      coderow.lastChild.setAttribute("aria-label", "Scan barcode");
      // parts database: suggestions while typing a name fill in the code, datasheet, kind and pins
      let ref = it ? it.ref || "" : "", pins = it ? it.pins || [] : [];
      const nameWrap = el("div", "pdb-wrap"); nameWrap.append(name);
      const dbInfo = el("div", "pdb-info");
      const drawInfo = (p) => {
        dbInfo.replaceChildren();
        if (!pins.length && !p) return;
        if (p) dbInfo.append(el("small", "muted", [p.source === "lcsc" ? "LCSC " + p.code : p.source === "fritzing" ? "From Fritzing" : "From the parts list", p.maker, p.usd ? `about $${p.usd.toFixed(p.usd < 1 ? 3 : 2)} each at LCSC` : ""].filter(Boolean).join(" · ")));
        if (pins.length) dbInfo.append(el("small", "muted", "Pins"), H.PartsDb.pinChips(pins));
      };
      const usePart = (p) => {
        name.value = p.name; ref = p.ref; if (p.pins.length) pins = p.pins;
        if (p.code && !code.value) code.value = p.code;
        if (p.datasheet && !sheet.value) sheet.value = p.datasheet;
        if (!cat.value) cat.value = H.PartsDb.kindLabel(p.kind) || "";
        if (!note.value && p.desc && p.source !== "lcsc") note.value = p.desc;
        else if (!note.value && p.desc) note.value = p.desc.slice(0, 200);
        drawInfo(p);
      };
      nameWrap.append(H.PartsDb.attach(name, usePart));
      body.append(H.field("Name", nameWrap, "Type a part number or name: suggestions come from a database of 28 000 parts."), dbInfo, H.field("Quantity", qrow), el("div", "two", null));
      const two = body.lastChild; two.append(H.field("Category", cat), H.field("Location", loc));
      body.append(H.field("Warn me at or below", min, "Flagged as low when the count drops to this. 0 means only when it's gone."));
      const two2 = el("div", "two"); two2.append(H.field("Price each (" + (H.S.hub.settings?.currency || "€") + ")", price), el("div"));
      // pinout picture and a datasheet PDF, shown when you tap the part inside a project
      let pinout = it ? it.pinout || "" : "", sheetFile = it ? it.sheetFile || "" : "";
      const pin = H.Photos.strip({ max: 1, label: "Add pinout picture", get: () => (pinout ? [pinout] : []),
        set: (ids) => { pinout = ids[0] || ""; if (it) H.change({ op: "save", item: { id: it.id, pinout } }); } });
      const pdfRow = el("div", "pdf-row");
      const drawPdf = () => {
        pdfRow.replaceChildren();
        if (sheetFile) {
          const a = el("a", "btn ghost small", "Open PDF"); a.href = "files/" + sheetFile + ".pdf"; a.target = "_blank"; a.append(icon("ext"));
          pdfRow.append(a, H.button("Remove", "ghost small", () => { const was = sheetFile; sheetFile = ""; if (it) H.change({ op: "save", item: { id: it.id, sheetFile } }); drawPdf(); H.undo("Datasheet removed", () => { sheetFile = was; if (it) H.change({ op: "save", item: { id: it.id, sheetFile } }); drawPdf(); }); }, "x"));
        } else {
          const f = el("input"); f.type = "file"; f.accept = "application/pdf,.pdf"; f.hidden = true;
          f.addEventListener("change", async () => {
            const file = f.files[0]; if (!file) return;
            if (file.size > 25e6) return H.toast("That PDF is too large (25 MB at most).");
            if (!S.online) return H.toast("Your laptop needs to be reachable to add a PDF.");
            try {
              H.toast("Uploading…");
              const r = await fetch("api/files", { method: "POST", headers: { "Content-Type": "application/pdf", "X-Client": H.CLIENT }, body: file });
              const j = await r.json(); if (!r.ok) throw new Error(j.error || "Upload failed");
              sheetFile = j.id; if (it) H.change({ op: "save", item: { id: it.id, sheetFile } }); drawPdf(); H.toast("Datasheet added");
            } catch (e) { H.toast(e.message || "Couldn't add that PDF."); }
          });
          pdfRow.append(H.button("Add datasheet PDF", "ghost small", () => f.click(), "upload"), f);
        }
      };
      drawPdf();
      body.append(two2, H.field("Datasheet", sheet), H.field("Datasheet PDF", pdfRow), H.field("Pinout", pin, "A photo or screenshot of the pin diagram. Projects show it when you tap the part."),
        H.field("Shop link", shop, "Used by the shopping list. Price and shop are optional."), H.field("Notes", note));
      body.append(H.field("Barcode", coderow, "Scan a part's barcode to find it again with Scan."));
      body.prepend(pstrip);
      // reopening after scanning a barcode keeps what you'd typed
      const collect = () => ({ name: name.value, qty: qty.value, unit: unit.value, category: cat.value, location: loc.value, min: min.value, note: note.value, price: price.value, datasheet: sheet.value, shop: shop.value, photo });
      if (preset?.keep) { const k = preset.keep; name.value = k.name; qty.value = k.qty; unit.value = k.unit; cat.value = k.category; loc.value = k.location; min.value = k.min; note.value = k.note; price.value = k.price; sheet.value = k.datasheet; shop.value = k.shop; }
      if (it && (it.datasheet || it.shop)) {
        const links = el("div", "web-links");
        if (it.datasheet) links.append(linkBtn("Datasheet", it.datasheet));
        if (it.shop) links.append(linkBtn("Shop", it.shop));
        body.prepend(links);
      }
      const acts = el("div", "sheet-acts");
      acts.append(H.button(isNew ? "Add item" : "Save", "primary", () => {
        const q = parseNum(qty.value), m = parseNum(min.value), pr = parseNum(price.value);
        name.classList.toggle("invalid", !name.value.trim()); qty.classList.toggle("invalid", q === null); min.classList.toggle("invalid", m === null);
        price.classList.toggle("invalid", pr === null); sheet.classList.toggle("invalid", !okUrl(sheet.value)); shop.classList.toggle("invalid", !okUrl(shop.value));
        if (!name.value.trim() || q === null || m === null || pr === null || !okUrl(sheet.value) || !okUrl(shop.value)) return;
        const fields = { name: name.value.trim(), min: m, unit: unit.value.trim(), category: cat.value.trim(), location: loc.value.trim(), note: note.value.trim(),
          price: pr, datasheet: sheet.value.trim(), shop: shop.value.trim(), code: code.value.trim(), photo, pinout, sheetFile, ref, pins, updated: Date.now() };
        if (it) {
          // send the count as a difference so it merges with changes made elsewhere meanwhile
          const delta = Math.round((q - it.qty) * 100) / 100;
          H.change({ op: "save", item: { id: it.id, ...fields } }); if (delta) H.change({ op: "bump", id: it.id, delta });
        } else H.change({ op: "save", item: { id: H.newId(), qty: q, ...fields } });
        H.sheet.close(); H.toast((it ? "Saved " : "Added ") + fields.name); preset?.onSaved?.();
      }, "check"));
      if (preset?.dbPart) usePart(preset.dbPart); else drawInfo(null);
      if (it) body.append(historyBox(it));
      if (it && H.Ideas) body.append(H.Ideas.partPanel(it));
      if (it) acts.append(H.dangerButton("Delete", () => { const copy = { ...it }; H.change({ op: "remove", id: it.id }); H.sheet.close(); H.undo("Deleted " + copy.name, () => H.change({ op: "save", item: { ...copy, restored: true } })); }));
      body.append(acts);
    } });
  }

  // when the count went up or down, and what used it
  function historyBox(it) {
    const box = el("div", "hist"); box.append(el("h3", "sub-h", "History"));
    const p = el("p", "muted small", S.online ? "Loading…" : "History shows when your laptop is reachable."); box.append(p);
    if (!S.online) return box;
    H.call("GET", `api/items/${encodeURIComponent(it.id)}/history`).then((log) => {
      if (!log.length) { p.textContent = "No changes recorded yet."; return; }
      const since = Date.now() - 90 * 864e5;
      const used = -log.filter((e) => e.t > since && e.d < 0 && e.why !== "deleted").reduce((a, e) => a + e.d, 0);
      p.textContent = used ? `Used ${H.fmt(used)}${it.unit ? " " + it.unit : ""} in the last 90 days.` : "None used in the last 90 days.";
      const ul = el("ul", "hist-list");
      log.slice(0, 12).forEach((e) => {
        const li = el("li");
        li.append(el("b", e.d > 0 ? "good" : e.d < 0 ? "warn" : "", (e.d > 0 ? "+" : e.d < 0 ? "−" : "") + H.fmt(Math.abs(e.d))));
        li.append(el("span", null, e.why ? e.why[0].toUpperCase() + e.why.slice(1) : e.d > 0 ? "Added" : "Taken"));
        li.append(el("small", null, `${new Date(e.t).toLocaleDateString(undefined, { day: "numeric", month: "short" })} · now ${H.fmt(e.q)}`));
        ul.append(li);
      });
      box.append(ul);
    }).catch(() => { p.textContent = "Couldn't load the history."; });
    return box;
  }

  function linkBtn(label, url) { const a = el("a", "btn ghost small", label); a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.append(icon("ext")); return a; }
  // opened from a scanned label
  function openItem(id) { const it = S.items.find((x) => x.id === id); H.go("stock"); if (it) edit(it); else H.toast("That part isn't in your stock any more."); }
  function openPlace(name) { st.loc = name; st.filter = "all"; st.cat = null; st.q = ""; H.go("stock"); }
  H.Stock = { edit, openItem, openPlace };
  H.captureHandlers.push({ label: "Stock item", icon: "box", make: (text, onSaved) => edit(null, { name: text, onSaved }) });
  H.captureSuggest.push((text) => {
    const q = window.HubParse?.quick(text); if (!q) return null;
    const it = window.HubParse.match({ name: q.name }, S.items);
    if (it) return { label: `Add ${H.fmt(q.qty)} to ${it.name}${q.location && q.location !== it.location ? " (" + q.location + ")" : ""}`, icon: "plus", run: () => {
      H.change({ op: "bump", id: it.id, delta: q.qty, why: "added" });
      if (q.location && !it.location) H.change({ op: "save", item: { id: it.id, location: q.location } });
      H.undo(`${it.name}: ${H.fmt(it.qty)} → ${H.fmt(it.qty + q.qty)}`, () => H.change({ op: "bump", id: it.id, delta: -q.qty }));
    } };
    return { label: `New part: ${H.fmt(q.qty)}× ${q.name}${q.location ? " in " + q.location : ""}`, icon: "box", run: () => {
      const id = H.newId();
      H.change({ op: "save", item: { id, name: q.name, qty: q.qty, location: q.location, updated: Date.now() } });
      H.undo(`Added ${q.name}`, () => H.change({ op: "remove", id }));
    } };
  });
  H.view({ id: "stock", label: "Stock", icon: "box", order: 2, tab: true, group: "Workbench", blurb: "Parts and supplies", render,
    badge: () => { const n = S.items.filter((it) => H.level(it) === "out").length; const l = S.items.filter((it) => H.level(it) === "low").length; return n ? { text: String(n), cls: "bad" } : l ? { text: String(l), cls: "warn" } : ""; } });
})();

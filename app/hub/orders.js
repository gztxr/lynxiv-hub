// Orders: paste an order confirmation (or a shop's CSV) and the parts go into stock, or onto the
// shopping list as "on the way" with an expected arrival date. Arrived parcels go into stock in one tap.
"use strict";
(() => {
  const H = window.Hub, { el, icon, S, D } = H;
  const P = () => window.HubParse;
  const SHOPS = [["aliexpress", "AliExpress", 14], ["amazon", "Amazon", 2], ["reichelt", "Reichelt", 3], ["berrybase", "BerryBase", 3], ["lcsc", "LCSC", 10], ["jlcpcb", "JLCPCB", 10],
    ["mouser", "Mouser", 3], ["digikey", "DigiKey", 3], ["digi-key", "DigiKey", 3], ["ebay", "eBay", 7], ["conrad", "Conrad", 3], ["botland", "Botland", 4], ["az-delivery", "AZ-Delivery", 3], ["temu", "Temu", 10], ["pimoroni", "Pimoroni", 4]];
  const guessShop = (text) => SHOPS.find(([k]) => String(text).toLowerCase().includes(k)) || null;
  const short = (d) => D.parse(d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  const ordered = () => (S.hub.shopping || []).filter((x) => !x.done && x.ordered);

  // ---------------------------------------------------------------- import an order
  function importSheet(prefill) {
    let text = prefill || "", rows = null, mode = "arrived", shop = "", eta = "";
    H.sheet.open({ eyebrow: "Import an order", title: "Add an order", render: (body) => draw(body) });
    function draw(body) {
      body.replaceChildren();
      if (!rows) {
        body.append(el("p", "lead", "Paste an order confirmation (the email text) or a shop's CSV export. The parts go into your stock, or onto your list as on the way."));
        const ta = H.input({ tag: "textarea", rows: 8, value: text, placeholder: "2 x ESP32 DevKit V1   €9,98\nTP4056 USB-C charger x5  €2,35\n…or paste the whole email" }); ta.classList.add("order-paste");
        const file = el("input"); file.type = "file"; file.accept = ".csv,.txt,.tsv,text/csv,text/plain"; file.hidden = true;
        file.addEventListener("change", async () => { const f = file.files[0]; if (!f) return; if (f.size > 2e6) return H.toast("That file is too large."); ta.value = await f.text(); });
        const acts = el("div", "sheet-acts");
        acts.append(H.button("Read it", "primary", () => {
          text = ta.value; const r = P().orders(text);
          if (!r.length) { ta.classList.add("invalid"); return H.toast("I couldn't find any parts in that. Try one line per part, like “2 x ESP32 board”."); }
          const sh = guessShop(text); shop = sh ? sh[1] : ""; eta = D.addDays(D.today(), sh ? sh[2] : 7);
          rows = r.map((x) => { const m = P().match(x, S.items); return { ...x, target: m ? m.id : "new", use: true }; });
          draw(body);
        }, "check"), H.button("Open a CSV file", "ghost", () => file.click(), "upload"));
        body.append(ta, file, acts);
        return;
      }
      body.append(H.segmented([["arrived", "It arrived"], ["ordered", "Ordered, on the way"]], mode, (v) => { mode = v; draw(body); }));
      if (mode === "ordered") {
        const sh = H.input({ value: shop, placeholder: "e.g. AliExpress", maxLength: 60 }); sh.addEventListener("input", () => (shop = sh.value));
        const et = H.input({ type: "date", value: eta }); et.addEventListener("change", () => (eta = et.value));
        const two = el("div", "two"); two.append(H.field("Shop", sh), H.field("Expected", et)); body.append(two);
      }
      const n = rows.filter((r) => r.use).length;
      body.append(el("p", "muted small", `${H.plural(rows.length, "line")} found. Check the names and counts, and which part each one is.`));
      const ul = el("ul", "order-rows");
      rows.forEach((r) => {
        const li = el("li", "order-row" + (r.use ? "" : " off"));
        const cb = el("button", "check" + (r.use ? " on" : "")); cb.type = "button"; cb.setAttribute("aria-label", "Include " + r.name); if (r.use) cb.append(icon("check"));
        cb.addEventListener("click", () => { r.use = !r.use; draw(body); });
        const main = el("div", "order-main");
        const nm = H.input({ value: r.name, maxLength: 120 }); nm.addEventListener("input", () => (r.name = nm.value));
        const qty = H.input({ inputMode: "decimal", value: H.fmt(r.qty) }); qty.classList.add("order-qty"); qty.addEventListener("input", () => (r.qty = P().num(qty.value) || 0));
        const pr = H.input({ inputMode: "decimal", value: r.price ? H.fmt(r.price) : "", placeholder: "price" }); pr.classList.add("order-qty"); pr.addEventListener("input", () => (r.price = P().num(pr.value) || 0));
        const nums = el("div", "order-nums"); nums.append(el("span", "muted small", "Count"), qty, el("span", "muted small", "Each"), pr);
        const sel = el("select", "inp order-target");
        sel.append(new Option("New part in stock", "new"));
        [...S.items].sort((a, b) => H.byName(a.name, b.name)).forEach((it) => sel.append(new Option(`${it.name} (have ${H.fmt(it.qty)})`, it.id)));
        sel.value = r.target; sel.addEventListener("change", () => (r.target = sel.value));
        main.append(nm, nums, sel);
        li.append(cb, main); ul.append(li);
      });
      body.append(ul);
      const acts = el("div", "sheet-acts");
      acts.append(H.button(mode === "arrived" ? `Add ${H.plural(n, "part")} to stock` : `Add ${H.plural(n, "part")} as on the way`, "primary", () => apply(), mode === "arrived" ? "box" : "cart"),
        H.button("Back", "ghost", () => { rows = null; draw(body); }));
      body.append(acts);
    }
    function apply() {
      const use = rows.filter((r) => r.use && r.name.trim() && r.qty > 0);
      if (!use.length) return H.toast("Nothing selected.");
      const undo = [];
      if (mode === "arrived") {
        use.forEach((r) => {
          const it = S.items.find((x) => x.id === r.target);
          if (it) {
            H.change({ op: "bump", id: it.id, delta: r.qty, why: "bought" }); undo.push(() => H.change({ op: "bump", id: it.id, delta: -r.qty }));
            if (r.price && !it.price) H.change({ op: "save", item: { id: it.id, price: r.price } });
            if (r.code && !it.code) H.change({ op: "save", item: { id: it.id, code: r.code } });
          } else {
            const id = H.newId();
            H.change({ op: "save", item: { id, name: r.name.trim(), qty: r.qty, price: r.price || 0, code: r.code || "", updated: Date.now() } }); undo.push(() => H.change({ op: "remove", id }));
          }
          // it was on the list as on the way: tick that off too
          const o = ordered().find((x) => (it && x.itemId === it.id) || x.name.toLowerCase() === r.name.trim().toLowerCase());
          if (o) { H.save("shopping", { ...o, done: true }); undo.push(() => H.save("shopping", o)); }
        });
        H.sheet.close(); H.undo(`Added ${H.plural(use.length, "part")} to your stock`, () => undo.forEach((f) => f()));
      } else {
        use.forEach((r) => {
          const it = S.items.find((x) => x.id === r.target);
          const x = H.save("shopping", { name: it ? it.name : r.name.trim(), qty: r.qty, price: r.price || 0, ordered: Date.now(), shop: shop.trim(), eta, itemId: it ? it.id : "", code: r.code || "", created: Date.now() });
          undo.push(() => H.del("shopping", x.id));
        });
        H.sheet.close(); H.undo(`${H.plural(use.length, "part")} on the way${eta ? ", expected " + short(eta) : ""}`, () => undo.forEach((f) => f()));
      }
    }
  }

  // ---------------------------------------------------------------- mark what's on the list as ordered
  function markOrdered(rows) {
    const pick = new Set(rows.map((r) => r.key));
    let shop = "", eta = D.addDays(D.today(), 7);
    H.sheet.open({ eyebrow: "Shopping", title: "What did you order?", render(body) {
      const sh = H.input({ placeholder: "e.g. AliExpress", maxLength: 60 });
      const et = H.input({ type: "date", value: eta });
      sh.addEventListener("input", () => { shop = sh.value; const g = guessShop(shop); if (g) { eta = D.addDays(D.today(), g[2]); et.value = eta; } });
      et.addEventListener("change", () => (eta = et.value));
      const two = el("div", "two"); two.append(H.field("Shop", sh), H.field("Expected", et)); body.append(two);
      const ul = el("ul", "label-pick");
      rows.forEach((r) => {
        const li = el("li"); const b = el("button", "check" + (pick.has(r.key) ? " on" : "")); b.type = "button"; if (pick.has(r.key)) b.append(icon("check"));
        const tx = el("span", "r-tx"); tx.append(el("strong", null, `${H.fmt(r.qty)}× ${r.name}`), el("small", null, r.why || ""));
        li.append(b, tx); li.addEventListener("click", () => { pick.has(r.key) ? pick.delete(r.key) : pick.add(r.key); b.classList.toggle("on"); b.replaceChildren(...(pick.has(r.key) ? [icon("check")] : [])); });
        ul.append(li);
      });
      body.append(ul);
      const acts = el("div", "sheet-acts");
      acts.append(H.button("Mark as ordered", "primary", () => {
        const chosen = rows.filter((r) => pick.has(r.key)); if (!chosen.length) return H.toast("Pick at least one.");
        const undo = [];
        chosen.forEach((r) => {
          if (r.kind === "own") { H.save("shopping", { ...r.x, ordered: Date.now(), shop: shop.trim(), eta }); undo.push(() => H.save("shopping", r.x)); }
          else { const x = H.save("shopping", { name: r.name, qty: r.qty, price: r.price || 0, link: r.link || "", ordered: Date.now(), shop: shop.trim(), eta, itemId: r.it ? r.it.id : "", created: Date.now() }); undo.push(() => H.del("shopping", x.id)); }
        });
        H.sheet.close(); H.undo(`${H.plural(chosen.length, "thing")} on the way`, () => undo.forEach((f) => f()));
      }, "check"));
      body.append(acts);
    } });
  }

  // ---------------------------------------------------------------- arrived
  function arrived(list) {
    const undo = [], unknown = [];
    list.forEach((x) => {
      const it = S.items.find((i) => i.id === x.itemId) || S.items.find((i) => i.name.toLowerCase() === x.name.toLowerCase()) || (x.code && S.items.find((i) => i.code === x.code));
      H.save("shopping", { ...x, done: true }); undo.push(() => H.save("shopping", x));
      if (it) { H.change({ op: "bump", id: it.id, delta: x.qty, why: "bought" }); undo.push(() => H.change({ op: "bump", id: it.id, delta: -x.qty })); if (x.price && !it.price) H.change({ op: "save", item: { id: it.id, price: x.price } }); }
      else unknown.push(x);
    });
    if (unknown.length === 1 && list.length === 1) {
      const x = unknown[0];
      H.Stock.edit(null, { name: x.name, qty: x.qty, code: x.code }); H.toast("Add it to your stock. Projects waiting for it update by themselves.");
      return;
    }
    unknown.forEach((x) => { const id = H.newId(); H.change({ op: "save", item: { id, name: x.name, qty: x.qty, price: x.price || 0, code: x.code || "", updated: Date.now() } }); undo.push(() => H.change({ op: "remove", id })); });
    H.undo(list.length === 1 ? `${list[0].name} is in your stock` : `${H.plural(list.length, "thing")} added to your stock`, () => undo.forEach((f) => f()));
  }

  // when a part (by name, or a stock item) is expected to arrive
  function etaFor(label, itemNames) {
    const l = String(label).toLowerCase(), names = (itemNames || []).map((n) => n.toLowerCase());
    const hits = ordered().filter((x) => {
      const n = x.name.toLowerCase(); const it = x.itemId && S.items.find((i) => i.id === x.itemId);
      return n === l || n.includes(l) || l.includes(n) || names.includes(n) || (it && (names.includes(it.name.toLowerCase()) || it.name.toLowerCase().includes(l)));
    });
    if (!hits.length) return null;
    const dates = hits.map((x) => x.eta).filter(Boolean).sort();
    return { eta: dates[dates.length - 1] || "", shop: hits[0].shop };
  }
  const etaText = (e) => !e ? "" : !e.eta ? "on the way" : e.eta < D.today() ? `was due ${short(e.eta)}` : e.eta === D.today() ? "arriving today" : `arriving ~${short(e.eta)}`;

  H.Orders = { importSheet, markOrdered, arrived, ordered, etaFor, etaText, short };
})();

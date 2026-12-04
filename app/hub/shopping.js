// Shopping: what to buy, worked out from low stock and the parts your projects are missing,
// plus anything you add yourself. Shows a total when you've given parts a price.
"use strict";
(() => {
  const H = window.Hub, { el, icon, S, D } = H;

  // stock that's low or out: buy enough to get back to twice the warning level (or 1 if there's none)
  function restock() {
    return S.items.filter((it) => H.level(it) !== "ok").map((it) => {
      const target = it.min > 0 ? it.min * 2 : 1;
      const qty = Math.max(1, Math.ceil(target - it.qty));
      return { kind: "stock", key: "s:" + it.id, it, name: it.name, qty, unit: it.unit, price: it.price || 0, link: it.shop || "", why: it.qty <= 0 ? "out of stock" : `only ${H.fmt(it.qty)} left`, projects: [] };
    }).sort((a, b) => a.it.qty - b.it.qty || H.byName(a.name, b.name));
  }
  // parts that unfinished projects are waiting for. If you already have some of that part (just not enough),
  // it's added to that stock item's row instead of listed twice.
  // remembered until stock, builds or the shopping list change (badges ask for it on every redraw)
  let memoKey = null, memoVal = null;
  function lists() {
    const key = JSON.stringify([S.items.map((i) => [i.id, i.qty, i.min, i.price, i.name]), S.builds.builds?.length, S.builds, H.Orders.ordered().map((x) => [x.id, x.name, x.itemId])]);
    if (key === memoKey) return memoVal;
    memoKey = key; memoVal = listsNow(); return memoVal;
  }
  function listsNow() {
    const low = restock(), parts = new Map();
    (S.builds.builds || []).filter((b) => b.status !== "done").forEach((b) => (b.parts || []).filter((p) => !p.ok).forEach((p) => {
      const need = Math.max(1, (p.n || 1) - (p.have || 0));
      const it = (p.items || []).map((n) => S.items.find((x) => x.name === n)).find(Boolean) || S.items.find((x) => x.name.toLowerCase() === p.label.toLowerCase());
      if (it) {
        let r = low.find((x) => x.it.id === it.id);
        if (!r) { r = { kind: "stock", key: "s:" + it.id, it, name: it.name, qty: 0, unit: it.unit, price: it.price || 0, link: it.shop || "", why: "", projects: [] }; low.push(r); }
        if (!r.projects.includes(b.name)) { r.projects.push(b.name); r.qty += need; }
        return;
      }
      const k = p.label.toLowerCase();
      const cur = parts.get(k) || { kind: "part", key: "p:" + k, name: p.label, qty: 0, price: 0, link: "", projects: [] };
      cur.qty = Math.max(cur.qty, need); cur.projects.push(b.name); parts.set(k, cur);
    }));
    low.forEach((r) => { if (r.projects.length) r.why = [r.why, "for " + r.projects.join(", ")].filter(Boolean).join(" · "); });
    // already ordered: it's in "On the way" instead
    const onWay = H.Orders.ordered();
    const coveredItem = (it) => onWay.some((x) => x.itemId === it.id || x.name.toLowerCase() === it.name.toLowerCase());
    return { parts: [...parts.values()].filter((x) => !H.Orders.etaFor(x.name)).map((x) => ({ ...x, why: "for " + x.projects.join(", ") })), low: low.filter((r) => !coveredItem(r.it)) };
  }
  const forProjects = () => lists().parts;
  const own = () => (S.hub.shopping || []).filter((x) => !x.done && !x.ordered).map((x) => ({ kind: "own", key: "o:" + x.id, x, name: x.name, qty: x.qty, price: x.price, link: x.link, why: "added by you" }));
  function all() { const l = lists(); return [...l.parts, ...l.low, ...own()]; }

  function render(root) {
    const { parts, low } = lists(), mine = own(), list = [...parts, ...low, ...mine];
    const priced = list.filter((r) => r.price > 0), total = priced.reduce((t, r) => t + r.price * r.qty, 0);
    const sub = list.length ? [H.plural(list.length, "thing") + " to buy"] : ["Nothing to buy right now"];
    if (priced.length) sub.push(" · about ", el("strong", "good", H.money(total)));
    if (list.length && priced.length < list.length) sub.push(el("span", "muted", ` (${list.length - priced.length} without a price)`));
    H.header(root, { eyebrow: "Shopping", title: "What to buy", sub,
      actions: [list.length ? H.button("Copy list", "ghost", () => share(list), "copy") : null, H.button("Import order", "ghost", () => H.Orders.importSheet(), "upload"),
        list.length ? H.button("I ordered…", "ghost", () => H.Orders.markOrdered(list), "check") : null, H.button("Add", "primary", () => edit(null), "plus")] });

    const way = H.Orders.ordered().sort((a, b) => (a.eta || "9").localeCompare(b.eta || "9"));
    if (way.length) {
      const s = H.section(root, "On the way", H.button(way.length > 1 ? "All arrived" : "Arrived", "ghost small", () => H.Orders.arrived(way), "box"));
      const ul = el("ul", "card shop-list onway");
      way.forEach((x) => {
        const li = el("li", "shop-row" + (x.eta && x.eta < D.today() ? " late" : ""));
        const tx = el("span", "shop-tx"); tx.append(el("strong", null, x.name), el("small", null, [x.shop, H.Orders.etaText({ eta: x.eta })].filter(Boolean).join(" · ")));
        const right = el("span", "shop-right"); right.append(el("b", null, `${H.fmt(x.qty)}×`)); if (x.price > 0) right.append(el("small", null, H.money(x.price * x.qty)));
        const ab = H.button("Arrived", "ghost small", (e) => { e.stopPropagation(); H.Orders.arrived([x]); }, "box");
        li.append(el("span", "truck"), tx, right, ab);
        li.firstChild.append(icon("cart"));
        li.addEventListener("click", () => edit(x));
        H.swipe(li, { right: { label: "Arrived", icon: "box", cls: "ok", fn: () => H.Orders.arrived([x]) } });
        ul.append(li);
      });
      s.append(ul);
    }
    if (!list.length && !way.length) {
      H.empty(root, "All set", "Things show up here by themselves when stock runs low or a project is missing a part. You can also add anything yourself.");
    }
    if (parts.length) section(root, "For your projects", parts, "Parts your unfinished projects are waiting for.");
    if (low.length) section(root, "Restock", low, "Low or out, or not enough for a project. Enough to get back to twice your warning level.");
    if (mine.length) section(root, "Added by you", mine);
    H.Analytics.recommendCard(root);
    H.Analytics.unlockCard(root, 5);
    const done = (S.hub.shopping || []).filter((x) => x.done);
    if (done.length) {
      const s = H.section(root, "Bought", H.button("Clear", "ghost small", () => { done.forEach((x) => H.del("shopping", x.id)); H.undo(`Cleared ${H.plural(done.length, "thing")}`, () => done.forEach((x) => H.save("shopping", x))); }));
      const ul = el("ul", "card shop-list dim");
      done.forEach((x) => { const li = el("li", "shop-row done"); li.append(el("span", "shop-tx", x.name)); ul.append(li); });
      s.append(ul);
    }
  }
  function section(root, title, rows, hint) {
    const s = H.section(root, title, el("span", "count", String(rows.length)));
    if (hint) s.append(el("p", "muted small sec-hint", hint));
    const ul = el("ul", "card shop-list");
    rows.forEach((r) => ul.append(row(r)));
    s.append(ul);
  }
  function row(r) {
    const li = el("li", "shop-row");
    const cb = el("button", "check"); cb.type = "button"; cb.setAttribute("aria-label", "Got " + r.name); cb.title = "Got it";
    cb.addEventListener("click", (e) => { e.stopPropagation(); got(r); });
    const tx = el("span", "shop-tx");
    const nm = el("strong"); nm.append(r.name);
    tx.append(nm, el("small", null, r.why));
    const right = el("span", "shop-right");
    right.append(el("b", null, `${H.fmt(r.qty)}${r.unit ? " " + r.unit : "×"}`));
    if (r.price > 0) right.append(el("small", null, H.money(r.price * r.qty)));
    li.append(cb, tx, right);
    if (r.link) { const a = el("a", "btn icon ghost small"); a.href = r.link; a.target = "_blank"; a.rel = "noopener noreferrer"; a.title = "Open shop"; a.append(icon("ext")); a.addEventListener("click", (e) => e.stopPropagation()); li.append(a); }
    else { const a = el("a", "btn icon ghost small"); a.href = "https://www.google.com/search?tbm=shop&q=" + encodeURIComponent(r.name); a.target = "_blank"; a.rel = "noopener noreferrer"; a.title = "Search shops"; a.append(icon("search")); a.addEventListener("click", (e) => e.stopPropagation()); li.append(a); }
    li.addEventListener("click", () => (r.kind === "stock" ? H.Stock.edit(r.it) : r.kind === "own" ? edit(r.x) : got(r)));
    // phone: swipe right = got it, swipe left = remove (only things you added yourself)
    H.swipe(li, { right: { label: "Got it", icon: "check", cls: "ok", fn: () => got(r) },
      left: r.kind !== "own" ? { label: "Ordered", icon: "check", cls: "warn", fn: () => H.Orders.markOrdered([r]) } : r.kind === "own" ? { label: "Remove", icon: "trash", cls: "bad", fn: () => { H.del("shopping", r.x.id); H.undo("Removed " + r.name, () => H.save("shopping", r.x)); } } : null });
    return li;
  }

  // ticked off: put it into stock
  function got(r) {
    if (r.kind === "own") {
      H.save("shopping", { ...r.x, done: true });
      const match = S.items.find((i) => i.name.toLowerCase() === r.name.toLowerCase());
      // a thing you already track: add it straight to stock; otherwise offer to make it a part
      if (match) { H.change({ op: "bump", id: match.id, delta: r.qty, why: "bought" }); H.undo(`Got ${r.name}: ${match.name} now ${H.fmt(match.qty)}`, () => { H.save("shopping", { ...r.x, done: false }); H.change({ op: "bump", id: match.id, delta: -r.qty }); }); }
      else H.toast("Ticked off " + r.name, "Add to stock", () => H.Stock.edit(null, { name: r.name, qty: r.qty }));
      return;
    }
    if (r.kind === "part") { H.Stock.edit(null, { name: r.name, qty: r.qty }); H.toast("Add it to your stock. Projects waiting for it update by themselves."); return; }
    H.sheet.open({ eyebrow: "Bought", title: r.name, render(body) {
      const n = H.input({ inputMode: "decimal", value: String(r.qty) }); n.setAttribute("autofocus", "");
      body.append(H.field(`How many did you get? (you have ${H.fmt(r.it.qty)})`, n));
      const acts = el("div", "sheet-acts");
      acts.append(H.button("Add to stock", "primary", () => {
        const v = Number(String(n.value).replace(",", ".")); if (!(v > 0)) { n.classList.add("invalid"); return; }
        const before = r.it.qty;
        H.change({ op: "bump", id: r.it.id, delta: v, why: "bought" }); H.sheet.close();
        H.undo(`${r.name}: ${H.fmt(before)} → ${H.fmt(before + v)}`, () => H.change({ op: "bump", id: r.it.id, delta: -v }));
      }, "check"));
      body.append(acts);
    } });
  }

  function edit(x) {
    const isNew = !x; x = x ? { ...x } : { name: "", qty: 1, price: 0, link: "", done: false, created: Date.now() };
    H.sheet.open({ eyebrow: "Shopping", title: isNew ? "Add to the list" : x.name, render(body) {
      const name = H.input({ value: x.name, placeholder: "e.g. 10k resistors", maxLength: 120 }); name.setAttribute("autofocus", "");
      const qty = H.input({ inputMode: "decimal", value: H.fmt(x.qty) });
      const price = H.input({ inputMode: "decimal", value: x.price ? H.fmt(x.price) : "", placeholder: "0.00" });
      const link = H.input({ type: "url", value: x.link, placeholder: "https://…" });
      const two = el("div", "two"); two.append(H.field("How many", qty), H.field("Price each (" + (S.hub.settings?.currency || "€") + ")", price));
      body.append(H.field("What", name), two, H.field("Shop link (optional)", link));
      let isOrdered = !!x.ordered;
      const oshop = H.input({ value: x.shop || "", placeholder: "e.g. AliExpress", maxLength: 60 });
      const oeta = H.input({ type: "date", value: x.eta || D.addDays(D.today(), 7) });
      const otwo = el("div", "two"); otwo.append(H.field("Shop", oshop), H.field("Expected", oeta)); otwo.hidden = !isOrdered;
      body.append(H.segmented([[false, "To buy"], [true, "Ordered"]], isOrdered, (v) => { isOrdered = v; otwo.hidden = !v; }), otwo);
      const acts = el("div", "sheet-acts");
      acts.append(H.button(isNew ? "Add" : "Save", "primary", () => {
        if (!name.value.trim()) { name.classList.add("invalid"); return name.focus(); }
        if (link.value.trim() && !/^https?:\/\/\S+$/i.test(link.value.trim())) { link.classList.add("invalid"); return; }
        H.save("shopping", { ...x, name: name.value.trim(), qty: Number(String(qty.value).replace(",", ".")) || 1, price: Number(String(price.value).replace(",", ".")) || 0, link: link.value.trim(),
          ordered: isOrdered ? x.ordered || Date.now() : null, shop: isOrdered ? oshop.value.trim() : x.shop || "", eta: isOrdered ? oeta.value : "" });
        H.sheet.close(); H.toast(isNew ? "Added to your list" : "Saved");
      }, "check"));
      if (!isNew) acts.append(H.dangerButton("Remove", () => { const copy = { ...x }; H.del("shopping", x.id); H.sheet.close(); H.undo("Removed " + copy.name, () => H.save("shopping", copy)); }));
      body.append(acts);
    } });
  }

  async function share(list) {
    const lines = list.map((r) => `- ${H.fmt(r.qty)}${r.unit ? " " + r.unit : "×"} ${r.name}${r.price ? " (" + H.money(r.price * r.qty) + ")" : ""}${r.link ? "  " + r.link : ""}`);
    const text = "Shopping list\n" + lines.join("\n");
    if (!H.desktop && navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === "AbortError") return; } }
    try { await navigator.clipboard.writeText(text); H.toast("List copied"); } catch { H.toast("Couldn't copy the list"); }
  }

  H.Shopping = { all, edit };
  H.view({ id: "shopping", label: "Shopping", icon: "cart", order: 3, tab: true, group: "Workbench", blurb: "Parts to buy, with prices", render,
    badge: () => { const n = all().length; return n ? { text: String(n), cls: forProjects().length ? "hot" : "" } : ""; } });
})();

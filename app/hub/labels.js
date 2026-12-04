// QR labels: print stickers for parts or for places (drawers, boxes, bins). Scanning one with the
// phone camera opens that part, or the list of what's in that place.
"use strict";
(() => {
  const H = window.Hub, { el, icon, S } = H;
  let kind = "places";
  const picked = { parts: new Set(), places: new Set() };

  const places = () => [...new Set(S.items.map((i) => i.location).filter(Boolean))].sort(H.byName);
  const entries = () => kind === "parts"
    ? [...S.items].sort((a, b) => H.byName(a.name, b.name)).map((it) => ({ key: it.id, title: it.name, sub: [it.location, it.category].filter(Boolean).join(" · "), hash: "item/" + it.id }))
    : places().map((p) => ({ key: p, title: p, sub: H.plural(S.items.filter((i) => i.location === p).length, "part"), hash: "loc/" + encodeURIComponent(p) }));

  function open() {
    H.sheet.open({ eyebrow: "Labels", title: "Print QR labels", live: false, render: fill });
  }
  function fill(body) {
    body.replaceChildren();
    body.append(el("p", "lead", "Stick them on drawers or bags. Scan one with your phone camera to jump straight to it."));
    body.append(H.segmented([["places", "Places"], ["parts", "Parts"]], kind, (v) => { kind = v; fill(body); }));
    const list = entries(), sel = picked[kind];
    if (!list.length) { body.append(el("p", "muted", kind === "places" ? "None of your parts has a place yet. Add a location to a part first, e.g. “Drawer 2”." : "No parts yet.")); return; }
    const top = el("div", "label-top");
    const allOn = list.every((e) => sel.has(e.key));
    top.append(el("span", "muted small", `${sel.size} of ${list.length} selected`), H.button(allOn ? "Select none" : "Select all", "ghost small", () => { if (allOn) sel.clear(); else list.forEach((e) => sel.add(e.key)); fill(body); }));
    body.append(top);
    const ul = el("ul", "label-pick");
    list.forEach((e) => {
      const li = el("li"); const b = el("button", "check" + (sel.has(e.key) ? " on" : "")); b.type = "button"; if (sel.has(e.key)) b.append(icon("check"));
      const tx = el("span", "r-tx"); tx.append(el("strong", null, e.title)); if (e.sub) tx.append(el("small", null, e.sub));
      li.append(b, tx);
      li.addEventListener("click", () => { sel.has(e.key) ? sel.delete(e.key) : sel.add(e.key); fill(body); });
      ul.append(li);
    });
    body.append(ul);
    const acts = el("div", "sheet-acts");
    const chosen = list.filter((e) => sel.has(e.key));
    const go = H.button(chosen.length ? `Print ${H.plural(chosen.length, "label")}` : "Pick some labels", "primary", () => print(chosen), "print");
    if (!chosen.length) go.disabled = true;
    acts.append(go);
    body.append(acts);
    body.append(el("p", "muted small", "Sheet layout: 3 × 7 labels of 63.5 × 38.1 mm on A4 (e.g. Avery L7160). Plain paper and scissors work too. The QR codes open the hub on any phone that can reach your server (for example over Tailscale)."));
  }

  async function print(list) {
    let base;
    try { base = (await H.call("GET", "api/link")).base; } catch { return H.toast("Your laptop needs to be reachable to make labels."); }
    document.getElementById("printArea")?.remove();
    const area = el("div"); area.id = "printArea";
    const loads = [];
    list.forEach((e) => {
      const l = el("div", "plabel");
      const img = new Image(); img.alt = ""; img.src = "api/qr?text=" + encodeURIComponent(base + "#" + e.hash);
      loads.push(new Promise((r) => { img.onload = img.onerror = r; }));
      const tx = el("div", "plabel-tx"); tx.append(el("strong", null, e.title)); if (e.sub) tx.append(el("span", null, e.sub));
      l.append(img, tx); area.append(l);
    });
    document.body.append(area);
    await Promise.all(loads);
    H.sheet.close();
    setTimeout(() => { window.print(); setTimeout(() => area.remove(), 1000); }, 100);
  }

  H.Labels = { open };
})();

// The parts database in the app: name suggestions while adding a part, LCSC part numbers and bag labels,
// pin lists. The database lives on the server (28 000 parts); this asks it, so it needs the hub reachable.
"use strict";
(() => {
  const H = window.Hub, { el, icon, S } = H;
  const cache = new Map();
  async function search(q, limit = 8) {
    q = String(q || "").trim(); if (q.length < 2 || !S.online) return [];
    const key = q.toLowerCase() + "|" + limit;
    if (cache.has(key)) return cache.get(key);
    try { const r = await H.call("GET", `api/parts?q=${encodeURIComponent(q)}&limit=${limit}`); cache.set(key, r); if (cache.size > 200) cache.delete(cache.keys().next().value); return r; }
    catch { return []; }
  }
  async function lookup(code) { if (!S.online) return null; try { return await H.call("GET", "api/parts/lookup?code=" + encodeURIComponent(code)); } catch { return null; } }
  // LCSC bag labels: {pbn:…,on:…,pc:C8734,pm:STM32F103C8T6,qty:10,…}
  function lcscLabel(text) {
    const t = String(text || "");
    const pc = t.match(/(?:^|[{,\s])pc:\s*(C\d{2,})/i); if (!pc) return /^C\d{3,9}$/i.test(t.trim()) ? { code: t.trim().toUpperCase(), qty: 0, mpn: "" } : null;
    const qty = t.match(/(?:^|[{,\s])qty:\s*(\d+)/i), pm = t.match(/(?:^|[{,\s])pm:\s*([^,}]+)/i);
    return { code: pc[1].toUpperCase(), qty: qty ? Number(qty[1]) : 0, mpn: pm ? pm[1].trim() : "" };
  }
  const kindLabel = (k) => (S.lib.types || []).find((t) => t.type === k)?.label || "";
  const srcLabel = { common: "Hobby module", fritzing: "Fritzing", lcsc: "LCSC" };

  // suggestions under a text field; onPick(part)
  function attach(input, onPick) {
    const box = el("ul", "pdb-sug"); box.hidden = true; box.setAttribute("role", "listbox");
    let t = 0, seq = 0, list = [], sel = -1;
    const close = () => { box.hidden = true; sel = -1; };
    const draw = () => {
      box.replaceChildren();
      if (!list.length) return close();
      list.forEach((p, i) => {
        const li = el("li", "pdb-row" + (i === sel ? " on" : "")); li.setAttribute("role", "option");
        const tx = el("span", "r-tx");
        tx.append(el("strong", null, p.name));
        const sub = [srcLabel[p.source], p.code, p.maker, kindLabel(p.kind), p.pins.length ? `${p.pins.length} pins` : ""].filter(Boolean).join(" · ");
        tx.append(el("small", null, sub)); if (p.desc && p.source !== "common") tx.append(el("small", "pdb-desc", p.desc));
        li.append(tx);
        li.addEventListener("mousedown", (e) => { e.preventDefault(); pick(i); });
        box.append(li);
      });
      box.hidden = false;
    };
    const pick = (i) => { const p = list[i]; if (!p) return; close(); onPick(p); };
    input.addEventListener("input", () => {
      clearTimeout(t); const q = input.value, my = ++seq;
      if (q.trim().length < 2) { list = []; return close(); }
      t = setTimeout(async () => { const r = await search(q); if (my !== seq || document.activeElement !== input) return; list = r; sel = -1; draw(); }, 160);
    });
    input.addEventListener("keydown", (e) => {
      if (box.hidden) return;
      if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(list.length - 1, sel + 1); draw(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(-1, sel - 1); draw(); }
      else if (e.key === "Enter" && sel >= 0) { e.preventDefault(); pick(sel); }
      else if (e.key === "Escape") { e.stopPropagation(); close(); }
    });
    input.addEventListener("blur", () => setTimeout(close, 120));
    input.setAttribute("autocomplete", "off");
    return box;
  }

  // pins as small chips
  function pinChips(pins) {
    const w = el("div", "pin-chips"); pins.forEach((p) => w.append(el("span", null, p))); return w;
  }

  // a scanned LCSC code or bag label: add the part (or add to the one you have)
  async function fromScan(text) {
    const l = lcscLabel(text); if (!l) return false;
    const have = S.items.find((i) => i.code && i.code.toUpperCase() === l.code);
    if (have) {
      if (l.qty) { H.change({ op: "bump", id: have.id, delta: l.qty, why: "bought" }); H.undo(`${have.name}: +${l.qty} from the bag label`, () => H.change({ op: "bump", id: have.id, delta: -l.qty })); }
      else H.Stock.openItem(have.id);
      return true;
    }
    const p = await lookup(l.code);
    H.Stock.edit(null, { code: l.code, qty: l.qty || 1, name: p ? p.name : l.mpn || "", dbPart: p || null });
    if (p) H.toast(`${p.name} found in the parts database`);
    return true;
  }

  H.PartsDb = { search, lookup, attach, pinChips, lcscLabel, fromScan, kindLabel };
})();

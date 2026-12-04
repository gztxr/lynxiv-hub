// Project ideas: matches the project library (projects.csv + part-types.csv) against your stock.
// Shared by the desktop app and the phone app.
"use strict";
(function (root) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  function termRe(t) { return new RegExp("(?:^|[^a-z0-9])" + esc(t.toLowerCase()) + "(?:s|es)?(?=$|[^a-z0-9])"); }

  // types: [{type, label, matches}] -> map of id -> {label, res:[RegExp]}
  function compileTypes(types) {
    const m = new Map();
    for (const t of types || []) {
      const id = String(t.type || "").trim().toLowerCase(); if (!id) continue;
      const terms = String(t.matches || "").split("|").map((x) => x.trim()).filter(Boolean);
      m.set(id, { label: String(t.label || id).trim(), res: terms.map(termRe) });
    }
    return m;
  }
  // "2x mcu" -> {n:2, key:"mcu"}
  function parseReq(s) {
    s = String(s).trim(); let n = 1;
    const m = s.match(/^(\d+)\s*x\s+(.+)$/i); if (m) { n = Number(m[1]); s = m[2]; }
    return { n, key: s.toLowerCase() };
  }
  const list = (s) => String(s || "").split(";").map((x) => x.trim()).filter(Boolean).map(parseReq);

  // the app asks for the same match many times per screen (tiles, badges, lists): remember the last few
  const memo = [];
  let typesRef = null, typesMap = null;
  const stamp = (items) => items.map((it) => it.id + ":" + it.qty + ":" + it.name + ":" + (it.note || "")).join("|");
  function match(projects, types, items) {
    const key = stamp(items || []);
    const hit = memo.find((m) => m.p === projects && m.t === types && m.k === key);
    if (hit) return hit.r;
    const r = matchNow(projects, types, items || []);
    memo.unshift({ p: projects, t: types, k: key, r }); memo.length = Math.min(memo.length, 4);
    return r;
  }
  function matchNow(projects, types, items) {
    if (types !== typesRef) { typesRef = types; typesMap = compileTypes(types); }
    const T = typesMap;
    const stock = items.filter((it) => it.qty > 0).map((it) => ({ it, hay: (it.name + " " + (it.note || "")).toLowerCase() }));
    const resolve = (r) => {
      const t = T.get(r.key);
      const res = t ? t.res : [termRe(r.key)];
      const hits = stock.filter((s) => res.some((re) => re.test(s.hay)));
      const have = hits.reduce((a, s) => a + s.it.qty, 0);
      return { key: r.key, label: t ? t.label : r.key, n: r.n, have, ok: have >= r.n, items: hits.map((s) => s.it.name), hits: hits.map((s) => ({ id: s.it.id, name: s.it.name, qty: s.it.qty })) };
    };
    return projects.filter((p) => p.name).map((p) => {
      const needs = list(p.needs).map(resolve);
      const optional = list(p.optional).map(resolve);
      const missing = needs.filter((x) => !x.ok).length;
      const used = needs.filter((x) => x.ok).length + optional.filter((x) => x.ok).length;
      return { ...p, needs, optional, missing, used };
    }).sort((a, b) => a.missing - b.missing || b.used - a.used || a.name.localeCompare(b.name));
  }

  const SITES = [
    ["Hackster", (q) => "https://www.hackster.io/search?q=" + encodeURIComponent(q)],
    ["Instructables", (q) => "https://www.instructables.com/search/?q=" + encodeURIComponent(q)],
    ["YouTube", (q) => "https://www.youtube.com/results?search_query=" + encodeURIComponent(q)],
    ["GitHub", (q) => "https://github.com/search?type=repositories&q=" + encodeURIComponent(q)],
  ];
  function links(q) { return SITES.map(([label, f]) => ({ label, url: f(q) })); }
  // search phrase for a project: its name plus the boards it uses, e.g. "Pomodoro focus timer ESP32"
  function projectQuery(p) {
    const board = p.needs.find((x) => /board|esp32|arduino|pico/i.test(x.label));
    const extra = board && board.items[0] ? " " + board.items[0].replace(/\(.*?\)/g, "").trim() : "";
    return (p.name.replace(/\(.*?\)/g, "").trim() + extra).replace(/\s+/g, " ");
  }
  // short search name for one of your items, e.g. "TP4056 (03962A)" -> "TP4056"
  function partQuery(name) { return String(name).replace(/\(.*?\)/g, "").replace(/\b\d+x\b/gi, "").replace(/\s+/g, " ").trim(); }

  // which part types one of your items counts as (empty = no project idea can use it yet)
  function typesOf(item, types) {
    const hay = (item.name + " " + (item.note || "")).toLowerCase();
    return [...compileTypes(types)].filter(([, t]) => t.res.some((re) => re.test(hay))).map(([id, t]) => ({ id, label: t.label }));
  }
  // ids used in projects.csv "needs"/"optional" that aren't defined in part-types.csv still work (they match by word)
  function slug(s) { return String(s).toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40); }

  // "buy this to unlock": for each part you're missing, how many ideas it would make buildable
  // (ideas missing only that part) and how many it brings one part closer. matched = match(...)
  let unlockRef = null, unlockRes = null;
  function unlocks(matched) {
    if (matched === unlockRef) return unlockRes;
    unlockRef = matched; unlockRes = unlocksNow(matched); return unlockRes;
  }
  function unlocksNow(matched) {
    const m = new Map();
    for (const p of matched) {
      if (!p.missing || p.missing > 2) continue;
      for (const n of p.needs.filter((x) => !x.ok)) {
        const k = n.label.toLowerCase();
        const e = m.get(k) || { key: n.key, label: n.label, ready: [], closer: [], short: 0 };
        if (p.missing === 1) { e.ready.push(p.name); e.short = Math.max(e.short, n.n - n.have); } else e.closer.push(p.name);
        m.set(k, e);
      }
    }
    return [...m.values()].filter((e) => e.ready.length).sort((a, b) => b.ready.length - a.ready.length || b.closer.length - a.closer.length || a.label.localeCompare(b.label));
  }

  // The best parts to buy for a budget. Each step picks the purchase (one part, or the 2-3 parts one idea is
  // missing) that makes the most ideas buildable per euro, until the budget is used up.
  // Prices come from part-types.csv ("price": a typical price for one module, or a pack of small parts).
  let recMemo = null;
  function recommend(matched, types, budget = 25) {
    if (recMemo && recMemo.m === matched && recMemo.t === types && recMemo.b === budget) return recMemo.r;
    const r = recommendNow(matched, types, budget); recMemo = { m: matched, t: types, b: budget, r }; return r;
  }
  function recommendNow(matched, types, budget) {
    const price = new Map((types || []).map((t) => [String(t.type || "").trim().toLowerCase(), Number(t.price) || 0]));
    const cost = (k, qty) => { const p = price.get(k) || 3; return p >= 2 ? p * qty : p; };
    const open = matched.filter((p) => p.missing && p.missing <= 3).map((p) => ({ name: p.name, miss: new Map(p.needs.filter((n) => !n.ok).map((n) => [n.key, { label: n.label, qty: Math.max(1, n.n - n.have) }])) }));
    const chosen = new Map(), done = new Set(); let spent = 0; // chosen: key -> {label, qty}
    const byKey = new Map(); open.forEach((o) => o.miss.forEach((_, k) => { if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(o); }));
    const has = (k, qty, extra) => (chosen.get(k)?.qty || 0) + (extra?.get(k) || 0) >= qty;
    const complete = (o, extra) => [...o.miss].every(([k, v]) => has(k, v.qty, extra));
    for (let round = 0; round < 40; round++) {
      let best = null;
      for (const o of open) {
        if (done.has(o.name)) continue;
        // what this idea still needs on top of what's already picked
        const bundle = new Map(), extra = new Map();
        for (const [k, v] of o.miss) { const more = v.qty - (chosen.get(k)?.qty || 0); if (more > 0) { bundle.set(k, { label: v.label, qty: more }); extra.set(k, more); } }
        const c = [...bundle].reduce((a, [k, v]) => a + cost(k, v.qty), 0);
        if (!bundle.size || spent + c > budget) continue;
        // only ideas that need one of these parts can be completed by buying them
        const near = new Set(); bundle.forEach((_, k) => byKey.get(k).forEach((x) => near.add(x)));
        let gain = 0; near.forEach((x) => { if (!done.has(x.name) && complete(x, extra)) gain++; });
        const score = gain / Math.max(c, 0.5);
        if (!best || score > best.score || (score === best.score && gain > best.gain)) best = { bundle, c, gain, score };
      }
      if (!best) break;
      for (const [k, v] of best.bundle) { const cur = chosen.get(k); chosen.set(k, { label: v.label, qty: (cur?.qty || 0) + v.qty }); }
      spent += best.c;
      open.forEach((o) => { if (!done.has(o.name) && complete(o)) done.add(o.name); });
    }
    const parts = [...chosen].map(([k, v]) => ({ key: k, label: v.label, qty: v.qty, price: cost(k, v.qty), known: price.get(k) > 0, ideas: open.filter((o) => done.has(o.name) && o.miss.has(k)).map((o) => o.name) }));
    return { parts, total: Math.round(spent * 100) / 100, ideas: [...done] };
  }
  const priceOf = (types, key) => { const t = (types || []).find((x) => String(x.type).trim().toLowerCase() === key); return t ? Number(t.price) || 0 : 0; };

  root.StockIdeas = { unlocks, recommend, priceOf, match, links, projectQuery, partQuery, typesOf, compileTypes, slug };
})(typeof window !== "undefined" ? window : globalThis);

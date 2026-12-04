// The parts database (library/parts-db.json.gz, built by scripts/build-parts-db.py):
// common hobby modules, Fritzing boards and modules with pin names, and a selection of in-stock
// LCSC/JLCPCB components. Loaded on first use; searching 28 000 parts takes a few milliseconds.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

module.exports = function partsDb(file = path.join(__dirname, "..", "library", "parts-db.json.gz")) {
  let parts = null, hay = null;
  const ref = (p) => (p.c ? "lcsc:" + p.c : p.src + ":" + p.n.toLowerCase());
  function load() {
    if (parts) return true;
    try {
      const d = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString("utf8"));
      parts = d.parts.map((p) => ({ ...p, ref: ref(p) }));
      hay = parts.map((p) => [p.n, p.c || "", p.m || "", p.d || "", (p.t || []).join(" "), p.f || "", p.cat || ""].join(" ").toLowerCase());
      return true;
    } catch (e) { console.error("parts database:", e.message); parts = []; hay = []; return false; }
  }
  const SRC = { common: 0, fritzing: 1, lcsc: 6 }; // hobby modules first
  const out = (p) => ({ ref: p.ref, name: p.n, kind: p.k || "", desc: p.d || "", code: p.c || "", maker: p.m || "", pkg: p.pk || "", datasheet: p.ds || "",
    usd: p.usd || 0, pins: p.p || [], source: p.src, basic: !!p.b });
  // every word must appear; ranked by where it appears, the kind of source, and whether it's a common part
  function search(q, limit = 20, kind = "") {
    load();
    const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    if (!words.length && !kind) return [];
    const hits = [];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i], h = hay[i];
      if (kind && p.k !== kind) continue;
      if (!words.every((w) => h.includes(w))) continue;
      const name = p.n.toLowerCase();
      let s = 0;
      for (const w of words) {
        if (p.c && p.c.toLowerCase() === w) s += 100;
        if (name === w) s += 16; else if (name.startsWith(w)) s += 12; else if (name.includes(w)) s += /[a-z0-9]/.test(name[name.indexOf(w) - 1] || " ") ? 4 : 8; else s += 1;
      }
      s -= SRC[p.src] * 2; if (p.b) s += 2; if (p.k) s += 2; if (p.p && p.p.length) s += 2;
      hits.push([s, i]);
    }
    hits.sort((a, b) => b[0] - a[0] || parts[a[1]].n.length - parts[b[1]].n.length);
    return hits.slice(0, Math.min(50, limit)).map(([, i]) => out(parts[i]));
  }
  // an LCSC number ("C8734") or a part name exactly
  function lookup(code) {
    load();
    const c = String(code || "").trim(); if (!c) return null;
    const lc = c.toLowerCase();
    const p = parts.find((x) => x.c && x.c.toLowerCase() === lc) || parts.find((x) => x.n.toLowerCase() === lc);
    return p ? out(p) : null;
  }
  function byRef(r) { load(); const p = parts.find((x) => x.ref === r); return p ? out(p) : null; }
  const count = () => (load(), parts.length);
  return { search, lookup, byRef, count };
};

// Part history: every change to a part's count, so you can see when it went down and what used it.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

module.exports = function history(DATA_DIR) {
  const FILE = path.join(DATA_DIR, "history.json");
  const round = (n) => Math.round(n * 100) / 100;
  let log = null, timer = null;
  const load = () => { if (!log) { try { log = JSON.parse(fs.readFileSync(FILE, "utf8")).log || []; } catch { log = []; } } return log; };
  function flush() {
    clearTimeout(timer); timer = null; if (!log) return;
    const tmp = FILE + ".tmp"; fs.writeFileSync(tmp, JSON.stringify({ version: 1, log })); fs.renameSync(tmp, FILE);
  }
  // d = change, q = count afterwards, why = "bought", "used in X", … (empty for plain +/- taps)
  function add(id, d, q, why = "") {
    d = round(Number(d) || 0); if (!d && why !== "added") return;
    const l = load(), now = Date.now(), last = l[l.length - 1];
    // quick taps on +/- (and their undo) merge into one entry
    if (last && last.id === id && !why && !last.why && now - last.t < 120000) {
      last.d = round(last.d + d); last.q = q; last.t = now;
      if (!last.d) l.pop();
    } else l.push({ id, t: now, d, q: round(q), why: String(why).slice(0, 120) });
    if (l.length > 20000) l.splice(0, l.length - 20000);
    clearTimeout(timer); timer = setTimeout(flush, 400);
  }
  const of = (id, n = 60) => load().filter((e) => e.id === id).slice(-n).reverse();
  return { add, of, flush, FILE, all: () => load() };
};

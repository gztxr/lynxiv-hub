// A second copy of your data in a folder you choose (USB stick, NAS, synced folder), once a day.
// Keeps the last 14 days; photos are copied once into a shared folder.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const FILES = ["stock.json", "builds.json", "hub.json", "history.json", "config.json", "projects.csv", "part-types.csv", "library-seen.json"];
module.exports = function backup({ DATA_DIR, dir, D }) {
  const STATE = path.join(DATA_DIR, "backup-state.json");
  let st; try { st = JSON.parse(fs.readFileSync(STATE, "utf8")); } catch { st = {}; }
  const save = () => fs.writeFileSync(STATE, JSON.stringify(st));
  function check(d) {
    if (!d) return "No folder chosen.";
    if (!path.isAbsolute(d)) return "Use a full path, e.g. /run/media/you/USB.";
    const r = path.resolve(d);
    if (r === DATA_DIR || r.startsWith(DATA_DIR + path.sep)) return "Pick a folder outside the data folder (ideally another disk).";
    try { if (!fs.statSync(r).isDirectory()) return "That isn't a folder."; fs.accessSync(r, fs.constants.W_OK); } catch { return "That folder isn't there or can't be written to (is the drive plugged in?)."; }
    return null;
  }
  function run() {
    const d = dir(); const err = check(d);
    if (err) { st.error = err; st.tried = Date.now(); save(); return status(); }
    try {
      const root = path.join(path.resolve(d), "lynxiv-hub-backup"), day = path.join(root, D.today());
      fs.mkdirSync(day, { recursive: true });
      for (const f of FILES) { const src = path.join(DATA_DIR, f); if (fs.existsSync(src)) fs.copyFileSync(src, path.join(day, f)); }
      for (const sub of ["photos", "files"]) { // photos and datasheets: copied once into a shared folder
        const ph = path.join(DATA_DIR, sub), dst = path.join(root, sub);
        if (fs.existsSync(ph)) { fs.mkdirSync(dst, { recursive: true }); for (const f of fs.readdirSync(ph)) if (!fs.existsSync(path.join(dst, f))) fs.copyFileSync(path.join(ph, f), path.join(dst, f)); }
      }
      const days = fs.readdirSync(root).filter((f) => /^\d{4}-\d{2}-\d{2}$/.test(f)).sort();
      for (const old of days.slice(0, -14)) fs.rmSync(path.join(root, old), { recursive: true, force: true });
      Object.assign(st, { last: Date.now(), error: null, where: day, tried: Date.now() });
    } catch (e) { Object.assign(st, { error: "Backup failed: " + e.message, tried: Date.now() }); }
    save(); return status();
  }
  // once a day; if it failed (drive unplugged) try again every hour
  function tick() {
    if (!dir()) return;
    const since = Date.now() - (st.last || 0), tried = Date.now() - (st.tried || 0);
    if (since > 20 * 3600e3 && tried > 3600e3) run();
  }
  const status = () => ({ dir: dir() || "", last: st.last || null, error: st.error || null, where: st.where || "" });
  return { run, tick, status, check };
};

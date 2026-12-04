// Lynxiv Hub — sync server. Owns the data files; serves the hub app (phone + desktop) and the API
// that both the phone and the desktop app use. Run standalone (`node server.js`)
// or require()d by the desktop app when the background service isn't running.
"use strict";
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");

const DATA_DIR = process.env.STOCK_ON_HAND_DIR ||
  path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "stock-on-hand");
const DATA_FILE = path.join(DATA_DIR, "stock.json");
const CONFIG_FILE = path.join(DATA_DIR, "config.json");
const APP_DIR = path.join(__dirname, "app");
const LIB_DIR = path.join(__dirname, "library");
const LIB_FILES = ["projects.csv", "part-types.csv"];
const BUILDS_FILE = path.join(DATA_DIR, "builds.json");
const ACTIVE_LIMIT = 3;
require("./app/hub/ideas.js");
require("./app/hub/shared.js");
const D = globalThis.HubDates;
const HUB_FILE = path.join(DATA_DIR, "hub.json");
const Ideas = globalThis.StockIdeas;
const History = require("./lib/history.js")(DATA_DIR);
const Photos = require("./lib/photos.js")(DATA_DIR);
const Caldav = require("./lib/caldav.js");
const Files = require("./lib/files.js")(DATA_DIR);
const PartsDb = require("./lib/partsdb.js")();

// ------------------------------------------------------------------ config
function config() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")); } catch {}
  let changed = false;
  if (!c.token) { c.token = crypto.randomBytes(18).toString("base64url"); changed = true; }
  if (!c.port) { c.port = 8787; changed = true; }
  if (!c.vapid) { try { c.vapid = require("web-push").generateVAPIDKeys(); changed = true; } catch {} }
  if (changed) fs.writeFileSync(CONFIG_FILE, JSON.stringify(c, null, 2), { mode: 0o600 });
  if (process.env.STOCK_ON_HAND_PORT) c.port = Number(process.env.STOCK_ON_HAND_PORT);
  return c;
}

// ------------------------------------------------------------------ data
let items = [];
function newId() { return Date.now().toString(36) + crypto.randomBytes(3).toString("hex"); }
function clean(d) {
  const num = (v) => { const n = Number(String(v ?? "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0; };
  const str = (v, max) => String(v ?? "").trim().slice(0, max);
  const url = (v) => { const u = str(v, 500); return /^https?:\/\/\S+$/i.test(u) ? u : ""; };
  return {
    id: str(d.id, 40).replace(/[^A-Za-z0-9_-]/g, "") || newId(),
    name: str(d.name, 120), category: str(d.category, 60), location: str(d.location, 60),
    qty: num(d.qty), unit: str(d.unit, 20), min: num(d.min), note: str(d.note, 500),
    datasheet: url(d.datasheet), shop: url(d.shop), price: num(d.price),
    photo: Photos.valid(d.photo) ? d.photo : "", code: str(d.code, 80),
    pinout: Photos.valid(d.pinout) ? d.pinout : "", sheetFile: Files.valid(d.sheetFile) ? d.sheetFile : "",
    ref: str(d.ref, 160), pins: (Array.isArray(d.pins) ? d.pins : []).map((x) => str(x, 40)).filter(Boolean).slice(0, 80),
    updated: Number(d.updated) || Date.now(),
  };
}
function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    items = (Array.isArray(raw.items) ? raw.items : []).map(clean).filter((i) => i.name);
    lastMtime = mtime();
    fs.copyFileSync(DATA_FILE, DATA_FILE + ".bak");
  } catch (e) { if (e.code !== "ENOENT") console.error("Could not read", DATA_FILE, e.message); items = []; }
}
let lastMtime = 0; // mtime of the file as we last read or wrote it
function mtime() { try { return fs.statSync(DATA_FILE).mtimeMs; } catch { return 0; } }
// If something else changed stock.json (an old app version, a manual edit, a restored backup),
// pick that up instead of overwriting it with what's in memory.
function syncFromDisk() {
  const m = mtime();
  if (m && m !== lastMtime) { console.log("stock.json changed on disk; reloading"); load(); broadcast("disk"); }
}
function persist() {
  syncFromDiskBeforeWrite();
  const tmp = DATA_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, items }, null, 2));
  fs.renameSync(tmp, DATA_FILE);
  lastMtime = mtime();
  backup();
}
let lastBackup = 0;
function backup() {
  if (Date.now() - lastBackup < 3600e3) return;
  lastBackup = Date.now();
  try {
    const dir = path.join(DATA_DIR, "backups"); fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(DATA_FILE, path.join(dir, `stock-${new Date().toISOString().replace(/[:.]/g, "-")}.json`));
    const old = fs.readdirSync(dir).filter((f) => f.startsWith("stock-")).sort().slice(0, -48);
    old.forEach((f) => fs.unlinkSync(path.join(dir, f)));
  } catch (e) { console.error("backup failed", e.message); }
}
function syncFromDiskBeforeWrite() {
  // merge rather than drop: keep items that only exist on disk
  const m = mtime();
  if (!m || m === lastMtime) return;
  try {
    const disk = (JSON.parse(fs.readFileSync(DATA_FILE, "utf8")).items || []).map(clean).filter((i) => i.name);
    for (const d of disk) if (!items.some((x) => x.id === d.id)) items.push(d);
    console.log("stock.json changed on disk; merged before saving");
  } catch {}
}

const ops = {
  list: () => items,
  save(d) {
    // fields left out (e.g. qty from a phone edit made offline) keep their current value
    const prev = d && d.id ? items.find((x) => x.id === d.id) : null;
    const it = clean({ ...(prev || {}), ...d, updated: Date.now() });
    if (!it.name) throw Object.assign(new Error("An item needs a name."), { status: 400 });
    const i = items.findIndex((x) => x.id === it.id);
    if (i >= 0) items[i] = it; else items.push(it);
    if (!prev) History.add(it.id, it.qty, it.qty, d.restored ? "restored" : "added");
    else if (prev.qty !== it.qty) History.add(it.id, it.qty - prev.qty, it.qty, "edited");
    persist(); soon(); return it;
  },
  bump(id, delta, why) {
    const it = items.find((x) => x.id === id);
    if (!it) throw Object.assign(new Error("That item no longer exists."), { status: 404 });
    const before = it.qty;
    it.qty = Math.max(0, Math.round((it.qty + Number(delta || 0)) * 100) / 100);
    it.updated = Date.now();
    History.add(id, it.qty - before, it.qty, s(why, 80));
    persist(); soon(); return it;
  },
  remove(id) { const it = items.find((x) => x.id === id); if (it) History.add(id, -it.qty, 0, "deleted"); items = items.filter((x) => x.id !== id); persist(); return true; },
  importRows(rows) {
    let added = 0, skipped = 0;
    for (const r of rows) { const it = clean({ ...r, id: "" }); if (!it.name) { skipped++; continue; } items.push(it); History.add(it.id, it.qty, it.qty, "imported"); added++; }
    persist(); return { added, skipped };
  },
};

// ------------------------------------------------------------------ project ideas library
// projects.csv and part-types.csv live in the data folder so you can edit them; the defaults
// in library/ are copied there the first time.
function libPath(f) { return path.join(DATA_DIR, f); }
function seedLibrary() {
  const fresh = [];
  for (const f of LIB_FILES) if (!fs.existsSync(libPath(f))) { try { fs.copyFileSync(path.join(LIB_DIR, f), libPath(f)); fresh.push(f); } catch (e) { console.error("could not copy", f, e.message); } }
  try { mergeLibraryUpdates(); } catch (e) { console.error("library update failed", e.message); }
}
// Your project list is your own copy, so new projects/part types added to library/ later are merged in once.
// library-seen.json remembers what was already offered, so something you deleted doesn't come back.
const SEEN_FILE = () => path.join(DATA_DIR, "library-seen.json");
function mergeLibraryUpdates() {
  const KEY = { "projects.csv": "name", "part-types.csv": "type" };
  let seen; try { seen = JSON.parse(fs.readFileSync(SEEN_FILE(), "utf8")); } catch { seen = null; }
  const first = !seen; seen = seen || {};
  let changed = false;
  for (const f of LIB_FILES) {
    const key = KEY[f];
    const read = (file) => { const [head, ...rows] = parseCsv(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")); return { head: (head || []).map((h) => h.trim().toLowerCase()), rows }; };
    const lib = read(path.join(LIB_DIR, f)), mine = read(libPath(f));
    const li = lib.head.indexOf(key), mi = mine.head.indexOf(key);
    if (li < 0 || mi < 0) continue;
    // new columns in the library (e.g. price, category): add them to your copy, filled in for rows you also have
    const extra = lib.head.filter((h) => h && !mine.head.includes(h));
    if (extra.length) {
      const byKey = new Map(lib.rows.map((r) => [(r[li] || "").trim().toLowerCase(), r]));
      const head = [...mine.head, ...extra];
      const rows = mine.rows.map((r) => { const src = byKey.get((r[mi] || "").trim().toLowerCase()); return [...mine.head.map((_, i) => r[i] ?? ""), ...extra.map((h) => (src ? src[lib.head.indexOf(h)] ?? "" : ""))]; });
      writeTable(f, head, rows);
      mine.head = head; mine.rows = rows;
      console.log(`library: added column${extra.length > 1 ? "s" : ""} ${extra.join(", ")} to ${f}`);
    }
    const have = new Set(mine.rows.map((r) => (r[mi] || "").trim().toLowerCase()));
    // first run: everything you already have counts as seen
    const was = new Set((seen[f] || (first ? [...have] : [])).map((x) => x.toLowerCase()));
    const add = lib.rows.filter((r) => { const k = (r[li] || "").trim().toLowerCase(); return k && !have.has(k) && !was.has(k); });
    if (add.length) {
      const cur = fs.readFileSync(libPath(f), "utf8");
      const lines = add.map((r) => mine.head.map((h) => csvCell(r[lib.head.indexOf(h)] ?? "")).join(","));
      fs.writeFileSync(libPath(f), cur + (cur.endsWith("\n") ? "" : "\n") + lines.join("\n") + "\n");
      console.log(`library: added ${add.length} new ${f === "projects.csv" ? "projects" : "part types"}`);
    }
    const all = new Set([...was, ...have, ...lib.rows.map((r) => (r[li] || "").trim().toLowerCase()).filter(Boolean)]);
    if (!seen[f] || all.size !== seen[f].length) { seen[f] = [...all]; changed = true; }
  }
  if (changed) fs.writeFileSync(SEEN_FILE(), JSON.stringify(seen));
}
function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
function readTable(f) {
  try {
    const [head, ...rows] = parseCsv(fs.readFileSync(libPath(f), "utf8").replace(/^\uFEFF/, ""));
    if (!head) return [];
    const keys = head.map((h) => h.trim().toLowerCase());
    return rows.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] || "").trim()])));
  } catch (e) { if (e.code !== "ENOENT") console.error("could not read", f, e.message); return []; }
}
function library() { return { projects: readTable("projects.csv"), types: readTable("part-types.csv"), file: libPath("projects.csv") }; }
// Someone else's project list: add the projects you don't have yet (matched by name), keep yours as they are.
const PROJECT_COLS = ["name", "for", "needs", "optional", "difficulty", "time", "how", "steps", "category"];
// add rows to one of your CSV files, in that file's own column order
function appendRows(f, objs) {
  if (!objs.length) return;
  const file = libPath(f), cur = fs.readFileSync(file, "utf8");
  const head = (parseCsv(cur.replace(/^\uFEFF/, ""))[0] || PROJECT_COLS).map((h) => h.trim().toLowerCase());
  fs.writeFileSync(file, cur + (cur.endsWith("\n") ? "" : "\n") + objs.map((o) => head.map((h) => csvCell(o[h] ?? "")).join(",")).join("\n") + "\n");
}
const csvCell = (v) => { const t = String(v ?? ""); return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
function importProjects(text) {
  const [head, ...rows] = parseCsv(String(text).replace(/^\uFEFF/, ""));
  if (!head) throw httpErr(400, "That file is empty.");
  const keys = head.map((h) => h.trim().toLowerCase());
  if (!keys.includes("name") || !keys.includes("needs")) throw httpErr(400, "That doesn't look like a project list (it needs “name” and “needs” columns).");
  seedLibrary();
  const have = new Set(readTable("projects.csv").map((p) => p.name.toLowerCase()));
  const lines = []; let skipped = 0;
  for (const r of rows) {
    const o = Object.fromEntries(keys.map((k, i) => [k, (r[i] || "").trim()]));
    if (!o.name || have.has(o.name.toLowerCase())) { skipped++; continue; }
    have.add(o.name.toLowerCase());
    lines.push(o);
  }
  appendRows("projects.csv", lines);
  return { added: lines.length, skipped };
}

// Teach the idea matcher about a part: add a word to an existing type, or create a new type.
function writeTable(f, head, rows) {
  const tmp = libPath(f) + ".tmp";
  fs.writeFileSync(tmp, [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\n") + "\n");
  fs.renameSync(tmp, libPath(f));
}
function teachType(d) {
  seedLibrary();
  const word = s(d.word, 60).toLowerCase().replace(/[|,]/g, " ").replace(/\s+/g, " ").trim();
  if (!word) throw httpErr(400, "Say which word in the part's name to match.");
  const [head, ...rows] = parseCsv(fs.readFileSync(libPath("part-types.csv"), "utf8").replace(/^\uFEFF/, ""));
  const k = head.map((h) => h.trim().toLowerCase()), ti = k.indexOf("type"), li = k.indexOf("label"), mi = k.indexOf("matches");
  let id = s(d.type, 40).toLowerCase();
  let row = rows.find((r) => (r[ti] || "").trim().toLowerCase() === id);
  if (!row) {
    const label = s(d.label, 80); if (!label) throw httpErr(400, "Give the new kind of part a name.");
    id = globalThis.StockIdeas.slug(id || label) || "part";
    let n = 2, base = id; while (rows.some((r) => (r[ti] || "").trim().toLowerCase() === id)) id = base + "-" + n++;
    row = []; row[ti] = id; row[li] = label; row[mi] = ""; rows.push(row);
  }
  const words = String(row[mi] || "").split("|").map((x) => x.trim()).filter(Boolean);
  if (!words.includes(word)) words.push(word);
  row[mi] = words.join("|");
  writeTable("part-types.csv", head, rows.map((r) => k.map((_, i) => r[i] ?? "")));
  return { type: id, label: row[li], matches: row[mi] };
}
// Your own project idea, written in the app
function addProject(d) {
  seedLibrary();
  const name = s(d.name, 120); if (!name) throw httpErr(400, "Give the idea a name.");
  if (readTable("projects.csv").some((p) => p.name.toLowerCase() === name.toLowerCase())) throw httpErr(409, "There's already an idea called “" + name + "”.");
  const list = (v) => (Array.isArray(v) ? v : String(v || "").split(/[;\n]/)).map((x) => s(x, 200).replace(/;/g, ",")).filter(Boolean).join(";");
  const needs = list(d.needs); if (!needs) throw httpErr(400, "Pick at least one part it needs.");
  const o = { name, for: s(d.for, 300), needs, optional: list(d.optional), difficulty: ["easy", "medium", "hard"].includes(d.difficulty) ? d.difficulty : "",
    time: s(d.time, 40), how: s(d.how, 2000), steps: list(d.steps), category: s(d.category, 40) || "My ideas" };
  appendRows("projects.csv", [o]);
  return o;
}

// Numbers for the Home page: parts used and bought per week, money spent, most-used parts, builds finished.
function stats() {
  const WEEKS = 12, log = History.all(), byId = new Map(items.map((i) => [i.id, i]));
  const monday = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return D.ymd(d); };
  const weeks = []; let w = monday(Date.now());
  for (let i = 0; i < WEEKS; i++) { weeks.unshift({ week: w, used: 0, bought: 0, spent: 0 }); w = D.addDays(w, -7); }
  const idx = new Map(weeks.map((x, i) => [x.week, i]));
  const since90 = Date.now() - 90 * 864e5, top = new Map();
  let spent30 = 0, used30 = 0; const since30 = Date.now() - 30 * 864e5;
  // stock changes per day over the last year, for the activity graph on Overview
  const activity = {}, sinceYear = Date.now() - 372 * 864e5;
  for (const e of log) {
    if (e.t > sinceYear) { const d = D.ymd(new Date(e.t)); activity[d] = (activity[d] || 0) + 1; }
    // taking parts out (taps on −, or a finished build) counts as "used"; deleting or correcting a count doesn't
    const used = e.d < 0 && (e.why === "" || e.why.startsWith("used in")) ? -e.d : 0;
    const bought = e.d > 0 && e.why === "bought" ? e.d : 0;
    const price = byId.get(e.id)?.price || 0;
    const i = idx.get(monday(e.t));
    if (i !== undefined) { weeks[i].used += used; weeks[i].bought += bought; weeks[i].spent += bought * price; }
    if (e.t > since30) { used30 += used; spent30 += bought * price; }
    if (used && e.t > since90 && byId.has(e.id)) top.set(e.id, (top.get(e.id) || 0) + used);
  }
  const round = (n) => Math.round(n * 100) / 100;
  weeks.forEach((x) => { x.used = round(x.used); x.bought = round(x.bought); x.spent = round(x.spent); });
  const done = builds.filter((b) => b.status === "done");
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  return {
    weeks, used30: round(used30), spent30: round(spent30), activity,
    top: [...top].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => ({ id, name: byId.get(id).name, unit: byId.get(id).unit, used: round(n) })),
    built: done.length, builtMonth: done.filter((b) => b.finished >= monthStart.getTime()).length,
    since: log.length ? log[0].t : null,
  };
}

// QR codes for printed labels
let QR = null;
async function qrSvg(text) {
  QR = QR || require("qrcode");
  return QR.toString(String(text).slice(0, 600), { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } });
}
// The address labels should point to: set "publicUrl" in config.json, else the Tailscale https name, else this request's host.
let tsName;
function publicBase(req, cfg) {
  if (cfg.publicUrl) return cfg.publicUrl.replace(/\/+$/, "") + `/m/${cfg.token}/`;
  if (tsName === undefined) {
    tsName = null;
    try { const st = JSON.parse(require("node:child_process").execSync("tailscale status --json", { stdio: ["ignore", "pipe", "ignore"], timeout: 3000 }).toString()); tsName = st.Self.DNSName.replace(/\.$/, "") || null; } catch {}
  }
  if (tsName) return `https://${tsName}/m/${cfg.token}/`;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  return `${req.headers["x-forwarded-proto"] || "http"}://${host}/m/${cfg.token}/`;
}

// ------------------------------------------------------------------ my projects (builds)
// A build is a project you've decided to make. Starting it reserves its parts so they aren't
// counted as free for anything else; finishing it takes those parts out of stock.
let builds = [];
function loadBuilds() { try { builds = JSON.parse(fs.readFileSync(BUILDS_FILE, "utf8")).builds || []; } catch { builds = []; } }
function saveBuilds() { const tmp = BUILDS_FILE + ".tmp"; fs.writeFileSync(tmp, JSON.stringify({ version: 1, builds }, null, 2)); fs.renameSync(tmp, BUILDS_FILE); }
const httpErr = (status, message, extra) => Object.assign(new Error(message), { status, ...extra });
function reservedElsewhere(exceptId) {
  const m = new Map();
  for (const b of builds) if (b.status === "active" && b.id !== exceptId) for (const r of b.reserved || []) m.set(r.id, (m.get(r.id) || 0) + r.qty);
  return m;
}
function freeItems(exceptId) { const m = reservedElsewhere(exceptId); return items.map((it) => ({ ...it, qty: Math.max(0, it.qty - (m.get(it.id) || 0)) })); }
function checkParts(b) {
  if (!b.needs) return { missing: 0, needs: [] };
  return Ideas.match([{ name: b.name, needs: b.needs, optional: "" }], readTable("part-types.csv"), freeItems(b.id))[0];
}
function decorate(b) {
  const r = checkParts(b);
  const status = b.status === "waiting" && r.missing === 0 ? "ready" : b.status === "ready" && r.missing ? "waiting" : b.status;
  return { ...b, status, missing: r.missing, parts: r.needs.map(({ hits, ...n }) => n) };
}
function findBuild(id) { const b = builds.find((x) => x.id === id); if (!b) throw httpErr(404, "That project no longer exists."); return b; }
const stepList = (arr) => arr.map((t) => String(t).trim().slice(0, 300)).filter(Boolean).slice(0, 40);
const buildOps = {
  list: () => ({ builds: builds.map(decorate), limit: ACTIVE_LIMIT }),
  create(d) {
    let b;
    if (d.from) {
      const p = readTable("projects.csv").find((x) => x.name === d.from);
      if (!p) throw httpErr(404, "That project isn't in the project list any more.");
      const dup = builds.find((x) => x.source === p.name && x.status !== "done");
      if (dup) throw httpErr(409, "It's already in My projects.", { id: dup.id });
      b = { name: p.name, for: p.for || "", needs: p.needs || "", source: p.name, steps: stepList(String(p.steps || "").split(";")) };
    } else {
      const name = String(d.name || "").trim().slice(0, 120);
      if (!name) throw httpErr(400, "Give the project a name.");
      b = { name, for: String(d.for || "").trim().slice(0, 300), needs: "", source: "", steps: stepList(Array.isArray(d.steps) ? d.steps : []) };
    }
    Object.assign(b, { id: newId(), steps: b.steps.map((text) => ({ text, done: false })), status: "waiting", reserved: [], note: "", created: Date.now(), touched: Date.now() });
    if (!b.needs) b.status = "ready";
    builds.push(b); saveBuilds();
    let started = false, reason = null;
    if (d.start) { try { buildOps.start(b.id); started = true; } catch (e) { reason = e.reason || null; } }
    return { build: decorate(b), started, reason };
  },
  start(id) {
    const b = findBuild(id);
    if (b.status === "active") return decorate(b);
    if (builds.filter((x) => x.status === "active").length >= ACTIVE_LIMIT)
      throw httpErr(409, `You already have ${ACTIVE_LIMIT} active projects. Finish or park one first.`, { reason: "limit" });
    const r = checkParts(b);
    if (r.missing) throw httpErr(409, "Some parts are missing: " + r.needs.filter((n) => !n.ok).map((n) => n.label).join(", "), { reason: "missing" });
    const reserved = [];
    for (const need of r.needs) {
      // one item can cover several needs (an ESP32 with a built-in screen is both the board and the display)
      let left = need.n - reserved.filter((x) => need.hits.some((h) => h.id === x.id)).reduce((a, x) => a + x.qty, 0);
      for (const h of need.hits) {
        if (left <= 0) break;
        const got = reserved.find((x) => x.id === h.id);
        const take = Math.min(h.qty - (got ? got.qty : 0), left);
        if (take <= 0) continue;
        if (got) got.qty += take; else reserved.push({ id: h.id, name: h.name, qty: take });
        left -= take;
      }
    }
    Object.assign(b, { status: "active", reserved, started: b.started || Date.now(), touched: Date.now() });
    saveBuilds(); return decorate(b);
  },
  park(id) { const b = findBuild(id); Object.assign(b, { status: "parked", reserved: [], touched: Date.now() }); saveBuilds(); return decorate(b); },
  finish(id) {
    const b = findBuild(id);
    if (b.status !== "active") throw httpErr(409, "Start the project before finishing it.");
    for (const r of b.reserved || []) { const it = items.find((x) => x.id === r.id); if (it) { const q0 = it.qty; it.qty = Math.max(0, Math.round((it.qty - r.qty) * 100) / 100); it.updated = Date.now(); History.add(it.id, it.qty - q0, it.qty, "used in " + b.name); } }
    persist();
    Object.assign(b, { status: "done", used: b.reserved || [], reserved: [], finished: Date.now(), touched: Date.now() });
    b.steps.forEach((s) => (s.done = true));
    saveBuilds(); return decorate(b);
  },
  step(id, d) {
    const b = findBuild(id); const s = b.steps[Number(d.index)];
    if (!s) throw httpErr(400, "No such step.");
    if ("done" in d) s.done = !!d.done;
    if (typeof d.note === "string") s.note = d.note.trim().slice(0, 1000);
    b.touched = Date.now(); saveBuilds(); return decorate(b);
  },
  update(id, d) {
    const b = findBuild(id);
    if (typeof d.name === "string" && d.name.trim()) b.name = d.name.trim().slice(0, 120);
    if (typeof d.note === "string") b.note = d.note.slice(0, 4000);
    if (Array.isArray(d.steps)) { const old = new Map(b.steps.map((s) => [s.text, s])); b.steps = stepList(d.steps).map((text) => ({ text, done: !!old.get(text)?.done, note: old.get(text)?.note || "" })); }
    if (Array.isArray(d.photos)) b.photos = d.photos.filter(Photos.valid).slice(0, 60);
    if (Array.isArray(d.wiring)) b.wiring = d.wiring.map((w) => ({ pin: s(w && w.pin, 40), to: s(w && w.to, 120), note: s(w && w.note, 200) })).filter((w) => w.pin || w.to).slice(0, 80);
    if (d.board !== undefined) b.board = s(d.board, 80);
    if (Array.isArray(d.links)) b.links = d.links.map((l) => ({ label: s(l && l.label, 80), url: s(l && l.url, 500) })).filter((l) => /^https?:\/\/\S+$/i.test(l.url)).slice(0, 30);
    b.touched = Date.now(); saveBuilds(); return decorate(b);
  },
  remove(id) { findBuild(id); builds = builds.filter((x) => x.id !== id); saveBuilds(); return { ok: true }; },
};

// ------------------------------------------------------------------ hub: inbox, routines, calendar, focus sessions
const COLS = ["inbox", "routines", "events", "sessions", "shopping"];
let hub = { inbox: [], routines: [], events: [], sessions: [], shopping: [], settings: {} };
function loadHub() { try { const h = JSON.parse(fs.readFileSync(HUB_FILE, "utf8")); for (const c of COLS) hub[c] = Array.isArray(h[c]) ? h[c] : []; hub.settings = cleanSettings(h.settings || {}); } catch {} }
function saveHub() { const tmp = HUB_FILE + ".tmp"; fs.writeFileSync(tmp, JSON.stringify({ version: 1, ...hub }, null, 2)); fs.renameSync(tmp, HUB_FILE); }
const s = (v, max) => String(v ?? "").trim().slice(0, max);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
const isTime = (v) => /^\d{2}:\d{2}$/.test(String(v || ""));
const CLEAN = {
  inbox: (d) => ({ id: d.id, text: s(d.text, 1000), created: Number(d.created) || Date.now() }),
  routines: (d) => ({
    id: d.id, name: s(d.name, 120), note: s(d.note, 500),
    every: Math.min(365, Math.max(1, Math.round(Number(d.every) || 1))), unit: ["day", "week", "month", "year"].includes(d.unit) ? d.unit : "day",
    next: isDate(d.next) ? d.next : D.today(), last: Number(d.last) || null,
    history: (Array.isArray(d.history) ? d.history : []).map(Number).filter(Boolean).slice(-60), created: Number(d.created) || Date.now(),
  }),
  events: (d) => ({
    id: d.id, title: s(d.title, 160), date: isDate(d.date) ? d.date : D.today(), time: isTime(d.time) ? d.time : "", endTime: isTime(d.endTime) ? d.endTime : "",
    repeat: ["daily", "weekly", "monthly", "yearly"].includes(d.repeat) ? d.repeat : "none", until: isDate(d.until) ? d.until : "",
    remind: d.remind === null || d.remind === "" || d.remind === undefined ? null : Math.max(0, Math.min(40320, Number(d.remind) || 0)),
    note: s(d.note, 2000), color: ["gold", "violet", "teal", "rose"].includes(d.color) ? d.color : "violet", created: Number(d.created) || Date.now(),
    // from the iPhone calendar (CalDAV): repeat interval, skipped dates, place, its own id and copy of the event
    interval: Math.min(99, Math.max(1, Math.round(Number(d.interval) || 1))),
    except: (Array.isArray(d.except) ? d.except : []).filter(isDate).slice(0, 500),
    location: s(d.location, 300), uid: s(d.uid, 255), file: s(d.file, 200).replace(/[^A-Za-z0-9_.@%+-]/g, ""), raw: String(d.raw || "").slice(0, 40000),
  }),
  sessions: (d) => ({
    id: d.id, label: s(d.label, 200), buildId: s(d.buildId, 40), step: Number.isInteger(d.step) ? d.step : null,
    start: Number(d.start) || Date.now(), minutes: Math.min(240, Math.max(1, Number(d.minutes) || 25)),
    end: Number(d.end) || null, completed: !!d.completed,
  }),
  // things to buy that aren't (yet) stock items; low stock and missing project parts are added by the app itself
  shopping: (d) => ({
    id: d.id, name: s(d.name, 120), qty: Math.max(0, Math.round((Number(d.qty) || 1) * 100) / 100), price: Math.max(0, Number(d.price) || 0),
    link: /^https?:\/\/\S+$/i.test(String(d.link || "")) ? s(d.link, 500) : "", done: !!d.done, created: Number(d.created) || Date.now(),
    // ordered and on the way: when, from which shop, expected arrival; itemId = the stock item it refills
    ordered: Number(d.ordered) || null, shop: s(d.shop, 60), eta: isDate(d.eta) ? d.eta : "", itemId: s(d.itemId, 40), code: s(d.code, 80),
  }),
};
const MODULES = ["calendar", "routines", "focus", "inbox"];
function cleanSettings(d) {
  const m = d.modules || {};
  const n = d.notify || {};
  return { modules: Object.fromEntries(MODULES.map((k) => [k, m[k] !== false])), currency: s(d.currency, 4) || "€",
    notify: { routines: n.routines !== false, ready: n.ready !== false, events: n.events === true, hour: Math.min(23, Math.max(0, Math.round(Number(n.hour ?? 9)) || 0)) },
    backupDir: s(d.backupDir, 500), name: s(d.name, 40) };
}
const REQUIRED = { inbox: "text", routines: "name", events: "title", sessions: "label", shopping: "name" };
const hubOps = {
  all: () => ({ ...hub, settings: cleanSettings(hub.settings || {}) }),
  save(col, d) {
    if (!d || typeof d !== "object") throw httpErr(400, "Bad data");
    if (col === "events") d = { ...d, raw: "" }; // changed in the hub: the phone gets the hub's version from now on
    const id = s(d.id, 40).replace(/[^A-Za-z0-9_-]/g, "") || newId();
    const list = hub[col], i = list.findIndex((x) => x.id === id);
    const it = CLEAN[col]({ ...(i >= 0 ? list[i] : {}), ...d, id });
    if (!it[REQUIRED[col]]) throw httpErr(400, "That needs a " + REQUIRED[col] + ".");
    if (i >= 0) list[i] = it; else list.push(it);
    if (col === "sessions" && list.length > 1000) hub.sessions = list.slice(-1000);
    saveHub(); return it;
  },
  remove(col, id) { hub[col] = hub[col].filter((x) => x.id !== id); saveHub(); return { ok: true }; },
  settings(d) { hub.settings = cleanSettings({ ...hub.settings, ...d, modules: { ...(hub.settings.modules || {}), ...((d && d.modules) || {}) }, notify: { ...(hub.settings.notify || {}), ...((d && d.notify) || {}) } }); saveHub(); return hub.settings; },
  routine(id, act, d) {
    const i = hub.routines.findIndex((x) => x.id === id); if (i < 0) throw httpErr(404, "That routine no longer exists.");
    hub.routines[i] = act === "done" ? D.routineDone(hub.routines[i], d.at) : D.routineSkip(hub.routines[i]);
    saveHub(); return hub.routines[i];
  },
};
// iCalendar feed (read-only subscription), and two-way sync over CalDAV (lib/caldav.js)
function ics() { return Caldav.calendar(hub.events, "Lynxiv Hub", ["REFRESH-INTERVAL;VALUE=DURATION:PT15M", "X-PUBLISHED-TTL:PT15M"]); }
const dav = Caldav.create({
  list: () => hub.events,
  get: (name) => hub.events.find((e) => (e.file || e.id) === name) || null,
  put(name, fields, raw) {
    const cur = hub.events.find((e) => (e.file || e.id) === name);
    const id = cur ? cur.id : /^[A-Za-z0-9_-]{1,40}$/.test(name) && !hub.events.some((e) => e.id === name) ? name : newId();
    const it = CLEAN.events({ ...(cur || { color: "teal", created: Date.now() }), ...fields, id, file: id === name ? "" : name, raw });
    if (cur) hub.events[hub.events.indexOf(cur)] = it; else hub.events.push(it);
    saveHub(); broadcast("calendar"); return it;
  },
  remove(id) { hub.events = hub.events.filter((e) => e.id !== id); saveHub(); broadcast("calendar"); },
});
function readRaw(req, max) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on("data", (c) => { n += c.length; if (n > max) { reject(httpErr(413, "That file is too large (25 MB at most).")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks))); req.on("error", reject);
  });
}
// a short summary for the iPhone home-screen widget (Scriptable)
function widget() {
  const level = (it) => (it.qty <= 0 ? "out" : it.min > 0 && it.qty <= it.min ? "low" : "ok");
  const t = D.today();
  const low = items.filter((i) => level(i) !== "ok").sort((a, b) => a.qty - b.qty).map((i) => ({ name: i.name, qty: i.qty, out: i.qty <= 0 }));
  const events = hub.events.filter((e) => D.occurrences(e, t, t).length).sort((a, b) => (a.time || "").localeCompare(b.time || "")).map((e) => ({ title: e.title, time: e.time }));
  const active = builds.filter((b) => b.status === "active").map((b) => { const n = b.steps.length, d = b.steps.filter((x) => x.done).length; return { name: b.name, done: d, steps: n, next: (b.steps.find((x) => !x.done) || {}).text || "" }; });
  const ordered = hub.shopping.filter((x) => !x.done && x.ordered);
  return { low, events, active, ready: builds.filter((b) => b.status === "ready").length,
    toBuy: hub.shopping.filter((x) => !x.done && !x.ordered).length, arriving: ordered.filter((x) => x.eta && x.eta <= D.addDays(t, 1)).length, onTheWay: ordered.length };
}
function readText(req, max = 2e6) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on("data", (c) => { n += c.length; if (n > max) { reject(httpErr(413, "Too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8"))); req.on("error", reject);
  });
}
// the iPhone asks the server's root where the calendar is; it gets the answer only with the right password (your key)
function davDiscover(req, res, cfg) {
  const [, b64] = String(req.headers.authorization || "").match(/^Basic\s+(.+)$/i) || [];
  const pass = b64 ? Buffer.from(b64, "base64").toString("utf8").split(":").slice(1).join(":") : "";
  const ok = pass.length === cfg.token.length && crypto.timingSafeEqual(Buffer.from(pass), Buffer.from(cfg.token));
  if (!ok) { res.writeHead(401, { "WWW-Authenticate": 'Basic realm="Lynxiv Hub"' }).end(); return; }
  res.writeHead(301, { Location: `/m/${cfg.token}/dav/` }).end();
}

// ------------------------------------------------------------------ live updates (SSE)
const listeners = new Set();
function broadcast(origin) {
  const msg = `data: ${JSON.stringify({ type: "changed", origin: origin || "" })}\n\n`;
  for (const res of listeners) res.write(msg);
}

// ------------------------------------------------------------------ http
const TYPES = { ".ics": "text/calendar; charset=utf-8", ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
  ".webmanifest": "application/manifest+json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

function sendFile(res, file) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404).end("Not found"); return; }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(buf);
  });
}
function json(res, status, body) { res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(body)); }
function readBody(req, max = 2e6) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > max) { reject(Object.assign(new Error("Too large"), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}); } catch { reject(Object.assign(new Error("Bad JSON"), { status: 400 })); } });
  });
}

function handler(cfg) {
  const prefix = `/m/${cfg.token}/`;
  const safe = (base, rel) => { const p = path.normalize(path.join(base, rel)); return p.startsWith(base + path.sep) ? p : null; };
  return async (req, res) => {
    if (process.env.STOCK_LOG !== "0") {
      const t0 = Date.now();
      res.on("finish", () => console.log(`${req.method} ${req.url.replace(cfg.token, "<key>")} ${res.statusCode} ${Date.now() - t0}ms ${req.headers["x-forwarded-for"] || req.socket.remoteAddress} ${(req.headers["user-agent"] || "").slice(0, 60)}`));
    }
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    const url = new URL(req.url, "http://x");
    const p = url.pathname;
    if (p === `/m/${cfg.token}`) { res.writeHead(301, { Location: prefix }).end(); return; }
    if (p === "/.well-known/caldav" || (p === "/" && req.method === "PROPFIND")) return davDiscover(req, res, cfg);
    if (!p.startsWith(prefix)) { res.writeHead(404).end("Not found"); return; }
    const rest = decodeURIComponent(p.slice(prefix.length));
    const origin = req.headers["x-client"];
    let hm;
    try {
      if (rest === "" ) return sendFile(res, path.join(APP_DIR, "hub", "index.html"));
      if (rest === "api/ping") return json(res, 200, { ok: true });
      if (rest.startsWith("dav") && await dav.handle(req, res, prefix, rest, () => readText(req))) return;
      if (rest === "api/events") {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
        res.write("retry: 3000\n\n");
        listeners.add(res);
        const ka = setInterval(() => res.write(": ka\n\n"), 25000);
        req.on("close", () => { clearInterval(ka); listeners.delete(res); });
        return;
      }
      if (rest === "api/items" && req.method === "GET") return json(res, 200, ops.list());
      if (rest === "api/photos" && req.method === "POST") return json(res, 200, Photos.save(await readBody(req, 9e6)));
      if (rest.startsWith("photos/")) {
        const f = Photos.file(rest.slice(7)); if (!f) return res.writeHead(404).end();
        return fs.readFile(f, (err, buf) => err ? res.writeHead(404).end() : res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=31536000, immutable" }).end(buf));
      }
      if (rest === "api/files" && req.method === "POST") return json(res, 200, Files.save(await readRaw(req, 25e6)));
      if (rest.startsWith("files/")) {
        const f = Files.file(rest.slice(6)); if (!f) return res.writeHead(404).end();
        return fs.readFile(f, (err, buf) => err ? res.writeHead(404).end() : res.writeHead(200, { "Content-Type": "application/pdf", "Content-Disposition": "inline", "Cache-Control": "private, max-age=31536000, immutable" }).end(buf));
      }
      if (rest === "api/widget") return json(res, 200, widget());
      if (rest === "api/parts") return json(res, 200, PartsDb.search(url.searchParams.get("q"), Number(url.searchParams.get("limit")) || 20, url.searchParams.get("kind") || ""));
      if (rest === "api/parts/lookup") return json(res, 200, PartsDb.lookup(url.searchParams.get("code")) || PartsDb.byRef(url.searchParams.get("ref") || ""));
      if (rest === "vendor/jsQR.js") return sendFile(res, require.resolve("jsqr/dist/jsQR.js"));
      if ((hm = rest.match(/^api\/items\/([A-Za-z0-9_-]+)\/history$/))) return json(res, 200, History.of(hm[1]));
      if (rest === "api/push/key") return json(res, 200, { key: Push ? Push.key : null, devices: Push ? Push.devices : 0 });
      if (rest === "api/push/subscribe" && req.method === "POST") return json(res, 200, need(Push).subscribe((await readBody(req)).subscription));
      if (rest === "api/push/unsubscribe" && req.method === "POST") return json(res, 200, need(Push).unsubscribe(String((await readBody(req)).endpoint || "")));
      if (rest === "api/push/test" && req.method === "POST") return json(res, 200, { sent: await need(Push).send({ title: "Lynxiv Hub", body: "Notifications work.", url: "#home" }) });
      if (rest === "api/stats") return json(res, 200, stats());
      if (rest === "api/backup" && req.method === "GET") return json(res, 200, Backup.status());
      if (rest === "api/backup" && req.method === "POST") return json(res, 200, Backup.run());
      if (rest === "api/hub" && req.method === "GET") return json(res, 200, hubOps.all());
      if ((hm = rest.match(/^api\/hub\/routines\/([A-Za-z0-9_-]+)\/(done|skip)$/)) && req.method === "POST") { const r = hubOps.routine(hm[1], hm[2], await readBody(req)); broadcast(origin); return json(res, 200, r); }
      if (rest === "api/settings" && req.method === "POST") { const r = hubOps.settings(await readBody(req)); broadcast(origin); return json(res, 200, r); }
      if (rest === "api/qr" && req.method === "GET") { res.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "max-age=86400" }); return res.end(await qrSvg(url.searchParams.get("text") || "")); }
      if (rest === "api/link" && req.method === "GET") return json(res, 200, { base: publicBase(req, cfg) });
      if (rest === "api/projects.csv" && req.method === "GET") { seedLibrary(); res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="projects.csv"' }); return res.end(fs.readFileSync(libPath("projects.csv"))); }
      if (rest === "api/types" && req.method === "POST") { const r = teachType(await readBody(req)); broadcast("projects"); return json(res, 200, r); }
      if (rest === "api/projects" && req.method === "POST") { const r = addProject(await readBody(req)); broadcast("projects"); return json(res, 200, r); }
      if (rest === "api/projects/import" && req.method === "POST") { const r = importProjects(String((await readBody(req)).csv || "")); broadcast("projects"); return json(res, 200, r); }
      if ((hm = rest.match(/^api\/hub\/(inbox|routines|events|sessions|shopping)(?:\/([A-Za-z0-9_-]+))?$/))) {
        let r;
        if (req.method === "POST" && !hm[2]) r = hubOps.save(hm[1], await readBody(req));
        else if (req.method === "DELETE" && hm[2]) r = hubOps.remove(hm[1], hm[2]);
        else return json(res, 405, { error: "Method not allowed" });
        broadcast(origin); return json(res, 200, r);
      }
      if (rest === "calendar.ics") { res.writeHead(200, { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-cache" }); return res.end(ics()); }
      if (rest === "api/builds" && req.method === "GET") return json(res, 200, buildOps.list());
      if (rest === "api/builds" && req.method === "POST") { const r = buildOps.create(await readBody(req)); broadcast(origin); return json(res, 200, r); }
      let bm;
      if ((bm = rest.match(/^api\/builds\/([A-Za-z0-9_-]+)(?:\/(start|park|finish|step))?$/))) {
        const [, id, act] = bm; let r;
        if (req.method === "DELETE" && !act) r = buildOps.remove(id);
        else if (req.method === "POST") r = act ? buildOps[act](id, await readBody(req)) : buildOps.update(id, await readBody(req));
        else return json(res, 405, { error: "Method not allowed" });
        broadcast(origin); return json(res, 200, r);
      }
      if (rest === "api/projects" && req.method === "GET") { const l = library(); delete l.file; return json(res, 200, l); }
      if (rest === "api/items" && req.method === "POST") { const it = ops.save(await readBody(req)); broadcast(origin); return json(res, 200, it); }
      if (rest === "api/import" && req.method === "POST") { const r = ops.importRows((await readBody(req)).rows || []); broadcast(origin); return json(res, 200, r); }
      let m;
      if ((m = rest.match(/^api\/items\/([A-Za-z0-9_-]+)\/bump$/)) && req.method === "POST") { const d = await readBody(req); const it = ops.bump(m[1], d.delta, d.why); broadcast(origin); return json(res, 200, it); }
      if ((m = rest.match(/^api\/items\/([A-Za-z0-9_-]+)$/)) && req.method === "DELETE") { ops.remove(m[1]); broadcast(origin); return json(res, 200, { ok: true }); }
      if (rest.startsWith("fonts/")) { const f = safe(path.join(APP_DIR, "fonts"), rest.slice(6)); return f ? sendFile(res, f) : res.writeHead(404).end(); }
      if (!rest.startsWith("api/")) { const f = safe(path.join(APP_DIR, "hub"), rest); return f ? sendFile(res, f) : res.writeHead(404).end(); }
      json(res, 404, { error: "Not found" });
    } catch (e) { json(res, e.status || 500, { error: e.message || "Server error", reason: e.reason, id: e.id }); }
  };
}

// notifications + second backup + photo clean-up, checked every minute
let Push = null, Backup = null, ticker = null, soonT = null;
const need = (x) => { if (!x) throw httpErr(503, "Notifications aren't available on this server."); return x; };
function soon() { clearTimeout(soonT); soonT = setTimeout(() => Push?.tick().catch(() => {}), 3000); } // a project may have just become ready
function startTimers(cfg) {
  setTimeout(() => PartsDb.count(), 1500).unref?.(); // load the parts database in the background
  if (cfg.vapid) Push = require("./lib/push.js")({ DATA_DIR, vapid: cfg.vapid, hub: () => hub, builds: () => buildOps.list().builds, D });
  Backup = require("./lib/backup.js")({ DATA_DIR, dir: () => hub.settings.backupDir, D });
  let lastPrune = 0;
  const tick = () => {
    Push?.tick().catch((e) => console.error("notifications:", e.message));
    Backup.tick();
    if (Date.now() - lastPrune > 864e5) {
      lastPrune = Date.now();
      const used = new Set([...items.flatMap((i) => [i.photo, i.pinout]), ...builds.flatMap((b) => b.photos || [])].filter(Boolean));
      Photos.prune(used);
      Files.prune(new Set(items.map((i) => i.sheetFile).filter(Boolean)));
    }
  };
  ticker = setInterval(tick, 60e3); ticker.unref?.();
  setTimeout(tick, 5000).unref?.();
}

function start() {
  const cfg = config();
  load();
  fs.watchFile(DATA_FILE, { interval: 1500 }, () => syncFromDisk());
  seedLibrary();
  loadBuilds();
  loadHub();
  startTimers(cfg);
  for (const f of LIB_FILES) fs.watchFile(libPath(f), { interval: 2000 }, () => broadcast("projects"));
  const server = http.createServer(handler(cfg));
  running = server;
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(cfg.port, process.env.STOCK_ON_HAND_HOST || "0.0.0.0", () => {
      cfg.port = server.address().port;
      if (process.env.STOCK_LOG !== "0") console.log(`Lynxiv Hub server on port ${cfg.port}`);
      if (process.env.STOCK_PRINT_LINK) console.log(`Open: ${(cfg.publicUrl || `http://localhost:${process.env.STOCK_PUBLISHED_PORT || cfg.port}`).replace(/\/+$/, "")}/m/${cfg.token}/`);
      resolve({ server, cfg });
    });
  });
}
let running = null;
function stop() {
  clearInterval(ticker); clearTimeout(soonT); History.flush();
  fs.unwatchFile(DATA_FILE); for (const f of LIB_FILES) fs.unwatchFile(libPath(f));
  for (const r of listeners) r.end(); listeners.clear();
  return new Promise((r) => (running ? running.close(() => r()) : r()));
}

module.exports = { start, stop, config, DATA_DIR, library, seedLibrary, flush: () => History.flush() };

if (require.main === module) {
  start().catch((e) => { console.error(e.message); process.exit(1); });
  // save the part history before systemd (or Ctrl+C) stops the server
  for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => { History.flush(); process.exit(0); });
}

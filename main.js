// Lynxiv Hub — Electron main process. Data lives in the sync server (server.js); the window shows the
// same hub page the phone uses, loaded from that server, plus a few desktop extras (CSV files, folders).
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const server = require("./server");

app.setName("Lynxiv Hub");
app.commandLine.appendSwitch("ozone-platform-hint", "auto"); // native Wayland when available
if (process.platform === "linux") app.setDesktopName("io.local.LynxivHub.desktop");

const CLIENT_ID = "desktop-" + crypto.randomBytes(4).toString("hex");
let cfg = null;
let base = "";

// ------------------------------------------------------------------ server link
async function call(method, rel, body) {
  const r = await fetch(base + rel, {
    method, headers: { "Content-Type": "application/json", "X-Client": CLIENT_ID },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Server said ${r.status}`);
  return data;
}

// "remote" in config.json (e.g. "https://pi.your-tailnet.ts.net/m/<key>/") makes this app use a hub
// running on another computer (a Raspberry Pi) instead of the one on this laptop.
let remote = false;
async function ensureServer() {
  cfg = server.config();
  if (cfg.remote && /^https?:\/\/.+\/m\/[^/]+\/$/.test(cfg.remote)) {
    base = cfg.remote; remote = true;
    for (;;) {
      try { await call("GET", "api/ping"); return "remote"; }
      catch {
        const r = await dialog.showMessageBox({ type: "warning", title: "Lynxiv Hub", message: "The hub on your other computer isn't reachable.",
          detail: cfg.remote.replace(/\/m\/[^/]+\/$/, "") + "\n\nIs it switched on, and is Tailscale connected?", buttons: ["Try again", "Quit"], defaultId: 0, cancelId: 1 });
        if (r.response === 1) throw new Error("not reachable");
      }
    }
  }
  base = `http://127.0.0.1:${cfg.port}/m/${cfg.token}/`;
  try { await call("GET", "api/ping"); return "service"; }
  catch { await server.start(); return "in-app"; } // background service not running: host it ourselves
}

// ------------------------------------------------------------------ csv
function csvCell(v) { const s = String(v ?? ""); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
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

// ------------------------------------------------------------------ ipc
ipcMain.handle("csv:export", async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const stamp = new Date().toISOString().slice(0, 10);
  const r = await dialog.showSaveDialog(win, { title: "Export stock list", defaultPath: path.join(os.homedir(), `stock-${stamp}.csv`), filters: [{ name: "CSV", extensions: ["csv"] }] });
  if (r.canceled || !r.filePath) return null;
  const items = await call("GET", "api/items");
  const lines = [["name", "category", "location", "qty", "unit", "min", "note"].join(",")];
  for (const i of items.sort((a, b) => (a.category + a.name).localeCompare(b.category + b.name)))
    lines.push([i.name, i.category, i.location, i.qty, i.unit, i.min, i.note].map(csvCell).join(","));
  fs.writeFileSync(r.filePath, lines.join("\n") + "\n");
  return { count: items.length, file: path.basename(r.filePath) };
});
ipcMain.handle("csv:import", async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, { title: "Import stock list", properties: ["openFile"], filters: [{ name: "CSV", extensions: ["csv"] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const rows = parseCsv(fs.readFileSync(r.filePaths[0], "utf8").replace(/^﻿/, ""));
  if (!rows.length) return { added: 0, skipped: 0 };
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (row, ...names) => { for (const n of names) { const k = head.indexOf(n); if (k >= 0) return row[k]; } return ""; };
  const out = rows.slice(1).map((row) => ({
    name: col(row, "name", "item"), category: col(row, "category"), location: col(row, "location"),
    qty: col(row, "qty", "quantity"), unit: col(row, "unit"), min: col(row, "min", "warn"), note: col(row, "note", "notes"),
  }));
  return call("POST", "api/import", { rows: out });
});
ipcMain.handle("app:folder", () => shell.openPath(server.DATA_DIR));
ipcMain.on("app:remote", (e) => { e.returnValue = remote; });
ipcMain.handle("app:choose-folder", async (e) => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: "Where should the second backup go?", properties: ["openDirectory", "createDirectory"] });
  return r.canceled ? null : r.filePaths[0] || null;
});
ipcMain.handle("projects:edit", () => { server.seedLibrary(); return shell.openPath(path.join(server.DATA_DIR, "projects.csv")); });
const openLink = (url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); };
ipcMain.on("link:open", (_e, url) => openLink(String(url)));
ipcMain.on("win:control", (e, what) => {
  const w = BrowserWindow.fromWebContents(e.sender); if (!w) return;
  if (what === "close") w.close();
  else if (what === "min") w.minimize();
  else if (what === "max") w.isMaximized() ? w.unmaximize() : w.maximize();
});

// "--go=capture" (from the Waybar button etc.) opens a view or action: home, stock, shopping, capture, new-item…
function goHash(argv) { const a = argv.find((x) => x.startsWith("--go=")); const v = a ? a.slice(5).replace(/[^a-z0-9/-]/gi, "") : ""; return v ? "#" + v : ""; }

// ------------------------------------------------------------------ window
function createWindow() {
  const shot = !!process.env.STOCK_SHOT;
  const win = new BrowserWindow({
    width: 1240, height: 820, minWidth: 420, minHeight: 480,
    frame: false,
    backgroundColor: "#0f1712",
    title: "Lynxiv Hub",
    icon: path.join(__dirname, "app", "icon.png"),
    show: false,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: !shot, offscreen: shot },
  });
  if (shot) {
    // test hook: render offscreen, save a screenshot, quit (window never shown)
    win.webContents.once("did-finish-load", () => setTimeout(async () => {
      if (process.env.STOCK_SHOT_JS) await win.webContents.executeJavaScript(process.env.STOCK_SHOT_JS);
      await new Promise((r) => setTimeout(r, 500));
      const img = await win.webContents.capturePage();
      fs.writeFileSync(process.env.STOCK_SHOT, img.toPNG());
      app.quit();
    }, 900));
  } else win.once("ready-to-show", () => win.show());
  // an app, not a web page: no pinch or Ctrl+scroll zoom
  win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
  win.webContents.on("zoom-changed", () => win.webContents.setZoomLevel(0));
  win.webContents.on("before-input-event", (ev, input) => { if ((input.control || input.meta) && ["+", "=", "-", "0"].includes(input.key)) ev.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => { openLink(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (ev, url) => { if (!url.startsWith(base)) { ev.preventDefault(); openLink(url); } });
  win.loadURL(base + (process.env.STOCK_SHOT_HASH || goHash(process.argv)));
  return win;
}

Menu.setApplicationMenu(null);
if (!process.env.STOCK_SHOT && !app.requestSingleInstanceLock()) app.quit(); // screenshot tests may run beside the real app
else {
  app.on("second-instance", (_e, argv) => {
    const w = BrowserWindow.getAllWindows()[0]; if (!w) return;
    if (w.isMinimized()) w.restore(); w.show(); w.focus();
    const h = goHash(argv);
    if (h) w.webContents.executeJavaScript(`location.hash = ""; location.hash = ${JSON.stringify(h)};`).catch(() => {});
  });
  app.whenReady().then(async () => {
    try { await ensureServer(); }
    catch (e) { if (e.message !== "not reachable") dialog.showErrorBox("Lynxiv Hub", "Couldn't start the hub server: " + e.message); app.quit(); return; }
    createWindow();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("will-quit", () => { try { server.flush(); } catch {} }); // when this app hosted the hub itself
}

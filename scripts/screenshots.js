// npm run screenshots: renders the demo data and saves the README screenshots to docs/screenshots/.
// Runs under Electron (offscreen), so no browser install is needed.
"use strict";
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const OUT = path.join(__dirname, "..", "docs", "screenshots");
const SHOTS = [
  ["home-desktop", 1360, 820, "#home"],
  ["projects-desktop", 1360, 820, "#projects", "Hub.Projects.open(Hub.S.builds.builds.find(b=>b.status==='active').id)"],
  ["ideas-desktop", 1360, 820, "#ideas"],
  ["shopping-phone", 390, 844, "#shopping"],
  ["stock-phone", 390, 844, "#stock"],
  ["labels-phone", 390, 844, "#stock", "Hub.Labels.open()"],
];
process.env.DEMO_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "lynxiv-shots-"));
process.env.PORT = "0";
app.disableHardwareAcceleration();
app.on("window-all-closed", () => {}); // keep running between shots
app.whenReady().then(async () => {
  const log = console.log; let url = null;
  console.log = (...a) => { const m = String(a[0]).match(/Open: (\S+)/); if (m) url = m[1]; };
  require("./demo.js");
  while (!url) await new Promise((r) => setTimeout(r, 100));
  console.log = log;
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, w, h, hash, js] of SHOTS) {
    const win = new BrowserWindow({ width: w, height: h, show: false, webPreferences: { offscreen: true, partition: "shot-" + name } });
    await win.loadURL(url + hash);
    await new Promise((r) => setTimeout(r, 1500));
    if (js) await win.webContents.executeJavaScript(js);
    await new Promise((r) => setTimeout(r, 700));
    fs.writeFileSync(path.join(OUT, name + ".png"), (await win.webContents.capturePage()).toPNG());
    win.destroy();
    log("saved", name);
  }
  app.exit(0);
});

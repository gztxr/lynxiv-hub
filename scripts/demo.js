// npm run demo: start Lynxiv Hub with made-up sample data in a temporary folder, so you can try it
// (or take screenshots) without touching your own data. Prints the address to open.
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const dir = process.env.DEMO_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "lynxiv-demo-"));
const fresh = !fs.existsSync(path.join(dir, "stock.json"));
process.env.STOCK_ON_HAND_DIR = dir;
process.env.STOCK_ON_HAND_PORT = process.env.PORT || "8790";
process.env.STOCK_ON_HAND_HOST = process.env.HOST || "127.0.0.1";
process.env.STOCK_LOG = process.env.STOCK_LOG || "0";

const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const ITEMS = [
  ["ESP32 DevKit V1", "Microcontrollers", "Drawer 1", 3, 1, "pcs", 5.9, "https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf"],
  ["Raspberry Pi Pico W", "Microcontrollers", "Drawer 1", 1, 1, "pcs", 6.5, ""],
  ["0.96\" OLED display (SSD1306)", "Displays", "Drawer 2", 2, 1, "pcs", 3.2, ""],
  ["WS2812B LED strip", "LEDs", "Shelf", 1, 0, "m", 4.0, ""],
  ["5mm LEDs (assorted)", "LEDs", "Parts box A", 40, 10, "pcs", 0.03, ""],
  ["Tactile push buttons", "Buttons & switches", "Parts box A", 12, 4, "pcs", 0.05, ""],
  ["On/off switch", "Buttons & switches", "Parts box A", 1, 2, "pcs", 0.2, ""],
  ["18650 Li-ion cell", "Power", "Drawer 3", 2, 2, "pcs", 3.5, ""],
  ["TP4056 USB-C charger board", "Power", "Drawer 3", 4, 1, "pcs", 0.6, ""],
  ["MT3608 boost converter", "Power", "Drawer 3", 0, 1, "pcs", 0.8, ""],
  ["DHT22 temperature/humidity sensor", "Sensors", "Drawer 2", 1, 0, "pcs", 3.9, ""],
  ["HC-SR501 PIR motion sensor", "Sensors", "Drawer 2", 2, 0, "pcs", 1.6, ""],
  ["Piezo buzzer", "Audio", "Parts box A", 3, 0, "pcs", 0.3, ""],
  ["SG90 servo", "Motors", "Shelf", 2, 0, "pcs", 1.9, ""],
  ["Perfboard 7x9 cm", "Prototyping", "Shelf", 5, 2, "pcs", 0.4, ""],
  ["Hookup wire 22AWG", "Prototyping", "Shelf", 1, 1, "spool", 6.0, ""],
];

(async () => {
  const server = require("../server.js");
  const { cfg } = await server.start();
  const base = `http://127.0.0.1:${cfg.port}/m/${cfg.token}/`;
  const call = (method, rel, body) => fetch(base + rel, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) }).then((r) => r.json());
  if (fresh) {
    for (const [name, category, location, qty, min, unit, price, datasheet] of ITEMS) await call("POST", "api/items", { name, category, location, qty, min, unit, price, datasheet });
    const a = await call("POST", "api/builds", { name: "Desk air monitor", steps: ["Wire the DHT22 to the ESP32", "Show readings on the OLED", "Log to a web page", "Print a case"], start: true });
    const aid = a.id || a.build?.id;
    if (aid) await call("POST", `api/builds/${aid}/step`, { index: 0, done: true });
    await call("POST", "api/builds", { from: "Battery-powered ESP32 base board" });
    await call("POST", "api/hub/shopping", { name: "M3 screws assortment", qty: 1, price: 7.5 });
    await call("POST", "api/hub/events", { title: "Makerspace open night", date: day(2), time: "19:00", repeat: "weekly", color: "teal", remind: 60 });
    await call("POST", "api/hub/routines", { name: "Clean the soldering tip", every: 1, unit: "week", next: day(0) });
    await call("POST", "api/hub/inbox", { text: "Idea: plant moisture alarm for the balcony" });
  }
  console.log(`\nLynxiv Hub demo running with sample data in ${dir}\n\n  Open: ${base}\n\nCtrl+C to stop. Your own data isn't touched.`);
})().catch((e) => { console.error(e); process.exit(1); });

#!/usr/bin/env node
// Waybar module for Lynxiv Hub: an icon with a count of things that need you, and a summary tooltip.
// Prints one line of JSON (Waybar "return-type": "json"). See README → Waybar.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const DATA = process.env.STOCK_ON_HAND_DIR || path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "stock-on-hand");
const ICON = ""; // cube (Font Awesome / Nerd Font)
// --image: for Waybar's "image" module (the logo, with a dot when something needs you): prints the
// picture's path on the first line and the tooltip on the second.
const IMAGE = process.argv.includes("--image");
const pic = (cls) => path.join(__dirname, "waybar", cls === "bad" ? "lynxiv-bad.png" : cls === "warn" ? "lynxiv-warn.png" : "lynxiv.png");
const out = (o) => {
  if (IMAGE) process.stdout.write(pic(o.class) + "\n" + (o.line || o.tooltip.replace(/<[^>]+>/g, "")).replace(/\s*\n\s*/g, " · ") + "\n");
  else process.stdout.write(JSON.stringify(o) + "\n");
  process.exit(0);
};
const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

(async () => {
  let cfg; try { cfg = JSON.parse(fs.readFileSync(path.join(DATA, "config.json"), "utf8")); } catch { return out({ text: ICON, tooltip: "Lynxiv Hub: no data folder yet", line: "Lynxiv Hub — no data yet (click to open)", class: "offline" }); }
  const base = cfg.remote || `http://127.0.0.1:${cfg.port || 8787}/m/${cfg.token}/`;
  const get = async (rel) => { const r = await fetch(base + rel, { signal: AbortSignal.timeout(2500) }); if (!r.ok) throw new Error(r.status); return r.json(); };
  let items, hub, builds;
  try { [items, hub, builds] = await Promise.all([get("api/items"), get("api/hub"), get("api/builds")]); }
  catch { return out({ text: ICON, tooltip: "Lynxiv Hub: server not reachable", line: "Lynxiv Hub — server not reachable (click to open)", class: "offline" }); }
  require(path.join(__dirname, "..", "app", "hub", "shared.js"));
  const D = globalThis.HubDates, today = D.today(), mods = hub.settings?.modules || {};
  const out_ = items.filter((i) => i.qty <= 0), low = items.filter((i) => i.qty > 0 && i.min > 0 && i.qty <= i.min);
  const due = mods.routines === false ? [] : (hub.routines || []).filter((r) => r.next <= today);
  const bs = builds.builds || [], active = bs.filter((b) => b.status === "active"), ready = bs.filter((b) => b.status === "ready");
  const events = mods.calendar === false ? [] : (hub.events || []).flatMap((e) => D.occurrences(e, today, today).map(() => e)).sort((a, b) => (a.time || "").localeCompare(b.time || ""));
  const buy = (hub.shopping || []).filter((x) => !x.done).length + low.length + out_.length;
  const need = out_.length + low.length + due.length;
  const L = ["<b>Lynxiv Hub</b>"];
  active.forEach((b) => { const n = b.steps.find((s) => !s.done); L.push(`󰏗  ${esc(b.name)}${n ? `\n      next: ${esc(n.text.slice(0, 60))}` : ""}`); });
  if (ready.length) L.push(`  ${ready.length} ready to start`);
  if (out_.length || low.length) L.push(`  ${[out_.length && out_.length + " out", low.length && low.length + " low"].filter(Boolean).join(", ")}: ${esc([...out_, ...low].slice(0, 4).map((i) => i.name).join(", "))}`);
  if (buy) L.push(`  ${buy} to buy`);
  if (due.length) L.push(`  ${esc(due.map((r) => r.name).join(", "))}`);
  events.slice(0, 3).forEach((e) => L.push(`  ${e.time ? e.time + "  " : ""}${esc(e.title)}`));
  if (L.length === 1) L.push("All clear");
  L.push("", "<small>Click: open · Right: quick capture · Middle: shopping</small>");
  // one line for the image module's tooltip
  const bits = [];
  if (active.length) bits.push(active.length === 1 ? `Building ${active[0].name}` : `${active.length} projects active`);
  if (out_.length) bits.push(`${out_.length} out of stock`);
  if (low.length) bits.push(`${low.length} low`);
  if (due.length) bits.push(`${due.length} routine${due.length > 1 ? "s" : ""} due`);
  if (events.length) bits.push(`${events.length} event${events.length > 1 ? "s" : ""} today`);
  if (buy) bits.push(`${buy} to buy`);
  const line = "Lynxiv Hub — " + (bits.length ? bits.join(", ") : "all clear") + "  (click: open, middle: quick capture)";
  out({ line, text: need ? `${ICON}  ${need}` : ICON, tooltip: L.join("\n"), class: out_.length ? "bad" : need ? "warn" : "ok", alt: need ? "attention" : "ok" });
})();

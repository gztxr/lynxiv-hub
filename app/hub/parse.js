// Reading things people paste or say, shared by the browser and the tests:
//   orders(text)      an order confirmation (email text or a shop's CSV) -> [{name, qty, price, code}]
//   quick(text)       "10 220 ohm resistors, drawer 2" -> {qty, name, location}
//   match(row, items) the stock item a line most likely means
//   wiring(rows, board) warnings for a build's wiring table
"use strict";
(function (root) {
  // ---------------------------------------------------------------- numbers and money
  const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
    fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100, dozen: 12, ein: 1, eine: 1, zwei: 2, drei: 3, vier: 4, "fünf": 5, sechs: 6, zehn: 10 };
  // "4,99", "1.234,50", "1,234.50", "4.99" -> number
  function num(s) {
    s = String(s).trim().replace(/\s/g, "");
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
    else s = s.replace(",", ".");
    const n = Number(s); return Number.isFinite(n) ? n : null;
  }
  const MONEY = /(?:€|eur|usd|\$|£|gbp|chf)\s*(\d[\d.,]*)|(\d[\d.,]*)\s*(?:€|eur\b|usd\b|\$|£|chf\b)/i;
  const money = (s) => { const m = String(s).match(MONEY); return m ? num(m[1] || m[2]) : null; };

  // ---------------------------------------------------------------- orders
  const NOISE = /\b(sub-?total|total|gesamt|summe|zwischensumme|shipping|versand|delivery|lieferung|tax|vat|mwst|ust|discount|rabatt|coupon|gutschein|order (number|no|#|id)|bestell(nummer|nr)|invoice|rechnung|payment|zahlung|paid|bezahlt|address|adresse|tracking|sendungsnummer|customer|kunde|thank|danke|dear|hallo|hello|hi |seller|verkäufer|store|shop:|estimated|voraussichtlich|unsubscribe|privacy|datenschutz|your order|confirmed|bestätigt|bestellung|view order|track)\b/i;
  const QTY_ONLY = /^(?:qty|quantity|menge|anzahl|stück|pcs|x)\s*[:.]?\s*(\d+)\s*(?:pcs|stück|st\.?|x)?$|^x\s*(\d+)$|^(\d+)\s*(?:x|pcs|stück|st\.?)$/i;
  const CODE = /\b(?:sku|lcsc|mpn|part(?:\s*(?:no|number|#))?|art(?:ikel)?\.?\s*-?(?:nr|nummer)?|item\s*(?:no|#))\s*[:#.]?\s*([A-Z0-9][A-Z0-9._/-]{2,})/i;

  function csvRows(text) {
    const delim = [";", "\t", ","].map((d) => [d, (text.split("\n")[0].match(new RegExp(d === "\t" ? "\t" : "\\" + d, "g")) || []).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cell = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); if (row.some((x) => x.trim())) rows.push(row); row = []; cell = ""; }
      else cell += c;
    }
    row.push(cell); if (row.some((x) => x.trim())) rows.push(row);
    return rows;
  }
  // a CSV export from a shop (LCSC, Mouser, Reichelt, DigiKey, AliExpress order exports…)
  function fromCsv(text) {
    const rows = csvRows(text); if (rows.length < 2) return null;
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (...names) => head.findIndex((h) => names.some((n) => (n instanceof RegExp ? n.test(h) : h === n)));
    const iName = col(/^(product|item|article|artikel|bezeichnung|description|beschreibung|title|name|produkt|product name|product title|artikelbezeichnung)$/, /descr|bezeich|product|artikel(?!.*nr)|title/);
    const iQty = col(/^(qty|quantity|menge|anzahl|order qty\.?|stück|amount|quantity ordered)$/, /qty|quant|menge|anzahl/);
    if (iName < 0 || iQty < 0) return null;
    const iPrice = col(/^(unit price|price|preis|einzelpreis|stückpreis|unit price\(.*\)|price each|ext\.? ?price)$/, /unit ?price|einzel|stück|price/);
    const iTotal = col(/^(total|total price|gesamt|gesamtpreis|ext\.? price|extended price|line total)$/);
    const iCode = col(/^(sku|lcsc|lcsc part ?#|mpn|manufacturer part ?(number|#)?|part ?(number|#|no\.?)|artikelnummer|art\.-?nr\.?|item ?#|mouser ?#|digi-?key part number)$/, /sku|lcsc|mpn|part ?n|artikelnr/);
    const out = [];
    for (const r of rows.slice(1)) {
      const name = (r[iName] || "").trim(); if (!name) continue;
      const qty = num((r[iQty] || "").replace(/[^\d.,]/g, "")) || 1;
      let price = iPrice >= 0 ? num((r[iPrice] || "").replace(/[^\d.,]/g, "")) : null;
      if ((price === null || iPrice === iTotal) && iTotal >= 0) { const t = num((r[iTotal] || "").replace(/[^\d.,]/g, "")); if (t !== null) price = t / qty; }
      out.push({ name: tidy(name), qty, price: price ? Math.round(price * 1000) / 1000 : 0, code: iCode >= 0 ? (r[iCode] || "").trim() : "" });
    }
    return out.length ? out : null;
  }
  const tidy = (s) => String(s).replace(/\s+/g, " ").replace(/^(?:[-–•*·]+|\d{1,2}[.)])\s+/, "").replace(/[,;:\s-]+$/, "").trim().slice(0, 120);

  // an order email, pasted as text. Lines look like one of:
  //   "2 x ESP32 DevKit V1   €9,98"     "ESP32 DevKit V1 x2 €9,98"     "ESP32 DevKit V1  Qty: 2  €4,99"
  //   "ESP32 DevKit V1" then "x2" / "Qty: 2" / "€4,99" on the next lines (AliExpress, Amazon)
  function fromText(text) {
    const lines = String(text).split(/\r?\n/).map((l) => l.replace(/ /g, " ").trim()).filter(Boolean);
    const out = []; let cur = null;
    const flush = () => { if (cur && cur.name) out.push(cur); cur = null; };
    for (const line of lines) {
      const q = line.match(QTY_ONLY);
      const onlyMoney = /^[^A-Za-z]*$/.test(line.replace(MONEY, "").replace(/(eur|usd|chf|gbp)/i, "")) && money(line) !== null;
      if (cur && q) { cur.qty = Number(q[1] || q[2] || q[3]); continue; }
      if (cur && onlyMoney) { if (!cur.lineTotal) cur.lineTotal = money(line); continue; }
      if (cur && /^(price|preis|unit price|einzelpreis|stückpreis|item price)\b/i.test(line) && money(line) !== null) { cur.lineTotal = money(line) * (cur.qty || 1); continue; }
      // "Color: black", "Size: 1m", "Farbe: rot": details of the line above
      if (cur && /^[A-Za-zäöüÄÖÜ ]{2,20}:\s*\S/.test(line) && !QTY_ONLY.test(line)) { const qm = line.match(/(\d+)\s*(?:pcs|stück|st\.?)\b/i); if (qm && cur.qty === 1 && !cur.packs) cur.packs = Number(qm[1]); continue; }
      const code = line.match(CODE);
      if (cur && code && line.replace(CODE, "").replace(/[^A-Za-z]/g, "").length < 3) { cur.code = code[1]; continue; }
      if (NOISE.test(line) && !/^\s*\d+\s*[x×]\s+\S/i.test(line)) { flush(); continue; }
      let m, qty = 1, name = line;
      if ((m = line.match(/^(\d{1,4})\s*[x×]\s*(.+)$/i))) { qty = Number(m[1]); name = m[2]; }
      else if ((m = line.match(/^(.+?)\s+[x×]\s*(\d{1,4})\b(.*)$/i))) { qty = Number(m[2]); name = m[1] + " " + m[3]; }
      else if ((m = line.match(/^(.+?)\s+(?:qty|menge|anzahl|quantity)\s*[:.]?\s*(\d{1,4})\b(.*)$/i))) { qty = Number(m[2]); name = m[1] + " " + m[3]; }
      else if ((m = line.match(/^(\d{1,4})\s+(?:pcs|stück|st\.?)\s+(.+)$/i))) { qty = Number(m[1]); name = m[2]; }
      const pr = money(name);
      name = tidy(name.replace(MONEY, " ").replace(/\b(eur|usd|chf|gbp)\b/gi, " "));
      if (name.replace(/[^A-Za-zÀ-ÿ]/g, "").length < 3) continue;
      flush();
      cur = { name, qty, price: 0, code: "", lineTotal: pr, sure: qty !== 1 || pr !== null || /\d\s*[x×]|[x×]\s*\d|qty|menge/i.test(line) };
    }
    flush();
    // lines with neither a count nor a price are probably headings, when other lines have them
    out.forEach((x) => { if (x.qty !== 1 || x.lineTotal) x.sure = true; });
    const list = out.some((x) => x.sure) ? out.filter((x) => x.sure) : out;
    return list.map((x) => ({ name: x.name, qty: x.qty, price: x.lineTotal ? Math.round((x.lineTotal / x.qty) * 1000) / 1000 : 0, code: x.code || "" }));
  }
  function orders(text) {
    const t = String(text || "").replace(/^﻿/, "").trim(); if (!t) return [];
    const first = t.split("\n")[0];
    if (/[;,\t]/.test(first) && t.split("\n").length > 1) { const c = fromCsv(t); if (c) return c; }
    return fromText(t);
  }

  // ---------------------------------------------------------------- matching a line to your stock
  const words = (s) => String(s).toLowerCase().replace(/[^a-z0-9äöüß.]+/g, " ").split(" ").filter((w) => w.length > 1);
  function match(row, items) {
    if (row.code) { const c = items.find((i) => i.code && i.code.toLowerCase() === row.code.toLowerCase()); if (c) return c; }
    const exact = items.find((i) => i.name.toLowerCase() === row.name.toLowerCase()); if (exact) return exact;
    const w = new Set(words(row.name)); if (!w.size) return null;
    let best = null, score = 0;
    for (const it of items) {
      const iw = words(it.name); if (!iw.length) continue;
      const hit = iw.filter((x) => w.has(x)).length;
      const s = hit / iw.length; // how much of your item's name appears in the line
      if (hit >= 2 && s > score) { best = it; score = s; }
      else if (hit === 1 && iw.length === 1 && iw[0].length >= 5 && s > score) { best = it; score = s * 0.8; }
    }
    return score >= 0.6 ? best : null;
  }

  // ---------------------------------------------------------------- quick add by voice / typing
  const PLACE = /\b(drawer|box|bin|shelf|bag|case|cabinet|tray|crate|tub|jar|schublade|kiste|fach|regal|tüte|kasten)\b/i;
  function quick(text) {
    let t = String(text || "").trim().replace(/[.!]+$/, ""); if (!t) return null;
    let location = "";
    // ", drawer 2" / " in drawer 2" / " in the blue box"
    const m = t.match(/^(.*?)(?:,\s*|\s+(?:in|into|at|to|im|in der|in die)\s+(?:the\s+|my\s+)?)([^,]*\b(?:drawer|box|bin|shelf|bag|case|cabinet|tray|crate|tub|jar|schublade|kiste|fach|regal|tüte|kasten)\b[^,]*)$/i);
    if (m && PLACE.test(m[2])) { t = m[1].trim(); location = m[2].trim().replace(/^(the|my)\s+/i, ""); location = location[0].toUpperCase() + location.slice(1); }
    let qty = null, name = t, mm;
    if ((mm = t.match(/^(\d+(?:[.,]\d+)?)\s*(?:x|×|pcs|pieces|stück)?\s+(.+)$/i))) { qty = num(mm[1]); name = mm[2]; }
    else if ((mm = t.match(/^(.+?)\s*(?:x|×)\s*(\d+)$/i))) { qty = Number(mm[2]); name = mm[1]; }
    else if ((mm = t.match(/^([a-zäöü]+)\s+(.+)$/i)) && WORDS[mm[1].toLowerCase()] && mm[2].length > 2) { qty = WORDS[mm[1].toLowerCase()]; name = mm[2]; }
    name = name.replace(/^(of|more|new)\s+/i, "").trim();
    if (!qty || !name || name.replace(/[^A-Za-zÀ-ÿ]/g, "").length < 2) return null;
    return { qty, name: name[0].toUpperCase() + name.slice(1), location };
  }

  // ---------------------------------------------------------------- wiring checks
  // pins that need care on common boards
  const BOARDS = [
    { test: /esp32-?c3/i, label: "ESP32-C3", pin: /^(?:gpio|io|d)?(\d{1,2})$/, flash: [12, 13, 14, 15, 16, 17], strap: [2, 8, 9], inputOnly: [] },
    { test: /esp32-?s3/i, label: "ESP32-S3", pin: /^(?:gpio|io|d)?(\d{1,2})$/, flash: [26, 27, 28, 29, 30, 31, 32], strap: [0, 3, 45, 46], inputOnly: [] },
    { test: /esp32|esp-?wroom|devkit|nodemcu-?32|esp32-?cam/i, label: "ESP32", pin: /^(?:gpio|io|d|p)?(\d{1,2})$/, flash: [6, 7, 8, 9, 10, 11], strap: [0, 2, 5, 12, 15], inputOnly: [34, 35, 36, 37, 38, 39] },
    { test: /esp8266|nodemcu|wemos|d1 ?mini/i, label: "ESP8266", pin: /^(?:gpio)?(\d{1,2})$/, flash: [6, 7, 8, 9, 10, 11], strap: [0, 2, 15], inputOnly: [], dmap: { d0: 16, d1: 5, d2: 4, d3: 0, d4: 2, d5: 14, d6: 12, d7: 13, d8: 15 } },
    { test: /pico|rp2040|rp2350/i, label: "Raspberry Pi Pico", pin: /^(?:gp|gpio)?(\d{1,2})$/, flash: [], strap: [], inputOnly: [], internal: [23, 24, 25, 29] },
  ];
  const SHARED = /^(gnd|ground|0v|vcc|vin|5v|3v3|3\.3v|vbus|vsys|v\+|v-|-|\+)$/i;
  const normPin = (p) => String(p || "").trim().toLowerCase().replace(/\s+/g, "").replace(/^pin/, "");
  function wiring(rows, board) {
    const b = BOARDS.find((x) => x.test.test(board || "")) || null;
    const out = [], seen = new Map();
    rows.forEach((r, i) => {
      const p = normPin(r.pin); if (!p) return;
      if (SHARED.test(p)) return;
      if (seen.has(p)) out.push({ row: i, level: "bad", text: `${r.pin} is already used for ${rows[seen.get(p)].to || "something else"}.` });
      else seen.set(p, i);
      if (!b) return;
      let n = null; const m = p.match(b.pin); if (m) n = Number(m[1]); if (b.dmap && b.dmap[p] !== undefined) n = b.dmap[p];
      if (n === null) return;
      if (b.flash.includes(n)) out.push({ row: i, level: "bad", text: `GPIO ${n} is wired to the flash chip on the ${b.label}. Using it will crash the board.` });
      else if (b.inputOnly.includes(n)) out.push({ row: i, level: "warn", text: `GPIO ${n} can only read on the ${b.label} (no output, no pull-up).` });
      else if (b.strap.includes(n)) out.push({ row: i, level: "warn", text: `GPIO ${n} sets the boot mode on the ${b.label}. Fine for most things, but don't pull it high or low at power-on.` });
      else if (b.internal && b.internal.includes(n)) out.push({ row: i, level: "warn", text: `GP${n} is used inside the ${b.label} (power, LED or VSYS sensing).` });
    });
    return { board: b ? b.label : "", warnings: out };
  }

  root.HubParse = { orders, quick, match, wiring, num, money };
})(typeof window !== "undefined" ? window : globalThis);

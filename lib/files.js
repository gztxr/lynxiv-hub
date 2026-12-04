// Datasheets (PDF) attached to parts. Stored next to the data as data/files/<id>.pdf.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

module.exports = function files(DATA_DIR) {
  const DIR = path.join(DATA_DIR, "files");
  const valid = (id) => /^[a-f0-9]{24}$/.test(String(id || ""));
  function save(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 64 || buf.subarray(0, 5).toString("latin1") !== "%PDF-") throw Object.assign(new Error("That isn't a PDF."), { status: 400 });
    fs.mkdirSync(DIR, { recursive: true });
    const id = crypto.randomBytes(12).toString("hex");
    fs.writeFileSync(path.join(DIR, id + ".pdf"), buf);
    return { id, size: buf.length };
  }
  const file = (name) => (/^[a-f0-9]{24}\.pdf$/.test(name) ? path.join(DIR, name) : null);
  function prune(used) {
    let n = 0;
    try { for (const f of fs.readdirSync(DIR)) { const p = path.join(DIR, f); if (!used.has(f.slice(0, 24)) && Date.now() - fs.statSync(p).mtimeMs > 864e5) { fs.unlinkSync(p); n++; } } } catch {}
    return n;
  }
  return { save, file, valid, prune, DIR };
};

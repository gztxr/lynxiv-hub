// Photos of parts and builds. The app shrinks them before upload; stored as JPEG files next to the data.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

module.exports = function photos(DATA_DIR) {
  const DIR = path.join(DATA_DIR, "photos");
  const valid = (id) => /^[a-f0-9]{24}$/.test(String(id || ""));
  function jpeg(b64, max) {
    const buf = Buffer.from(String(b64 || "").replace(/^data:image\/jpeg;base64,/, ""), "base64");
    if (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) throw Object.assign(new Error("That isn't a JPEG photo."), { status: 400 });
    if (buf.length > max) throw Object.assign(new Error("That photo is too large."), { status: 413 });
    return buf;
  }
  function save({ full, thumb }) {
    const f = jpeg(full, 6e6), t = jpeg(thumb, 6e5);
    fs.mkdirSync(DIR, { recursive: true });
    const id = crypto.randomBytes(12).toString("hex");
    fs.writeFileSync(path.join(DIR, id + ".jpg"), f);
    fs.writeFileSync(path.join(DIR, id + ".t.jpg"), t);
    return { id };
  }
  // "<id>.jpg" (full size) or "<id>.t.jpg" (thumbnail)
  const file = (name) => (/^[a-f0-9]{24}(\.t)?\.jpg$/.test(name) ? path.join(DIR, name) : null);
  // remove photos nothing points to any more (run occasionally; keeps a day of grace for undo)
  function prune(used) {
    let n = 0;
    try {
      for (const f of fs.readdirSync(DIR)) {
        const id = f.slice(0, 24), p = path.join(DIR, f);
        if (!used.has(id) && Date.now() - fs.statSync(p).mtimeMs > 864e5) { fs.unlinkSync(p); n++; }
      }
    } catch {}
    return n;
  }
  return { save, file, valid, prune, DIR };
};

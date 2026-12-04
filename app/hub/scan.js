// Scan with the phone camera inside the app: your QR labels open that part or place; a product barcode
// finds the part it belongs to, or lets you add a new part with that code.
// QR codes work everywhere (jsQR). Product barcodes (EAN/UPC/Code 128) need a browser with BarcodeDetector
// (Chrome on Android, desktop Chrome/Electron); iPhone Safari reads QR codes only.
"use strict";
(() => {
  const H = window.Hub, { el, icon, S } = H;
  let stream = null, raf = 0, detector = null, jsQR = null;

  async function reader() {
    if ("BarcodeDetector" in window) {
      try {
        const want = ["qr_code", "ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "data_matrix"];
        const have = await window.BarcodeDetector.getSupportedFormats();
        const f = want.filter((x) => have.includes(x));
        if (f.length) { detector = detector || new window.BarcodeDetector({ formats: f }); return { kind: "native", barcodes: f.some((x) => x !== "qr_code") }; }
      } catch {}
    }
    if (!jsQR) await new Promise((ok, bad) => { const sc = document.createElement("script"); sc.src = "vendor/jsQR.js"; sc.onload = ok; sc.onerror = bad; document.head.append(sc); });
    jsQR = window.jsQR; return { kind: "qr", barcodes: false };
  }
  function stop() { cancelAnimationFrame(raf); raf = 0; stream?.getTracks().forEach((t) => t.stop()); stream = null; }

  // onCode(text) instead of the default handling (used by the part editor's barcode field)
  function open(onCode) {
    H.sheet.open({ eyebrow: "Scan", title: onCode ? "Scan the part's barcode" : "Scan a label or barcode", onClose: stop, render: async (body) => {
      const box = el("div", "scan-box");
      const video = el("video"); video.setAttribute("playsinline", ""); video.muted = true; video.autoplay = true;
      const frame = el("div", "scan-frame");
      box.append(video, frame);
      const hint = el("p", "muted small scan-hint", "Point the camera at a QR label or a barcode.");
      body.append(box, hint);
      const manual = H.input({ placeholder: "Or type the code", inputMode: "text" });
      const mrow = el("div", "scan-manual"); mrow.append(manual, H.button("Go", "ghost", () => manual.value.trim() && done(manual.value.trim())));
      manual.addEventListener("keydown", (e) => { if (e.key === "Enter" && manual.value.trim()) done(manual.value.trim()); });
      body.append(mrow);
      let finished = false;
      const done = (text) => { if (finished) return; finished = true; navigator.vibrate?.(30); stop(); H.sheet.close(); onCode ? onCode(text) : handle(text); };
      let r;
      try { r = await reader(); } catch { hint.textContent = "The scanner couldn't load. Type the code instead."; return; }
      if (!r.barcodes) hint.textContent = "Point the camera at a QR label. (This browser reads QR codes only; type a product barcode below.)";
      if (!navigator.mediaDevices?.getUserMedia) { hint.textContent = "This browser can't use the camera here. Type the code instead."; box.remove(); return; }
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false }); }
      catch (e) { hint.textContent = e.name === "NotAllowedError" ? "Camera access was blocked. Allow it in your phone's settings for this app, or type the code." : "No camera found. Type the code instead."; box.remove(); return; }
      if (!H.sheet.isOpen) return stop();
      video.srcObject = stream; await video.play().catch(() => {});
      const c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true });
      let busy = false, last = 0;
      const loop = async (t) => {
        raf = requestAnimationFrame(loop);
        if (busy || t - last < 140 || video.readyState < 2) return;
        busy = true; last = t;
        try {
          if (r.kind === "native") { const found = await detector.detect(video); if (found[0]) return done(found[0].rawValue); }
          else {
            const w = Math.min(720, video.videoWidth), h = Math.round(video.videoHeight * (w / video.videoWidth));
            c.width = w; c.height = h; g.drawImage(video, 0, 0, w, h);
            const q = jsQR(g.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
            if (q && q.data) return done(q.data);
          }
        } catch {} finally { busy = false; }
      };
      raf = requestAnimationFrame(loop);
    } });
  }

  // what a scanned code means
  function handle(text) {
    const hash = text.includes("#") ? text.slice(text.indexOf("#") + 1) : "";
    if (/^(item|loc)\//.test(hash)) {
      if (hash.startsWith("item/")) H.Stock.openItem(decodeURIComponent(hash.slice(5)));
      else H.Stock.openPlace(decodeURIComponent(hash.slice(4)));
      return;
    }
    const it = S.items.find((x) => x.code && x.code === text);
    if (it) { H.Stock.openItem(it.id); return; }
    // an LCSC bag label or part number: look it up in the parts database
    if (H.PartsDb.lcscLabel(text)) { H.PartsDb.fromScan(text); return; }
    H.sheet.open({ eyebrow: "Scanned", title: "New code", render(body) {
      const code = el("p", "scan-code"); code.textContent = text; body.append(code);
      body.append(el("p", "muted", "None of your parts has this code yet."));
      const acts = el("div", "sheet-acts col");
      acts.append(H.button("New part with this code", "primary", () => H.Stock.edit(null, { code: text }), "plus"));
      acts.append(H.button("Add it to a part you have", "ghost", () => attach(text), "box"));
      if (/^https:\/\//.test(text)) { const a = el("a", "btn ghost", "Open the link"); a.href = text; a.target = "_blank"; a.rel = "noopener noreferrer"; a.prepend(icon("ext")); acts.append(a); }
      body.append(acts);
    } });
  }
  function attach(text) {
    let q = "";
    H.sheet.open({ eyebrow: "Scanned", title: "Which part is it?", render(body) {
      const s = H.input({ type: "search", placeholder: "Search your parts" }); s.setAttribute("autofocus", "");
      const ul = el("ul", "type-pick"); body.append(s, ul);
      const fill = () => {
        ul.replaceChildren();
        S.items.filter((i) => !q || i.name.toLowerCase().includes(q)).sort((a, b) => H.byName(a.name, b.name)).slice(0, 50).forEach((it) => {
          const li = el("li"); li.append(el("strong", null, it.name), el("small", null, it.location || ""));
          li.addEventListener("click", () => {
            const old = it.code || "";
            H.change({ op: "save", item: { id: it.id, code: text } }); H.sheet.close();
            H.undo(`Code added to ${it.name}`, () => H.change({ op: "save", item: { id: it.id, code: old } }));
          });
          ul.append(li);
        });
      };
      s.addEventListener("input", () => { q = s.value.trim().toLowerCase(); fill(); });
      fill();
    } });
  }

  H.Scan = { open, handle };
  H.captureHandlers.unshift({ label: "Scan", icon: "scan", make: () => open() });
})();

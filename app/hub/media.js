// Photos (take/pick, shrink, upload, view), swipe actions on list rows, and undo toasts.
"use strict";
(() => {
  const H = window.Hub, { el, icon } = H;

  // ---------------------------------------------------------------- undo
  // show what happened with an Undo button; fn puts it back
  H.undo = (msg, fn) => H.toast(msg, "Undo", fn);

  // ---------------------------------------------------------------- photos
  const url = (id, thumb) => `photos/${id}${thumb ? ".t" : ""}.jpg`;
  function shrink(img, max, q) {
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", q);
  }
  // opens the camera on the phone (or a file picker), returns the new photo id, or null
  function pick() {
    return new Promise((resolve) => {
      const f = el("input"); f.type = "file"; f.accept = "image/*"; f.setAttribute("capture", "environment");
      f.addEventListener("change", async () => {
        const file = f.files[0]; if (!file) return resolve(null);
        if (!H.S.online) { H.toast("Photos need your laptop to be reachable."); return resolve(null); }
        H.toast("Adding photo…");
        try {
          const src = URL.createObjectURL(file);
          const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });
          const body = { full: shrink(img, 1600, 0.82), thumb: shrink(img, 360, 0.75) };
          URL.revokeObjectURL(src);
          const r = await H.call("POST", "api/photos", body);
          H.toast("Photo added"); resolve(r.id);
        } catch (e) { H.toast(e.status ? e.message : "Couldn't add that photo."); resolve(null); }
      }, { once: true });
      f.click();
    });
  }
  // full-screen viewer
  function view(id) {
    const v = el("div", "photo-view"); v.setAttribute("role", "dialog");
    const img = new Image(); img.src = url(id); img.alt = "";
    const x = H.button("", "icon-btn", null, "x"); x.setAttribute("aria-label", "Close");
    v.append(img, x);
    const close = () => { v.remove(); document.removeEventListener("keydown", esc, true); };
    const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    v.addEventListener("click", close); document.addEventListener("keydown", esc, true);
    document.body.append(v);
  }
  // a row of thumbnails with an add button. get() -> ids, set(ids) saves.
  function strip({ get, set, label = "Add photo", max = 60 }) {
    const box = el("div", "photo-strip");
    const draw = () => {
      box.replaceChildren();
      get().forEach((id) => {
        const t = el("button", "photo-th"); t.type = "button"; t.setAttribute("aria-label", "Open photo");
        const img = new Image(); img.src = url(id, true); img.alt = ""; img.loading = "lazy"; t.append(img);
        t.addEventListener("click", () => view(id));
        const rm = el("button", "photo-rm"); rm.type = "button"; rm.setAttribute("aria-label", "Remove photo"); rm.append(icon("x"));
        rm.addEventListener("click", (e) => { e.stopPropagation(); const before = get(); set(before.filter((x) => x !== id)); draw(); H.undo("Photo removed", () => { set(before); draw(); }); });
        const w = el("div", "photo-wrap"); w.append(t, rm); box.append(w);
      });
      if (get().length < max) {
        const add = el("button", "photo-add"); add.type = "button"; add.append(icon("camera"), el("span", null, label));
        add.addEventListener("click", async () => { const id = await pick(); if (id) { set([...get(), id]); draw(); } });
        box.append(add);
      }
    };
    draw(); return box;
  }
  H.Photos = { pick, view, strip, url };

  // ---------------------------------------------------------------- swipe
  // swipe a row sideways to act on it (touch only). opts.right / opts.left = {label, icon, cls, fn}
  function swipe(row, opts) {
    if (!matchMedia("(pointer: coarse)").matches) return row;
    row.classList.add("swipeable");
    let x0 = 0, y0 = 0, dx = 0, mode = null, under = null, swiped = 0;
    const TH = 84;
    // a swipe must not also count as a tap on the row
    row.addEventListener("click", (e) => { if (Date.now() - swiped < 450) { e.stopPropagation(); e.preventDefault(); } }, true);
    row.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; mode = null; }, { passive: true });
    row.addEventListener("touchmove", (e) => {
      const mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
      if (!mode) { if (Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my) * 1.4) mode = "x"; else if (Math.abs(my) > 10) mode = "y"; }
      if (mode !== "x") return;
      const side = mx > 0 ? opts.right : opts.left;
      if (!side) { dx = 0; row.style.transform = ""; return; }
      if (!under) { under = el("div", "swipe-under"); row.parentElement.insertBefore(under, row); }
      under.className = "swipe-under " + (mx > 0 ? "r " : "l ") + (side.cls || "") + (Math.abs(mx) > TH ? " go" : "");
      under.replaceChildren(icon(side.icon), el("span", null, side.label));
      under.style.top = row.offsetTop + "px"; under.style.left = row.offsetLeft + "px"; under.style.width = row.offsetWidth + "px"; under.style.height = row.offsetHeight + "px";
      dx = mx; row.style.transition = "none"; row.style.transform = `translateX(${mx}px)`;
    }, { passive: true });
    const end = () => {
      if (mode !== "x") return;
      const side = dx > 0 ? opts.right : opts.left, fire = side && Math.abs(dx) > TH;
      row.style.transition = "transform .18s ease"; row.style.transform = "";
      setTimeout(() => { under?.remove(); under = null; }, 180);
      if (fire) { navigator.vibrate?.(8); side.fn(); }
      if (Math.abs(dx) > 6) swiped = Date.now();
      mode = null;
    };
    row.addEventListener("touchend", end); row.addEventListener("touchcancel", end);
    return row;
  }
  H.swipe = swipe;
})();

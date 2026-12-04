// Inbox: everything you quick-captured, waiting to be sorted into the right place.
"use strict";
(() => {
  const H = window.Hub, { el, icon, S } = H;

  function age(t) {
    const m = Math.floor((Date.now() - t) / 60000);
    if (m < 1) return "just now"; if (m < 60) return m + " min ago";
    const h = Math.floor(m / 60); if (h < 24) return h + " h ago";
    const d = Math.floor(h / 24); return d === 1 ? "yesterday" : d + " days ago";
  }

  function render(root) {
    const list = [...(S.hub.inbox || [])].sort((a, b) => b.created - a.created);
    H.header(root, { eyebrow: "Inbox", title: list.length ? `${list.length} to sort` : "Inbox zero", sub: "Capture fast, sort later. Each thing becomes an event, a routine, a project or a stock item, or just gets ticked off." });
    const form = el("form", "inline-capture big");
    const inp = H.input({ placeholder: "Capture a thought…", enterKeyHint: "done" });
    form.append(inp, H.button("Add", "primary", null, "plus"));
    form.addEventListener("submit", (e) => { e.preventDefault(); const v = inp.value.trim(); if (!v) return; H.save("inbox", { text: v, created: Date.now() }); inp.value = ""; H.render(false); H.$("view").querySelector(".inline-capture input")?.focus(); });
    root.append(form);
    if (!list.length) { H.empty(root, "Nothing waiting", "When something pops into your head, hit the ⚡ button (or Ctrl K) and get it out of your head in two seconds."); return; }
    const ul = el("ul", "inbox-list");
    list.forEach((x) => {
      const li = el("li", "card in-row");
      const tx = el("div", "in-tx"); tx.append(el("p", null, x.text), el("small", null, age(x.created)));
      const acts = el("div", "in-acts");
      H.captureHandlers.forEach((h) => {
        const b = H.button(h.label, "chip small", () => h.make(x.text, () => H.del("inbox", x.id)), h.icon);
        b.title = "Turn into " + h.label.toLowerCase(); acts.append(b);
      });
      const done = H.button("Done", "chip small ok", () => { H.del("inbox", x.id); H.toast("Ticked off", "Undo", () => H.save("inbox", x)); }, "check");
      acts.append(done);
      li.append(tx, acts); ul.append(li);
    });
    root.append(ul);
  }

  H.view({ id: "inbox", label: "Inbox", icon: "inbox", order: 8, group: "Life", module: "inbox", blurb: "Quick captures to sort", render,
    badge: () => { const n = (S.hub.inbox || []).length; return n ? { text: String(n) } : ""; } });
})();

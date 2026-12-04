// Routines: repeating chores. Tick one off and it comes back after its interval.
"use strict";
(() => {
  const H = window.Hub, { el, icon, D, S } = H;
  const UNITS = [["day", "days"], ["week", "weeks"], ["month", "months"], ["year", "years"]];

  function dueText(r) {
    const n = D.diffDays(D.today(), r.next);
    if (n < -1) return { text: `${-n} days overdue`, cls: "over" };
    if (n === -1) return { text: "1 day overdue", cls: "over" };
    if (n === 0) return { text: "Due today", cls: "today" };
    if (n === 1) return { text: "Tomorrow", cls: "" };
    return { text: `In ${n} days`, cls: "" };
  }
  function row(r, compact) {
    const li = el("li", "r-row");
    const cb = el("button", "check"); cb.type = "button"; cb.setAttribute("aria-label", "Done: " + r.name);
    cb.addEventListener("click", (e) => {
      e.stopPropagation(); cb.classList.add("on"); cb.append(icon("check"));
      setTimeout(() => {
        const at = Date.now(); const before = { ...r };
        H.change({ op: "rdone", id: r.id, at });
        H.toast(`Done. Next: ${H.dayLabel(D.routineDone(r, at).next).toLowerCase()}`, "Undo", () => H.save("routines", before));
      }, 250);
    });
    const tx = el("span", "r-tx"); tx.append(el("strong", null, r.name));
    const due = dueText(r);
    const sub = el("small"); sub.append(el("span", "due " + due.cls, due.text), " · " + D.every(r).toLowerCase());
    tx.append(sub);
    li.append(cb, tx);
    if (!compact) {
      const sk = H.button("", "icon ghost", (e) => { e.stopPropagation(); const before = { ...r }; H.change({ op: "rskip", id: r.id }); H.undo(`Skipped ${r.name}`, () => H.save("routines", before)); }, "skip");
      sk.title = "Skip this time"; sk.setAttribute("aria-label", "Skip " + r.name); li.append(sk);
    }
    li.addEventListener("click", () => edit(r));
    H.swipe(li, { right: { label: "Done", icon: "check", cls: "ok", fn: () => cb.click() } });
    return li;
  }

  function render(root) {
    const list = [...(S.hub.routines || [])].sort((a, b) => a.next.localeCompare(b.next) || H.byName(a.name, b.name));
    const t = D.today();
    const due = list.filter((r) => r.next <= t), later = list.filter((r) => r.next > t);
    H.header(root, { eyebrow: "Routines", title: due.length ? `${due.length} due today` : "All caught up", sub: "Repeating things you don't want to keep in your head.",
      actions: [H.button("New routine", "primary", () => edit(null), "plus")] });
    if (!list.length) {
      H.empty(root, "No routines yet", "Add things that repeat, like “Water plants every 3 days” or “Clean the soldering tip every week”. Tick them off and they come back on their own.",
        H.button("Add your first routine", "primary", () => edit(null), "plus"));
      const ex = el("div", "chips-row");
      [["Water plants", 3, "day"], ["Clean soldering tip", 1, "week"], ["Back up laptop", 1, "month"], ["Change bed sheets", 2, "week"], ["Take out recycling", 1, "week"]].forEach(([n, e, u]) =>
        ex.append(H.button(n, "chip", () => { H.save("routines", { name: n, every: e, unit: u, next: t, created: Date.now(), history: [] }); H.toast("Added " + n); })));
      root.append(el("p", "muted center", "Or tap one to add it:"), ex);
      return;
    }
    if (due.length) { const s = H.section(root, "Due"); const ul = el("ul", "card rlist big"); due.forEach((r) => ul.append(row(r))); s.append(ul); }
    if (later.length) { const s = H.section(root, "Coming up"); const ul = el("ul", "card rlist big"); later.forEach((r) => ul.append(row(r))); s.append(ul); }
  }

  function edit(r, preset) {
    const isNew = !r;
    const x = r ? { ...r } : { name: "", every: 1, unit: "week", next: D.today(), note: "", history: [], created: Date.now(), ...(preset || {}) };
    H.sheet.open({ eyebrow: isNew ? "New routine" : "Routine", title: isNew ? "Something that repeats" : x.name, render(body) {
      const name = H.input({ placeholder: "e.g. Water plants", value: x.name, maxLength: 120 }); name.setAttribute("autofocus", "");
      const every = H.input({ type: "number", min: 1, max: 365, value: x.every, inputMode: "numeric" });
      const unit = H.select(UNITS, x.unit);
      const ev = el("div", "two"); ev.append(H.field("Every", every), H.field(" ", unit));
      const next = H.input({ type: "date", value: x.next });
      const note = H.input({ tag: "textarea", rows: 2, value: x.note || "", placeholder: "Optional details" });
      body.append(H.field("What", name), ev, H.field(isNew ? "First time" : "Next due", next, "After you tick it off, the next date is counted from that day."), H.field("Notes", note));
      if (!isNew && x.history?.length) {
        const last = x.history.slice(-5).reverse().map((t) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" })).join(", ");
        body.append(el("p", "muted small", `Done ${H.plural(x.history.length, "time")}. Last: ${last}`));
      }
      const acts = el("div", "sheet-acts");
      acts.append(H.button(isNew ? "Add routine" : "Save", "primary", () => {
        if (!name.value.trim()) { name.focus(); name.classList.add("invalid"); return; }
        H.save("routines", { ...x, name: name.value.trim(), every: Math.max(1, Number(every.value) || 1), unit: unit.value, next: next.value || D.today(), note: note.value.trim() });
        H.sheet.close(); H.toast(isNew ? "Routine added" : "Saved"); preset?.onSaved?.();
      }, "check"));
      if (!isNew) acts.append(H.dangerButton("Delete", () => { H.del("routines", x.id); H.sheet.close(); H.toast("Deleted " + x.name, "Undo", () => H.save("routines", x)); }));
      body.append(acts);
    } });
  }

  H.Routines = { row, edit };
  H.captureHandlers.push({ label: "Routine", icon: "repeat", module: "routines", make: (text, onSaved) => edit(null, { name: text, onSaved }) });
  H.view({
    id: "routines", label: "Routines", icon: "repeat", order: 6, group: "Life", module: "routines", blurb: "Chores that come back",
    badge: () => { const n = (S.hub.routines || []).filter((r) => r.next <= D.today()).length; return n ? { text: String(n), cls: "hot" } : ""; }, render,
  });
})();

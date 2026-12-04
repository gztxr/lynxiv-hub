// Calendar: month view, day agenda, repeating events, reminders (via the iPhone Calendar subscription).
"use strict";
(() => {
  const H = window.Hub, { el, icon, D, S } = H;
  let month = D.today().slice(0, 7);   // "YYYY-MM"
  let selected = D.today();
  const COLORS = [["violet", "Violet"], ["gold", "Gold"], ["teal", "Teal"], ["rose", "Rose"]];
  const REMIND = [["", "No alert"], ["0", "At the time"], ["5", "5 min before"], ["15", "15 min before"], ["30", "30 min before"], ["60", "1 hour before"], ["120", "2 hours before"], ["1440", "1 day before"], ["2880", "2 days before"]];
  const REPEAT = [["none", "Doesn't repeat"], ["daily", "Every day"], ["weekly", "Every week"], ["monthly", "Every month"], ["yearly", "Every year"]];

  const UNIT = { daily: "day", weekly: "week", monthly: "month", yearly: "year" };
  function repeatLabel(ev) {
    if (!ev.repeat || ev.repeat === "none") return "";
    return ev.interval > 1 ? `every ${ev.interval} ${UNIT[ev.repeat]}s` : REPEAT.find((x) => x[0] === ev.repeat)[1].toLowerCase();
  }
  // occurrences of all events (plus routines that fall due) on one day, sorted by time
  function on(day) { return range(day, day).get(day) || []; }
  function range(from, to) {
    const m = new Map();
    const add = (d, o) => { if (!m.has(d)) m.set(d, []); m.get(d).push(o); };
    (S.hub.events || []).forEach((ev) => D.occurrences(ev, from, to).forEach((d) => add(d, { kind: "event", ev, date: d })));
    (S.hub.routines || []).forEach((r) => { const d = r.next < D.today() ? D.today() : r.next; if (d >= from && d <= to) add(d, { kind: "routine", r, date: d }); });
    for (const l of m.values()) l.sort((a, b) => (a.kind === "routine") - (b.kind === "routine") || (a.ev?.time || "").localeCompare(b.ev?.time || ""));
    return m;
  }
  function row(o) {
    const li = el("li", "ag-row " + (o.kind === "event" ? "c-" + o.ev.color : "routine"));
    const tm = el("span", "ag-time");
    if (o.kind === "event") {
      tm.textContent = o.ev.time ? H.timeLabel(o.ev.time) : "All day";
      const tx = el("span", "ag-tx"); tx.append(el("strong", null, o.ev.title));
      const sub = [o.ev.endTime ? "until " + H.timeLabel(o.ev.endTime) : "", repeatLabel(o.ev), o.ev.location, o.ev.note].filter(Boolean).join(" · ");
      if (sub) tx.append(el("small", null, sub));
      li.append(el("i", "ag-bar"), tm, tx);
      if (o.ev.remind !== null && o.ev.remind !== undefined) { const b = el("span", "ag-bell"); b.append(icon("bell")); li.append(b); }
      li.addEventListener("click", () => edit(o.ev));
    } else {
      tm.append(icon("repeat"));
      const tx = el("span", "ag-tx"); tx.append(el("strong", null, o.r.name), el("small", null, "Routine · " + D.every(o.r).toLowerCase()));
      li.append(el("i", "ag-bar"), tm, tx);
      li.addEventListener("click", () => H.go("routines"));
    }
    li.tabIndex = 0; li.addEventListener("keydown", (e) => { if (e.key === "Enter") li.click(); });
    return li;
  }

  function render(root) {
    const first = D.parse(month + "-01");
    const title = first.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    const nav = el("div", "cal-nav");
    nav.append(H.button("", "icon ghost", () => shift(-1), "left"), H.button("Today", "ghost small", () => { month = D.today().slice(0, 7); selected = D.today(); H.render(false); }), H.button("", "icon ghost", () => shift(1), "right"));
    H.header(root, { eyebrow: "Calendar", title, actions: [nav, H.button("New event", "primary", () => edit(null, { date: selected }), "plus"), H.button("", "icon ghost", subscribe, "link")] });

    const wrap = el("div", "cal-wrap"); root.append(wrap);
    // month grid, weeks start on Monday
    const grid = el("div", "cal-grid");
    ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].forEach((d) => grid.append(el("div", "cal-dow", d)));
    const lead = (first.getDay() + 6) % 7;
    const start = D.addDays(month + "-01", -lead);
    const end = D.addDays(start, 41);
    const occ = range(start, end);
    const t = D.today();
    for (let i = 0; i < 42; i++) {
      const d = D.addDays(start, i);
      const c = el("button", "cal-day" + (d.slice(0, 7) !== month ? " other" : "") + (d === t ? " today" : "") + (d === selected ? " sel" : ""));
      c.type = "button"; c.setAttribute("aria-label", D.parse(d).toDateString());
      c.append(el("span", "cal-num", String(Number(d.slice(8)))));
      const list = occ.get(d) || [];
      const evs = el("span", "cal-evs");
      list.slice(0, 3).forEach((o) => evs.append(el("span", "cal-ev " + (o.kind === "event" ? "c-" + o.ev.color : "routine"), o.kind === "event" ? (o.ev.time ? o.ev.time + " " : "") + o.ev.title : o.r.name)));
      if (list.length > 3) evs.append(el("span", "cal-more", "+" + (list.length - 3)));
      c.append(evs);
      c.addEventListener("click", () => { if (selected === d && !matchMedia("(pointer: coarse)").matches) return edit(null, { date: d }); selected = d; if (d.slice(0, 7) !== month) month = d.slice(0, 7); H.render(false); });
      c.addEventListener("dblclick", () => edit(null, { date: d }));
      grid.append(c);
      if (i === 34 && D.addDays(start, 35).slice(0, 7) !== month) break; // 5 weeks are enough this month
    }
    wrap.append(grid);

    // agenda for the selected day
    const day = el("section", "card cal-day-panel");
    const h = el("div", "card-h"); h.append(el("h2", null, H.dayLabel(selected)));
    h.append(H.button("Add", "ghost small", () => edit(null, { date: selected }), "plus"));
    day.append(h);
    const list = occ.get(selected) || on(selected);
    if (list.length) { const ul = el("ul", "agenda"); list.forEach((o) => ul.append(row(o))); day.append(ul); }
    else day.append(el("p", "muted", "Nothing planned."));
    // what's coming
    const upcoming = [];
    const ahead = range(D.addDays(selected, 1), D.addDays(selected, 14));
    [...ahead.keys()].sort().forEach((d) => ahead.get(d).filter((o) => o.kind === "event").forEach((o) => upcoming.push(o)));
    if (upcoming.length) {
      day.append(el("div", "mini-h", "Next two weeks"));
      const ul = el("ul", "agenda dim");
      upcoming.slice(0, 6).forEach((o) => { const r = row(o); r.querySelector(".ag-time").textContent = D.parse(o.date).toLocaleDateString(undefined, { weekday: "short" }) + " " + Number(o.date.slice(8)); ul.append(r); });
      day.append(ul);
    }
    wrap.append(day);
  }
  function shift(n) { month = D.addMonths(month + "-01", n).slice(0, 7); H.render(false); }

  // ---------------------------------------------------------------- event editor
  const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  const fromMin = (n) => String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");
  function edit(ev, preset) {
    const isNew = !ev;
    const e = ev ? { ...ev } : { title: "", date: D.today(), time: "", endTime: "", repeat: "none", until: "", remind: null, note: "", color: "violet", ...(preset || {}) };
    H.sheet.open({ eyebrow: isNew ? "New event" : "Event", title: isNew ? "Add to calendar" : e.title, render(body) {
      const title = H.input({ placeholder: "What's happening?", value: e.title, maxLength: 160 }); title.setAttribute("autofocus", "");
      const date = H.input({ type: "date", value: e.date });
      let allDay = !e.time;
      const time = H.input({ type: "time", value: e.time || "09:00" });
      const plusHour = (t) => { const [h, m] = (t || "09:00").split(":").map(Number); return String(Math.min(23, h + 1)).padStart(2, "0") + ":" + String(m).padStart(2, "0"); };
      const endT = H.input({ type: "time", value: e.endTime || (isNew ? plusHour(e.time) : "") });
      // moving the start keeps the length; an end before the start becomes start + 1 hour
      let len = null;
      time.addEventListener("focus", () => { if (endT.value && time.value) len = toMin(endT.value) - toMin(time.value); });
      time.addEventListener("change", () => { if (!time.value) return; if (len !== null && len > 0) endT.value = fromMin(Math.min(toMin(time.value) + len, 23 * 60 + 59)); else if (!endT.value || endT.value <= time.value) endT.value = plusHour(time.value); });
      const times = el("div", "two"); times.append(H.field("Starts", time), H.field("Ends", endT));
      times.hidden = allDay;
      const ad = H.segmented([[true, "All day"], [false, "At a time"]], allDay, (v) => { allDay = v; times.hidden = v; });
      const rep = H.select(REPEAT, e.repeat);
      const until = H.input({ type: "date", value: e.until || "" });
      const untilF = H.field("Repeat until (optional)", until); untilF.hidden = e.repeat === "none";
      rep.addEventListener("change", () => (untilF.hidden = rep.value === "none"));
      const rem = H.select(REMIND, e.remind === null || e.remind === undefined ? "" : String(e.remind));
      let color = e.color;
      const col = el("div", "swatches");
      COLORS.forEach(([c, l]) => { const b = el("button", "sw c-" + c); b.type = "button"; b.title = l; b.setAttribute("aria-label", l); b.setAttribute("aria-pressed", String(c === color)); b.addEventListener("click", () => { color = c; col.querySelectorAll(".sw").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); }); col.append(b); });
      const note = H.input({ tag: "textarea", rows: 3, value: e.note || "", placeholder: "Who, what to bring…" });
      const place = H.input({ value: e.location || "", placeholder: "Optional", maxLength: 300 });
      if (e.interval > 1) { const o = rep.querySelector(`option[value="${e.repeat}"]`); if (o) o.textContent = `Every ${e.interval} ${UNIT[e.repeat]}s`; }
      body.append(H.field("Title", title), H.field("Date", date), ad, times, H.field("Repeat", rep), untilF,
        H.field("Alert", rem, "Alerts ring through the iPhone Calendar app once it syncs with the hub (link icon at the top)."), H.field("Place", place), H.field("Colour", col), H.field("Notes", note));
      const acts = el("div", "sheet-acts");
      acts.append(H.button(isNew ? "Add event" : "Save", "primary", () => {
        if (!title.value.trim()) { title.focus(); title.classList.add("invalid"); return; }
        if (!date.value) { date.focus(); return; }
        if (!allDay && endT.value && time.value && endT.value <= time.value) { endT.focus(); endT.classList.add("invalid"); return H.toast("The end is before the start."); }
        const out = { ...e, title: title.value.trim(), date: date.value, time: allDay ? "" : time.value, endTime: allDay ? "" : endT.value, repeat: rep.value, until: rep.value === "none" ? "" : until.value,
          remind: rem.value === "" ? null : Number(rem.value), color, note: note.value.trim(), location: place.value.trim(), created: e.created || Date.now(),
          interval: rep.value === e.repeat ? e.interval || 1 : 1, except: rep.value === e.repeat && date.value === e.date ? e.except || [] : [] };
        H.save("events", out); selected = out.date; month = out.date.slice(0, 7);
        H.sheet.close(); H.toast(isNew ? "Added to your calendar" : "Saved");
        preset?.onSaved?.();
      }, "check"));
      if (!isNew) acts.append(H.dangerButton(e.repeat !== "none" ? "Delete all repeats" : "Delete", () => { H.del("events", e.id); H.sheet.close(); H.toast("Deleted " + e.title, "Undo", () => H.save("events", e)); }));
      body.append(acts);
    } });
  }

  // two-way sync with the iPhone Calendar (CalDAV), or a read-only subscription
  async function subscribe() {
    let base = "";
    try { base = (await H.call("GET", "api/link")).base; } catch { return H.toast("Your laptop needs to be reachable for this."); }
    const u = new URL(base), key = u.pathname.split("/").filter(Boolean)[1] || "";
    const copyRow = (label, value, secret) => {
      const r = el("div", "sync-row"); const tx = el("span", "r-tx"); tx.append(el("small", null, label), el("strong", secret ? "mono secret" : "mono", value));
      r.append(tx, H.button("Copy", "ghost small", async () => { try { await navigator.clipboard.writeText(value); H.toast(label + " copied"); } catch { H.toast("Couldn't copy. Long-press to select it."); } }, "copy"));
      return r;
    };
    H.sheet.open({ eyebrow: "Calendar", title: "Sync with iPhone Calendar", render(body) {
      body.append(el("p", "lead", "Your hub events show up in the iPhone Calendar app as a calendar called “Lynxiv Hub”, with their alerts. Events you add, move or delete there come back to the hub."));
      if (u.protocol !== "https:") body.append(el("p", "warn-note", "Your hub link isn't https yet. Run “tailscale serve --bg 8787” on your laptop first, then open this again."));
      const ol = el("ol", "steps-num sync-steps");
      ["Open Settings → Apps → Calendar → Calendar Accounts → Add Account.", "Tap Other → Add CalDAV Account.", "Fill in the three fields below, then tap Next.", "Leave Calendars on and tap Save. In the Calendar app, the “Lynxiv Hub” calendar appears."].forEach((t) => ol.append(el("li", null, t)));
      body.append(ol);
      const box = el("div", "card sync-box");
      box.append(copyRow("Server", u.host), copyRow("User name", "hub"), copyRow("Password (your hub key)", key, true));
      body.append(box);
      body.append(el("p", "muted small", "If iPhone says it can't verify the account, open Advanced Settings and set the Account URL to the address below."));
      body.append(copyRow("Account URL", base + "dav/"));
      body.append(el("p", "muted small", "The phone checks for changes every 15 minutes, and whenever you open the Calendar app (pull down on the list to check right away). Your phone needs to reach the laptop, e.g. with Tailscale on."));
      body.append(el("h3", "sub-h", "Only show hub events (read-only)"));
      body.append(el("p", "muted small", "A simpler option: subscribe to a copy that the phone can't change."));
      const a = el("a", "btn ghost small", "Subscribe instead"); a.href = "webcal://" + u.host + u.pathname + "calendar.ics"; body.append(a);
    } });
  }

  H.Cal = { on, row, edit, range };
  H.captureHandlers.push({ label: "Event", icon: "cal", module: "calendar", make: (text, onSaved) => edit(null, { title: text, date: D.today(), onSaved }) });
  H.view({
    id: "calendar", label: "Calendar", icon: "cal", order: 5, group: "Life", module: "calendar", blurb: "Events, repeats and alerts", render,
    badge: () => { const n = on(D.today()).filter((o) => o.kind === "event").length; return n ? { text: String(n) } : ""; },
  });
})();

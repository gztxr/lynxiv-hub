// Home: the weekly overview. Four numbers, focus hours per day, how the week splits between projects and
// everything else, a "heads up" card with things worth knowing, a focus timer and what's coming up.
"use strict";
(() => {
  const H = window.Hub, { el, icon, D, S } = H;
  const NS = "http://www.w3.org/2000/svg";
  const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  const weekStart = (t) => D.addDays(t, -((D.parse(t).getDay() + 6) % 7));
  const hrs = (m) => (m >= 600 ? Math.round(m / 60) : Math.round(m / 6) / 10);
  const sessions = () => S.hub.sessions || [];
  const minsOn = (day, f = () => true) => sessions().filter((s) => D.ymd(new Date(s.start)) === day && f(s)).reduce((t, s) => t + H.Focus.mins(s), 0);

  // how much you did each day: stock changes (from the hub), focus, routines, notes, finished projects
  function activity() {
    const n = new Map(), add = (t, k = 1) => { if (!t) return; const d = D.ymd(new Date(t)); n.set(d, (n.get(d) || 0) + k); };
    Object.entries(H.Analytics.stats()?.activity || {}).forEach(([d, k]) => n.set(d, (n.get(d) || 0) + k));
    sessions().forEach((s) => { const m = H.Focus.mins(s); if (m >= 5) add(s.start, 1 + Math.floor(m / 30)); });
    (S.hub.routines || []).forEach((r) => (r.history || []).forEach((t) => add(t)));
    (S.hub.inbox || []).forEach((x) => add(x.created));
    (S.builds.builds || []).forEach((b) => { if (b.status === "done") add(b.finished, 3); });
    return n;
  }
  function streaks(n) {
    const t = D.today(); let cur = 0, best = 0, run = 0;
    let d = n.get(t) ? t : D.addDays(t, -1);
    while (n.get(d)) { cur++; d = D.addDays(d, -1); }
    for (let i = 371; i >= 0; i--) { if (n.get(D.addDays(t, -i))) { run++; best = Math.max(best, run); } else run = 0; }
    return [cur, best];
  }

  // GitHub-style graph: one square per day, a column per week, darker for busier days
  function graph(n) {
    const t = D.today(), weeks = innerWidth < 700 ? 20 : innerWidth < 1100 ? 36 : 53;
    const end = D.addDays(t, 6 - ((D.parse(t).getDay() + 6) % 7)); // the Sunday of this week
    const start = D.addDays(end, -(weeks * 7 - 1));
    const vals = []; for (let d = start; d <= end; d = D.addDays(d, 1)) vals.push([d, d > t ? -1 : n.get(d) || 0]);
    const max = Math.max(1, ...vals.map(([, v]) => v));
    const lvl = (v) => (v <= 0 ? 0 : Math.min(4, Math.ceil((v / max) * 4)));
    const total = vals.reduce((a, [, v]) => a + Math.max(0, v), 0);
    const [cur, best] = streaks(n);

    const c = el("section", "dcard dact");
    const head = el("div", "dact-head");
    const ht = el("div"); ht.append(el("h3", null, "Activity"), el("div", "dsub", `${total} things done in the last ${weeks === 53 ? "year" : weeks + " weeks"}`));
    const st = el("div", "dact-streak"); st.append(el("span", null, `${cur} day streak`), el("small", null, `best ${best}`));
    head.append(ht, st);
    const wrap = el("div", "dact-wrap");
    const months = el("div", "dact-months"); months.style.setProperty("--w", weeks);
    const g = el("div", "dact-grid"); g.style.setProperty("--w", weeks);
    let lastM = -1;
    for (let w = 0; w < weeks; w++) {
      const d0 = D.parse(vals[w * 7][0]);
      if (d0.getMonth() !== lastM && (w > 0 || d0.getDate() <= 7)) { const m = el("span", null, d0.toLocaleDateString(undefined, { month: "short" })); m.style.gridColumn = w + 1; months.append(m); }
      lastM = d0.getMonth();
    }
    vals.forEach(([d, v]) => {
      const i = el("i", v < 0 ? "fut" : "l" + lvl(v));
      if (v >= 0) { i.dataset.tip = `${v ? H.plural(v, "thing") : "Nothing"} · ${D.parse(d).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}`; if (d === t) i.classList.add("today"); }
      g.append(i);
    });
    const days = el("div", "dact-days"); ["Mon", "", "Wed", "", "Fri", "", ""].forEach((x) => days.append(el("span", null, x)));
    const tip = el("em", "dact-tip"); tip.hidden = true;
    g.addEventListener("pointerover", (e) => { const i = e.target.closest("i[data-tip]"); if (!i) return; tip.textContent = i.dataset.tip; tip.hidden = false; const r = i.getBoundingClientRect(), wr = wrap.getBoundingClientRect(); tip.style.left = `${r.left - wr.left + r.width / 2}px`; tip.style.top = `${r.top - wr.top}px`; });
    g.addEventListener("pointerleave", () => { tip.hidden = true; });
    const body = el("div", "dact-body"); body.append(el("span"), months, days, g);
    wrap.append(body, tip);
    const foot = el("div", "dact-foot"); foot.append(el("small", null, "Stock changes, focus, routines, notes and finished projects"));
    const leg = el("span", "dact-leg"); leg.append(el("small", null, "Less")); for (let k = 0; k < 5; k++) leg.append(el("i", "l" + k)); leg.append(el("small", null, "More"));
    foot.append(leg);
    c.append(head, wrap, foot);
    return c;
  }

  function stat(ic, tone, n, unit, label, go, extra) {
    const b = el("button", "dcard dstat"); b.type = "button";
    const i = el("span", "dic " + tone); i.append(icon(ic));
    const num = el("div", "dn", String(n)); if (unit) num.append(el("small", null, unit));
    b.append(i, num, el("div", "dl", label));
    if (extra) b.append(extra);
    b.addEventListener("click", go);
    return b;
  }

  // focus minutes per day this week as pill bars; today is striped
  function trend() {
    const t = D.today(), ws = weekStart(t);
    const days = Array.from({ length: 7 }, (_, i) => D.addDays(ws, i));
    const m = days.map((d) => minsOn(d));
    const week = m.reduce((a, b) => a + b, 0);
    const last = Array.from({ length: 7 }, (_, i) => minsOn(D.addDays(ws, i - 7))).reduce((a, b) => a + b, 0);
    const c = el("section", "dcard dtrend");
    c.append(el("h3", null, "Focus this week"), el("div", "dsub", "Hours focused per day"));
    const body = el("div", "dtrend-body");
    const sum = el("div", "dtrend-sum");
    const dn = el("div", "dn", String(hrs(week))); dn.append(el("small", null, "h"));
    sum.append(dn, el("p", null, "logged this week"));
    if (last || week) {
      const pct = last ? Math.round(((week - last) / last) * 100) : 100;
      sum.append(el("span", "delta" + (pct < 0 ? " down" : ""), `${pct >= 0 ? "+" : ""}${pct}% vs last week`));
    }
    const pills = el("div", "pills");
    const max = Math.max(60, ...m), peak = m.indexOf(Math.max(...m));
    days.forEach((d, i) => {
      const p = el("div", "pill" + (i === peak && m[i] ? " peak" : ""));
      const lvl = m[i] === 0 ? "" : m[i] / max > .75 ? "l4" : m[i] / max > .5 ? "l3" : m[i] / max > .25 ? "l2" : "l1";
      const bar = el("b", d === t ? "today" : lvl || "zero"); bar.style.height = `${Math.max(22, (m[i] / max) * 100)}%`; bar.style.animationDelay = i * 40 + "ms";
      const tip = el("em", null, m[i] >= 60 ? `${hrs(m[i])} hours` : `${m[i]} min`); tip.style.bottom = `calc(${Math.max(22, (m[i] / max) * 100)}% + 26px)`;
      p.append(tip, bar, el("small", null, D.parse(d).toLocaleDateString(undefined, { weekday: "short" }).slice(0, 2)));
      p.title = `${D.parse(d).toLocaleDateString(undefined, { weekday: "long" })}: ${m[i]} min`;
      pills.append(p);
    });
    body.append(sum, pills); c.append(body);
    c.addEventListener("click", () => H.go("focus")); c.style.cursor = "pointer";
    return c;
  }

  // how this week's focus splits between projects and everything else
  function balance() {
    const ws = weekStart(D.today());
    let proj = 0, life = 0;
    sessions().filter((s) => D.ymd(new Date(s.start)) >= ws).forEach((s) => { const m = H.Focus.mins(s); if (s.buildId) proj += m; else life += m; });
    const tot = proj + life, pp = tot ? Math.round((proj / tot) * 100) : 0, lp = tot ? 100 - pp : 0;
    const c = el("section", "dcard dring");
    const svg = document.createElementNS(NS, "svg"); svg.setAttribute("viewBox", "0 0 120 120");
    const circ = (r, cls, dash, off, col) => { const k = document.createElementNS(NS, "circle"); k.setAttribute("cx", 60); k.setAttribute("cy", 60); k.setAttribute("r", r); k.setAttribute("fill", "none"); k.setAttribute("stroke", col); k.setAttribute("stroke-width", 14); k.setAttribute("pathLength", 100); if (dash != null) { k.setAttribute("stroke-dasharray", dash); k.setAttribute("stroke-dashoffset", off); k.setAttribute("stroke-linecap", "butt"); } k.setAttribute("transform", "rotate(-90 60 60)"); return k; };
    svg.append(circ(48, "", null, 0, "rgba(241,234,216,.07)"));
    if (tot) {
      const gap = proj && life ? 1.2 : 0;
      if (life) svg.append(circ(48, "", `${Math.max(0, lp - gap)} ${100 - lp + gap}`, 0, "#dcc48f"));
      if (proj) svg.append(circ(48, "", `${Math.max(0, pp - gap)} ${100 - pp + gap}`, -lp, "#9fd38a"));
    }
    const inner = document.createElementNS(NS, "circle"); inner.setAttribute("cx", 60); inner.setAttribute("cy", 60); inner.setAttribute("r", 36); inner.setAttribute("fill", "#17221b"); svg.append(inner);
    const tx = (y, txt, size, w, col) => { const e = document.createElementNS(NS, "text"); e.setAttribute("x", 60); e.setAttribute("y", y); e.setAttribute("text-anchor", "middle"); e.setAttribute("font-size", size); e.setAttribute("font-weight", w); e.setAttribute("fill", col); e.textContent = txt; return e; };
    svg.append(tx(58, "Balance", 10, 600, "#f1ead8"), tx(71, "This week", 7.5, 400, "#808672"));
    c.append(svg, el("h3", null, "Projects and life"));
    const ul = el("ul", "dlegend");
    [["Projects", pp, "#9fd38a"], ["Everything else", lp, "#dcc48f"]].forEach(([l, v, col]) => { const li = el("li"); const sw = el("i"); sw.style.background = col; li.append(sw, el("span", null, l), el("b", null, tot ? v + "%" : "–")); ul.append(li); });
    c.append(ul);
    if (!tot) c.append(el("div", "dsub", "Start a focus session to see the split."));
    return c;
  }

  // things worth knowing, one at a time
  function nudges() {
    const out = [], t = D.today(), ws = weekStart(t);
    if (H.enabled("calendar")) {
      let busy = null;
      for (let i = 0; i < 7; i++) { const d = D.addDays(ws, i); if (d < t) continue; const n = H.Cal.on(d).filter((o) => o.kind === "event").length; if (n >= 3 && (!busy || n > busy[1])) busy = [d, n]; }
      if (busy) out.push({ html: [`${H.dayLabel(busy[0])} is `, ["b", "busy"], `: ${busy[1]} events. Keep project time for another day?`], acts: [["Open calendar", () => H.go("calendar")]] });
    }
    const waiting = (S.builds.builds || []).filter((b) => b.status === "waiting");
    if (waiting.length) out.push({ html: [["b", waiting[0].name], waiting.length > 1 ? ` and ${waiting.length - 1} more are waiting for parts.` : " is waiting for parts."], acts: [["Shopping list", () => H.go("shopping")]] });
    const ready = (S.builds.builds || []).filter((b) => b.status === "ready");
    if (ready.length) out.push({ html: ["You have everything for ", ["b", ready[0].name], ". Start it?"], acts: [["Open project", () => H.Projects.open(ready[0].id)]] });
    const overdue = (S.hub.routines || []).filter((r) => r.next < t);
    if (H.enabled("routines") && overdue.length) out.push({ html: [["b", overdue.map((r) => r.name).slice(0, 2).join(" and ")], overdue.length > 2 ? ` and ${overdue.length - 2} more are overdue.` : overdue.length > 1 ? " are overdue." : " is overdue."], acts: [["Routines", () => H.go("routines")]] });
    const arriving = (S.hub.shopping || []).filter((x) => x.ordered && !x.done && x.eta && x.eta <= D.addDays(t, 1));
    if (arriving.length) out.push({ html: [["b", H.plural(arriving.length, "order")], " should arrive by tomorrow."], acts: [["See them", () => H.go("shopping")]] });
    const low = S.items.filter((it) => H.level(it) !== "ok");
    if (low.length) out.push({ html: [["b", H.plural(low.length, "part")], " running low or out."], acts: [["Stock", () => H.go("stock")]] });
    const inbox = (S.hub.inbox || []).length;
    if (H.enabled("inbox") && inbox >= 3) out.push({ html: [["b", `${inbox} notes`], " waiting in your inbox."], acts: [["Sort them", () => H.go("inbox")]] });
    if (!out.length) out.push({ html: ["All clear. ", ["b", "Nothing needs you"], " right now."], acts: [["Find an idea", () => H.go("ideas")]] });
    return out;
  }
  function nudgeCard() {
    const list = nudges(); let i = 0;
    const c = el("section", "dcard dnudge");
    const top = el("div", "drem-head");
    const lab = el("span", "chip-l"); lab.append(icon("bolt"), el("span", null, "Heads up"));
    const nav = el("span", "dn-nav");
    const count = el("small", null); count.style.opacity = ".8";
    nav.append(count); top.append(lab, nav);
    const bubble = el("div", "bubble"), acts = el("div", "dn-acts");
    c.append(top, bubble, acts);
    const draw = () => {
      const n = list[i];
      bubble.replaceChildren(...n.html.map((p) => (Array.isArray(p) ? el(p[0], null, p[1]) : document.createTextNode(p))));
      acts.replaceChildren(...n.acts.map(([l, f]) => { const b = el("button", null, l); b.type = "button"; b.addEventListener("click", f); return b; }));
      if (list.length > 1) { const nx = el("button", null, "Next"); nx.type = "button"; nx.addEventListener("click", () => { i = (i + 1) % list.length; draw(); }); acts.append(nx); }
      count.textContent = list.length > 1 ? `${i + 1}/${list.length}` : "";
    };
    draw();
    return c;
  }

  // a focus timer you can start and stop from here
  let tickT = 0;
  function timer() {
    const c = el("section", "dcard dtimer");
    const top = el("div", "dtimer-top"); top.append(el("h3", null, "Focus timer"));
    const clock = el("div", "clock"), label = el("div", "dt-label");
    const s = H.Focus.running();
    if (s) {
      const p = el("button", "rbtn"); p.type = "button"; p.setAttribute("aria-label", "Open focus"); p.append(icon("focus")); p.addEventListener("click", () => H.go("focus"));
      const st = el("button", "rbtn or"); st.type = "button"; st.setAttribute("aria-label", "Stop"); st.append(icon("x")); st.addEventListener("click", () => H.Focus.stop(s, Date.now() >= H.Focus.endsAt(s)));
      top.append(p, st);
      const tick = () => { if (!c.isConnected) return clearInterval(tickT); const left = H.Focus.endsAt(s) - Date.now(); const ms = Math.abs(left), m = Math.floor(ms / 60000), sec = Math.floor((ms % 60000) / 1000); clock.textContent = `${left < 0 ? "+" : ""}${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`; };
      clearInterval(tickT); tick(); tickT = setInterval(tick, 1000);
      label.textContent = s.label;
    } else {
      const sug = H.Focus.suggestions()[0];
      const p = el("button", "rbtn or"); p.type = "button"; p.setAttribute("aria-label", "Start 25 minutes"); p.append(icon("play"));
      p.addEventListener("click", () => H.Focus.start(sug ? { ...sug, minutes: 25 } : { label: "Focus", minutes: 25 }));
      top.append(p);
      clock.textContent = "25:00";
      label.textContent = sug ? sug.label : "Press play for 25 minutes";
    }
    c.append(top, clock, label, el("div", "dsub", `${H.Focus.totals()[0]} min focused today`));
    return c;
  }

  // what's coming: events and routines for a day you can step through
  let remDay = null;
  function reminders() {
    const c = el("section", "dcard");
    const t = D.today(); if (!remDay || remDay < t) remDay = t;
    const head = el("div", "drem-head");
    const prev = el("button", "rb"); prev.type = "button"; prev.setAttribute("aria-label", "Earlier day"); prev.append(icon("left"));
    const next = el("button", "rb"); next.type = "button"; next.setAttribute("aria-label", "Later day"); next.append(icon("right"));
    const title = el("h3", null, "Coming up");
    head.append(title, prev, next);
    const sub = el("div", "dsub");
    const ul = el("ul", "drem-list");
    const draw = () => {
      sub.textContent = H.dayLabel(remDay);
      prev.disabled = remDay <= t;
      const rows = [];
      if (H.enabled("calendar")) H.Cal.on(remDay).filter((o) => o.kind === "event").forEach((o) => { if (remDay === t && o.ev.time && (o.ev.endTime || o.ev.time) < nowHM()) return; rows.push({ when: o.ev.time ? H.timeLabel(o.ev.time) : "All day", what: o.ev.title, tag: o.ev.location || "", go: () => H.Cal.edit(o.ev) }); });
      if (H.enabled("routines")) (S.hub.routines || []).filter((r) => (remDay === t ? r.next <= t : r.next === remDay)).forEach((r) => rows.push({ when: r.next < t ? "Overdue" : "Routine", what: r.name, tag: "", o: r.next < t, go: () => H.go("routines") }));
      (S.hub.shopping || []).filter((x) => x.ordered && !x.done && x.eta === remDay).forEach((x) => rows.push({ when: "Arrives", what: x.name, tag: x.shop || "", go: () => H.go("shopping") }));
      ul.replaceChildren();
      if (!rows.length) { ul.append(el("li", "drem-empty", "Nothing planned.")); ul.firstChild.style.cursor = "default"; return; }
      rows.slice(0, 5).forEach((r) => { const li = el("li"); li.append(el("span", "when", r.when), el("span", "what", r.what)); if (r.tag || r.o) li.append(el("span", "tag" + (r.o ? " o" : ""), r.o ? "late" : r.tag)); li.addEventListener("click", r.go); ul.append(li); });
      if (rows.length > 5) ul.append(el("li", "drem-empty", `+${rows.length - 5} more`));
    };
    prev.addEventListener("click", () => { remDay = D.addDays(remDay, -1); draw(); });
    next.addEventListener("click", () => { remDay = D.addDays(remDay, 1); draw(); });
    draw();
    c.append(head, sub, ul);
    return c;
  }

  function render(root) {
    const name = (S.hub.settings || {}).name || "";
    const hello = el("div", "dash-hello");
    hello.append(el("h1", null, name ? `Hello, ${name}!` : `${H.greet()}!`), el("p", null, "Here's your weekly overview"));
    root.append(hello);

    const bs = S.builds.builds || [];
    const active = bs.filter((b) => b.status === "active").length, built = bs.filter((b) => b.status === "done").length;
    const [, weekMins] = H.Focus.totals();
    const act = activity(), [streak] = streaks(act);
    const last14 = el("div", "dots"); for (let i = 13; i >= 0; i--) { const d = D.addDays(D.today(), -i); last14.append(el("i", (act.get(d) ? "on" : "") + (i === 0 ? " today" : ""))); }

    const dash = el("div", "dash"), mainCol = el("div", "dmain");
    mainCol.append(
      stat("hammer", "", active, active === 1 ? "project" : "projects", "In progress", () => H.go("projects")),
      stat("check", "v", built, "", "Built", () => H.go("projects")),
      stat("clock", "d", hrs(weekMins), "", "Focus hours this week", () => H.go("focus")),
      stat("bolt", "d", streak, streak === 1 ? "day" : "days", "Streak", () => document.querySelector(".dact")?.scrollIntoView({ behavior: "smooth", block: "center" }), last14),
    );
    const side = el("div", "dside"); side.append(balance(), nudgeCard());
    side.lastChild.classList.add("dnudge-card");
    const row = el("div", "drow"); row.append(H.enabled("focus") ? timer() : el("div"), reminders());
    mainCol.append(trend(), graph(act), row);
    dash.append(mainCol, side);
    root.append(dash);

    H.Analytics.render(root);
  }

  H.view({ id: "home", label: "Overview", icon: "home", order: 0, tab: true, blurb: "Your week at a glance", render });
})();

// Focus sessions: a timer on one small thing (usually a project's next step). Time is logged.
// The timer is stored as a start time, so it keeps running across reloads and shows on every device.
"use strict";
(() => {
  const H = window.Hub, { el, icon, D, S } = H;
  const LENGTHS = [[15, "15 min"], [25, "25 min"], [45, "45 min"], [60, "60 min"]];
  let pickLen = Number(localStorage.getItem("focus-len") || 25);
  let customLabel = "";

  const running = () => (S.hub.sessions || []).filter((s) => !s.end).sort((a, b) => b.start - a.start)[0] || null;
  const endsAt = (s) => s.start + s.minutes * 60000;
  const mmss = (ms) => { const t = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
  const mins = (s) => Math.max(0, Math.round(((s.end || Date.now()) - s.start) / 60000));

  function start(opts) {
    const cur = running(); if (cur) stop(cur, false, true);
    H.save("sessions", { label: opts.label, buildId: opts.buildId || "", step: Number.isInteger(opts.step) ? opts.step : null, start: Date.now(), minutes: opts.minutes || pickLen, end: null, completed: false });
    H.go("focus");
  }
  function stop(s, completed, quiet) {
    H.save("sessions", { ...s, end: Math.min(Date.now(), endsAt(s)), completed });
    if (!quiet) H.toast(completed ? `Nice. ${mins({ ...s, end: Math.min(Date.now(), endsAt(s)) })} minutes on “${s.label}”.` : "Session stopped. The time still counts.");
  }
  function extend(s, n) { H.save("sessions", { ...s, minutes: s.minutes + n }); }
  // what to work on: each active project's next step
  function suggestions() {
    return (S.builds.builds || []).filter((b) => b.status === "active").map((b) => {
      const i = b.steps.findIndex((s) => !s.done);
      return { buildId: b.id, step: i >= 0 ? i : null, project: b.name, label: i >= 0 ? b.steps[i].text : "Finish up " + b.name };
    });
  }

  // ---------------------------------------------------------------- the ring
  function ring(s, big) {
    const w = el("div", "fring" + (big ? " big" : ""));
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg"); svg.setAttribute("viewBox", "0 0 120 120");
    const bg = document.createElementNS(svgNS, "circle"); bg.setAttribute("cx", 60); bg.setAttribute("cy", 60); bg.setAttribute("r", 52); bg.setAttribute("class", "fr-bg");
    const fg = document.createElementNS(svgNS, "circle"); fg.setAttribute("cx", 60); fg.setAttribute("cy", 60); fg.setAttribute("r", 52); fg.setAttribute("class", "fr-fg");
    fg.setAttribute("pathLength", 100);
    svg.append(bg, fg);
    const t = el("div", "fr-time"); const big1 = el("strong"); const small = el("small");
    t.append(big1, small);
    w.append(svg, t);
    const tick = () => {
      const left = endsAt(s) - Date.now(), total = s.minutes * 60000;
      fg.style.strokeDasharray = `${Math.max(0, Math.min(100, (1 - left / total) * 100))} 100`;
      big1.textContent = left > 0 ? mmss(left) : "Done";
      small.textContent = left > 0 ? "left" : "time's up";
      w.classList.toggle("over", left <= 0);
      if (left <= 0) chime(s);
    };
    tick(); w._tick = tick; return w;
  }
  // gentle sound once when the time is up
  function chime(s) {
    const k = "focus-chimed-" + s.id; if (localStorage.getItem(k)) return; localStorage.setItem(k, "1");
    document.title = "Time's up · Lynxiv Hub";
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.18, 0.36].forEach((t, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = [660, 880, 990][i]; g.gain.setValueAtTime(0.0001, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.6); o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.65); });
    } catch {}
    H.refresh();
  }
  setInterval(() => document.querySelectorAll(".fring").forEach((r) => r._tick?.()), 1000);

  // ---------------------------------------------------------------- the Home card
  function card() {
    const s = running();
    const c = el("section", "card focus-card" + (s ? " on" : ""));
    if (s) {
      const left = el("div", "fc-left");
      left.append(el("div", "eyebrow", "Focusing"), el("h2", null, s.label));
      const b = s.buildId && (S.builds.builds || []).find((x) => x.id === s.buildId); if (b) left.append(el("p", "muted", b.name));
      left.append(H.button("Open timer", "ghost small", () => H.go("focus"), "focus"));
      c.append(left, ring(s));
      return c;
    }
    const sug = suggestions()[0];
    const left = el("div", "fc-left");
    left.append(el("div", "eyebrow", "Next up"));
    if (sug) {
      left.append(el("h2", null, sug.label), el("p", "muted", sug.project));
      const row = el("div", "fc-acts");
      row.append(H.button(`Focus ${pickLen} min`, "primary", () => start({ ...sug }), "play"), H.button("Other", "ghost small", () => H.go("focus")));
      left.append(row);
    } else {
      left.append(el("h2", null, "Pick one small thing"), el("p", "muted", "Start a project, or focus on anything for 25 minutes."));
      left.append(H.button("Start a focus session", "primary", () => H.go("focus"), "play"));
    }
    c.append(left);
    const st = el("div", "fc-stats"); const [today, week] = totals();
    st.append(stat(today, "min today"), stat(week, "min this week"));
    c.append(st);
    return c;
  }
  const stat = (n, l) => { const d = el("div", "stat"); d.append(el("strong", null, String(n)), el("small", null, l)); return d; };
  function totals() {
    const t = D.today(), weekStart = D.addDays(t, -((new Date().getDay() + 6) % 7));
    let a = 0, b = 0;
    (S.hub.sessions || []).forEach((s) => { const d = D.ymd(new Date(s.start)); const m = mins(s); if (d === t) a += m; if (d >= weekStart) b += m; });
    return [a, b];
  }
  function streak() {
    const days = new Set((S.hub.sessions || []).filter((s) => mins(s) >= 5).map((s) => D.ymd(new Date(s.start))));
    let d = D.today(), n = 0; if (!days.has(d)) d = D.addDays(d, -1);
    while (days.has(d)) { n++; d = D.addDays(d, -1); }
    return n;
  }

  // ---------------------------------------------------------------- the Focus page
  function render(root) {
    const s = running();
    const [today, week] = totals();
    H.header(root, { eyebrow: "Focus", title: s ? "Stay with it" : "One thing at a time", sub: s ? "Phone face down. Just this step." : "Pick something small, start the timer, do only that." });
    if (s) {
      const done = Date.now() >= endsAt(s);
      const box = el("section", "card focus-run");
      box.append(ring(s, true));
      box.append(el("h2", "fr-label", s.label));
      const b = s.buildId && (S.builds.builds || []).find((x) => x.id === s.buildId);
      if (b) box.append(el("p", "muted center", b.name));
      const acts = el("div", "fr-acts");
      if (done) {
        if (b && Number.isInteger(s.step) && b.steps[s.step] && !b.steps[s.step].done)
          acts.append(H.button("Step done ✓", "primary", async () => {
            stop(s, true, true);
            try { await H.call("POST", `api/builds/${b.id}/step`, { index: s.step, done: true }); H.loadBuilds(); H.toast("Step ticked off. Nice work."); } catch { H.toast("Couldn't tick the step. Do it in the project."); }
          }, "check"));
        acts.append(H.button("Finish session", done && b ? "" : "primary", () => stop(s, true), "check"), H.button("5 more min", "ghost", () => extend(s, 5), "plus"));
      } else {
        acts.append(H.button("I'm done", "primary", () => stop(s, true), "check"), H.button("+5 min", "ghost", () => extend(s, 5), "plus"), H.button("Stop", "ghost", () => stop(s, false), "x"));
      }
      box.append(acts);
      root.append(box);
    } else {
      const pick = H.section(root, "What will you work on?");
      const list = el("div", "focus-pick");
      suggestions().forEach((x) => {
        const b = el("button", "pick"); b.type = "button";
        b.append(el("small", null, x.project), el("strong", null, x.label));
        b.addEventListener("click", () => start(x)); list.append(b);
      });
      const custom = el("form", "pick custom");
      const inp = H.input({ placeholder: "Or type anything…", value: customLabel });
      inp.addEventListener("input", () => (customLabel = inp.value));
      custom.append(inp, H.button("Start", "primary", null, "play"));
      custom.addEventListener("submit", (e) => { e.preventDefault(); if (!inp.value.trim()) return inp.focus(); start({ label: inp.value.trim() }); customLabel = ""; });
      list.append(custom);
      pick.append(list);
      const len = el("div", "len-row"); len.append(el("span", "muted", "Length"), H.segmented(LENGTHS, pickLen, (v) => { pickLen = v; localStorage.setItem("focus-len", v); }));
      pick.append(len);
    }
    const st = el("div", "stats-row"); st.append(stat(today, "minutes today"), stat(week, "minutes this week"), stat(streak(), "day streak"));
    root.append(st);
    const recent = [...(S.hub.sessions || [])].filter((x) => x.end).sort((a, b) => b.start - a.start).slice(0, 10);
    if (recent.length) {
      const sec = H.section(root, "Recent sessions");
      const ul = el("ul", "card sess");
      recent.forEach((x) => { const li = el("li"); li.append(el("span", null, x.label), el("small", null, `${mins(x)} min · ${H.dayLabel(D.ymd(new Date(x.start)))}`)); if (x.completed) li.classList.add("ok"); ul.append(li); });
      sec.append(ul);
    }
  }

  H.Focus = { card, start, stop, running, totals, endsAt, suggestions, mins };
  H.view({
    id: "focus", label: "Focus", icon: "focus", order: 7, group: "Life", module: "focus", blurb: "Timer for one small step", render,
    badge: () => { const s = running(); return s ? { text: Date.now() < endsAt(s) ? "on" : "done", cls: "hot" } : ""; },
  });
})();

// Date rules shared by the hub (browser) and the server: routine due dates and repeating events.
"use strict";
(function (root) {
  const pad = (n) => String(n).padStart(2, "0");
  // local calendar dates as "YYYY-MM-DD" strings, so nothing shifts with time zones
  function ymd(d) { d = d instanceof Date ? d : new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
  function parse(s) { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); }
  function addDays(s, n) { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); }
  function addMonths(s, n) {
    const d = parse(s), day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + n);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last)); return ymd(d);
  }
  function add(s, every, unit) {
    every = Math.max(1, Number(every) || 1);
    return unit === "month" ? addMonths(s, every) : unit === "week" ? addDays(s, every * 7) : unit === "year" ? addMonths(s, every * 12) : addDays(s, every);
  }
  const today = () => ymd(new Date());
  const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);

  // ---- routines: {every, unit, next, last, history}
  function routineDone(r, at) {
    at = Number(at) || Date.now();
    const day = ymd(new Date(at));
    return { ...r, last: at, history: [...(r.history || []), at].slice(-60), next: add(day, r.every, r.unit) };
  }
  function routineSkip(r) { const from = r.next && r.next > today() ? r.next : today(); return { ...r, next: add(from, r.every, r.unit) }; }
  function every(r) {
    const n = Number(r.every) || 1, u = r.unit || "day";
    if (n === 1) return { day: "Every day", week: "Every week", month: "Every month", year: "Every year" }[u];
    return `Every ${n} ${u}s`;
  }

  // ---- events: {date, time, endTime, repeat, until}
  // all dates from `from` to `to` (inclusive, "YYYY-MM-DD") on which the event happens
  // the dates an event happens on between from and to. Repeats can have an interval ("every 2 weeks")
  // and skipped dates (ev.except, e.g. one occurrence deleted on the iPhone).
  function occurrences(ev, from, to) {
    const out = []; if (!ev.date) return out;
    const stop = ev.until && ev.until < to ? ev.until : to;
    const unit = { daily: "day", weekly: "week", monthly: "month", yearly: "year" }[ev.repeat];
    const skip = Array.isArray(ev.except) && ev.except.length ? new Set(ev.except) : null;
    const push = (d) => { if (d >= from && !(skip && skip.has(d))) out.push(d); };
    if (!unit) { if (ev.date >= from && ev.date <= to) push(ev.date); return out; }
    const n = Math.max(1, Math.round(Number(ev.interval) || 1));
    if (unit === "day" || unit === "week") {
      const span = n * (unit === "week" ? 7 : 1);
      let d = ev.date;
      if (d < from) d = addDays(ev.date, Math.ceil(diffDays(ev.date, from) / span) * span);
      for (let i = 0; d <= stop && i < 1000; i++, d = addDays(d, span)) push(d);
    } else {
      const months = n * (unit === "year" ? 12 : 1);
      for (let i = 0, d = ev.date; d <= stop && i < 2000; i++, d = add(ev.date, months * i, "month")) push(d);
    }
    return out;
  }

  root.HubDates = { ymd, parse, addDays, addMonths, add, today, diffDays, routineDone, routineSkip, every, occurrences, pad };
})(typeof window !== "undefined" ? window : globalThis);

// Phone notifications (Web Push): routines due today, projects whose parts have all arrived, event reminders.
// On iPhone this works for the home-screen app (iOS 16.4 or newer) once you allow notifications.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

module.exports = function push({ DATA_DIR, vapid, hub, builds, D }) {
  const FILE = path.join(DATA_DIR, "push.json");
  let WP = null;
  const lib = () => { if (!WP) { WP = require("web-push"); WP.setVapidDetails("mailto:lynxiv-hub@users.noreply.github.com", vapid.publicKey, vapid.privateKey); } return WP; };
  let st; try { st = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { st = {}; }
  st.subs = Array.isArray(st.subs) ? st.subs : []; st.sent = st.sent || {};
  const save = () => { const tmp = FILE + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(st)); fs.renameSync(tmp, FILE); };

  function subscribe(sub) {
    if (!sub || !/^https:\/\//.test(sub.endpoint || "") || !sub.keys?.p256dh || !sub.keys?.auth) throw Object.assign(new Error("That subscription isn't valid."), { status: 400 });
    st.subs = st.subs.filter((x) => x.endpoint !== sub.endpoint);
    st.subs.push({ endpoint: String(sub.endpoint).slice(0, 1000), keys: { p256dh: String(sub.keys.p256dh).slice(0, 200), auth: String(sub.keys.auth).slice(0, 100) }, created: Date.now() });
    save(); return { ok: true, devices: st.subs.length };
  }
  function unsubscribe(endpoint) { st.subs = st.subs.filter((x) => x.endpoint !== endpoint); save(); return { ok: true, devices: st.subs.length }; }
  async function send(msg) {
    if (!st.subs.length) return 0;
    let ok = 0;
    await Promise.all(st.subs.map(async (sub) => {
      try { await lib().sendNotification(sub, JSON.stringify(msg), { TTL: 6 * 3600 }); ok++; }
      catch (e) { if (e.statusCode === 404 || e.statusCode === 410) { st.subs = st.subs.filter((x) => x !== sub); save(); } else console.error("push failed", e.statusCode || "", e.body || e.message); }
    }));
    return ok;
  }
  const once = async (key, msg) => { if (st.sent[key]) return; st.sent[key] = Date.now(); save(); await send(msg); };

  const seen = new Map(); // build id -> status at the last check
  // called every minute (and right after stock changes)
  async function tick(now = new Date()) {
    if (!st.subs.length) { for (const b of builds()) seen.set(b.id, b.status); return; }
    const set = hub().settings || {}, n = set.notify || {};
    const today = D.today(), mins = now.getHours() * 60 + now.getMinutes();
    // routines due today, once a day at the chosen hour
    if (n.routines !== false && now.getHours() >= (n.hour ?? 9) && set.modules?.routines !== false) {
      const due = (hub().routines || []).filter((r) => r.next <= today);
      if (due.length) await once("rt:" + today, { title: due.length === 1 ? due[0].name : `${due.length} routines due today`, body: due.length === 1 ? "Due today" : due.map((r) => r.name).join(", "), url: "#routines" });
    }
    // a project waiting for parts now has all of them
    if (n.ready !== false) {
      // only on the change from "waiting" to "ready" (seen since the server started)
      for (const b of builds()) {
        const was = seen.get(b.id); seen.set(b.id, b.status);
        if (was === "waiting" && b.status === "ready") await once("br:" + b.id + ":" + Date.now(), { title: "Ready to build: " + b.name, body: "All its parts are in your stock now.", url: "#projects" });
      }
    }
    // event reminders (off by default: the Calendar subscription already does this)
    if (n.events === true && set.modules?.calendar !== false) {
      const tomorrow = D.addDays(today, 1);
      for (const ev of hub().events || []) {
        if (ev.remind === null || ev.remind === undefined) continue;
        for (const day of D.occurrences(ev, today, tomorrow)) {
          const [h, m] = (ev.time || "09:00").split(":").map(Number);
          const at = D.parse(day); at.setHours(h, m, 0, 0); at.setMinutes(at.getMinutes() - ev.remind);
          if (at <= now && now - at < 10 * 60e3) await once(`ev:${ev.id}:${day}`, { title: ev.title, body: ev.time ? (day === today ? "Today" : "Tomorrow") + " at " + ev.time : day === today ? "Today" : "Tomorrow", url: "#calendar" });
        }
      }
    }
    // forget old "already sent" marks
    const cut = Date.now() - 4 * 864e5; let pruned = false;
    for (const [k, t] of Object.entries(st.sent)) if (t < cut) { delete st.sent[k]; pruned = true; }
    if (pruned) save();
    return mins;
  }
  return { subscribe, unsubscribe, send, tick, key: vapid.publicKey, get devices() { return st.subs.length; } };
};

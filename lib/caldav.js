// Two-way calendar sync with the iPhone (and any CalDAV app: macOS Calendar, Thunderbird, DAVx5).
// The hub's events appear as one calendar, "Lynxiv Hub". Events you add, move or delete in that
// calendar on the phone come back to the hub, and the other way round.
//
//   <base>/dav/            the account (principal + calendar home)
//   <base>/dav/hub/        the calendar
//   <base>/dav/hub/<x>.ics one event
//
// Things the hub can't show (a repeat on certain weekdays only, a single changed occurrence) are kept:
// the phone's own copy of the event is stored and served back to it until you edit that event in the hub.
"use strict";
const crypto = require("crypto");

const NS = 'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/" xmlns:ic="http://apple.com/ns/ical/"';
const xmlEsc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const hash = (t) => crypto.createHash("sha1").update(t).digest("hex").slice(0, 20);
const pad = (n) => String(n).padStart(2, "0");

// ------------------------------------------------------------------ iCalendar out
const icsEsc = (t) => String(t).replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
const dt = (date, time) => date.replace(/-/g, "") + (time ? "T" + time.replace(":", "") + "00" : "");
const plusDay = (date) => { const d = new Date(date + "T12:00:00"); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fold = (l) => { const out = []; while (l.length > 74) { out.push(l.slice(0, 74)); l = " " + l.slice(74); } out.push(l); return out.join("\r\n"); };

function vevent(e, stamp) {
  const L = ["BEGIN:VEVENT", `UID:${e.uid || e.id + "@lynxiv-hub"}`, `DTSTAMP:${stamp}`, `SUMMARY:${icsEsc(e.title)}`];
  if (e.time) {
    const end = e.endTime && e.endTime > e.time ? e.endTime : pad(Math.min(23, Number(e.time.slice(0, 2)) + 1)) + e.time.slice(2);
    L.push(`DTSTART:${dt(e.date, e.time)}`, `DTEND:${dt(e.date, end)}`);
  } else L.push(`DTSTART;VALUE=DATE:${dt(e.date)}`, `DTEND;VALUE=DATE:${dt(plusDay(e.date))}`);
  if (e.repeat && e.repeat !== "none") {
    L.push(`RRULE:FREQ=${e.repeat.toUpperCase()}${e.interval > 1 ? ";INTERVAL=" + e.interval : ""}${e.until ? ";UNTIL=" + dt(e.until) + (e.time ? "T235959" : "") : ""}`);
    (e.except || []).forEach((x) => L.push(e.time ? `EXDATE:${dt(x, e.time)}` : `EXDATE;VALUE=DATE:${dt(x)}`));
  }
  if (e.location) L.push(`LOCATION:${icsEsc(e.location)}`);
  if (e.note) L.push(`DESCRIPTION:${icsEsc(e.note)}`);
  if (e.remind !== null && e.remind !== undefined) L.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEsc(e.title)}`, `TRIGGER:-PT${e.remind}M`, "END:VALARM");
  L.push("END:VEVENT");
  return L;
}
function calendar(events, name = "Lynxiv Hub", extra = []) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Lynxiv Hub//EN", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${name}`, ...extra];
  events.forEach((e) => L.push(...vevent(e, stamp)));
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}
// one event as the phone should see it: its own copy if it made the event and the hub didn't change it
const eventIcs = (e) => e.raw || calendar([e]);

// ------------------------------------------------------------------ iCalendar in
function unfold(text) { return String(text).replace(/\r\n/g, "\n").replace(/\n[ \t]/g, ""); }
function icsUnesc(v) { return v.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1"); }
function parseLine(l) {
  const m = l.match(/^([A-Za-z0-9-]+)((?:;[^:]*)?):(.*)$/); if (!m) return null;
  const params = {}; m[2].split(";").slice(1).forEach((p) => { const [k, v] = p.split("="); if (k) params[k.toUpperCase()] = (v || "").replace(/^"|"$/g, ""); });
  return { name: m[1].toUpperCase(), params, value: m[3] };
}
// an iCalendar date/time -> local "YYYY-MM-DD" and "HH:MM" ("" for all-day)
function when(p) {
  const v = p.value.trim();
  if (p.params.VALUE === "DATE" || /^\d{8}$/.test(v)) return { date: `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`, time: "" };
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/); if (!m) return null;
  if (m[7]) { // UTC: show it in the hub's local time
    const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]));
    return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
  }
  // floating or with a TZID: the phone and the hub share a time zone, so take it as it is
  return { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}` };
}
function minutesBefore(trigger) {
  const m = String(trigger).match(/^-?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/); if (!m) return null;
  if (String(trigger).startsWith("P") && trigger !== "PT0S" && trigger !== "P0D") return 0; // after the start: treat as "at the time"
  return (+m[1] || 0) * 10080 + (+m[2] || 0) * 1440 + (+m[3] || 0) * 60 + (+m[4] || 0);
}
// the main VEVENT of a calendar object -> hub event fields
function parseEvent(text) {
  const lines = unfold(text).split("\n");
  let depth = [], ev = null, alarm = null, done = false;
  const out = { except: [] };
  for (const raw of lines) {
    const p = parseLine(raw.trimEnd()); if (!p) continue;
    if (p.name === "BEGIN") { depth.push(p.value.toUpperCase()); if (p.value.toUpperCase() === "VALARM" && ev) alarm = {}; continue; }
    if (p.name === "END") {
      const what = depth.pop();
      if (what === "VALARM" && alarm) { if (out.remind === undefined && alarm.trigger !== undefined) out.remind = alarm.trigger; alarm = null; }
      if (what === "VEVENT" && ev) { done = true; ev = null; }
      continue;
    }
    const top = depth[depth.length - 1];
    if (top === "VEVENT" && !done) {
      if (!ev) ev = {};
      if (p.name === "RECURRENCE-ID") { ev.skip = true; continue; } // a changed occurrence: the phone keeps it in its own copy
      if (ev.skip) continue;
      if (p.name === "UID") out.uid = p.value.trim();
      else if (p.name === "SUMMARY") out.title = icsUnesc(p.value);
      else if (p.name === "DESCRIPTION") out.note = icsUnesc(p.value);
      else if (p.name === "LOCATION") out.location = icsUnesc(p.value);
      else if (p.name === "DTSTART") { const w = when(p); if (w) { out.date = w.date; out.time = w.time; } }
      else if (p.name === "DTEND") { const w = when(p); if (w) out.end = w; }
      else if (p.name === "DURATION") out.duration = p.value;
      else if (p.name === "EXDATE") p.value.split(",").forEach((v) => { const w = when({ params: p.params, value: v }); if (w) out.except.push(w.date); });
      else if (p.name === "RRULE") {
        const r = Object.fromEntries(p.value.split(";").map((x) => x.split("=")));
        out.repeat = { DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" }[r.FREQ] || "none";
        out.interval = Number(r.INTERVAL) || 1;
        if (r.UNTIL) { const w = when({ params: {}, value: r.UNTIL }); if (w) out.until = w.date; }
      }
    } else if (top === "VALARM" && alarm && p.name === "TRIGGER" && p.params.VALUE !== "DATE-TIME") {
      const m = minutesBefore(p.value.trim()); if (m !== null) alarm.trigger = m;
    }
  }
  if (!out.title && !out.date) return null;
  if (out.time && out.end && out.end.date === out.date && out.end.time > out.time) out.endTime = out.end.time;
  else if (out.time && out.duration) {
    const m = out.duration.match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/);
    if (m) { const mins = Number(out.time.slice(0, 2)) * 60 + Number(out.time.slice(3)) + (+m[1] || 0) * 60 + (+m[2] || 0); if (mins < 24 * 60) out.endTime = `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`; }
  }
  delete out.end; delete out.duration;
  out.title = out.title || "(no title)";
  if (out.remind === undefined) out.remind = null;
  return out;
}

// ------------------------------------------------------------------ WebDAV / CalDAV
// requested property names (local names only; the namespaces we serve don't clash)
function wanted(body) {
  if (!body || /<[^>]*allprop/i.test(body) || !/<[^>]*prop[\s>]/i.test(body)) return null;
  const inner = body.replace(/^[\s\S]*?<(?:\w+:)?prop[\s>]/i, "").replace(/<\/(?:\w+:)?prop>[\s\S]*$/i, "");
  return [...inner.matchAll(/<(?:[\w-]+:)?([\w-]+)[\s/>]/g)].map((m) => m[1].toLowerCase());
}
function response(href, props, want) {
  const ok = [], missing = [];
  const keys = want || Object.keys(props);
  keys.forEach((k) => { if (props[k] !== undefined) ok.push(props[k]); else missing.push(k); });
  let x = `<d:response><d:href>${xmlEsc(href)}</d:href>`;
  if (ok.length) x += `<d:propstat><d:prop>${ok.join("")}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>`;
  if (missing.length) x += `<d:propstat><d:prop>${missing.map((k) => `<d:${k.replace(/[^\w-]/g, "")}/>`).join("")}</d:prop><d:status>HTTP/1.1 404 Not Found</d:status></d:propstat>`;
  return x + "</d:response>";
}
const multistatus = (parts) => `<?xml version="1.0" encoding="utf-8"?>\n<d:multistatus ${NS}>${parts.join("")}</d:multistatus>`;

// hub: { list(), get(name), put(name, fields, raw, ifMatch), remove(name), changed() }
function create(hub) {
  const etag = (e) => `"${hash(JSON.stringify(e))}"`;
  const fileOf = (e) => (e.file || e.id) + ".ics";
  const ctag = () => hash(JSON.stringify(hub.list().map((e) => [e.id, etag(e)])));

  function props(base, kind, e) {
    const home = base + "dav/", cal = home + "hub/";
    const priv = "<d:current-user-privilege-set><d:privilege><d:all/></d:privilege><d:privilege><d:read/></d:privilege><d:privilege><d:write/></d:privilege><d:privilege><d:write-content/></d:privilege><d:privilege><d:bind/></d:privilege><d:privilege><d:unbind/></d:privilege></d:current-user-privilege-set>";
    const common = {
      "current-user-principal": `<d:current-user-principal><d:href>${home}</d:href></d:current-user-principal>`,
      "principal-url": `<d:principal-URL><d:href>${home}</d:href></d:principal-URL>`,
      "current-user-privilege-set": priv,
      "owner": `<d:owner><d:href>${home}</d:href></d:owner>`,
    };
    if (kind === "home") return { ...common,
      "resourcetype": "<d:resourcetype><d:collection/><d:principal/></d:resourcetype>",
      "displayname": "<d:displayname>Lynxiv Hub</d:displayname>",
      "calendar-home-set": `<c:calendar-home-set><d:href>${home}</d:href></c:calendar-home-set>`,
      "calendar-user-address-set": `<c:calendar-user-address-set><d:href>${home}</d:href></c:calendar-user-address-set>`,
      "principal-collection-set": `<d:principal-collection-set><d:href>${home}</d:href></d:principal-collection-set>`,
      "supported-report-set": "<d:supported-report-set><d:supported-report><d:report><d:principal-property-search/></d:report></d:supported-report></d:supported-report-set>",
    };
    if (kind === "cal") return { ...common,
      "resourcetype": "<d:resourcetype><d:collection/><c:calendar/></d:resourcetype>",
      "displayname": "<d:displayname>Lynxiv Hub</d:displayname>",
      "calendar-description": "<c:calendar-description>Events from your Lynxiv Hub</c:calendar-description>",
      "calendar-color": "<ic:calendar-color>#9FD38AFF</ic:calendar-color>",
      "calendar-order": "<ic:calendar-order>1</ic:calendar-order>",
      "supported-calendar-component-set": '<c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>',
      "getctag": `<cs:getctag>${ctag()}</cs:getctag>`,
      "getetag": `<d:getetag>"${ctag()}"</d:getetag>`,
      "supported-report-set": "<d:supported-report-set><d:supported-report><d:report><c:calendar-multiget/></d:report></d:supported-report><d:supported-report><d:report><c:calendar-query/></d:report></d:supported-report></d:supported-report-set>",
      "calendar-timezone": undefined,
    };
    return { // one event
      "resourcetype": "<d:resourcetype/>",
      "getetag": `<d:getetag>${etag(e)}</d:getetag>`,
      "getcontenttype": "<d:getcontenttype>text/calendar; charset=utf-8; component=vevent</d:getcontenttype>",
      "calendar-data": `<c:calendar-data>${xmlEsc(eventIcs(e))}</c:calendar-data>`,
    };
  }

  // returns true when it answered the request
  async function handle(req, res, base, rest, readText) {
    if (!/^dav(\/|$)/.test(rest)) return false;
    const sub = rest.replace(/^dav\/?/, "");
    const send = (status, body, headers = {}) => { res.writeHead(status, { "DAV": "1, 2, 3, calendar-access", "Cache-Control": "no-store", ...headers }); res.end(body || ""); return true; };
    const xml = (body) => send(207, body, { "Content-Type": "application/xml; charset=utf-8" });
    const m = req.method;
    if (m === "OPTIONS") return send(200, "", { "Allow": "OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, REPORT" });

    const kind = sub === "" ? "home" : /^hub\/?$/.test(sub) ? "cal" : /^hub\/[^/]+\.ics$/.test(sub) ? "event" : null;
    if (!kind) return send(404, "Not found");
    const name = kind === "event" ? sub.slice(4, -4) : null; // already decoded by the server
    const home = base + "dav/", cal = home + "hub/";

    if (m === "PROPFIND") {
      const want = wanted(await readText());
      const depth = req.headers.depth === undefined ? "1" : String(req.headers.depth);
      if (kind === "home") {
        const parts = [response(home, props(base, "home"), want)];
        if (depth !== "0") parts.push(response(cal, props(base, "cal"), want));
        return xml(multistatus(parts));
      }
      if (kind === "cal") {
        const parts = [response(cal, props(base, "cal"), want)];
        if (depth !== "0") hub.list().forEach((e) => parts.push(response(cal + encodeURIComponent(fileOf(e)), props(base, "event", e), want && want.filter((k) => k !== "calendar-data"))));
        return xml(multistatus(parts));
      }
      const e = hub.get(name); if (!e) return send(404, "Not found");
      return xml(multistatus([response(cal + encodeURIComponent(fileOf(e)), props(base, "event", e), want)]));
    }
    if (m === "REPORT") {
      const body = await readText();
      const want = wanted(body) || ["getetag", "calendar-data"];
      let list = hub.list();
      if (/calendar-multiget/i.test(body)) {
        const names = [...body.matchAll(/<(?:[\w-]+:)?href>([^<]+)</gi)].map((x) => decodeURIComponent(x[1].trim().split("/").pop()).replace(/\.ics$/, ""));
        const parts = names.map((n) => { const e = hub.get(n); return e ? response(cal + encodeURIComponent(fileOf(e)), props(base, "event", e), want) : `<d:response><d:href>${xmlEsc(cal + encodeURIComponent(n) + ".ics")}</d:href><d:status>HTTP/1.1 404 Not Found</d:status></d:response>`; });
        return xml(multistatus(parts));
      }
      if (/sync-collection/i.test(body)) return send(403, `<?xml version="1.0"?><d:error xmlns:d="DAV:"><d:supported-report/></d:error>`, { "Content-Type": "application/xml" });
      // calendar-query: every event (the phone filters by date itself)
      return xml(multistatus(list.map((e) => response(cal + encodeURIComponent(fileOf(e)), props(base, "event", e), want))));
    }
    if (kind !== "event") return send(405, "Method not allowed");
    if (m === "GET" || m === "HEAD") {
      const e = hub.get(name); if (!e) return send(404, "Not found");
      res.writeHead(200, { "Content-Type": "text/calendar; charset=utf-8", "ETag": etag(e), "Cache-Control": "no-store" });
      res.end(m === "HEAD" ? "" : eventIcs(e)); return true;
    }
    if (m === "PUT") {
      const text = await readText();
      const cur = hub.get(name);
      if (req.headers["if-none-match"] === "*" && cur) return send(412, "Already exists");
      if (req.headers["if-match"] && (!cur || req.headers["if-match"] !== etag(cur))) return send(412, "Changed in the meantime");
      if (!/BEGIN:VEVENT/i.test(text)) return send(415, "Only events are supported");
      const fields = parseEvent(text); if (!fields) return send(400, "Could not read that event");
      const e = hub.put(name, fields, text.length < 40000 ? text : "");
      res.writeHead(cur ? 204 : 201, { "ETag": etag(e), "DAV": "1, 2, 3, calendar-access" }); res.end(); return true;
    }
    if (m === "DELETE") {
      const cur = hub.get(name); if (!cur) return send(404, "Not found");
      if (req.headers["if-match"] && req.headers["if-match"] !== etag(cur)) return send(412, "Changed in the meantime");
      hub.remove(cur.id); return send(204);
    }
    return send(405, "Method not allowed");
  }

  return { handle, etag };
}

module.exports = { create, calendar, parseEvent, eventIcs };

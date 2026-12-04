// End-to-end tests against a real server on a random port with a throwaway data folder.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lynxiv-test-"));
process.env.STOCK_ON_HAND_DIR = dir;
process.env.STOCK_ON_HAND_PORT = "0";
process.env.STOCK_ON_HAND_HOST = "127.0.0.1";
process.env.STOCK_LOG = "0";
const server = require("../server.js");

let base;
const call = async (method, rel, body) => {
  const r = await fetch(base + rel, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = r.headers.get("content-type")?.includes("json") ? await r.json() : await r.text();
  return { status: r.status, data };
};

test.before(async () => { const { cfg } = await server.start(); base = `http://127.0.0.1:${cfg.port}/m/${cfg.token}/`; });
test.after(async () => { await server.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

test("everything is behind the secret link", async () => {
  const r = await fetch(base.replace(/\/m\/[^/]+\//, "/api/items"));
  assert.equal(r.status, 404);
  assert.equal((await call("GET", "")).status, 200);
});

test("stock: add, bump, partial save keeps the count, unsafe links are dropped", async () => {
  const { data: it } = await call("POST", "api/items", { name: "ESP32 DevKit", qty: 2, min: 1, price: "4,50", datasheet: "javascript:alert(1)" });
  assert.equal(it.price, 4.5);
  assert.equal(it.datasheet, "");
  assert.equal((await call("POST", `api/items/${it.id}/bump`, { delta: -1 })).data.qty, 1);
  const saved = (await call("POST", "api/items", { id: it.id, location: "Drawer 1" })).data;
  assert.equal(saved.qty, 1);
  assert.equal(saved.location, "Drawer 1");
  assert.equal((await call("POST", "api/items", { name: "" })).status, 400);
});

test("projects: starting reserves parts, finishing uses them up", async () => {
  await call("POST", "api/items", { name: "Tactile button", qty: 3 });
  const lib = (await call("GET", "api/projects")).data;
  assert.ok(lib.projects.length > 100, "the default project list is seeded");
  const { data: created } = await call("POST", "api/builds", { name: "Test remote", steps: ["Solder", "Flash"] });
  const id = created.id || created.build?.id;
  assert.ok(id);
  await call("POST", `api/builds/${id}/start`, {});
  await call("POST", `api/builds/${id}/step`, { index: 0, done: true });
  const b = (await call("GET", "api/builds")).data.builds.find((x) => x.id === id);
  assert.equal(b.status, "active");
  assert.equal(b.steps[0].done, true);
  await call("POST", `api/builds/${id}/finish`, {});
  assert.equal((await call("GET", "api/builds")).data.builds.find((x) => x.id === id).status, "done");
});

test("hub: shopping list, settings and routines are stored", async () => {
  const s = (await call("POST", "api/hub/shopping", { name: "10k resistors", qty: 20, price: 0.02, link: "ftp://nope" })).data;
  assert.equal(s.link, "");
  const st = (await call("POST", "api/settings", { modules: { routines: false }, currency: "$" })).data;
  assert.deepEqual(st.modules, { calendar: true, routines: false, focus: true, inbox: true });
  assert.equal(st.currency, "$");
  assert.deepEqual(st.notify, { routines: true, ready: true, events: false, hour: 9 });
  const r = (await call("POST", "api/hub/routines", { name: "Clean tip", every: 1, unit: "week", next: "2026-01-01" })).data;
  const done = (await call("POST", `api/hub/routines/${r.id}/done`, { at: new Date(2026, 0, 5).getTime() })).data;
  assert.equal(done.next, "2026-01-12");
  const hub = (await call("GET", "api/hub")).data;
  assert.equal(hub.shopping.length, 1);
  assert.equal(hub.settings.currency, "$");
});

test("calendar feed has repeat rules and alerts", async () => {
  await call("POST", "api/hub/events", { title: "Club night", date: "2026-03-03", time: "19:00", repeat: "weekly", remind: 30 });
  const ics = (await call("GET", "calendar.ics")).data;
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /RRULE:FREQ=WEEKLY/);
  assert.match(ics, /TRIGGER:-PT30M/);
});

test("importing a project list adds only new projects", async () => {
  const csv = "name,for,needs\nPlant alarm,Beeps when soil is dry,esp32;buzzer\nPlant alarm,dup,esp32\n";
  assert.deepEqual((await call("POST", "api/projects/import", { csv })).data, { added: 1, skipped: 1 });
  assert.equal((await call("POST", "api/projects/import", { csv })).data.added, 0);
  assert.equal((await call("POST", "api/projects/import", { csv: "a,b\n1,2" })).status, 400);
  assert.ok((await call("GET", "api/projects")).data.projects.some((p) => p.name === "Plant alarm"));
});

test("QR codes render as SVG", async () => {
  const r = await fetch(base + "api/qr?text=hello");
  assert.equal(r.headers.get("content-type"), "image/svg+xml");
  assert.match(await r.text(), /^<svg/);
});

test("a new part can be taught to the idea matcher, and you can add your own idea", async () => {
  await call("POST", "api/items", { name: "Flux Capacitor 3000", qty: 1 });
  const t = (await call("POST", "api/types", { label: "Flux capacitor", word: "flux capacitor" })).data;
  assert.equal(t.type, "flux-capacitor");
  const again = (await call("POST", "api/types", { type: "flux-capacitor", word: "fc3000" })).data;
  assert.equal(again.matches, "flux capacitor|fc3000");
  assert.equal((await call("POST", "api/projects", { name: "Time machine", needs: ["flux-capacitor", "2x button"], steps: ["Find a DeLorean", ""] })).status, 200);
  assert.equal((await call("POST", "api/projects", { name: "time machine", needs: ["x"] })).status, 409);
  assert.equal((await call("POST", "api/projects", { name: "No parts" })).status, 400);
  const lib = (await call("GET", "api/projects")).data;
  const p = lib.projects.find((x) => x.name === "Time machine");
  assert.equal(p.needs, "flux-capacitor;2x button");
  assert.equal(p.steps, "Find a DeLorean");
  require("../app/hub/ideas.js");
  const m = globalThis.StockIdeas.match([p], lib.types, [{ name: "Flux Capacitor 3000", qty: 1 }]);
  assert.equal(m[0].needs[0].ok, true, "the new part now counts");
});

test("library updates reach an existing project list once, deleted ones stay deleted", async () => {
  const f = path.join(dir, "projects.csv");
  const original = fs.readFileSync(f, "utf8");
  // pretend this is an old copy without the Raspberry Pi projects and no record of what was offered
  const lines = original.split("\n").filter((l) => !/^"?Network-wide ad blocker/.test(l));
  fs.writeFileSync(f, lines.join("\n"));
  fs.rmSync(path.join(dir, "library-seen.json"), { force: true });
  fs.writeFileSync(path.join(dir, "library-seen.json"), JSON.stringify({ "projects.csv": [] , "part-types.csv": [] }));
  server.seedLibrary();
  assert.match(fs.readFileSync(f, "utf8"), /Network-wide ad blocker/);
  // delete it again: it must not come back
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").split("\n").filter((l) => !/^"?Network-wide ad blocker/.test(l)).join("\n"));
  server.seedLibrary();
  assert.doesNotMatch(fs.readFileSync(f, "utf8"), /Network-wide ad blocker/);
});

test("photos: only JPEGs, served back, attached to parts and builds", async () => {
  // smallest valid-looking JPEG: SOI marker + padding
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]).toString("base64");
  assert.equal((await call("POST", "api/photos", { full: Buffer.from("<svg>").toString("base64"), thumb: jpg })).status, 400);
  const { id } = (await call("POST", "api/photos", { full: jpg, thumb: jpg })).data;
  assert.match(id, /^[a-f0-9]{24}$/);
  const r = await fetch(base + "photos/" + id + ".t.jpg");
  assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "image/jpeg");
  assert.equal((await fetch(base + "photos/../config.json")).status, 404);
  const it = (await call("POST", "api/items", { name: "Photo part", qty: 1, photo: id, code: "4006381333931" })).data;
  assert.equal(it.photo, id); assert.equal(it.code, "4006381333931");
  assert.equal((await call("POST", "api/items", { name: "Bad photo", photo: "../../x" })).data.photo, "");
  const b = (await call("POST", "api/builds", { name: "Photo build", steps: ["one", "two"] })).data.build;
  const u = (await call("POST", `api/builds/${b.id}`, { photos: [id, "nope"], links: [{ label: "Guide", url: "https://example.com" }, { url: "javascript:alert(1)" }] })).data;
  assert.deepEqual(u.photos, [id]); assert.equal(u.links.length, 1);
  const n = (await call("POST", `api/builds/${b.id}/step`, { index: 1, note: "GPIO 4 -> data" })).data;
  assert.equal(n.steps[1].note, "GPIO 4 -> data"); assert.equal(n.steps[1].done, false);
});

test("part history records changes and why", async () => {
  const it = (await call("POST", "api/items", { name: "History part", qty: 5 })).data;
  await call("POST", `api/items/${it.id}/bump`, { delta: -1 });
  await call("POST", `api/items/${it.id}/bump`, { delta: -1 });
  await call("POST", `api/items/${it.id}/bump`, { delta: 10, why: "bought" });
  const h = (await call("GET", `api/items/${it.id}/history`)).data;
  assert.deepEqual(h.map((e) => [e.d, e.q, e.why]), [[10, 13, "bought"], [-2, 3, ""], [5, 5, "added"]]);
});

test("notifications: key, subscribe, settings", async () => {
  const k = (await call("GET", "api/push/key")).data;
  assert.ok(k.key && k.key.length > 40);
  assert.equal((await call("POST", "api/push/subscribe", { subscription: { endpoint: "http://evil" } })).status, 400);
  const ok = (await call("POST", "api/push/subscribe", { subscription: { endpoint: "https://push.example/abc", keys: { p256dh: "x", auth: "y" } } })).data;
  assert.equal(ok.devices, 1);
  assert.equal((await call("POST", "api/push/unsubscribe", { endpoint: "https://push.example/abc" })).data.devices, 0);
  const st = (await call("POST", "api/settings", { notify: { hour: 7, events: true } })).data;
  assert.deepEqual(st.notify, { routines: true, ready: true, events: true, hour: 7 });
});

test("second backup copies the data to the chosen folder", async () => {
  const to = fs.mkdtempSync(path.join(os.tmpdir(), "lynxiv-bk-"));
  assert.match((await call("POST", "api/backup")).data.error, /No folder/);
  await call("POST", "api/settings", { backupDir: path.join(dir, "inside") });
  assert.match((await call("POST", "api/backup")).data.error, /outside the data folder/);
  await call("POST", "api/settings", { backupDir: to });
  const r = (await call("POST", "api/backup")).data;
  assert.equal(r.error, null);
  assert.ok(fs.existsSync(path.join(r.where, "stock.json")));
  assert.ok(fs.existsSync(path.join(to, "lynxiv-hub-backup", "photos")));
  fs.rmSync(to, { recursive: true, force: true });
});

test("stats: weekly used/bought, spending and most-used parts", async () => {
  const it = (await call("POST", "api/items", { name: "Stats part", qty: 10, price: 2 })).data;
  await call("POST", `api/items/${it.id}/bump`, { delta: -3 });
  await call("POST", `api/items/${it.id}/bump`, { delta: 5, why: "bought" });
  await call("POST", `api/items/${it.id}/bump`, { delta: -1, why: "deleted" }); // not "used"
  const s = (await call("GET", "api/stats")).data;
  assert.equal(s.weeks.length, 12);
  const now = s.weeks[11];
  assert.ok(now.used >= 3 && now.bought >= 5 && now.spent >= 10);
  assert.ok(s.top.some((t) => t.name === "Stats part" && t.used === 3));
});

test("an older project list gets the new columns (category, price) without losing your edits", async () => {
  const f = path.join(dir, "part-types.csv");
  // pretend it's an old copy: no price column, and one of your own types
  fs.writeFileSync(f, "type,label,matches\nrelay,Relay module,relay|my-special-relay\nmine,My own thing,gizmo\n");
  fs.writeFileSync(path.join(dir, "library-seen.json"), JSON.stringify({ "projects.csv": [], "part-types.csv": ["relay", "mine"] }));
  server.seedLibrary();
  const lines = fs.readFileSync(f, "utf8").split("\n");
  assert.equal(lines[0], "type,label,matches,price");
  assert.match(lines[1], /^relay,Relay module,relay\|my-special-relay,1\.5$/);
  assert.equal(lines[2], "mine,My own thing,gizmo,");
  assert.ok(lines.some((l) => l.startsWith("filament,")), "new types are added too");
  const p = (await call("POST", "api/projects", { name: "Column order test", needs: ["relay"] })).data;
  assert.equal(p.category, "My ideas");
  const lib = (await call("GET", "api/projects")).data;
  assert.equal(lib.projects.find((x) => x.name === "Column order test").category, "My ideas");
  assert.equal(lib.types.find((t) => t.type === "relay").price, "1.5");
});

test("calendar sync (CalDAV): the phone finds, adds, changes and deletes hub events", async () => {
  const root = base.replace(/\/m\/.*$/, ""), token = base.split("/")[4];
  // discovery needs the key as password
  assert.equal((await fetch(root + "/.well-known/caldav", { method: "PROPFIND", redirect: "manual" })).status, 401);
  const auth = "Basic " + Buffer.from("hub:" + token).toString("base64");
  const r = await fetch(root + "/.well-known/caldav", { method: "PROPFIND", redirect: "manual", headers: { Authorization: auth } });
  assert.equal(r.status, 301); assert.equal(r.headers.get("location"), `/m/${token}/dav/`);
  const dav = (method, rel, body, headers = {}) => fetch(base + "dav/" + rel, { method, body, headers: { "Content-Type": "application/xml", ...headers } });
  const home = await (await dav("PROPFIND", "", '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-home-set/><d:current-user-principal/></d:prop></d:propfind>', { Depth: "0" })).text();
  assert.match(home, /calendar-home-set><d:href>\/m\/[^<]+\/dav\/</);
  const hubEv = (await call("POST", "api/hub/events", { title: "Hub made this", date: "2026-12-10", time: "10:00", endTime: "11:00", remind: 15 })).data;
  const list = await (await dav("PROPFIND", "hub/", '<d:propfind xmlns:d="DAV:" xmlns:cs="http://calendarserver.org/ns/"><d:prop><d:getetag/><cs:getctag/></d:prop></d:propfind>', { Depth: "1" })).text();
  assert.ok(list.includes(`/dav/hub/${hubEv.id}.ics`));
  const ctag = list.match(/getctag>([^<]+)</)[1];
  const got = await (await dav("GET", `hub/${hubEv.id}.ics`)).text();
  assert.match(got, /SUMMARY:Hub made this/); assert.match(got, /TRIGGER:-PT15M/);
  // the phone adds an event: every second week, skipping one date, with a place and an alert
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:ABCD-1234", "SUMMARY:Repair café\\, bring tools", "LOCATION:Library",
    "DTSTART;TZID=Europe/Berlin:20261209T180000", "DTEND;TZID=Europe/Berlin:20261209T193000", "RRULE:FREQ=WEEKLY;INTERVAL=2", "EXDATE;TZID=Europe/Berlin:20261223T180000",
    "BEGIN:VALARM", "TRIGGER:-PT1H", "ACTION:DISPLAY", "END:VALARM", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
  const put = await dav("PUT", "hub/ABCD-1234.ics", ics, { "Content-Type": "text/calendar", "If-None-Match": "*" });
  assert.equal(put.status, 201); const etag = put.headers.get("etag");
  const ev = (await call("GET", "api/hub")).data.events.find((e) => e.id === "ABCD-1234");
  assert.deepEqual([ev.title, ev.date, ev.time, ev.endTime, ev.repeat, ev.interval, ev.except, ev.location, ev.remind], ["Repair café, bring tools", "2026-12-09", "18:00", "19:30", "weekly", 2, ["2026-12-23"], "Library", 60]);
  // the phone gets its own copy back, untouched
  assert.equal(await (await dav("GET", "hub/ABCD-1234.ics")).text(), ics);
  // stale edits are refused
  assert.equal((await dav("PUT", "hub/ABCD-1234.ics", ics, { "If-Match": '"nope"' })).status, 412);
  assert.equal((await dav("PUT", "hub/ABCD-1234.ics", ics.replace("Library", "Town hall"), { "If-Match": etag })).status, 204);
  // a hub edit replaces the phone's copy and changes the calendar tag
  await call("POST", "api/hub/events", { ...ev, location: "Town hall", title: "Repair café" });
  assert.match(await (await dav("GET", "hub/ABCD-1234.ics")).text(), /RRULE:FREQ=WEEKLY;INTERVAL=2[\s\S]*EXDATE:20261223T180000[\s\S]*LOCATION:Town hall/);
  const list2 = await (await dav("PROPFIND", "hub/", '<d:propfind xmlns:d="DAV:" xmlns:cs="http://calendarserver.org/ns/"><d:prop><cs:getctag/></d:prop></d:propfind>', { Depth: "0" })).text();
  assert.notEqual(list2.match(/getctag>([^<]+)</)[1], ctag);
  // multiget
  const mg = await (await dav("REPORT", "hub/", `<c:calendar-multiget xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop><d:href>/m/${token}/dav/hub/ABCD-1234.ics</d:href><d:href>/m/${token}/dav/hub/gone.ics</d:href></c:calendar-multiget>`)).text();
  assert.match(mg, /SUMMARY:Repair café/); assert.match(mg, /gone\.ics<\/d:href><d:status>HTTP\/1.1 404/);
  // the phone deletes it
  assert.equal((await dav("DELETE", "hub/ABCD-1234.ics")).status, 204);
  assert.ok(!(await call("GET", "api/hub")).data.events.some((e) => e.id === "ABCD-1234"));
});

test("orders, datasheets, wiring and the widget summary", async () => {
  // on the way
  const o = (await call("POST", "api/hub/shopping", { name: "Relay module", qty: 2, ordered: 1, shop: "AliExpress", eta: "2026-12-20", itemId: "abc" })).data;
  assert.deepEqual([o.ordered, o.shop, o.eta, o.itemId], [1, "AliExpress", "2026-12-20", "abc"]);
  assert.equal((await call("POST", "api/hub/shopping", { name: "x", eta: "soon" })).data.eta, "");
  // a datasheet PDF: only real PDFs
  const bad = await fetch(base + "api/files", { method: "POST", body: "hello" });
  assert.equal(bad.status, 400);
  const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(200, 32)]);
  const up = await (await fetch(base + "api/files", { method: "POST", headers: { "Content-Type": "application/pdf" }, body: pdf })).json();
  assert.match(up.id, /^[a-f0-9]{24}$/);
  const got = await fetch(base + "files/" + up.id + ".pdf");
  assert.equal(got.headers.get("content-type"), "application/pdf");
  assert.equal(Buffer.from(await got.arrayBuffer()).length, pdf.length);
  assert.equal((await fetch(base + "files/../config.json")).status, 404);
  const it = (await call("POST", "api/items", { name: "ESP32 for wiring", qty: 1, sheetFile: up.id, pinout: "nope" })).data;
  assert.equal(it.sheetFile, up.id); assert.equal(it.pinout, "");
  // wiring on a build
  const b = (await call("POST", "api/builds", { name: "Wiring test", steps: ["one"] })).data.build;
  const w = (await call("POST", `api/builds/${b.id}`, { board: "ESP32 DevKit", wiring: [{ pin: "GPIO4", to: "DHT22 data" }, { pin: "", to: "" }, { pin: "GND", to: "DHT22 -", note: "x".repeat(500) }] })).data;
  assert.equal(w.board, "ESP32 DevKit"); assert.equal(w.wiring.length, 2); assert.equal(w.wiring[1].note.length, 200);
  // widget
  const wd = (await call("GET", "api/widget")).data;
  assert.ok(Array.isArray(wd.low) && Array.isArray(wd.events) && Array.isArray(wd.active));
  assert.ok(wd.onTheWay >= 1);
});

test("parts database: search, part numbers and pins", async () => {
  const r = (await call("GET", "api/parts?q=dht22&limit=3")).data;
  assert.match(r[0].name, /DHT22/); assert.equal(r[0].kind, "temp"); assert.deepEqual(r[0].pins, ["VCC", "DATA", "NC", "GND"]);
  const esp = (await call("GET", "api/parts?q=esp32 wroom")).data;
  assert.ok(esp.some((p) => p.source === "lcsc" && /^C\d+$/.test(p.code) && p.datasheet.startsWith("https://")));
  const c = esp.find((p) => p.source === "lcsc");
  assert.equal((await call("GET", "api/parts/lookup?code=" + c.code)).data.name, c.name);
  assert.equal((await call("GET", "api/parts/lookup?code=C0")).data, null);
  assert.equal((await call("GET", "api/parts?q=")).data.length, 0);
  // a part keeps where it came from and its pins
  const it = (await call("POST", "api/items", { name: "DHT22", qty: 2, ref: r[0].ref, pins: r[0].pins })).data;
  assert.equal(it.ref, r[0].ref); assert.deepEqual(it.pins, r[0].pins);
});

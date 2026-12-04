const test = require("node:test");
const assert = require("node:assert/strict");
require("../app/hub/ideas.js");
const I = globalThis.StockIdeas;

const types = [{ type: "esp32", label: "ESP32 board", matches: "esp32|esp-32" }, { type: "button", label: "Push button", matches: "button|tactile" }];
const projects = [
  { name: "Remote", needs: "esp32;2x button" },
  { name: "Clock", needs: "esp32;rtc" },
];

test("projects are matched against what's in stock, with counts", () => {
  const items = [{ name: "ESP32 DevKit", qty: 1 }, { name: "Tactile buttons", qty: 1 }];
  const res = I.match(projects, types, items);
  const remote = res.find((p) => p.name === "Remote"), clock = res.find((p) => p.name === "Clock");
  assert.equal(remote.missing, 1, "needs 2 buttons, has 1");
  assert.equal(remote.needs[1].have, 1);
  assert.equal(clock.missing, 1);
  const all = I.match(projects, types, [{ name: "ESP32 DevKit", qty: 1 }, { name: "button", qty: 5 }]);
  assert.equal(all[0].name, "Remote", "ready projects sort first");
  assert.equal(all[0].missing, 0);
});

test("parts with zero left don't count, and words match whole words only", () => {
  assert.equal(I.match(projects, types, [{ name: "ESP32", qty: 0 }])[0].needs[0].ok, false);
  assert.equal(I.match([{ name: "x", needs: "led" }], [], [{ name: "Soldering iron", qty: 1 }])[0].missing, 1);
  assert.equal(I.match([{ name: "x", needs: "led" }], [], [{ name: "Red LEDs", qty: 4 }])[0].missing, 0);
});

test("unlocks: the missing part that makes the most ideas buildable comes first", () => {
  require("../app/hub/ideas.js");
  const I = globalThis.StockIdeas;
  const types = [{ type: "esp32", label: "ESP32 board", matches: "esp32" }, { type: "relay", label: "Relay", matches: "relay" }, { type: "oled", label: "OLED", matches: "oled" }];
  const projects = [
    { name: "A", needs: "esp32;relay" }, { name: "B", needs: "esp32;relay" }, { name: "C", needs: "esp32;oled" },
    { name: "D", needs: "relay;oled" }, { name: "E", needs: "esp32" },
  ];
  const u = I.unlocks(I.match(projects, types, [{ id: "1", name: "ESP32 DevKit", qty: 1 }]));
  assert.equal(u[0].label, "Relay"); assert.deepEqual(u[0].ready.sort(), ["A", "B"]); assert.deepEqual(u[0].closer, ["D"]);
  assert.equal(u[1].label, "OLED"); assert.equal(u[1].ready.length, 1);
});

test("recommend: best parts for a budget, counting ideas that need two missing parts", () => {
  require("../app/hub/ideas.js");
  const I = globalThis.StockIdeas;
  const types = [{ type: "esp32", label: "ESP32", matches: "esp32", price: "5" }, { type: "relay", label: "Relay", matches: "relay", price: "1.5" },
    { type: "servo", label: "Servo", matches: "servo", price: "2" }, { type: "lidar", label: "Lidar", matches: "lidar", price: "40" }];
  const projects = [{ name: "A", needs: "esp32;relay" }, { name: "B", needs: "relay;servo" }, { name: "C", needs: "esp32;lidar" }, { name: "D", needs: "esp32;2x servo" }];
  const m = I.match(projects, types, [{ id: "1", name: "ESP32 board", qty: 1 }]);
  const r = I.recommend(m, types, 10);
  assert.deepEqual(r.ideas.sort(), ["A", "B", "D"]);
  assert.equal(r.total, 1.5 + 4); // relay + 2 servos (A, D, then B is free)
  assert.ok(!r.parts.some((p) => p.label === "Lidar"), "too expensive for the budget");
  assert.equal(I.recommend(m, types, 50).ideas.length, 4);
});

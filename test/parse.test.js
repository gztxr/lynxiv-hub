"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("../app/hub/parse.js");
const P = globalThis.HubParse;

test("orders: AliExpress-style email text", () => {
  const email = `Your order is confirmed!
Order number: 8123456789
ESP32 DevKit V1 WROOM-32 Development Board
Color: 1pcs
x2
€9,98
TP4056 USB-C 1A Lithium Battery Charger Module
x5
€2,35
Subtotal €12,33
Shipping €0,00
Total €12,33`;
  assert.deepEqual(P.orders(email).map((r) => [r.name, r.qty, r.price]), [["ESP32 DevKit V1 WROOM-32 Development Board", 2, 4.99], ["TP4056 USB-C 1A Lithium Battery Charger Module", 5, 0.47]]);
});
test("orders: one line per item", () => {
  const t = "2 x WS2812B LED strip 1m   12,90 €\nSG90 servo x4 $7.96\nDHT22 sensor Qty: 1 €3.20\nTotal: 24,06 €";
  assert.deepEqual(P.orders(t).map((r) => [r.name, r.qty, r.price]), [["WS2812B LED strip 1m", 2, 6.45], ["SG90 servo", 4, 1.99], ["DHT22 sensor", 1, 3.2]]);
});
test("orders: shop CSV export", () => {
  const csv = 'LCSC Part Number;Manufacture Part Number;Description;Order Qty.;Unit Price(€);Ext.Price(€)\nC8734;STM32F103C8T6;"ARM MCU, 72MHz";10;1,95;19,50\nC25804;0603WAF1002T5E;10kΩ resistor 0603;100;0,0012;0,12';
  assert.deepEqual(P.orders(csv), [{ name: "ARM MCU, 72MHz", qty: 10, price: 1.95, code: "C8734" }, { name: "10kΩ resistor 0603", qty: 100, price: 0.001, code: "C25804" }]);
});
test("match: finds the stock item a line means", () => {
  const items = [{ id: "1", name: "ESP32 DevKit" }, { id: "2", name: "TP4056 charger" }, { id: "3", name: "Resistors 10k", code: "C25804" }];
  assert.equal(P.match({ name: "ESP32 DevKit V1 WROOM-32 Development Board" }, items).id, "1");
  assert.equal(P.match({ name: "TP4056 USB-C 1A charger module" }, items).id, "2");
  assert.equal(P.match({ name: "whatever", code: "C25804" }, items).id, "3");
  assert.equal(P.match({ name: "SG90 servo" }, items), null);
});
test("quick: spoken or typed quick add", () => {
  assert.deepEqual(P.quick("10 220 ohm resistors, drawer 2"), { qty: 10, name: "220 ohm resistors", location: "Drawer 2" });
  assert.deepEqual(P.quick("three ESP32 boards in the blue box"), { qty: 3, name: "ESP32 boards", location: "Blue box" });
  assert.deepEqual(P.quick("SG90 servo x4"), { qty: 4, name: "SG90 servo", location: "" });
  assert.equal(P.quick("call mum tomorrow"), null);
  assert.equal(P.quick("buy milk"), null);
});
test("wiring: duplicate pins and risky ESP32 pins", () => {
  const rows = [{ pin: "GPIO4", to: "DHT22 data" }, { pin: "gpio 4", to: "LED" }, { pin: "GND", to: "DHT22 -" }, { pin: "GND", to: "LED -" }, { pin: "GPIO6", to: "button" }, { pin: "35", to: "relay" }, { pin: "D3", to: "x" }];
  const r = P.wiring(rows, "ESP32 DevKit");
  assert.equal(r.board, "ESP32");
  assert.deepEqual(r.warnings.map((w) => [w.row, w.level]), [[1, "bad"], [4, "bad"], [5, "warn"]]);
  assert.match(P.wiring([{ pin: "D3", to: "button" }], "Wemos D1 mini").warnings[0].text, /GPIO 0 sets the boot mode/);
});

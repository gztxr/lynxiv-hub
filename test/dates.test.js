const test = require("node:test");
const assert = require("node:assert/strict");
require("../app/hub/shared.js");
const D = globalThis.HubDates;

test("adding months clamps to the end of the month", () => {
  assert.equal(D.addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(D.addMonths("2028-01-31", 1), "2028-02-29");
  assert.equal(D.add("2026-12-30", 1, "week"), "2027-01-06");
});

test("a routine done today comes back after its interval, counted from today", () => {
  const r = { every: 3, unit: "day", next: "2026-12-01", history: [] };
  const done = D.routineDone(r, new Date(2026, 11, 4, 15).getTime());
  assert.equal(done.next, "2026-12-07");
  assert.equal(done.history.length, 1);
});

test("repeating events expand inside a range and stop at 'until'", () => {
  const weekly = { date: "2026-12-01", repeat: "weekly" };
  assert.deepEqual(D.occurrences(weekly, "2026-12-05", "2026-12-20"), ["2026-12-08", "2026-12-15"]);
  const monthly = { date: "2026-01-31", repeat: "monthly", until: "2026-04-30" };
  assert.deepEqual(D.occurrences(monthly, "2026-01-01", "2026-12-31"), ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
  assert.deepEqual(D.occurrences({ date: "2026-06-01", repeat: "none" }, "2026-01-01", "2026-05-31"), []);
});

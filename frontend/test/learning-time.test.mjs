import { test } from "node:test";
import assert from "node:assert/strict";
import { todayWib, addDays, monday, elapsedAt } from "../src/learning-time.ts";
test("planner dates use Jakarta across midnight and year boundaries", () => {
  assert.equal(todayWib(new Date("2026-12-09T16:59:59Z")), "2026-12-09");
  assert.equal(todayWib(new Date("2026-12-09T17:00:00Z")), "2026-12-10");
  assert.equal(monday("2027-01-03"), "2026-12-28");
  assert.equal(monday("2027-01-04"), "2027-01-04");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});
test("timer display derives from elapsed timestamps and freezes while paused", () => {
  assert.equal(elapsedAt(120000, 1000, 181000, true), 300000);
  assert.equal(elapsedAt(120000, 1000, 181000, false), 120000);
  assert.equal(elapsedAt(120000, 1000, 0, true), 120000);
});

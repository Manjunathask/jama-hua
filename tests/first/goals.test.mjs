import test from "node:test";
import assert from "node:assert/strict";
import { goal } from "../../public/first/goals.js";

test("only calendar months count, even across a year or a leap day", () => {
  const trip = { amount: 60000, saved: 12000, by: "2028-02" };
  for (const today of ["2026-10-01", "2026-10-31"]) {
    assert.deepEqual(goal(trip, today), { months: 16, left: 48000, a_month: 3000, in_time: true });
  }
  assert.equal(goal({ ...trip, by: "2028-03" }, "2028-02-29").months, 1);
});

test("divide the shortfall without interest and round half up", () => {
  for (const [amount, expected] of [[1001, 250], [1002, 251], [1003, 251]]) {
    assert.equal(goal({ amount, saved: 0, by: "2027-04" }, "2026-12-28").a_month, expected);
  }
});

test("the whole balance is due this month, with no monthly plan after it", () => {
  const fees = { amount: 2000, saved: 500, by: "2026-12" };
  assert.deepEqual(goal(fees, "2026-12-31"), { months: 0, left: 1500, a_month: 1500, in_time: true });
  assert.deepEqual(goal(fees, "2027-01-01"), { months: 0, left: 1500, a_month: null, in_time: false });
});

test("a funded goal never has a negative shortfall", () => {
  for (const saved of [500, 501]) {
    const paid = { amount: 500, saved, by: "2027-01" };
    assert.deepEqual(goal(paid, "2026-08-15"), { months: 5, left: 0, a_month: 0, in_time: true });
    assert.equal(goal(paid, "2027-02-01").in_time, false);
  }
});

test("unknown amounts and dates leave independent results available", () => {
  const today = "2026-12-28";
  const input = { amount: 9000, saved: 1000, by: "2027-01" };
  for (const key of ["amount", "saved"]) {
    assert.deepEqual(goal({ ...input, [key]: null }, today),
      { months: 1, left: null, a_month: null, in_time: true });
  }
  assert.deepEqual(goal({ ...input, by: null }, today),
    { months: null, left: 8000, a_month: null, in_time: null });
});

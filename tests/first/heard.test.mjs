import assert from "node:assert/strict";
import { test } from "node:test";
import { answered, doubtful, fromTold } from "../../public/first/heard.js";

const told = (amounts, rest = {}) => ({
  amounts: amounts.map(([field, rupees, what = field, sure = true]) => ({ field, rupees, what, sure })),
  depends: "not said", cover: "not said", income: "not said", ...rest,
});

test("single costs are added up and remembered by name", () => {
  const change = fromTold(told([["comes_in", 50000], ["cost", 12000, "rent"], ["cost", 8000, "food"]]));
  assert.equal(change.own_costs, 20000);
  assert.deepEqual(change.costs.map((cost) => cost.what), ["rent", "food"]);
});

test("a total for everything wins over single costs", () => {
  assert.equal(fromTold(told([["all_costs", 30000], ["cost", 12000]])).own_costs, 30000);
});

test("what is left over says what was spent", () => {
  assert.equal(fromTold(told([["comes_in", 45000], ["left_over", 10000], ["sent_home", 5000]])).own_costs, 30000);
  assert.equal(fromTold(told([["left_over", 10000]]), { comes_in: 45000 }).own_costs, 35000);
  assert.equal("own_costs" in fromTold(told([["left_over", 10000]])), false);
});

test("nothing said changes nothing", () => assert.deepEqual(fromTold(told([])), {}));

test("words about the situation", () => {
  assert.deepEqual(fromTold(told([], { cover: "employer", income: "new" })), { cover: "employer", income: "new" });
});

test("a yearly package is kept apart from monthly pay", () => {
  assert.deepEqual(fromTold(told([["package", 900000]])), { package: 900000 });
});

test("doubtful amounts point to their line", () => {
  assert.deepEqual([...doubtful(told([["cost", 1, "rent", false], ["comes_in", 2]]))], ["own_costs"]);
});

test("a weak month becomes the month of the page", () => {
  assert.deepEqual(answered("weak_month", 15000), { weak_month: 15000, comes_in: 15000 });
  assert.deepEqual(answered("own_costs", 20000), { own_costs: 20000, costs: null });
  assert.deepEqual(answered("emi", 0), { emi: 0 });
});

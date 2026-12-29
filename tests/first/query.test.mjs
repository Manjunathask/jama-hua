import test from "node:test";
import assert from "node:assert/strict";
import { interestIn, overview, runQuery } from "../../public/first/query.js";

const today = "2027-01-03";
function row(date, text, amount) {
  return { date, text, out: Math.max(0, amount), in: Math.max(0, -amount) };
}

const rows = [
  row("2026-10-23", "Rent", 8000),
  row("2026-11-01", "Salary", -50000),
  row("2026-11-02", "UPI/DR/123456/Tea Shop", 20),
  row("2026-11-05", "Netflix", 200),
  row("2026-11-06", "SIP", 10000),
  row("2026-11-09", "Rent", 8000),
  row("2026-11-28", "SMS charge", 10),
  row("2026-12-01", "Salary", -51000),
  row("2026-12-03", "UPI/DR/876543/Tea Shop", 21),
  row("2026-12-06", "Netflix", 205),
  row("2026-12-07", "ATM WDL", 2000),
  row("2026-12-08", "Own Account Transfer", 3000),
  row("2026-12-09", "Refund", -250),
  row("2026-12-22", "Rent", 8000),
  row("2026-12-31", "UPI/DR/987654/Swiggy/ICIC/tea@upi", 400),
  row("2027-01-01", "Tea", 15),
  row("2027-01-02", "Penalty", 100),
  row("2027-01-04", "Tea", 60),
];

test("whole months only for medians, repeats and changes, round half up once", () => {
  const r = overview(rows.toReversed(), {}, today);
  assert.deepEqual(r.months.map(m => [m.month, m.whole]), [
    ["2026-10", false], ["2026-11", true], ["2026-12", true], ["2027-01", false],
  ]);
  assert.equal(r.typical.out, 9428);
  assert.equal(r.typical.in, 50500);
  assert.equal(r.by_category.snacks, 56);
  assert.equal(r.by_category.cash, 2000);
  assert.equal(r.by_category.saving, 13000);
  assert.equal(r.by_category.refund, 250);
  assert.equal(r.charges.total, 110);
  assert.equal(r.charges.rows.length, 2);
  assert.equal(r.repeats.find(r => r.name === "Netflix").amount, 203);
  assert.ok(r.repeats.some(r => r.name === "Tea Shop"));
  assert.ok(!r.repeats.some(r => r.name === "Rent"));
  assert.deepEqual(r.biggest[1], { category: "food_out", previous: 0, current: 400, change: 400 });
  assert.equal(r.biggest[0].category, "cash");
  assert.equal(r.biggest[2].change, -10);
});

test("no complete history, no estimates, and no repeats with a gap", () => {
  for (const data of [[], rows.slice(0, 3), [row("2026-12-01", "Rent", 500)]]) {
    const r = overview(data, {}, today);
    assert.equal(r.typical, null);
    assert.deepEqual(r.biggest, []);
    assert.deepEqual(r.repeats, []);
  }
  const r = overview([row("2026-09-01", "Rent", 100), row("2026-10-02", "Rent", 100),
    row("2026-11-01", "Rent", 500), row("2026-12-31", "Tea", 20)], {}, today);
  assert.deepEqual(r.repeats, []);
  assert.equal(r.typical.out, 100);
  assert.equal(r.biggest[0].change, -500);
});

test("an extra purchase does not hide a recurring debit to the same name", () => {
  const data = [
    row("2026-10-01", "Spotify", 199), row("2026-10-23", "Spotify", 99),
    row("2026-11-03", "Spotify", 199), row("2026-12-02", "Spotify", 209),
    row("2026-12-31", "Tea", 10),
  ];
  const { repeats } = overview(data, {}, today);
  assert.deepEqual(repeats, [
    { name: "Spotify", category: "subscriptions", direction: "out", amount: 199, day: 2 },
  ]);
});

test("a missing month breaks recurrence and counts as zero inside the covered span", () => {
  const data = [
    row("2026-09-01", "Rent", 4000), row("2026-10-01", "Rent", 4000),
    row("2026-12-01", "Rent", 4000), row("2026-12-31", "Tea", 10),
  ];
  const r = overview(data, {}, today);
  assert.deepEqual(r.repeats, []);
  assert.equal(r.months[2].out, 0);
  assert.equal(r.biggest[0].previous, 0);
  assert.equal(r.biggest[0].current, 4000);
});

const query = (op, kind, options = {}, period = {}, learnt = {}) =>
  runQuery({ op, period: { kind, ...period }, direction: "out", ...options }, rows, learnt, today);

test("shop words and categories filter separately, references and VPA never match", () => {
  assert.equal(query("total", "last_month", { category: "snacks" }).total, 21);
  assert.equal(query("count", "all", { words: "TEA" }).count, 3);
  assert.equal(query("count", "all", { words: ["tea", "shop"] }).count, 2);
  assert.equal(query("total", "last_month", { words: "987654" }).total, 0);
  assert.equal(query("total", "last_month", { category: "fun" }, {}, { "tea shop": "fun" }).total, 21);
  assert.deepEqual(query("list", "this_month").rows, rows.slice(15, 17));
  assert.equal(query("biggest", "month", { direction: "in" }, { month: "2026-11" }).biggest, rows[1]);
  assert.equal(query("biggest", "all", { words: "Missing" }).biggest, null);
});

test("calendar periods cross years and include today, compare against preceding period", () => {
  assert.equal(query("total", "last_days", {}, { days: 4 }).total, 515);
  assert.equal(query("total", "last_days", {}, { days: 3 }).total, 115);
  assert.equal(query("total", "last_month").total, 10626);
  assert.equal(query("total", "last_month", { direction: "in" }).total, 51000);
  assert.equal(query("total", "last_month", { category: "cash" }).total, 2000);
  assert.equal(query("total", "last_month", { category: "refund", direction: "in" }).total, 250);
  assert.deepEqual(query("compare", "last_month", { category: "snacks" }),
    { previous: 20, current: 21, change: 1, rows: [rows[2], rows[8]], period: { from: "2026-11", to: "2026-12" }, now: { from: "2026-12", to: "2026-12" } });
  assert.deepEqual(query("compare", "last_days", {}, { days: 3 }),
    { previous: 400, current: 115, change: -285, rows: rows.slice(14, 17), period: { from: "2026-12-29", to: today }, now: { from: "2027-01-01", to: today } });
  assert.deepEqual(query("compare", "all"), {
    previous: 8230, current: 10626, change: 2396, period: { from: "2026-11", to: "2026-12" }, now: { from: "2026-12", to: "2026-12" } ,
    rows: [2, 3, 5, 6, 8, 9, 10, 13, 14].map(i => rows[i]),
  });
});

test("page amounts use separate monthly medians and the latest known balance", () => {
  const data = [
    row("2026-10-01", "Salary", -50000), row("2026-10-02", "Amma", 10000),
    row("2026-10-10", "ATM", 4000), row("2026-10-10", "SIP", 1100),
    row("2026-11-01", "Salary", -48000), row("2026-11-10", "Loan", 7000),
    row("2026-11-10", "Rent", 4500), row("2026-11-11", "FD", -2000),
    row("2026-12-01", "Salary", -51000), row("2026-12-02", "Amma", 3000),
    row("2026-12-10", "Loan", 8000), row("2026-12-11", "SIP", 2000),
    row("2026-12-31", "Rent", 8000),
    { ...row("2027-01-02", "Rent", 7000), balance: 35000 },
    { ...row("2027-01-04", "Rent", 7000), balance: 28000 },
  ];
  const result = overview(data.toReversed(), {}, today);
  assert.equal(result.latest_balance, 35000);
  assert.deepEqual(result.for_page, {
    comes_in: 50000, own_costs: 4500, sent_home: 3000, emi: 7000, already_saving: 1100, in_savings: 35000,
  });
  assert.deepEqual(overview(data.slice(-2), {}, today).for_page, { in_savings: 35000 });
  assert.deepEqual(overview([], {}, today).for_page, { in_savings: null });
});

test("every answer includes its inputs and the requested range even without matches", () => {
  for (const op of ["total", "list", "biggest", "count"]) {
    const answer = query(op, "last_month", { category: "any" });
    assert.deepEqual(answer, query(op, "last_month"));
    assert.deepEqual(answer.rows, [8, 9, 10, 13, 14].map(i => rows[i]));
    assert.deepEqual(answer.period, { from: "2026-12", to: "2026-12" });
    const empty = query(op, "all", { words: "missing" });
    assert.deepEqual(empty.rows, []);
    assert.deepEqual(empty.period, { from: "2026-10-23", to: "2027-01-02" });
  }
});

test("interest belongs to the tax year in which it was paid", () => {
  const paid = (date, amount, text = "SB INTEREST CREDIT") => ({ date, text, in: amount, out: 0, balance: 0, page: 1 });
  const all = [paid("2026-03-31", 300), paid("2026-06-30", 184), paid("2026-09-30", 200), paid("2026-10-02", 9000, "NEFT CR SALARY")];
  assert.deepEqual(interestIn(all, {}, "2026-27"), { amount: 384, from: "2026-06-30", to: "2026-10-02" });
  assert.deepEqual(interestIn(all, {}, "2025-26"), { amount: 300, from: "2026-03-31", to: "2026-03-31" });
  assert.equal(interestIn(all, {}, "2024-25"), null);
});
